import {
  storageService as driveStorageService,
  uploadFile as driveUploadFile,
  deleteFile as driveDeleteFile,
  replaceFile,
  getFileUrl,
  getFileMetadata,
  listFiles,
} from "../storageService";

export async function uploadFile(
  file: File | Blob,
  folder: string,
  filename?: string,
  onProgress?: (progress: number) => void
): Promise<string> {
  return driveUploadFile(file, folder, filename, onProgress);
}

export async function deleteFile(url: string): Promise<void> {
  return driveDeleteFile(url);
}

export const storageService = {
  ...driveStorageService,
  uploadFile,
  deleteFile,
  replaceFile,
  getFileUrl,
  getFileMetadata,
  listFiles,
};

