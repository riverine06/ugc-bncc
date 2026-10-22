/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from "express";
import cors from "cors";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: "30mb" }));

// Configure multer in-memory storage for up to 25MB uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

// Cache folder IDs in memory to avoid creating duplicate folders on Google Drive
const folderCache = new Map<string, string>();

// Maps application categories/folders to the structured Google Drive hierarchy:
// UGC BNCC/
// ├── Public/
// │   ├── Profiles/
// │   │   ├── Active Cadets/
// │   │   ├── Alumni/
// │   │   └── PUO/
// │   ├── Camps/
// │   ├── Events/
// │   ├── Gallery/
// │   └── Achievements/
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
  // Optional server-side Google Drive credentials fallback if configured in environment secrets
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

export function setServerDriveToken(token: string, expiresInSec: number = 3600) {
  activeServerDriveToken = token;
  activeServerDriveTokenExpiry = Date.now() + (expiresInSec * 1000);
}

function cleanFolderId(raw?: string): string {
  if (!raw) return "root";
  const trimmed = raw.trim();
  // Extract folder ID from Google Drive URL if present
  const urlMatch = trimmed.match(/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (queryMatch?.[1]) return queryMatch[1];
  if (/^[a-zA-Z0-9_-]{15,60}$/.test(trimmed)) return trimmed;
  return "root";
}

async function resolveAccessToken(req: express.Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && token !== "null" && token !== "undefined") {
      setServerDriveToken(token, 3600);
      return token;
    }
  }
  if (activeServerDriveToken && Date.now() < activeServerDriveTokenExpiry) {
    return activeServerDriveToken;
  }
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
  // First search specifically within parent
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

    if (searchRes.ok) {
      const searchData = (await searchRes.json()) as { files?: { id: string; name: string }[] };
      if (searchData.files && searchData.files.length > 0) {
        const existingId = searchData.files[0].id;
        console.log(`[Drive Server] Found folder "${folderName}" (id: ${existingId}) under ${effectiveParentId}`);
        folderCache.set(cacheKey, existingId);
        return existingId;
      }
    } else if (effectiveParentId !== "root" && (searchRes.status === 400 || searchRes.status === 404)) {
      console.warn(`[Drive Server] Folder search failed with status ${searchRes.status} under ${effectiveParentId}, retrying with root`);
      return await findOrCreateFolder(accessToken, folderName, "root");
    }
  } catch (lookupErr) {
    console.warn(`[Drive Server] Lookup error for "${folderName}":`, lookupErr);
  }

  // If searching root and not found with 'root' in parents, search globally by name
  if (effectiveParentId === "root") {
    try {
      const broadQ = `mimeType='application/vnd.google-apps.folder' and name='${escapedName}' and trashed=false`;
      const broadSearchRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(broadQ)}&fields=files(id,name)&pageSize=1`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (broadSearchRes.ok) {
        const broadData = (await broadSearchRes.json()) as { files?: { id: string; name: string }[] };
        if (broadData.files && broadData.files.length > 0) {
          const foundId = broadData.files[0].id;
          console.log(`[Drive Server] Found folder "${folderName}" globally (id: ${foundId})`);
          folderCache.set(cacheKey, foundId);
          return foundId;
        }
      }
    } catch (e) {
      // continue to create
    }
  }

  // Create the folder if it doesn't exist yet
  // CRITICAL: Google Drive API v3 fails with 404/400 if parents is ['root'].
  // When creating in root, omit parents completely.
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
    if (effectiveParentId !== "root" && (createRes.status === 400 || createRes.status === 404)) {
      console.warn(`[Drive Server] Folder creation failed under ${effectiveParentId}, creating under root instead...`);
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
      console.warn(`[Drive Server] Error ensuring segment "${segment}" under ${currentParentId}, falling back to root:`, err?.message || err);
      currentParentId = await findOrCreateFolder(accessToken, segment, "root");
    }
  }
  return currentParentId;
}

// 1. POST /api/drive/upload - Upload a file to structured Google Drive folder
app.post("/api/drive/upload", (req, res, next) => {
  if (req.is("multipart/form-data")) {
    return upload.single("file")(req, res, next);
  }
  next();
}, async (req, res) => {
  try {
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
        targetUrl = `http://localhost:${PORT}${targetUrl}`;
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

    const folderCategory = (req.body.folder as string) || "uploads";
    const customFilename = (req.body.filename as string) || originalName || `file_${Date.now()}`;
    const { pathSegments, isPublic } = getDriveHierarchyPath(folderCategory);

    // Ensure the target folder hierarchy exists in Google Drive without duplicates
    const targetFolderId = await ensureHierarchyPath(accessToken, pathSegments);

    // Construct multipart/related body for Google Drive API v3 upload
    const boundary = "-------bncc_drive_upload_boundary_" + Date.now();
    const metadata: Record<string, any> = {
      name: customFilename,
      description: `Uploaded via UGC BNCC Digital Platoon Management System (${pathSegments.join("/")})`,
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
      console.error(`[Drive Server] Upload failed (${uploadRes.status}):`, errText);
      if (uploadRes.status === 401) {
        setServerDriveToken("", 0);
        return res.status(401).json({
          error: "Google Drive OAuth token has expired or is invalid. Please click RE-AUTHORIZE.",
          code: "TOKEN_EXPIRED",
        });
      }
      return res.status(uploadRes.status).json({
        error: `Google Drive upload failed (${uploadRes.status}): ${errText}`,
      });
    }

    const driveFile = (await uploadRes.json()) as {
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      webViewLink?: string;
      webContentLink?: string;
      thumbnailLink?: string;
    };

    // If public asset (or if photo/image where public reading is needed for display across website)
    if (isPublic || folderCategory === "applications" || folderCategory === "profiles" || folderCategory === "cadets" || fileMimeType.startsWith("image/")) {
      try {
        await fetch(`https://www.googleapis.com/drive/v3/files/${driveFile.id}/permissions`, {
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

    const isImage = fileMimeType.startsWith("image/");
    const directUrl = isImage
      ? `https://lh3.googleusercontent.com/d/${driveFile.id}`
      : driveFile.webViewLink || `https://drive.google.com/file/d/${driveFile.id}/view`;

    return res.json({
      fileId: driveFile.id,
      driveFileId: driveFile.id,
      driveFolderId: targetFolderId,
      fileName: driveFile.name,
      originalName: originalName,
      mimeType: driveFile.mimeType || fileMimeType,
      size: Number(driveFile.size || fileBuffer.length),
      category: folderCategory,
      visibility: isPublic ? "public" : "private",
      url: directUrl,
      webViewLink: driveFile.webViewLink || `https://drive.google.com/file/d/${driveFile.id}/view`,
      webContentLink: driveFile.webContentLink || `https://drive.google.com/uc?export=download&id=${driveFile.id}`,
      hierarchyPath: pathSegments.join("/"),
    });
  } catch (err: any) {
    console.error("[Drive Server] Upload exception:", err);
    return res.status(500).json({ error: err?.message || "Internal server error during Google Drive upload." });
  }
});

// Endpoint to register/cache active Google Drive OAuth token on the server
app.post("/api/drive/session-token", express.json(), (req, res) => {
  try {
    const token = req.body?.token;
    if (token && typeof token === "string") {
      setServerDriveToken(token, 3600);
      return res.json({ success: true, message: "Drive token cached on server." });
    }
    return res.status(400).json({ error: "Missing token in request body." });
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || "Failed to cache token." });
  }
});

// Endpoint to inspect Google Drive connection status
app.get("/api/drive/status", async (req, res) => {
  const token = await resolveAccessToken(req);
  return res.json({
    connected: Boolean(token),
    hasToken: Boolean(token),
    hasServerToken: Boolean(activeServerDriveToken && Date.now() < activeServerDriveTokenExpiry),
    rootFolderId: cleanFolderId(process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID),
  });
});

// 2. DELETE /api/drive/files/:fileId - Delete a file from Google Drive
app.delete("/api/drive/files/:fileId", async (req, res) => {
  try {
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
    console.error("[Drive Server] Delete exception:", err);
    return res.status(500).json({ error: err?.message || "Internal server error during Google Drive file deletion." });
  }
});

// 3. GET /api/drive/files/:fileId/metadata - Fetch file metadata from Google Drive
app.get("/api/drive/files/:fileId/metadata", async (req, res) => {
  try {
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
    return res.status(500).json({ error: err?.message || "Failed to get file metadata." });
  }
});

// 4. GET /api/drive/list - List files in a specific category folder
app.get("/api/drive/list", async (req, res) => {
  try {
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
    return res.status(500).json({ error: err?.message || "Failed to list Google Drive files." });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*all", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[UGC BNCC Server] Running on http://localhost:${PORT}`);
  });
}

startServer();
