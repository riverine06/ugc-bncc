/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from "express";
import cors from "cors";
import multer from "multer";
import crypto from "crypto";
import { Readable } from "stream";
import {
  resolveServerStaffContext,
  firestoreGetDoc,
  firestoreCreateDoc,
  firestorePatchDoc,
  firestoreDeleteDoc,
  type ResolvedStaffContext,
} from "./firebaseVerify.ts";
import {
  GALLERY_CATEGORIES,
  MAX_GUEST_PHOTOS_PER_BATCH,
  MAX_GUEST_PHOTO_BYTES,
  validateUploadedPhotoBuffer,
  generateCaptchaChallenge,
  verifyCaptchaChallenge,
  getClientIp,
  checkAndRecordGuestRateLimit,
  generateSubmissionReferenceNumber,
} from "./gallerySecurity.ts";

const ALLOWED_STATIC_ORIGINS = new Set<string>([
  "https://gen-lang-client-0233535895.web.app",
  "https://gen-lang-client-0233535895.firebaseapp.com",
]);

if (process.env.APP_URL) {
  try {
    ALLOWED_STATIC_ORIGINS.add(new URL(process.env.APP_URL).origin);
  } catch {
    // ignore invalid APP_URL
  }
}

if (process.env.CORS_ALLOWED_ORIGINS) {
  for (const entry of process.env.CORS_ALLOWED_ORIGINS.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      ALLOWED_STATIC_ORIGINS.add(new URL(trimmed).origin);
    } catch {
      // ignore invalid origin
    }
  }
}

function isAllowedCorsOrigin(origin?: string): boolean {
  if (!origin) return true;
  if (ALLOWED_STATIC_ORIGINS.has(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9.-]+\.run\.app$/i.test(origin)) return true;
  return false;
}

// Configure multer in-memory storage for up to 25MB uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const guestPhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_GUEST_PHOTO_BYTES,
    files: MAX_GUEST_PHOTOS_PER_BATCH,
  },
});

function runMulterMiddleware(
  middleware: express.RequestHandler,
  req: express.Request,
  res: express.Response,
  callback: (err?: any) => void
): void {
  const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;
  if (!Buffer.isBuffer(rawBody)) {
    middleware(req, res, callback);
    return;
  }

  const streamReq = Readable.from(rawBody) as unknown as express.Request & {
    headers: express.Request["headers"];
    body: any;
    file?: Express.Multer.File;
    files?: Express.Multer.File[] | Record<string, Express.Multer.File[]>;
  };
  streamReq.headers = req.headers;

  middleware(streamReq, res, (err?: any) => {
    if (!err) {
      if (streamReq.body !== undefined) {
        req.body = streamReq.body;
      }
      if (streamReq.file !== undefined) {
        req.file = streamReq.file;
      }
      if (streamReq.files !== undefined) {
        req.files = streamReq.files;
      }
    }
    callback(err);
  });
}

// Cache folder IDs in memory to avoid creating duplicate folders on Google Drive
const folderCache = new Map<string, string>();

// Maps application categories/folders to the structured Google Drive hierarchy:
// UGC BNCC/
// ├── Public/
// │   ├── Profiles/ (Active Cadets, Alumni, PUO)
// │   ├── Camps/
// │   ├── Events/
// │   ├── Gallery/
// │   └── Achievements/
// ├── Community Submissions/
// │   ├── Pending Review/   (Private until Admin approves)
// │   └── Rejected/         (Private)
// ├── Documents/
// └── Private/
//     ├── Cadet Records/
//     ├── Attachments/
//     └── Internal Documents/
function getDriveHierarchyPath(folderCategory: string): { pathSegments: string[]; isPublic: boolean } {
  const clean = (folderCategory || "uploads").toLowerCase().trim();
  switch (clean) {
    case "puo":
    case "puos":
    case "commander":
    case "commanders":
      return { pathSegments: ["UGC BNCC", "Public", "Profiles", "PUO"], isPublic: true };
    case "alumni":
    case "alumnus":
      return { pathSegments: ["UGC BNCC", "Public", "Profiles", "Alumni"], isPublic: true };
    case "active_cadets":
    case "active_cadet":
    case "active-cadets":
    case "cadets":
    case "cadet":
    case "recruits":
    case "recruit":
    case "applications":
    case "avatars":
    case "profiles":
      return { pathSegments: ["UGC BNCC", "Public", "Profiles", "Active Cadets"], isPublic: true };
    case "camps":
      return { pathSegments: ["UGC BNCC", "Public", "Camps"], isPublic: true };
    case "events":
      return { pathSegments: ["UGC BNCC", "Public", "Events"], isPublic: true };
    case "gallery":
      return { pathSegments: ["UGC BNCC", "Public", "Gallery"], isPublic: true };
    case "achievements":
      return { pathSegments: ["UGC BNCC", "Public", "Achievements"], isPublic: true };
    case "images":
    case "uploads":
      return { pathSegments: ["UGC BNCC", "Public", "Gallery"], isPublic: true };
    case "community_pending":
    case "pending_review":
      return {
        pathSegments: ["UGC BNCC", "Community Submissions", "Pending Review"],
        isPublic: false,
      };
    case "community_rejected":
      return {
        pathSegments: ["UGC BNCC", "Community Submissions", "Rejected"],
        isPublic: false,
      };
    case "documents":
      return { pathSegments: ["UGC BNCC", "Documents"], isPublic: true };
    case "cadet_records":
      return { pathSegments: ["UGC BNCC", "Private", "Cadet Records"], isPublic: false };
    case "attachments":
    case "contact-attachments":
      return { pathSegments: ["UGC BNCC", "Private", "Attachments"], isPublic: false };
    case "admin_documents":
    case "internal_documents":
      return { pathSegments: ["UGC BNCC", "Private", "Internal Documents"], isPublic: false };
    default:
      return { pathSegments: ["UGC BNCC", "Public", "Gallery"], isPublic: true };
  }
}

async function getServiceAccountAccessToken(): Promise<string | null> {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN;

  if (clientId && clientSecret && refreshToken) {
    try {
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: "refresh_token",
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data.access_token) return data.access_token;
      }
    } catch (e) {
      console.warn("[Drive Server] Refresh token exchange failed:", e);
    }
  }
  return null;
}

let activeServerDriveToken: string | null = null;
let activeServerDriveTokenExpiry: number = 0;

export function setServerDriveToken(token: string, expiresInSec: number = 3300) {
  if (!token) {
    activeServerDriveToken = null;
    activeServerDriveTokenExpiry = 0;
    folderCache.clear();
    return;
  }
  activeServerDriveToken = token;
  activeServerDriveTokenExpiry = Date.now() + expiresInSec * 1000;
}

function createDriveAuthError(detail?: string): Error & { statusCode: number } {
  setServerDriveToken("", 0);
  const err = new Error(
    `Google Drive OAuth token expired or invalid${detail ? `: ${detail}` : ""}`
  ) as Error & { statusCode: number };
  err.statusCode = 401;
  return err;
}

function cleanFolderId(raw?: string): string {
  if (!raw) return "root";
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (queryMatch?.[1]) return queryMatch[1];
  if (/^[a-zA-Z0-9_-]{15,60}$/.test(trimmed)) return trimmed;
  return "root";
}

function extractFirebaseTokenFromRequest(req: express.Request): string | null {
  const headerToken = req.headers["x-firebase-auth"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const candidate = authHeader.slice(7).trim();
    if (candidate.startsWith("eyJ") && candidate.split(".").length === 3) {
      return candidate;
    }
  }
  return null;
}

async function requireStaffAuth(
  req: express.Request,
  requireAdminOrMod: boolean = false
): Promise<ResolvedStaffContext> {
  const idToken = extractFirebaseTokenFromRequest(req);
  if (!idToken) {
    const err = new Error("Authentication required.") as Error & { statusCode: number };
    err.statusCode = 401;
    throw err;
  }
  const staff = await resolveServerStaffContext(idToken);
  if (!staff) {
    const err = new Error("Invalid or expired authentication session.") as Error & { statusCode: number };
    err.statusCode = 401;
    throw err;
  }
  const hasClearance = requireAdminOrMod
    ? staff.isSuperAdmin || staff.isAdmin || staff.isModerator
    : staff.isEditor;
  if (!hasClearance) {
    const err = new Error("Insufficient administrative permissions.") as Error & { statusCode: number };
    err.statusCode = 403;
    throw err;
  }
  return staff;
}

async function resolveAccessToken(req?: express.Request): Promise<string | null> {
  if (req) {
    const driveHeader = req.headers["x-drive-token"];
    if (typeof driveHeader === "string" && driveHeader.trim() && driveHeader !== "null") {
      return driveHeader.trim();
    }
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token && token !== "null" && token !== "undefined" && !(token.startsWith("eyJ") && token.split(".").length === 3)) {
        return token;
      }
    }
  }
  if (activeServerDriveToken && Date.now() < activeServerDriveTokenExpiry) {
    return activeServerDriveToken;
  }
  activeServerDriveToken = null;
  activeServerDriveTokenExpiry = 0;
  return await getServiceAccountAccessToken();
}

async function findOrCreateFolder(
  accessToken: string,
  folderName: string,
  parentId: string = "root"
): Promise<string> {
  const effectiveParentId = cleanFolderId(parentId);
  const cacheKey = `${effectiveParentId}:${folderName}`;
  if (folderCache.has(cacheKey)) {
    return folderCache.get(cacheKey)!;
  }

  const escapedName = folderName.replace(/'/g, "\\'");
  let q = `mimeType='application/vnd.google-apps.folder' and name='${escapedName}' and trashed=false`;
  if (effectiveParentId === "root") {
    q += ` and 'root' in parents`;
  } else {
    q += ` and '${effectiveParentId}' in parents`;
  }

  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    q
  )}&fields=files(id,name)&pageSize=5`;

  try {
    const searchRes = await fetch(searchUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (searchRes.status === 401) {
      throw createDriveAuthError("Folder lookup rejected (401)");
    }

    if (searchRes.ok) {
      const searchData = (await searchRes.json()) as { files?: { id: string; name: string }[] };
      if (searchData.files && searchData.files.length > 0) {
        const existingId = searchData.files[0].id;
        folderCache.set(cacheKey, existingId);
        return existingId;
      }
    } else if (effectiveParentId !== "root" && (searchRes.status === 400 || searchRes.status === 404)) {
      return await findOrCreateFolder(accessToken, folderName, "root");
    }
  } catch (lookupErr: any) {
    if (lookupErr?.statusCode === 401) {
      throw lookupErr;
    }
    console.warn(`[Drive Server] Lookup error for "${folderName}":`, lookupErr);
  }

  if (effectiveParentId === "root") {
    try {
      const broadQ = `mimeType='application/vnd.google-apps.folder' and name='${escapedName}' and trashed=false`;
      const broadSearchRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(broadQ)}&fields=files(id,name)&pageSize=1`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (broadSearchRes.status === 401) {
        throw createDriveAuthError("Global folder lookup rejected (401)");
      }
      if (broadSearchRes.ok) {
        const broadData = (await broadSearchRes.json()) as { files?: { id: string; name: string }[] };
        if (broadData.files && broadData.files.length > 0) {
          const foundId = broadData.files[0].id;
          folderCache.set(cacheKey, foundId);
          return foundId;
        }
      }
    } catch (e: any) {
      if (e?.statusCode === 401) throw e;
    }
  }

  const folderMetadata: Record<string, any> = {
    name: folderName,
    mimeType: "application/vnd.google-apps.folder",
  };
  if (effectiveParentId && effectiveParentId !== "root") {
    folderMetadata.parents = [effectiveParentId];
  }

  const createRes = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(folderMetadata),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    if (createRes.status === 401) {
      throw createDriveAuthError("Folder creation rejected (401)");
    }
    if (effectiveParentId !== "root" && (createRes.status === 400 || createRes.status === 404)) {
      return await findOrCreateFolder(accessToken, folderName, "root");
    }
    console.error(`[Drive Server] Folder creation failed (${createRes.status}):`, errText);
    throw new Error(`Google Drive folder creation failed (${createRes.status}): ${errText}`);
  }

  const createData = (await createRes.json()) as { id: string };
  console.log(`[Drive Server] Created folder "${folderName}" (id: ${createData.id}) under parent ${effectiveParentId}`);
  folderCache.set(cacheKey, createData.id);
  return createData.id;
}

async function ensureHierarchyPath(accessToken: string, segments: string[]): Promise<string> {
  let currentParentId = cleanFolderId(process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID);
  for (const segment of segments) {
    try {
      currentParentId = await findOrCreateFolder(accessToken, segment, currentParentId);
    } catch (err: any) {
      if (err?.statusCode === 401) {
        throw err;
      }
      console.warn(`[Drive Server] Error ensuring segment "${segment}" under ${currentParentId}, falling back to root:`, err?.message || err);
      currentParentId = await findOrCreateFolder(accessToken, segment, "root");
    }
  }
  return currentParentId;
}

async function uploadBufferToDrive(options: {
  accessToken: string;
  fileBuffer: Buffer;
  fileMimeType: string;
  filename: string;
  pathSegments: string[];
  makePublic: boolean;
  description?: string;
}): Promise<{
  id: string;
  name: string;
  mimeType: string;
  size: number;
  targetFolderId: string;
  webViewLink: string;
  webContentLink: string;
}> {
  const { accessToken, fileBuffer, fileMimeType, filename, pathSegments, makePublic, description } = options;
  const targetFolderId = await ensureHierarchyPath(accessToken, pathSegments);

  const boundary = "-------bncc_drive_upload_boundary_" + Date.now() + "_" + crypto.randomBytes(4).toString("hex");
  const metadata: Record<string, any> = {
    name: filename,
    description: description || `Uploaded via UGC BNCC Digital Platoon Management System (${pathSegments.join("/")})`,
  };
  if (targetFolderId && targetFolderId !== "root") {
    metadata.parents = [targetFolderId];
  }

  const metadataPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${fileMimeType}\r\n\r\n`;
  const closingPart = `\r\n--${boundary}--`;

  const multipartBody = Buffer.concat([
    Buffer.from(metadataPart, "utf-8"),
    fileBuffer,
    Buffer.from(closingPart, "utf-8"),
  ]);

  const uploadUrl =
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,webContentLink,thumbnailLink";

  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
      "Content-Length": String(multipartBody.length),
    },
    body: multipartBody,
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    if (uploadRes.status === 401) {
      throw createDriveAuthError("Multipart upload rejected (401)");
    }
    throw new Error(`Google Drive upload failed (${uploadRes.status}): ${errText}`);
  }

  const driveFile = (await uploadRes.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    webViewLink?: string;
    webContentLink?: string;
  };

  if (makePublic) {
    try {
      await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/permissions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          role: "reader",
          type: "anyone",
        }),
      });
    } catch (permErr) {
      console.warn("[Drive Server] Could not set public reader permission:", permErr);
    }
  }

  return {
    id: driveFile.id,
    name: driveFile.name,
    mimeType: driveFile.mimeType || fileMimeType,
    size: Number(driveFile.size || fileBuffer.length),
    targetFolderId,
    webViewLink: driveFile.webViewLink || `https://drive.google.com/file/d/${driveFile.id}/view`,
    webContentLink: driveFile.webContentLink || `https://drive.google.com/uc?export=download&id=${driveFile.id}`,
  };
}

async function revokePublicPermissions(accessToken: string, fileId: string): Promise<void> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?fields=permissions(id,type,role)`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return;
    const data = (await res.json()) as { permissions?: Array<{ id: string; type: string; role: string }> };
    for (const perm of data.permissions || []) {
      if (perm.type === "anyone") {
        await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(perm.id)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        ).catch(() => {});
      }
    }
  } catch (err) {
    console.warn("[Drive Server] Could not inspect/revoke public permissions:", err);
  }
}

async function moveDriveFileToFolder(
  accessToken: string,
  fileId: string,
  targetFolderId: string
): Promise<{ previousParents: string[] }> {
  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,parents,trashed`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (metaRes.status === 401) {
    throw createDriveAuthError("Move file lookup rejected (401)");
  }
  if (!metaRes.ok) {
    const errText = await metaRes.text();
    throw new Error(`Could not inspect Drive file (${metaRes.status}): ${errText}`);
  }

  const meta = (await metaRes.json()) as { id: string; parents?: string[]; trashed?: boolean };
  const previousParents = Array.isArray(meta.parents) ? meta.parents : [];
  const removeParents = previousParents.filter((p) => p !== targetFolderId).join(",");

  const params = new URLSearchParams({
    addParents: targetFolderId,
    fields: "id,parents",
  });
  if (removeParents) {
    params.set("removeParents", removeParents);
  }

  const patchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (patchRes.status === 401) {
    throw createDriveAuthError("Move file rejected (401)");
  }
  if (!patchRes.ok) {
    const errText = await patchRes.text();
    throw new Error(`Could not move Drive file (${patchRes.status}): ${errText}`);
  }

  return { previousParents };
}

async function verifyDriveFileBelongsToGalleryWorkflow(
  accessToken: string,
  fileId: string
): Promise<{ valid: boolean; mimeType?: string }> {
  if (!/^[a-zA-Z0-9_-]{15,80}$/.test(fileId)) {
    return { valid: false };
  }

  const [pendingFolderId, rejectedFolderId, galleryFolderId] = await Promise.all([
    ensureHierarchyPath(accessToken, getDriveHierarchyPath("community_pending").pathSegments).catch(() => null),
    ensureHierarchyPath(accessToken, getDriveHierarchyPath("community_rejected").pathSegments).catch(() => null),
    ensureHierarchyPath(accessToken, getDriveHierarchyPath("gallery").pathSegments).catch(() => null),
  ]);

  const allowedParents = new Set(
    [pendingFolderId, rejectedFolderId, galleryFolderId].filter(Boolean) as string[]
  );

  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,parents,mimeType,trashed`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (metaRes.status === 401) {
    throw createDriveAuthError("File ownership check rejected (401)");
  }
  if (!metaRes.ok) {
    return { valid: false };
  }
  const meta = (await metaRes.json()) as { id: string; parents?: string[]; mimeType?: string; trashed?: boolean };
  if (meta.trashed) return { valid: false };

  const parents = Array.isArray(meta.parents) ? meta.parents : [];
  const inWorkflowFolder = parents.some((p) => allowedParents.has(p));
  return { valid: inWorkflowFolder, mimeType: meta.mimeType };
}

export function createApiApp(): express.Express {
  const app = express();

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedCorsOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new Error("Origin not permitted by CORS policy."));
      },
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Firebase-Auth", "X-Drive-Token"],
      maxAge: 86400,
    })
  );

  const jsonParser = express.json({ limit: "30mb" });
  app.use((req, res, next) => {
    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;
    if (Buffer.isBuffer(rawBody) && req.is("application/json")) {
      if (req.body && typeof req.body === "object" && Object.keys(req.body).length > 0) {
        return next();
      }
      try {
        req.body = rawBody.length > 0 ? JSON.parse(rawBody.toString("utf-8")) : {};
        return next();
      } catch {
        return res.status(400).json({ error: "Invalid JSON payload." });
      }
    }
    return jsonParser(req, res, next);
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "ugc-bncc-api" });
  });

  // =========================================================================
  // PUBLIC GUEST PHOTO CONTRIBUTION & MODERATION ENDPOINTS
  // =========================================================================

  // 1. GET /api/gallery/captcha - Issue anti-spam challenge token
  app.get("/api/gallery/captcha", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const challenge = generateCaptchaChallenge();
    return res.json(challenge);
  });

  // 2. POST /api/gallery/guest-submit - Multi-photo anonymous submission to Drive Pending Review + Firestore
  app.post(
    "/api/gallery/guest-submit",
    (req, res, next) => {
      runMulterMiddleware(
        guestPhotoUpload.array("photos", MAX_GUEST_PHOTOS_PER_BATCH),
        req,
        res,
        (err: any) => {
          if (err) {
            if (err instanceof multer.MulterError) {
              if (err.code === "LIMIT_FILE_SIZE") {
                return res.status(400).json({ error: "Each photograph must be 15 MB or smaller." });
              }
              if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
                return res.status(400).json({
                  error: `You may upload up to ${MAX_GUEST_PHOTOS_PER_BATCH} photographs per submission.`,
                });
              }
              return res.status(400).json({ error: err.message });
            }
            return res.status(400).json({ error: err?.message || "Invalid file upload payload." });
          }
          next();
        }
      );
    },
    async (req, res) => {
      const uploadedDriveFileIds: string[] = [];
      let driveTokenForRollback: string | null = null;

      try {
        const honeypot = String(req.body?.website || req.body?.company || "").trim();
        if (honeypot.length > 0) {
          return res.status(400).json({ error: "Invalid form submission detected." });
        }

        const files = (req.files as Express.Multer.File[]) || [];
        const incomingCount = Math.max(1, files.length);
        const clientIp = getClientIp(req);
        const rateCheck = checkAndRecordGuestRateLimit(clientIp, incomingCount);
        if (!rateCheck.allowed) {
          if (rateCheck.retryAfterSeconds) {
            res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds));
          }
          return res.status(429).json({
            error: rateCheck.error || "Too many uploads. Please wait before submitting again.",
            retryAfterSeconds: rateCheck.retryAfterSeconds,
          });
        }

        const captchaToken = String(req.body?.captchaToken || "");
        const captchaAnswer = String(req.body?.captchaAnswer || "");
        const captchaCheck = verifyCaptchaChallenge(captchaToken, captchaAnswer);
        if (!captchaCheck.valid) {
          return res.status(400).json({ error: captchaCheck.error });
        }

        const contributorName = String(req.body?.contributorName || "").trim();
        const contributorEmail = String(req.body?.contributorEmail || "").trim();
        const title = String(req.body?.title || "").trim();
        const category = String(req.body?.category || "").trim();
        const description = String(req.body?.description || "").trim();
        const permissionConfirmed =
          req.body?.permissionConfirmed === true ||
          req.body?.permissionConfirmed === "true" ||
          req.body?.permissionConfirmed === "on";

        if (contributorName.length < 2 || contributorName.length > 120) {
          return res.status(400).json({
            error: "Please enter your contributor name (2 to 120 characters).",
          });
        }

        if (contributorEmail) {
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          if (contributorEmail.length > 256 || !emailRegex.test(contributorEmail)) {
            return res.status(400).json({
              error: "Please enter a valid email address or leave the email field blank.",
            });
          }
        }

        if (title.length < 2 || title.length > 200) {
          return res.status(400).json({
            error: "Please enter a concise photo title (2 to 200 characters).",
          });
        }

        if (!GALLERY_CATEGORIES.includes(category as any)) {
          return res.status(400).json({
            error: `Please select a valid gallery category (${GALLERY_CATEGORIES.join(", ")}).`,
          });
        }

        if (description.length > 2000) {
          return res.status(400).json({
            error: "Description must be 2000 characters or fewer.",
          });
        }

        if (!permissionConfirmed) {
          return res.status(400).json({
            error: "You must confirm that you have permission to share these photographs.",
          });
        }

        if (!files || files.length === 0) {
          return res.status(400).json({
            error: "Please select at least one photograph (JPG, PNG, or WEBP) to upload.",
          });
        }

        if (files.length > MAX_GUEST_PHOTOS_PER_BATCH) {
          return res.status(400).json({
            error: `Maximum ${MAX_GUEST_PHOTOS_PER_BATCH} photographs can be submitted in one batch.`,
          });
        }

        const validatedFiles: Array<{
          file: Express.Multer.File;
          detectedMime: "image/jpeg" | "image/png" | "image/webp";
          sanitizedFilename: string;
        }> = [];

        for (const file of files) {
          const validation = validateUploadedPhotoBuffer(file);
          if (!validation.valid || !validation.detectedMime || !validation.sanitizedFilename) {
            return res.status(400).json({
              error: validation.error || `File "${file.originalname}" failed security validation.`,
            });
          }
          validatedFiles.push({
            file,
            detectedMime: validation.detectedMime,
            sanitizedFilename: validation.sanitizedFilename,
          });
        }

        const driveToken = await resolveAccessToken();
        if (!driveToken) {
          return res.status(503).json({
            error:
              "Community archive storage is temporarily awaiting administrator Google Drive authorization. Please try again shortly.",
            code: "DRIVE_UNAVAILABLE",
          });
        }
        driveTokenForRollback = driveToken;

        const referenceNumber = generateSubmissionReferenceNumber();
        const batchId = `batch_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
        const nowIso = new Date().toISOString();
        const pendingHierarchy = getDriveHierarchyPath("community_pending");
        const folderDisplayPath = pendingHierarchy.pathSegments.join("/");

        for (let idx = 0; idx < validatedFiles.length; idx++) {
          const item = validatedFiles[idx];
          const photoTitle =
            validatedFiles.length > 1 ? `${title} (${idx + 1}/${validatedFiles.length})` : title;
          const driveFileName = `${referenceNumber}_${idx + 1}_${item.sanitizedFilename}`;

          const driveUpload = await uploadBufferToDrive({
            accessToken: driveToken,
            fileBuffer: item.file.buffer,
            fileMimeType: item.detectedMime,
            filename: driveFileName,
            pathSegments: pendingHierarchy.pathSegments,
            makePublic: false,
            description: `Guest Contribution ${referenceNumber} | Category: ${category} | Contributor: ${contributorName}`,
          });

          uploadedDriveFileIds.push(driveUpload.id);

          const submissionId = `sub_${Date.now()}_${idx + 1}_${crypto.randomBytes(4).toString("hex")}`;
          const submissionDoc: Record<string, any> = {
            id: submissionId,
            referenceNumber,
            batchId,
            title: photoTitle,
            category,
            contributorName,
            permissionConfirmed: true,
            permissionConfirmedAt: nowIso,
            status: "pending",
            submittedAt: nowIso,
            createdAt: nowIso,
            driveFileId: driveUpload.id,
            driveFolderPath: folderDisplayPath,
            fileName: driveUpload.name,
            originalFileName: item.sanitizedFilename,
            fileMimeType: item.detectedMime,
            fileSize: item.file.buffer.length,
          };
          if (description) submissionDoc.description = description;
          if (contributorEmail) submissionDoc.contributorEmail = contributorEmail;

          await firestoreCreateDoc("gallery_submissions", submissionId, submissionDoc);
        }

        return res.status(201).json({
          success: true,
          referenceNumber,
          batchId,
          submittedCount: validatedFiles.length,
          status: "pending",
          submittedAt: nowIso,
          title,
          category,
          contributorName,
        });
      } catch (err: any) {
        if (driveTokenForRollback && uploadedDriveFileIds.length > 0) {
          for (const orphanId of uploadedDriveFileIds) {
            await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(orphanId)}`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${driveTokenForRollback}` },
            }).catch(() => {});
          }
        }

        if (err?.statusCode === 401) {
          setServerDriveToken("", 0);
          return res.status(503).json({
            error:
              "Archive Drive authorization has expired and must be refreshed by the Platoon Administrator.",
            code: "DRIVE_TOKEN_EXPIRED",
          });
        }

        console.error("[Guest Gallery Submit] Error:", err);
        return res.status(500).json({
          error: err?.message || "Failed to process guest photo submission.",
        });
      }
    }
  );

  // 3. GET /api/gallery/submissions/:submissionId/preview - Admin/Moderator-only proxy for private Drive photos
  app.get("/api/gallery/submissions/:submissionId/preview", async (req, res) => {
    try {
      const staff = await requireStaffAuth(req, false);
      const { submissionId } = req.params;
      if (!submissionId || !/^[a-zA-Z0-9_-]{3,128}$/.test(submissionId)) {
        return res.status(400).json({ error: "Invalid submission ID." });
      }

      const submission = await firestoreGetDoc("gallery_submissions", submissionId, staff.user.rawToken);
      if (!submission) {
        return res.status(404).json({ error: "Submission record not found." });
      }

      const driveFileId = String(submission.driveFileId || "");
      if (!driveFileId) {
        return res.status(404).json({ error: "Submission media file ID not found." });
      }

      const driveToken = await resolveAccessToken(req);
      if (!driveToken) {
        return res.status(503).json({
          error: "Google Drive is not connected on the server. Super Admin must connect Drive to preview private submissions.",
          code: "DRIVE_UNAVAILABLE",
        });
      }

      const ownership = await verifyDriveFileBelongsToGalleryWorkflow(driveToken, driveFileId);
      if (!ownership.valid) {
        return res.status(403).json({ error: "Drive asset is outside the gallery submission folder." });
      }

      const mediaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`,
        { headers: { Authorization: `Bearer ${driveToken}` } }
      );
      if (mediaRes.status === 401) {
        throw createDriveAuthError("Private media fetch rejected (401)");
      }
      if (!mediaRes.ok) {
        return res.status(mediaRes.status).json({ error: "Could not load submission media from Drive." });
      }

      const arrayBuffer = await mediaRes.arrayBuffer();
      const contentType =
        submission.fileMimeType || ownership.mimeType || mediaRes.headers.get("content-type") || "image/jpeg";

      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "private, no-store, max-age=0");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.send(Buffer.from(arrayBuffer));
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({ error: err?.message || "Failed to stream submission preview." });
    }
  });

  // 4. POST /api/gallery/submissions/:submissionId/moderate - Approve, Reject, or Delete guest submission
  app.post("/api/gallery/submissions/:submissionId/moderate", async (req, res) => {
    try {
      const staff = await requireStaffAuth(req, true);
      const action = String(req.body?.action || "").toLowerCase().trim();
      if (!["approve", "reject", "delete"].includes(action)) {
        return res.status(400).json({ error: "Invalid moderation action. Expected 'approve', 'reject', or 'delete'." });
      }

      const { submissionId } = req.params;
      if (!submissionId || !/^[a-zA-Z0-9_-]{3,128}$/.test(submissionId)) {
        return res.status(400).json({ error: "Invalid submission ID." });
      }

      const submission = await firestoreGetDoc("gallery_submissions", submissionId, staff.user.rawToken);
      if (!submission) {
        return res.status(404).json({ error: "Submission record not found." });
      }

      const driveToken = await resolveAccessToken(req);
      const driveFileId = String(submission.driveFileId || "").trim();
      const publishedIdCandidate =
        String(submission.publishedGalleryId || "").trim() ||
        `gal_${submissionId.replace(/^sub_/, "")}`;

      const nowIso = new Date().toISOString();
      const reviewerEmail = staff.user.email || staff.user.uid;
      const logId = `log_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

      if (action === "approve") {
        if (!driveToken) {
          return res.status(503).json({
            error:
              "Google Drive is not connected on the server. Super Admin must authorize Google Drive in the dashboard before approving Drive assets.",
            code: "DRIVE_NOT_CONNECTED",
          });
        }
        if (!driveFileId) {
          return res.status(400).json({ error: "Submission is missing a Drive file reference." });
        }
        const ownership = await verifyDriveFileBelongsToGalleryWorkflow(driveToken, driveFileId);
        if (!ownership.valid) {
          return res.status(403).json({ error: "Drive file is not inside a managed gallery submission folder." });
        }

        const publicHierarchy = getDriveHierarchyPath("gallery");
        const galleryFolderId = await ensureHierarchyPath(driveToken, publicHierarchy.pathSegments);
        await moveDriveFileToFolder(driveToken, driveFileId, galleryFolderId);

        const permRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}/permissions`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${driveToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ role: "reader", type: "anyone" }),
          }
        );
        if (!permRes.ok) {
          const permErr = await permRes.text();
          console.warn("[Moderate Approve] Public permission warning:", permErr);
        }

        const publicImageUrl = `https://lh3.googleusercontent.com/d/${driveFileId}`;
        const publishedGalleryId = publishedIdCandidate;

        const publicGalleryDoc: Record<string, any> = {
          id: publishedGalleryId,
          title: String(submission.title || "Community Photograph"),
          category: String(submission.category || "Parade"),
          imageUrl: publicImageUrl,
          description: String(
            submission.description ||
              "Community-contributed photograph reviewed and approved for the UGC BNCC archive."
          ),
          uploaderName: String(submission.contributorName || "Community Contributor"),
          status: "Approved",
          submissionId,
          referenceNumber: String(submission.referenceNumber || ""),
          reviewedBy: reviewerEmail,
          reviewedAt: nowIso,
          date: String(submission.submittedAt || nowIso).split("T")[0],
          createdAt: String(submission.submittedAt || nowIso),
        };

        const existingPublished = await firestoreGetDoc("gallery", publishedGalleryId, staff.user.rawToken);
        if (existingPublished) {
          await firestorePatchDoc(
            "gallery",
            publishedGalleryId,
            publicGalleryDoc,
            Object.keys(publicGalleryDoc),
            staff.user.rawToken
          );
        } else {
          await firestoreCreateDoc("gallery", publishedGalleryId, publicGalleryDoc, staff.user.rawToken);
        }

        const subPatch = {
          status: "approved",
          reviewedBy: reviewerEmail,
          reviewedAt: nowIso,
          publishedGalleryId,
          publicImageUrl,
          driveFolderPath: publicHierarchy.pathSegments.join("/"),
        };
        await firestorePatchDoc(
          "gallery_submissions",
          submissionId,
          subPatch,
          Object.keys(subPatch),
          staff.user.rawToken
        );

        await firestoreCreateDoc(
          "activityLogs",
          logId,
          {
            id: logId,
            userId: staff.user.uid,
            userEmail: reviewerEmail,
            action: "APPROVE_GUEST_GALLERY_SUBMISSION",
            targetType: "gallery_submissions",
            targetId: submissionId,
            timestamp: nowIso,
            details: `Approved guest submission ${submission.referenceNumber || submissionId} ("${submission.title}") by ${submission.contributorName}`,
          },
          staff.user.rawToken
        ).catch(() => {});

        return res.json({
          success: true,
          action: "approve",
          submissionId,
          publishedGalleryId,
          publicImageUrl,
          status: "approved",
          reviewedBy: reviewerEmail,
          reviewedAt: nowIso,
        });
      }

      if (action === "reject") {
        const rejectionReason = String(req.body?.reason || "").trim().slice(0, 500);
        const rejectedHierarchy = getDriveHierarchyPath("community_rejected");
        let driveSynced = false;
        let driveFolderPath = String(submission.driveFolderPath || "");

        if (driveToken && driveFileId) {
          try {
            const ownership = await verifyDriveFileBelongsToGalleryWorkflow(driveToken, driveFileId);
            if (ownership.valid) {
              const rejectedFolderId = await ensureHierarchyPath(driveToken, rejectedHierarchy.pathSegments);
              await revokePublicPermissions(driveToken, driveFileId);
              await moveDriveFileToFolder(driveToken, driveFileId, rejectedFolderId);
              driveSynced = true;
              driveFolderPath = rejectedHierarchy.pathSegments.join("/");
            }
          } catch (driveErr) {
            console.warn("[Moderate Reject] Best-effort Drive cleanup skipped:", driveErr);
          }
        }

        await firestoreDeleteDoc("gallery", publishedIdCandidate, staff.user.rawToken).catch(() => {});

        const subPatch: Record<string, any> = {
          status: "rejected",
          reviewedBy: reviewerEmail,
          reviewedAt: nowIso,
          publishedGalleryId: "",
          publicImageUrl: "",
        };
        if (driveFolderPath) {
          subPatch.driveFolderPath = driveFolderPath;
        }
        if (rejectionReason) {
          subPatch.rejectionReason = rejectionReason;
        }

        await firestorePatchDoc(
          "gallery_submissions",
          submissionId,
          subPatch,
          Object.keys(subPatch),
          staff.user.rawToken
        );

        await firestoreCreateDoc(
          "activityLogs",
          logId,
          {
            id: logId,
            userId: staff.user.uid,
            userEmail: reviewerEmail,
            action: "REJECT_GUEST_GALLERY_SUBMISSION",
            targetType: "gallery_submissions",
            targetId: submissionId,
            timestamp: nowIso,
            details: `Rejected guest submission ${submission.referenceNumber || submissionId} ("${submission.title}") by ${submission.contributorName}`,
          },
          staff.user.rawToken
        ).catch(() => {});

        return res.json({
          success: true,
          action: "reject",
          submissionId,
          status: "rejected",
          reviewedBy: reviewerEmail,
          reviewedAt: nowIso,
          driveSynced,
        });
      }

      let driveDeleted = false;
      if (driveToken && driveFileId) {
        try {
          const ownership = await verifyDriveFileBelongsToGalleryWorkflow(driveToken, driveFileId);
          if (ownership.valid) {
            const delRes = await fetch(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}`,
              {
                method: "DELETE",
                headers: { Authorization: `Bearer ${driveToken}` },
              }
            );
            driveDeleted = delRes.ok || delRes.status === 404;
          }
        } catch (driveErr) {
          console.warn("[Moderate Delete] Best-effort Drive deletion skipped:", driveErr);
        }
      }

      await firestoreDeleteDoc("gallery", publishedIdCandidate, staff.user.rawToken).catch(() => {});
      await firestoreDeleteDoc("gallery_submissions", submissionId, staff.user.rawToken);

      await firestoreCreateDoc(
        "activityLogs",
        logId,
        {
          id: logId,
          userId: staff.user.uid,
          userEmail: reviewerEmail,
          action: "DELETE_GUEST_GALLERY_SUBMISSION",
          targetType: "gallery_submissions",
          targetId: submissionId,
          timestamp: nowIso,
          details: `Deleted guest submission ${submission.referenceNumber || submissionId} ("${submission.title}")`,
        },
        staff.user.rawToken
      ).catch(() => {});

      return res.json({
        success: true,
        action: "delete",
        submissionId,
        driveDeleted,
      });
    } catch (err: any) {
      if (err?.statusCode === 401 && String(err?.message || "").includes("Drive")) {
        setServerDriveToken("", 0);
      }
      const status = err?.statusCode || 500;
      return res.status(status).json({ error: err?.message || "Failed to moderate submission." });
    }
  });

  // =========================================================================
  // EXISTING GOOGLE DRIVE ROUTES (HARDENED WITH ROLE-BASED ACCESS CONTROL)
  // =========================================================================

  // 1. POST /api/drive/upload - Upload a file to structured Google Drive folder
  app.post(
    "/api/drive/upload",
    (req, res, next) => {
      if (req.is("multipart/form-data")) {
        return runMulterMiddleware(upload.single("file"), req, res, (err: any) => {
          if (err) {
            return res.status(400).json({ error: err?.message || "Invalid file upload payload." });
          }
          next();
        });
      }
      next();
    },
    async (req, res) => {
      try {
        const folderCategory = String((req.body.folder as string) || "uploads").toLowerCase().trim();
        const publicVisitorAllowedFolders = ["applications", "attachments", "contact-attachments"];

        if (!publicVisitorAllowedFolders.includes(folderCategory)) {
          await requireStaffAuth(req, false);
        }

        const accessToken = await resolveAccessToken(req);
        if (!accessToken) {
          return res.status(401).json({
            error: "Google Drive access token is missing or expired. Please authorize Google Drive in the dashboard.",
            code: "UNAUTHORIZED",
          });
        }

        let fileBuffer: Buffer | null = null;
        let fileMimeType = "image/jpeg";
        let originalName = `photo_${Date.now()}.jpg`;

        if (req.file) {
          fileBuffer = req.file.buffer;
          fileMimeType = req.file.mimetype || "image/jpeg";
          originalName = req.file.originalname || originalName;
        } else if (req.body?.dataUrl && typeof req.body.dataUrl === "string") {
          const dataUrl = req.body.dataUrl;
          const parts = dataUrl.split(",");
          if (parts.length === 2) {
            fileMimeType = parts[0].match(/:(.*?);/)?.[1] || "image/jpeg";
            fileBuffer = Buffer.from(parts[1], "base64");
          }
        } else if (req.body?.imageUrl && typeof req.body.imageUrl === "string") {
          let targetUrl = req.body.imageUrl;
          if (targetUrl.startsWith("/")) {
            const proto =
              (req.headers["x-forwarded-proto"] as string)?.split(",")[0]?.trim() || req.protocol || "http";
            const host =
              req.get("x-forwarded-host") || req.get("host") || `localhost:${process.env.PORT || 3000}`;
            targetUrl = `${proto}://${host}${targetUrl}`;
          }
          try {
            const remoteRes = await fetch(targetUrl);
            if (remoteRes.ok) {
              const arrBuf = await remoteRes.arrayBuffer();
              fileBuffer = Buffer.from(arrBuf);
              fileMimeType = remoteRes.headers.get("content-type") || "image/jpeg";
            }
          } catch (fetchErr) {
            console.warn("[Drive Server] Failed fetching remote image URL:", fetchErr);
          }
        }

        if (!fileBuffer) {
          return res.status(400).json({ error: "No file, dataUrl, or imageUrl provided in upload request." });
        }

        const customFilename = (req.body.filename as string) || originalName || `file_${Date.now()}`;
        const { pathSegments, isPublic } = getDriveHierarchyPath(folderCategory);
        const makePublic = isPublic === true;

        const uploaded = await uploadBufferToDrive({
          accessToken,
          fileBuffer,
          fileMimeType,
          filename: customFilename,
          pathSegments,
          makePublic,
        });

        const isImage = fileMimeType.startsWith("image/");
        const directUrl = isImage
          ? `https://lh3.googleusercontent.com/d/${uploaded.id}`
          : uploaded.webViewLink;

        return res.json({
          fileId: uploaded.id,
          driveFileId: uploaded.id,
          driveFolderId: uploaded.targetFolderId,
          fileName: uploaded.name,
          originalName,
          mimeType: uploaded.mimeType,
          size: uploaded.size,
          category: folderCategory,
          visibility: makePublic ? "public" : "private",
          url: directUrl,
          webViewLink: uploaded.webViewLink,
          webContentLink: uploaded.webContentLink,
          hierarchyPath: pathSegments.join("/"),
        });
      } catch (err: any) {
        if (err?.statusCode === 401) {
          if (String(err?.message || "").includes("Drive")) {
            setServerDriveToken("", 0);
          }
          return res.status(401).json({
            error: err?.message || "Authentication or Google Drive authorization failed.",
            code: "TOKEN_EXPIRED",
          });
        }
        if (err?.statusCode === 403) {
          return res.status(403).json({ error: err.message });
        }
        console.error("[Drive Server] Upload exception:", err);
        return res.status(500).json({ error: err?.message || "Internal server error during Google Drive upload." });
      }
    }
  );

  // Endpoint for Super Admin to register active Google Drive OAuth token on the server
  app.post("/api/drive/session-token", async (req, res) => {
    try {
      const staff = await requireStaffAuth(req, true);
      if (!staff.isSuperAdmin) {
        return res.status(403).json({ error: "Only the Super Administrator may register Google Drive tokens." });
      }
      const token = req.body?.token;
      if (token && typeof token === "string") {
        setServerDriveToken(token, 3300);
        return res.json({ success: true, message: "Drive token cached on server." });
      }
      return res.status(400).json({ error: "Missing token in request body." });
    } catch (e: any) {
      const status = e?.statusCode || 500;
      return res.status(status).json({ error: e?.message || "Failed to cache token." });
    }
  });

  // Endpoint to inspect Google Drive connection status
  app.get("/api/drive/status", async (req, res) => {
    const token = await resolveAccessToken(req);
    let verified = false;

    if (token && req.query.verify === "1") {
      try {
        const aboutRes = await fetch("https://www.googleapis.com/drive/v3/about?fields=user", {
          headers: { Authorization: `Bearer ${token}` },
        });
        verified = aboutRes.ok;
        if (aboutRes.status === 401) {
          setServerDriveToken("", 0);
        }
      } catch {
        verified = false;
      }
    } else {
      verified = Boolean(token);
    }

    return res.json({
      connected: Boolean(token) && verified,
      hasToken: Boolean(token) && verified,
      hasServerToken: Boolean(activeServerDriveToken && Date.now() < activeServerDriveTokenExpiry && verified),
      rootFolderId: cleanFolderId(process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID),
    });
  });

  // 2. DELETE /api/drive/files/:fileId - Delete a file from Google Drive (Admin/Editor only)
  app.delete("/api/drive/files/:fileId", async (req, res) => {
    try {
      await requireStaffAuth(req, false);
      const accessToken = await resolveAccessToken(req);
      if (!accessToken) {
        return res.status(401).json({ error: "Unauthorized: Missing Google Drive access token." });
      }

      const { fileId } = req.params;
      if (!fileId) {
        return res.status(400).json({ error: "Missing fileId parameter." });
      }

      const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!delRes.ok && delRes.status !== 404) {
        const errText = await delRes.text();
        return res.status(delRes.status).json({ error: `Failed to delete Drive file: ${errText}` });
      }

      return res.json({ success: true, fileId });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      console.error("[Drive Server] Delete exception:", err);
      return res.status(status).json({ error: err?.message || "Internal server error during Google Drive file deletion." });
    }
  });

  // 3. GET /api/drive/files/:fileId/metadata - Fetch file metadata from Google Drive (Admin/Editor only)
  app.get("/api/drive/files/:fileId/metadata", async (req, res) => {
    try {
      await requireStaffAuth(req, false);
      const accessToken = await resolveAccessToken(req);
      if (!accessToken) {
        return res.status(401).json({ error: "Unauthorized: Missing Google Drive access token." });
      }

      const { fileId } = req.params;
      const metaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        fileId
      )}?fields=id,name,mimeType,size,createdTime,modifiedTime,webViewLink,webContentLink,thumbnailLink,parents`;

      const metaRes = await fetch(metaUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!metaRes.ok) {
        const errText = await metaRes.text();
        return res.status(metaRes.status).json({ error: `Failed to fetch metadata: ${errText}` });
      }

      const data = await metaRes.json();
      return res.json(data);
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({ error: err?.message || "Failed to get file metadata." });
    }
  });

  // 4. GET /api/drive/list - List files in a specific category folder (Super Admin only)
  app.get("/api/drive/list", async (req, res) => {
    try {
      const staff = await requireStaffAuth(req, true);
      if (!staff.isSuperAdmin) {
        return res.status(403).json({ error: "Only Super Administrator may list Drive directories." });
      }

      const accessToken = await resolveAccessToken(req);
      if (!accessToken) {
        return res.status(401).json({ error: "Unauthorized: Missing Google Drive access token." });
      }

      const category = (req.query.category as string) || "gallery";
      const { pathSegments } = getDriveHierarchyPath(category);
      const folderId = await ensureHierarchyPath(accessToken, pathSegments);

      const q = `'${folderId}' in parents and trashed=false`;
      const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        q
      )}&fields=files(id,name,mimeType,size,createdTime,webViewLink,webContentLink,thumbnailLink)&orderBy=createdTime desc&pageSize=100`;

      const listRes = await fetch(listUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!listRes.ok) {
        const errText = await listRes.text();
        return res.status(listRes.status).json({ error: `Failed to list files: ${errText}` });
      }

      const data = await listRes.json();
      return res.json(data);
    } catch (err: any) {
      const status = err?.statusCode || 500;
      return res.status(status).json({ error: err?.message || "Failed to list Google Drive files." });
    }
  });

  return app;
}
