/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Server-side Firebase ID Token Verification & Firestore REST Helpers
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SUPER_ADMIN_EMAILS = ["faisal.ab4303@gmail.com"];
export const FIRESTORE_DATABASE_ID =
  process.env.FIREBASE_DATABASE_ID ||
  "ai-studio-ugcbnccdigitalpl-bcdfeb8d-9afe-4d17-b1d1-4a7c911c8a6d";

function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) return process.env.FIREBASE_PROJECT_ID;
  const candidates = [
    path.resolve(__dirname, "firebase-applet-config.json"),
    path.resolve(__dirname, "..", "firebase-applet-config.json"),
  ];
  for (const configPath of candidates) {
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, "utf-8"));
        if (parsed?.projectId) return parsed.projectId;
      }
    } catch {
      // try next candidate
    }
  }
  return "gen-lang-client-0233535895";
}

export const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

function base64UrlDecodeToBuffer(str: string): Buffer {
  const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4;
  const padded = pad ? normalized + "=".repeat(4 - pad) : normalized;
  return Buffer.from(padded, "base64");
}

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const res = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${res.status})`);
  }

  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  certsExpiresAt = Date.now() + Math.max(60, maxAgeSec) * 1000;
  cachedCerts = (await res.json()) as Record<string, string>;
  return cachedCerts;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  claims: Record<string, any>;
  rawToken: string;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser | null> {
  if (!idToken || typeof idToken !== "string") return null;
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;

  try {
    const [headerB64, payloadB64, signatureB64] = parts;
    const header = JSON.parse(base64UrlDecodeToBuffer(headerB64).toString("utf-8"));
    const payload = JSON.parse(base64UrlDecodeToBuffer(payloadB64).toString("utf-8"));

    if (header.alg !== "RS256" || !header.kid) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (typeof payload.sub !== "string" || payload.sub.length === 0 || payload.sub.length > 128) return null;
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) return null;

    let certs = await getFirebasePublicCerts();
    let pem = certs[header.kid];
    if (!pem) {
      certsExpiresAt = 0;
      certs = await getFirebasePublicCerts();
      pem = certs[header.kid];
    }
    if (!pem) return null;

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureBuf = base64UrlDecodeToBuffer(signatureB64);
    const validSig = verifier.verify(pem, signatureBuf);
    if (!validSig) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === "string" ? payload.email.toLowerCase().trim() : "",
      emailVerified: Boolean(payload.email_verified),
      claims: payload,
      rawToken: idToken,
    };
  } catch (err) {
    console.warn("[FirebaseVerify] Token verification failed:", err);
    return null;
  }
}

export interface ResolvedStaffContext {
  user: VerifiedFirebaseUser;
  role: "SUPER_ADMIN" | "ADMIN" | "MODERATOR" | "EDITOR" | "MEMBER";
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isModerator: boolean;
  isEditor: boolean;
}

export async function resolveServerStaffContext(
  idToken: string
): Promise<ResolvedStaffContext | null> {
  const user = await verifyFirebaseIdToken(idToken);
  if (!user) return null;

  const email = user.email;
  const claimRole = String(user.claims.role || "").toUpperCase().trim();

  if (
    (email && SUPER_ADMIN_EMAILS.includes(email) && user.emailVerified) ||
    claimRole === "SUPER_ADMIN" ||
    claimRole === "SUPER ADMIN"
  ) {
    return {
      user,
      role: "SUPER_ADMIN",
      isSuperAdmin: true,
      isAdmin: true,
      isModerator: false,
      isEditor: true,
    };
  }

  if (claimRole === "ADMIN" || user.claims.admin === true) {
    return {
      user,
      role: "ADMIN",
      isSuperAdmin: false,
      isAdmin: true,
      isModerator: false,
      isEditor: true,
    };
  }

  if (claimRole === "MODERATOR") {
    return {
      user,
      role: "MODERATOR",
      isSuperAdmin: false,
      isAdmin: false,
      isModerator: true,
      isEditor: true,
    };
  }

  if (claimRole === "EDITOR") {
    return {
      user,
      role: "EDITOR",
      isSuperAdmin: false,
      isAdmin: false,
      isModerator: false,
      isEditor: true,
    };
  }

  // Check Firestore settings/moderators_list using the caller's verified Firebase ID token
  if (email) {
    try {
      const modDoc = await firestoreGetDoc("settings", "moderators_list", idToken);
      const dataEmails: string[] = Array.isArray(modDoc?.data?.emails)
        ? modDoc.data.emails
        : Array.isArray(modDoc?.emails)
        ? modDoc.emails
        : [];
      const dataRecords: any[] = Array.isArray(modDoc?.data?.records)
        ? modDoc.data.records
        : Array.isArray(modDoc?.records)
        ? modDoc.records
        : [];

      const isMod =
        dataEmails.some((e) => String(e || "").toLowerCase().trim() === email) ||
        dataRecords.some((r) => String(r?.email || "").toLowerCase().trim() === email);

      if (isMod) {
        return {
          user,
          role: "MODERATOR",
          isSuperAdmin: false,
          isAdmin: false,
          isModerator: true,
          isEditor: true,
        };
      }
    } catch (err) {
      console.warn("[FirebaseVerify] Failed checking moderators_list:", err);
    }
  }

  return {
    user,
    role: "MEMBER",
    isSuperAdmin: false,
    isAdmin: false,
    isModerator: false,
    isEditor: false,
  };
}

// =========================================================================
// FIRESTORE REST API HELPERS
// =========================================================================

function firestoreBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents`;
}

export function toFirestoreValue(val: any): Record<string, any> {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === "boolean") {
    return { booleanValue: val };
  }
  if (typeof val === "number") {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === "string") {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.filter((v) => v !== undefined).map((v) => toFirestoreValue(v)),
      },
    };
  }
  if (typeof val === "object") {
    return {
      mapValue: {
        fields: toFirestoreFields(val),
      },
    };
  }
  return { stringValue: String(val) };
}

export function toFirestoreFields(obj: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

export function fromFirestoreValue(val: Record<string, any>): any {
  if (!val || typeof val !== "object") return undefined;
  if ("nullValue" in val) return null;
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("stringValue" in val) return String(val.stringValue);
  if ("timestampValue" in val) return String(val.timestampValue);
  if ("arrayValue" in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map((item: any) => fromFirestoreValue(item));
  }
  if ("mapValue" in val) {
    return fromFirestoreFields(val.mapValue?.fields || {});
  }
  return undefined;
}

export function fromFirestoreFields(fields: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

export async function firestoreGetDoc(
  collectionName: string,
  docId: string,
  idToken?: string
): Promise<Record<string, any> | null> {
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const headers: Record<string, string> = {};
  if (idToken) headers["Authorization"] = `Bearer ${idToken}`;

  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore GET ${collectionName}/${docId} failed (${res.status}): ${errText}`);
  }
  const raw = (await res.json()) as { name?: string; fields?: Record<string, any> };
  return {
    id: docId,
    ...fromFirestoreFields(raw.fields || {}),
  };
}

export async function firestoreCreateDoc(
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  idToken?: string
): Promise<void> {
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collectionName)}?documentId=${encodeURIComponent(docId)}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (idToken) headers["Authorization"] = `Bearer ${idToken}`;

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      fields: toFirestoreFields(data),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore CREATE ${collectionName}/${docId} failed (${res.status}): ${errText}`);
  }
}

export async function firestorePatchDoc(
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  updateMaskFields: string[],
  idToken: string
): Promise<void> {
  const params = new URLSearchParams();
  for (const field of updateMaskFields) {
    params.append("updateMask.fieldPaths", field);
  }
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}?${params.toString()}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      fields: toFirestoreFields(data),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore PATCH ${collectionName}/${docId} failed (${res.status}): ${errText}`);
  }
}

export async function firestoreDeleteDoc(
  collectionName: string,
  docId: string,
  idToken: string
): Promise<void> {
  const url = `${firestoreBaseUrl()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!res.ok && res.status !== 404) {
    const errText = await res.text();
    throw new Error(`Firestore DELETE ${collectionName}/${docId} failed (${res.status}): ${errText}`);
  }
}
