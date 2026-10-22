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

/**
 * Authorized bootstrap admin emails.
 * These map to Super Admin access in conjunction with verified Firebase Authentication.
 */
export const AUTHORIZED_ADMIN_EMAILS: readonly string[] = Object.freeze([
  "faisal.ab4303@gmail.com",
  "faisal.ab43035@gmail.com",
  "admin@ugcbncc.org"
]);

/**
 * Resolves the authenticated user's role using Firebase Auth Custom Claims,
 * with fallback to the verified bootstrap administrators list.
 */
export async function resolveUserRole(firebaseUser: FirebaseUser): Promise<UserRole> {
  try {
    // 1. Inspect Firebase Auth Custom Claims (server-authoritative claims)
    const tokenResult: IdTokenResult = await firebaseUser.getIdTokenResult();
    const claimRole = (tokenResult.claims.role as string | undefined)?.toUpperCase();
    const isClaimAdmin = Boolean(tokenResult.claims.admin);

    if (claimRole === "SUPER_ADMIN" || claimRole === UserRole.SUPER_ADMIN.toUpperCase()) {
      return UserRole.SUPER_ADMIN;
    }
    if (claimRole === "ADMIN" || claimRole === UserRole.ADMIN.toUpperCase() || isClaimAdmin) {
      return UserRole.ADMIN;
    }
    if (claimRole === "EDITOR" || claimRole === UserRole.EDITOR.toUpperCase()) {
      return UserRole.EDITOR;
    }
    if (claimRole === "VIEWER" || claimRole === UserRole.VIEWER.toUpperCase()) {
      return UserRole.VIEWER;
    }

    // 2. Check verified admin bootstrap emails
    const emailLower = (firebaseUser.email || "").toLowerCase().trim();
    if (AUTHORIZED_ADMIN_EMAILS.includes(emailLower)) {
      return UserRole.SUPER_ADMIN;
    }

    return UserRole.ACTIVE_CADET;
  } catch (err) {
    console.warn("[authService] Failed to resolve token claims, using bootstrap check:", err);
    const emailLower = (firebaseUser.email || "").toLowerCase().trim();
    if (AUTHORIZED_ADMIN_EMAILS.includes(emailLower)) {
      return UserRole.SUPER_ADMIN;
    }
    return UserRole.ACTIVE_CADET;
  }
}

export function hasAdminPrivileges(role?: UserRole | null): boolean {
  return role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN;
}

export function hasEditorPrivileges(role?: UserRole | null): boolean {
  return (
    role === UserRole.SUPER_ADMIN ||
    role === UserRole.ADMIN ||
    role === UserRole.EDITOR
  );
}

export const WORKSPACE_SCOPES: readonly string[] = Object.freeze([
  "https://www.googleapis.com/auth/drive.file"
]);

const SESSION_DRIVE_TOKEN_KEY = "ugc_bncc_drive_oauth_token";

function readSessionToken(): string | null {
  try {
    if (typeof window !== "undefined") {
      const fromSession = window.sessionStorage?.getItem(SESSION_DRIVE_TOKEN_KEY);
      if (fromSession) return fromSession;
      const fromLocal = window.localStorage?.getItem(SESSION_DRIVE_TOKEN_KEY);
      if (fromLocal) return fromLocal;
    }
  } catch (e) {
    // ignore
  }
  return null;
}

function writeSessionToken(token: string | null): void {
  try {
    if (typeof window !== "undefined") {
      if (token) {
        window.sessionStorage?.setItem(SESSION_DRIVE_TOKEN_KEY, token);
        window.localStorage?.setItem(SESSION_DRIVE_TOKEN_KEY, token);
        fetch("/api/drive/session-token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        }).catch(() => {});
      } else {
        window.sessionStorage?.removeItem(SESSION_DRIVE_TOKEN_KEY);
        window.localStorage?.removeItem(SESSION_DRIVE_TOKEN_KEY);
      }
    }
  } catch (e) {
    // ignore
  }
}

// Cache the Google OAuth access token with localStorage/sessionStorage persistence
let cachedGoogleAccessToken: string | null = readSessionToken();
let isSigningInWithGoogle = false;
let authListenerInitialized = false;

// If we already had a token from previous session, inform server immediately
if (cachedGoogleAccessToken && typeof window !== "undefined") {
  fetch("/api/drive/session-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: cachedGoogleAccessToken }),
  }).catch(() => {});
}

function ensureAuthListener() {
  if (!authListenerInitialized && auth) {
    authListenerInitialized = true;
    onAuthStateChanged(auth, (user) => {
      if (!user && !isSigningInWithGoogle) {
        cachedGoogleAccessToken = null;
        writeSessionToken(null);
      }
    });
  }
}

export function setGoogleAccessToken(token: string | null): void {
  cachedGoogleAccessToken = token;
  writeSessionToken(token);
}

export function getGoogleAccessToken(): string | null {
  if (!cachedGoogleAccessToken) {
    cachedGoogleAccessToken = readSessionToken();
  }
  return cachedGoogleAccessToken;
}

export function isGoogleDriveConnected(): boolean {
  return Boolean(getGoogleAccessToken());
}

export async function ensureGoogleDriveAccessToken(): Promise<string | null> {
  const token = getGoogleAccessToken();
  if (token) {
    return token;
  }
  return null;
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

  isEmailAdmin: (email: string): boolean => {
    return AUTHORIZED_ADMIN_EMAILS.includes(email.toLowerCase().trim());
  }
};

