import { storageService } from "../services/storageService";
import { validateImageFile, validateDocumentFile, sanitizeFilename, sanitizeStorageFolder } from "./fileValidation";

/**
 * Resizes and compresses an image File using HTML5 Canvas to ensure it stays small
 * (max dimension 800px, JPEG quality 0.75).
 *
 * Enforces MIME and extension validation and file size restrictions.
 * Uploads to Google Drive via storageService. If Google Drive upload succeeds, returns the Drive URL.
 * If Drive upload fails or is unavailable (e.g., unauthenticated public visitor), seamlessly falls back to the compressed Data URL.
 */
export async function processAndUploadImage(
  file: File,
  folder: string = "uploads",
  maxDimension: number = 800,
  quality: number = 0.75,
  onProgress?: (progress: number) => void
): Promise<string> {
  // 1. Strict Security & Format Validation
  const validation = validateImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || "Selected file failed security validation.");
  }

  // 2. Read file as Data URL
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = () => reject(new Error("Failed to read image file data."));
    reader.readAsDataURL(file);
  });

  // 3. Compress via Canvas, guaranteeing Base64 payload fits cleanly under Firestore rules (<= 900,000 chars)
  const MAX_DATA_URL_LENGTH = 650000;
  const compressedDataUrl = await new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const renderScaled = (dimLimit: number, q: number): string => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;

        if (width > dimLimit || height > dimLimit) {
          if (width > height) {
            height = Math.round((height * dimLimit) / width);
            width = dimLimit;
          } else {
            width = Math.round((width * dimLimit) / height);
            height = dimLimit;
          }
        }

        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext("2d");
        if (!ctx) return rawDataUrl;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/jpeg", q);
      };

      const attempts: Array<[number, number]> = [
        [maxDimension, quality],
        [Math.min(maxDimension, 800), Math.min(quality, 0.65)],
        [Math.min(maxDimension, 640), 0.52],
        [480, 0.42],
      ];

      let result = rawDataUrl;
      for (const [dim, q] of attempts) {
        result = renderScaled(dim, q);
        if (result.length <= MAX_DATA_URL_LENGTH) {
          resolve(result);
          return;
        }
      }
      resolve(result);
    };
    img.onerror = () => {
      if (rawDataUrl.length <= 850000) {
        resolve(rawDataUrl);
      } else {
        reject(new Error("Could not decode or compress image file. Please choose a standard JPG, PNG, or WEBP image."));
      }
    };
    img.src = rawDataUrl;
  });

  // Convert compressedDataUrl to Blob for Google Drive storage upload
  let blob: Blob;
  try {
    const arr = compressedDataUrl.split(",");
    const mime = arr[0].match(/:(.*?);/)?.[1] || "image/jpeg";
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    blob = new Blob([u8arr], { type: mime });
  } catch (e) {
    blob = file;
  }

  // 4. Attempt upload to Google Drive via central storageService
  const cleanFolder = sanitizeStorageFolder(folder);
  const cleanFilename = sanitizeFilename(file.name);

  try {
    const downloadUrl = await storageService.uploadFile(blob, cleanFolder, cleanFilename, onProgress);
    if (downloadUrl && typeof downloadUrl === "string" && downloadUrl.startsWith("http")) {
      return downloadUrl;
    }
  } catch (err: any) {
    console.warn(`[imageUtils] Google Drive upload unavailable (${err?.message || err}). Using compressed image fallback.`);
  }

  if (compressedDataUrl.length > 850000) {
    throw new Error("Image file is still too large after compression. Please select a smaller image.");
  }

  // Guaranteed fallback: return the lightweight compressed Data URL
  if (onProgress) onProgress(100);
  return compressedDataUrl;
}

/**
 * Validates and uploads a document or attachment file (PDF, DOCX, DOC, JPG, PNG, TXT) to Google Drive.
 * First attempts upload to Google Drive via storageService; if unavailable,
 * falls back gracefully to a base64 Data URL so public forms submit reliably.
 */
export async function processAndUploadDocument(
  file: File,
  folder: string = "documents",
  onProgress?: (progress: number) => void
): Promise<{ url: string; name: string; size: number; type: string; driveFileId?: string; driveFolderId?: string }> {
  // 1. Validate document file security and size (max 10MB)
  const validation = validateDocumentFile(file, 10 * 1024 * 1024);
  if (!validation.valid) {
    throw new Error(validation.error || "Selected document failed security validation.");
  }

  const cleanFolder = sanitizeStorageFolder(folder);
  const cleanFilename = sanitizeFilename(file.name);

  // 2. Try upload to Google Drive via storageService
  try {
    const meta = await storageService.uploadFileWithMetadata(file, cleanFolder, cleanFilename, onProgress);
    if (meta && meta.url && meta.url.startsWith("http")) {
      return {
        url: meta.url,
        name: file.name,
        size: file.size,
        type: file.type || "application/octet-stream",
        driveFileId: meta.driveFileId,
        driveFolderId: meta.driveFolderId,
      };
    }
  } catch (err: any) {
    console.warn(`[documentUtils] Google Drive upload error (${err?.message || err}). Falling back to Data URL.`);
  }

  // 3. Fallback to Data URL for resilience
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = () => reject(new Error("Failed to read document file."));
    reader.readAsDataURL(file);
  });

  if (onProgress) onProgress(100);
  return {
    url: dataUrl,
    name: file.name,
    size: file.size,
    type: file.type || "application/octet-stream",
  };
}


