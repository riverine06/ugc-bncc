import { initializeApp, getApps, getApp } from "firebase/app";
import { getAnalytics, isSupported as isAnalyticsSupported, logEvent } from "firebase/analytics";
import { getMessaging, isSupported as isMessagingSupported } from "firebase/messaging";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import { getAuth } from "firebase/auth";

// Fallback config from firebase-applet-config.json
const fallbackConfig = {
  apiKey: "AIzaSyAb5wVn4gy-PmLb-p-ZdezjXn22iPOWGA8",
  authDomain: "gen-lang-client-0233535895.firebaseapp.com",
  projectId: "gen-lang-client-0233535895",
  storageBucket: "gen-lang-client-0233535895.firebasestorage.app",
  messagingSenderId: "406307047168",
  appId: "1:406307047168:web:4cc14e0cefe7b1957595e5",
  firestoreDatabaseId: "ai-studio-ugcbnccdigitalpl-bcdfeb8d-9afe-4d17-b1d1-4a7c911c8a6d"
};

const metaEnv = (import.meta as any).env || {};

export const firebaseConfig = {
  apiKey: metaEnv.VITE_FIREBASE_API_KEY || fallbackConfig.apiKey,
  authDomain: metaEnv.VITE_FIREBASE_AUTH_DOMAIN || fallbackConfig.authDomain,
  projectId: metaEnv.VITE_FIREBASE_PROJECT_ID || fallbackConfig.projectId,
  storageBucket: metaEnv.VITE_FIREBASE_STORAGE_BUCKET || fallbackConfig.storageBucket,
  messagingSenderId: metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || fallbackConfig.messagingSenderId,
  appId: metaEnv.VITE_FIREBASE_APP_ID || fallbackConfig.appId,
  measurementId: metaEnv.VITE_FIREBASE_MEASUREMENT_ID || "",
};

// Initialize Firebase
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Firebase Auth & Firestore with robust persistent offline caching
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
}, fallbackConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Error handling helper
export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Google Drive Storage Abstraction (replaces Firebase Storage without requiring Blaze plan)
export const uploadFileToStorage = async (
  file: File | Blob,
  folder: string,
  filename?: string,
  onProgress?: (progress: number) => void
): Promise<string> => {
  const { uploadFile } = await import("./services/storageService");
  return uploadFile(file, folder, filename, onProgress);
};

export const uploadPhotoSourceToStorage = async (
  photoSource: string | File | Blob,
  folder: string,
  filename?: string
): Promise<string> => {
  const { uploadPhotoSource } = await import("./services/storageService");
  return uploadPhotoSource(photoSource, folder, filename);
};

export const deleteFileFromStorage = async (url: string): Promise<void> => {
  const { deleteFile } = await import("./services/storageService");
  return deleteFile(url);
};

// Safe Firebase Analytics helper
export let analytics: any = null;
isAnalyticsSupported().then((supported) => {
  if (supported) {
    analytics = getAnalytics(app);
  }
}).catch((err) => {
  console.warn("Firebase Analytics not supported in this environment:", err);
});

// Safe Firebase Messaging helper
export let messaging: any = null;
export const initMessaging = async () => {
  try {
    const supported = await isMessagingSupported();
    if (supported) {
      messaging = getMessaging(app);
      return messaging;
    }
  } catch (err) {
    console.warn("Firebase Messaging not supported in this environment:", err);
  }
  return null;
};

// Analytics helper to safely log events
export const logFirebaseEvent = async (eventName: string, params?: Record<string, any>) => {
  try {
    const supported = await isAnalyticsSupported();
    if (supported && analytics) {
      logEvent(analytics, eventName, params);
      console.log(`[Firebase Analytics] Event logged: ${eventName}`, params);
    }
  } catch (err) {
    console.warn("[Firebase Analytics] Error logging event:", err);
  }
};

export default app;

