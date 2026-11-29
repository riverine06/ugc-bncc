import { auth } from "../firebase";
import { getGoogleAccessToken, authService, AUTHORIZED_ADMIN_EMAILS, setGoogleAccessToken } from "./auth";
import { sanitizeFilename, sanitizeStorageFolder } from "../utils/fileValidation";

export interface DriveFileMetadata {
  id?: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  size: number;
  driveFileId: string;
  driveFolderId: string;
  category: string;
  visibility: "public" | "private";
  url: string;
  webViewLink: string;
  webContentLink: string;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

async function buildDriveRequestHeaders(
  driveToken: string | null,
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (driveToken) {
    headers["Authorization"] = `Bearer ${driveToken}`;
  }
  try {
    if (auth.currentUser) {
      headers["X-Firebase-Auth"] = await auth.currentUser.getIdToken();
    }
  } catch {
    // ignore if unauthenticated visitor
  }
  return headers;
}

/**
 * Extracts a Google Drive fileId from a Google Drive URL, Google UserContent URL, or raw ID.
 */
export function extractDriveFileId(urlOrId: string): string | null {
  if (!urlOrId || typeof urlOrId !== "string") return null;
  const trimmed = urlOrId.trim();

  // Ignore inline base64 data URLs or Firebase Storage URLs
  if (trimmed.startsWith("data:") || trimmed.includes("firebasestorage.googleapis.com")) {
    return null;
  }

  // Match https://lh3.googleusercontent.com/d/<FILE_ID>
  const lh3Match = trimmed.match(/googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/);
  if (lh3Match?.[1]) return lh3Match[1];

  // Match https://drive.google.com/file/d/<FILE_ID>/...
  const fileDMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileDMatch?.[1]) return fileDMatch[1];

  // Match ?id=<FILE_ID> or &id=<FILE_ID>
  const queryIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (queryIdMatch?.[1]) return queryIdMatch[1];

  // If it's already a raw Drive file ID (alphanumeric/dash/underscore, typical length 20-50)
  if (/^[a-zA-Z0-9_-]{15,60}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Resolves a displayable or downloadable URL from a Drive file ID or existing URL.
 */
export function getFileUrl(fileIdOrUrl: string, asImage: boolean = false): string {
  if (!fileIdOrUrl) return "";
  if (fileIdOrUrl.startsWith("http://") || fileIdOrUrl.startsWith("https://") || fileIdOrUrl.startsWith("data:")) {
    return fileIdOrUrl;
  }
  return asImage
    ? `https://lh3.googleusercontent.com/d/${fileIdOrUrl}`
    : `https://drive.google.com/file/d/${fileIdOrUrl}/view`;
}

/**
 * Records uploaded file metadata in Firestore `file_metadata` collection for auditing and management.
 */
async function saveFileMetadataToFirestore(meta: Omit<DriveFileMetadata, "id">): Promise<void> {
  try {
    const { db } = await import("../firebase");
    const { collection, addDoc } = await import("firebase/firestore");
    await addDoc(collection(db, "file_metadata"), meta);
  } catch (err) {
    console.warn("[storageService] Could not record file metadata in Firestore:", err);
  }
}

/**
 * Removes file metadata record from Firestore `file_metadata` collection when a Drive file is deleted.
 */
async function removeFileMetadataFromFirestore(driveFileId: string): Promise<void> {
  try {
    const { db } = await import("../firebase");
    const { collection, query, where, getDocs, deleteDoc, doc } = await import("firebase/firestore");
    const q = query(collection(db, "file_metadata"), where("driveFileId", "==", driveFileId));
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      await deleteDoc(doc(db, "file_metadata", d.id));
    }
  } catch (err) {
    console.warn("[storageService] Could not remove file metadata from Firestore:", err);
  }
}

/**
 * Uploads a File or Blob to Google Drive via the secure server-side `/api/drive/upload` route,
 * stores its metadata in Firestore, and returns the detailed upload result.
 */
export async function uploadFileWithMetadata(
  file: File | Blob,
  folder: string = "uploads",
  filename?: string,
  onProgress?: (progress: number) => void
): Promise<DriveFileMetadata> {
  const safeFolder = sanitizeStorageFolder(folder);
  const rawName = filename || (file instanceof File ? file.name : `file_${Date.now()}`);
  const safeName = sanitizeFilename(rawName);
  const finalFilename = filename ? safeName : `${Date.now()}_${safeName}`;

  if (onProgress) onProgress(15);

  let accessToken = getGoogleAccessToken();
  const currentUser = auth.currentUser;

  // If the signed-in user is an admin/editor using Google Auth and token expired/missing after page reload,
  // attempt to obtain authorization if triggered by user action
  const buildFormData = () => {
    const formData = new FormData();
    formData.append("file", file, finalFilename);
    formData.append("folder", safeFolder);
    formData.append("filename", finalFilename);
    return formData;
  };

  const executeUpload = async (token: string | null) => {
    const headers = await buildDriveRequestHeaders(token);
    return fetch("/api/drive/upload", {
      method: "POST",
      headers,
      body: buildFormData(),
    });
  };

  if (onProgress) onProgress(35);
  let res = await executeUpload(accessToken);

  // If 401 and user is logged in as Super Admin, prompt for Google Drive OAuth token once and retry.
  // Non-Super-Admin users and visitors fall back to compressed Data URL without OAuth popups.
  if (res.status === 401) {
    setGoogleAccessToken(null);
    const isSuperAdminUser = Boolean(
      currentUser?.email &&
      AUTHORIZED_ADMIN_EMAILS.includes(currentUser.email.toLowerCase().trim())
    );
    if (isSuperAdminUser) {
      try {
        accessToken = await authService.requestGoogleDriveAuthorization();
        if (accessToken) {
          res = await executeUpload(accessToken);
        }
      } catch (reauthErr) {
        console.warn("[storageService] Google Drive re-authorization cancelled or failed:", reauthErr);
      }
    }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `Google Drive upload failed with status ${res.status}`);
  }

  if (onProgress) onProgress(85);
  const data = await res.json();

  const now = new Date().toISOString();
  const metadata: Omit<DriveFileMetadata, "id"> = {
    fileName: data.fileName || finalFilename,
    originalName: rawName,
    mimeType: data.mimeType || file.type || "application/octet-stream",
    size: Number(data.size || file.size || 0),
    driveFileId: data.driveFileId || data.fileId,
    driveFolderId: data.driveFolderId || "root",
    category: safeFolder,
    visibility: data.visibility === "private" ? "private" : "public",
    url: data.url,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.driveFileId || data.fileId}/view`,
    webContentLink:
      data.webContentLink || `https://drive.google.com/uc?export=download&id=${data.driveFileId || data.fileId}`,
    uploadedBy: currentUser?.email || currentUser?.uid || "anonymous",
    createdAt: now,
    updatedAt: now,
  };

  await saveFileMetadataToFirestore(metadata);

  if (onProgress) onProgress(100);
  return metadata;
}

/**
 * Uploads a File or Blob to Google Drive and returns its public/viewable URL string.
 * Drop-in replacement for legacy `uploadFileToStorage`.
 */
export async function uploadFile(
  file: File | Blob,
  folder: string = "uploads",
  filename?: string,
  onProgress?: (progress: number) => void
): Promise<string> {
  const result = await uploadFileWithMetadata(file, folder, filename, onProgress);
  return result.url;
}

/**
 * Universal photo uploader: accepts base64 Data URL, remote image URL, File, or Blob,
 * securely transmitting it to Google Drive and returning the shareable Drive URL.
 */
export async function uploadPhotoSource(
  photoSource: string | File | Blob,
  folder: string = "profiles",
  filename?: string
): Promise<string> {
  if (!photoSource) return "";

  if (photoSource instanceof File || photoSource instanceof Blob) {
    return await uploadFile(photoSource, folder, filename);
  }

  const safeFolder = sanitizeStorageFolder(folder);
  const rawName = filename || `photo_${Date.now()}.jpg`;
  const safeName = sanitizeFilename(rawName);

  // If base64 data URL, convert to Blob for robust multipart upload
  if (photoSource.startsWith("data:")) {
    try {
      const arr = photoSource.split(",");
      const mime = arr[0].match(/:(.*?);/)?.[1] || "image/jpeg";
      const bstr = atob(arr[1]);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      const blob = new Blob([u8arr], { type: mime });
      return await uploadFile(blob, safeFolder, safeName);
    } catch {
      // Fallback to sending dataUrl in JSON body
    }
  }

  // Pass JSON payload with dataUrl or imageUrl directly to /api/drive/upload
  let accessToken = getGoogleAccessToken();
  const headers = await buildDriveRequestHeaders(accessToken, { "Content-Type": "application/json" });

  const body: any = {
    folder: safeFolder,
    filename: safeName,
  };
  if (photoSource.startsWith("data:")) {
    body.dataUrl = photoSource;
  } else {
    body.imageUrl = photoSource;
  }

  const res = await fetch("/api/drive/upload", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `Photo upload failed with status ${res.status}`);
  }

  const data = await res.json();
  return data.url;
}

/**
 * Deletes a file from Google Drive by its URL or Drive file ID, and cleans up its Firestore metadata.
 * Drop-in replacement for legacy `deleteFileFromStorage`.
 */
export async function deleteFile(urlOrFileId: string): Promise<void> {
  const driveFileId = extractDriveFileId(urlOrFileId);
  if (!driveFileId) {
    // Non-Drive URL (e.g., data URL or external link) — nothing to delete from Google Drive
    return;
  }

  let accessToken = getGoogleAccessToken();
  const headers = await buildDriveRequestHeaders(accessToken);

  let res = await fetch(`/api/drive/files/${encodeURIComponent(driveFileId)}`, {
    method: "DELETE",
    headers,
  });

  if (res.status === 401) {
    setGoogleAccessToken(null);
    const currentEmail = auth.currentUser?.email?.toLowerCase().trim() || "";
    if (AUTHORIZED_ADMIN_EMAILS.includes(currentEmail)) {
      try {
        accessToken = await authService.requestGoogleDriveAuthorization();
        if (accessToken) {
          const retryHeaders = await buildDriveRequestHeaders(accessToken);
          res = await fetch(`/api/drive/files/${encodeURIComponent(driveFileId)}`, {
            method: "DELETE",
            headers: retryHeaders,
          });
        }
      } catch (e) {
        console.warn("[storageService] Re-auth during delete failed:", e);
      }
    }
  }

  if (!res.ok && res.status !== 404) {
    console.warn(`[storageService] Failed to delete file ${driveFileId} from Google Drive (status ${res.status})`);
  }

  await removeFileMetadataFromFirestore(driveFileId);
}

/**
 * Replaces an existing file in Google Drive by uploading the new file and deleting the previous file.
 */
export async function replaceFile(
  oldUrlOrFileId: string | undefined | null,
  newFile: File | Blob,
  folder: string = "uploads",
  filename?: string,
  onProgress?: (progress: number) => void
): Promise<string> {
  const newUrl = await uploadFile(newFile, folder, filename, onProgress);
  if (oldUrlOrFileId) {
    await deleteFile(oldUrlOrFileId).catch((err) =>
      console.warn("[storageService] Could not delete replaced file:", err)
    );
  }
  return newUrl;
}

/**
 * Fetches metadata for a specific Google Drive file ID or URL.
 */
export async function getFileMetadata(urlOrFileId: string): Promise<any | null> {
  const driveFileId = extractDriveFileId(urlOrFileId);
  if (!driveFileId) return null;

  const accessToken = getGoogleAccessToken();
  const headers = await buildDriveRequestHeaders(accessToken);

  const res = await fetch(`/api/drive/files/${encodeURIComponent(driveFileId)}/metadata`, {
    headers,
  });
  if (!res.ok) return null;
  return await res.json();
}

/**
 * Lists files inside a mapped Google Drive category folder.
 */
export async function listFiles(category: string = "gallery"): Promise<any[]> {
  const accessToken = getGoogleAccessToken();
  const headers = await buildDriveRequestHeaders(accessToken);

  const res = await fetch(`/api/drive/list?category=${encodeURIComponent(category)}`, {
    headers,
  });
  if (!res.ok) return [];
  const data = await res.json();
  return data.files || [];
}

export const storageService = {
  uploadFile,
  uploadFileWithMetadata,
  deleteFile,
  replaceFile,
  getFileUrl,
  getFileMetadata,
  listFiles,
  extractDriveFileId,
  uploadFileToStorage: uploadFile,
  deleteFileFromStorage: deleteFile,
};
