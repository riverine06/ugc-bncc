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
// │   ├── Camps/
// │   ├── Events/
// │   ├── Gallery/
// │   └── Achievements/
// ├── Documents/
// └── Private/
//     ├── Cadet Records/
//     ├── Applications/
//     ├── Attachments/
//     └── Internal Documents/
function getDriveHierarchyPath(folderCategory: string): { pathSegments: string[]; isPublic: boolean } {
  const clean = (folderCategory || "uploads").toLowerCase().trim();
  switch (clean) {
    case "cadets":
    case "avatars":
    case "profiles":
      return { pathSegments: ["UGC BNCC", "Public", "Profiles"], isPublic: true };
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
    case "applications":
      return { pathSegments: ["UGC BNCC", "Private", "Applications"], isPublic: false };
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

async function resolveAccessToken(req: express.Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && token !== "null" && token !== "undefined") {
      return token;
    }
  }
  return await getServiceAccountAccessToken();
}

async function findOrCreateFolder(
  accessToken: string,
  folderName: string,
  parentId: string = "root"
): Promise<string> {
  const cacheKey = `${parentId}:${folderName}`;
  if (folderCache.has(cacheKey)) {
    return folderCache.get(cacheKey)!;
  }

  const escapedName = folderName.replace(/'/g, "\\'");
  const q = `mimeType='application/vnd.google-apps.folder' and name='${escapedName}' and '${parentId}' in parents and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    q
  )}&fields=files(id,name)&pageSize=1`;

  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!searchRes.ok) {
    const errText = await searchRes.text();
    throw new Error(`Google Drive folder lookup failed (${searchRes.status}): ${errText}`);
  }

  const searchData = (await searchRes.json()) as { files?: { id: string; name: string }[] };
  if (searchData.files && searchData.files.length > 0) {
    const existingId = searchData.files[0].id;
    folderCache.set(cacheKey, existingId);
    return existingId;
  }

  // Create the folder if it doesn't exist yet
  const createRes = await fetch("https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: "application/vnd.google-apps.folder",
      parents: [parentId],
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Google Drive folder creation failed (${createRes.status}): ${errText}`);
  }

  const createData = (await createRes.json()) as { id: string };
  folderCache.set(cacheKey, createData.id);
  return createData.id;
}

async function ensureHierarchyPath(accessToken: string, segments: string[]): Promise<string> {
  let currentParentId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || "root";
  for (const segment of segments) {
    currentParentId = await findOrCreateFolder(accessToken, segment, currentParentId);
  }
  return currentParentId;
}

// 1. POST /api/drive/upload - Upload a file to structured Google Drive folder
app.post("/api/drive/upload", upload.single("file"), async (req, res) => {
  try {
    const accessToken = await resolveAccessToken(req);
    if (!accessToken) {
      return res.status(401).json({
        error: "Google Drive access token is missing. Please sign in with Google to authorize Google Drive storage.",
      });
    }

    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: "No file provided in upload request." });
    }

    const folderCategory = (req.body.folder as string) || "uploads";
    const customFilename = (req.body.filename as string) || file.originalname || `file_${Date.now()}`;
    const { pathSegments, isPublic } = getDriveHierarchyPath(folderCategory);

    // Ensure the target folder hierarchy exists in Google Drive without duplicates
    const targetFolderId = await ensureHierarchyPath(accessToken, pathSegments);

    // Construct multipart/related body for Google Drive API v3 upload
    const boundary = "-------bncc_drive_upload_boundary_" + Date.now();
    const metadata = {
      name: customFilename,
      parents: [targetFolderId],
      description: `Uploaded via UGC BNCC Digital Platoon Management System (${pathSegments.join("/")})`,
    };

    const metadataPart =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${file.mimetype || "application/octet-stream"}\r\n\r\n`;
    const closingPart = `\r\n--${boundary}--`;

    const multipartBody = Buffer.concat([
      Buffer.from(metadataPart, "utf-8"),
      file.buffer,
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

    // If public asset (or if public reading is required so the website visitors can view images/documents)
    if (isPublic || folderCategory === "applications") {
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

    const isImage = (file.mimetype || "").startsWith("image/");
    const directUrl = isImage
      ? `https://lh3.googleusercontent.com/d/${driveFile.id}`
      : driveFile.webViewLink || `https://drive.google.com/file/d/${driveFile.id}/view`;

    return res.json({
      fileId: driveFile.id,
      driveFileId: driveFile.id,
      driveFolderId: targetFolderId,
      fileName: driveFile.name,
      originalName: file.originalname,
      mimeType: driveFile.mimeType || file.mimetype,
      size: Number(driveFile.size || file.size),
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
