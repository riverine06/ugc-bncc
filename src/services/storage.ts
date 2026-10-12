import {
  storageService as driveStorageService,
  uploadFile,
  uploadFileWithMetadata,
  deleteFile,
  replaceFile,
  getFileUrl,
  getFileMetadata,
  listFiles,
  extractDriveFileId,
  DriveFileMetadata,
} from "./storageService";

export {
  uploadFile,
  uploadFileWithMetadata,
  deleteFile,
  replaceFile,
  getFileUrl,
  getFileMetadata,
  listFiles,
  extractDriveFileId,
};
export type { DriveFileMetadata };

export const storageService = driveStorageService;

