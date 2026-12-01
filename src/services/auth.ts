import { auth } from "../firebase";
import {
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  IdTokenResult
} from "firebase/auth";
import { UserRole } from "../types";
import { apiUrl } from "../utils/apiClient";

/**
 * Authorized bootstrap admin emails.
 * These map to Super Admin access in conjunction with verified Firebase Authentication.
 */
export const AUTHORIZED_ADMIN_EMAILS: readonly string[] = Object.freeze([
  "faisal.ab4303@gmail.com"
]);

const MODERATORS_SETTING_DOC = "moderators_list";

/**
 * Checks whether an email is registered as an approved Moderator in system settings
 */
export async function isModeratorEmail(email: string): Promise<boolean> {
  const cleanEmail = (email || "").toLowerCase().trim();
  if (!cleanEmail) return false;
  try {
    const { getSingleDocument, getFromLocalCache } = await import("./firebase/firestore");
    const cached = getFromLocalCache<any>("settings");
    const cachedDoc = cached?.find((d: any) => d.id === MODERATORS_SETTING_DOC);
    
    // 1. Check local cache records or emails
    if (cachedDoc?.data?.emails && Array.isArray(cachedDoc.data.emails)) {
      const list = cachedDoc.data.emails.map((e: string) => (e || "").toLowerCase().trim());
      if (list.includes(cleanEmail)) return true;
    }
    if (cachedDoc?.data?.records && Array.isArray(cachedDoc.data.records)) {
      const list = cachedDoc.data.records.map((r: any) => (r.email || "").toLowerCase().trim());
      if (list.includes(cleanEmail)) return true;
    }

    // 2. Query Firestore directly
    const docData = await getSingleDocument("settings", MODERATORS_SETTING_DOC);
    if (docData?.data?.emails && Array.isArray(docData.data.emails)) {
      const list = docData.data.emails.map((e: string) => (e || "").toLowerCase().trim());
      if (list.includes(cleanEmail)) return true;
    }
    if (docData?.data?.records && Array.isArray(docData.data.records)) {
      const list = docData.data.records.map((r: any) => (r.email || "").toLowerCase().trim());
      if (list.includes(cleanEmail)) return true;
    }

    // 3. Fallback: direct doc get from Firestore instance
    const { doc, getDoc } = await import("firebase/firestore");
    const { db } = await import("../firebase");
    const snap = await getDoc(doc(db, "settings", MODERATORS_SETTING_DOC));
    if (snap.exists()) {
      const snapData = snap.data();
      const snapEmails = snapData?.data?.emails || snapData?.emails || [];
      const snapRecords = snapData?.data?.records || snapData?.records || [];
      if (Array.isArray(snapEmails) && snapEmails.some((e: string) => (e || "").toLowerCase().trim() === cleanEmail)) {
        return true;
      }
      if (Array.isArray(snapRecords) && snapRecords.some((r: any) => (r.email || "").toLowerCase().trim() === cleanEmail)) {
        return true;
      }
    }
  } catch (err) {
    console.warn("[authService] Failed checking moderator list:", err);
  }
  return false;
}

/**
 * Resolves the authenticated user's role using Firebase Auth Custom Claims,
 * verified super admin email, and the configured Moderator roster.
 */
export async function resolveUserRole(firebaseUser: FirebaseUser): Promise<UserRole> {
  const emailLower = (firebaseUser.email || "").toLowerCase().trim();

  // 1. Primary check: Super Admin email check
  if (AUTHORIZED_ADMIN_EMAILS.includes(emailLower)) {
    return UserRole.SUPER_ADMIN;
  }

  try {
    // 2. Inspect Firebase Auth Custom Claims (server-authoritative claims)
    const tokenResult: IdTokenResult = await firebaseUser.getIdTokenResult();
    const claimRole = (tokenResult.claims.role as string | undefined)?.toUpperCase();
    const isClaimAdmin = Boolean(tokenResult.claims.admin);

    if (claimRole === "SUPER_ADMIN" || claimRole === UserRole.SUPER_ADMIN.toUpperCase()) {
      return UserRole.SUPER_ADMIN;
    }
    if (claimRole === "ADMIN" || claimRole === UserRole.ADMIN.toUpperCase() || isClaimAdmin) {
      return UserRole.ADMIN;
    }
    if (claimRole === "MODERATOR" || claimRole === UserRole.MODERATOR.toUpperCase()) {
      return UserRole.MODERATOR;
    }
    if (claimRole === "EDITOR" || claimRole === UserRole.EDITOR.toUpperCase()) {
      return UserRole.EDITOR;
    }
    if (claimRole === "VIEWER" || claimRole === UserRole.VIEWER.toUpperCase()) {
      return UserRole.VIEWER;
    }

    // 3. Dynamic Moderator check from settings
    const isMod = await isModeratorEmail(emailLower);
    if (isMod) {
      return UserRole.MODERATOR;
    }

    return UserRole.ACTIVE_CADET;
  } catch (err) {
    console.warn("[authService] Failed to resolve token claims, using fallback check:", err);
    if (AUTHORIZED_ADMIN_EMAILS.includes(emailLower)) {
      return UserRole.SUPER_ADMIN;
    }
    const isMod = await isModeratorEmail(emailLower);
    if (isMod) {
      return UserRole.MODERATOR;
    }
    return UserRole.ACTIVE_CADET;
  }
}

export function hasAdminPrivileges(role?: UserRole | null): boolean {
  return (
    role === UserRole.SUPER_ADMIN ||
    role === UserRole.ADMIN ||
    role === UserRole.MODERATOR
  );
}

export function isFullAdminOrSuperAdmin(role?: UserRole | null): boolean {
  return role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN;
}

export function isSuperAdminOnly(role?: UserRole | null): boolean {
  return role === UserRole.SUPER_ADMIN;
}

export function hasEditorPrivileges(role?: UserRole | null): boolean {
  return (
    role === UserRole.SUPER_ADMIN ||
    role === UserRole.ADMIN ||
    role === UserRole.MODERATOR ||
    role === UserRole.EDITOR
  );
}

export const WORKSPACE_SCOPES: readonly string[] = Object.freeze([
  "https://www.googleapis.com/auth/drive.file"
]);

const LEGACY_DRIVE_TOKEN_KEY = "ugc_bncc_drive_oauth_token";

// Never persist Google Drive OAuth credentials in localStorage/sessionStorage
function purgeLegacyBrowserDriveTokens(): void {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage?.removeItem(LEGACY_DRIVE_TOKEN_KEY);
      window.localStorage?.removeItem(LEGACY_DRIVE_TOKEN_KEY);
    }
  } catch {
    // ignore storage access errors
  }
}

if (typeof window !== "undefined") {
  purgeLegacyBrowserDriveTokens();
}

// Keep Google Drive OAuth access token strictly in memory for the active Super Admin session
let cachedGoogleAccessToken: string | null = null;
let isSigningInWithGoogle = false;
let authListenerInitialized = false;

async function syncDriveTokenToServer(token: string): Promise<void> {
  try {
    const currentUser = auth?.currentUser;
    if (!currentUser || !token) return;
    const emailLower = (currentUser.email || "").toLowerCase().trim();
    if (!AUTHORIZED_ADMIN_EMAILS.includes(emailLower)) return;

    const idToken = await currentUser.getIdToken();
    await fetch(apiUrl("/api/drive/session-token"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Firebase-Auth": idToken,
      },
      body: JSON.stringify({ token }),
    });
  } catch {
    // ignore transient network failure during sync
  }
}

function ensureAuthListener() {
  if (!authListenerInitialized && auth) {
    authListenerInitialized = true;
    onAuthStateChanged(auth, (user) => {
      if (!user && !isSigningInWithGoogle) {
        cachedGoogleAccessToken = null;
        purgeLegacyBrowserDriveTokens();
      } else if (user) {
        const emailLower = (user.email || "").toLowerCase().trim();
        if (!AUTHORIZED_ADMIN_EMAILS.includes(emailLower)) {
          cachedGoogleAccessToken = null;
          purgeLegacyBrowserDriveTokens();
        } else if (cachedGoogleAccessToken) {
          syncDriveTokenToServer(cachedGoogleAccessToken);
        }
      }
    });
  }
}

export function setGoogleAccessToken(token: string | null): void {
  purgeLegacyBrowserDriveTokens();
  cachedGoogleAccessToken = token;
  if (token) {
    syncDriveTokenToServer(token);
  }
}

export function getGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function isGoogleDriveConnected(): boolean {
  return Boolean(cachedGoogleAccessToken);
}

export async function ensureGoogleDriveAccessToken(): Promise<string | null> {
  return cachedGoogleAccessToken;
}

export const authService = {
  subscribeToAuth: (callback: (user: FirebaseUser | null) => void) => {
    ensureAuthListener();
    return onAuthStateChanged(auth, callback);
  },

  signInWithGoogle: async (): Promise<FirebaseUser> => {
    try {
      isSigningInWithGoogle = true;
      const provider = new GoogleAuthProvider();
      for (const scope of WORKSPACE_SCOPES) {
        provider.addScope(scope);
      }
      provider.setCustomParameters({ prompt: "select_account" });
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setGoogleAccessToken(credential.accessToken);
      }
      return result.user;
    } finally {
      isSigningInWithGoogle = false;
    }
  },

  requestGoogleDriveAuthorization: async (): Promise<string | null> => {
    try {
      isSigningInWithGoogle = true;
      const provider = new GoogleAuthProvider();
      for (const scope of WORKSPACE_SCOPES) {
        provider.addScope(scope);
      }
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setGoogleAccessToken(credential.accessToken);
      }
      return getGoogleAccessToken();
    } finally {
      isSigningInWithGoogle = false;
    }
  },

  getAccessToken: (): string | null => {
    return getGoogleAccessToken();
  },

  setAccessToken: (token: string | null): void => {
    setGoogleAccessToken(token);
  },

  signInWithCredentials: async (email: string, pass: string): Promise<FirebaseUser> => {
    const result = await signInWithEmailAndPassword(auth, email.trim(), pass);
    return result.user;
  },

  signOutUser: async (): Promise<void> => {
    await signOut(auth);
    cachedGoogleAccessToken = null;
  },

  resolveUserRole,
  hasAdminPrivileges,
  hasEditorPrivileges,
  isFullAdminOrSuperAdmin,
  isSuperAdminOnly,
  isModeratorEmail,

  isEmailAdmin: (email: string): boolean => {
    return AUTHORIZED_ADMIN_EMAILS.includes(email.toLowerCase().trim());
  }
};

