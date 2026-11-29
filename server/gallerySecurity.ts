/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Server-side Security Helpers for Guest Photo Contribution:
 * - Magic-byte content inspection (JPEG, PNG, WEBP)
 * - Extension & MIME validation + dangerous extension blocking
 * - HMAC-SHA256 stateless CAPTCHA challenge + single-use nonce anti-replay
 * - Sliding-window IP rate limiter
 */

import crypto from "crypto";
import type { Request } from "express";

export const GALLERY_CATEGORIES = [
  "Drill",
  "Parade",
  "Camp",
  "Social Activity",
  "Training",
  "National Events",
] as const;

export const MAX_GUEST_PHOTOS_PER_BATCH = 8;
export const MAX_GUEST_PHOTO_BYTES = 15 * 1024 * 1024; // 15 MB per original image

const DANGEROUS_EXTENSIONS = new Set([
  "exe", "bat", "cmd", "sh", "bash", "php", "php3", "phtml", "js", "ts", "jsx", "tsx",
  "html", "htm", "xhtml", "svg", "jar", "apk", "py", "pyw", "rb", "pl", "cgi",
  "vbs", "ps1", "scr", "msi", "dll", "com", "bin", "asp", "aspx", "jsp",
]);

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/jpg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
};

export interface ValidatedPhotoResult {
  valid: boolean;
  error?: string;
  detectedMime?: "image/jpeg" | "image/png" | "image/webp";
  sanitizedFilename?: string;
}

/**
 * Inspects actual file buffer header bytes (magic bytes) to determine true image format.
 */
export function detectImageMagicBytes(
  buf: Buffer
): "image/jpeg" | "image/png" | "image/webp" | null {
  if (!buf || buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }

  // WEBP: "RIFF" (0..3) + "WEBP" (8..11)
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

export function sanitizeImageFilename(originalName: string): string {
  const baseName = (originalName || `photo_${Date.now()}.jpg`).replace(/^.*[\\/]/, "");
  const safe = baseName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/_+/g, "_");
  return safe.slice(-100) || `photo_${Date.now()}.jpg`;
}

export function validateUploadedPhotoBuffer(
  file: Express.Multer.File
): ValidatedPhotoResult {
  if (!file || !file.buffer || file.buffer.length === 0) {
    return { valid: false, error: "Empty or missing image file." };
  }

  if (file.buffer.length > MAX_GUEST_PHOTO_BYTES) {
    return {
      valid: false,
      error: `File "${file.originalname}" exceeds the 15 MB per-photo limit.`,
    };
  }

  const lowerName = (file.originalname || "").toLowerCase();
  const segments = lowerName.split(".");
  if (segments.length < 2) {
    return {
      valid: false,
      error: `File "${file.originalname}" is missing a valid image extension (.jpg, .png, .webp).`,
    };
  }

  for (let i = 1; i < segments.length; i++) {
    if (DANGEROUS_EXTENSIONS.has(segments[i])) {
      return {
        valid: false,
        error: `Security violation: File "${file.originalname}" contains a blocked extension (.${segments[i]}).`,
      };
    }
  }

  const ext = segments[segments.length - 1];
  const declaredMime = (file.mimetype || "").toLowerCase().trim();
  const allowedExts = ALLOWED_IMAGE_MIME_TO_EXT[declaredMime];
  if (!allowedExts || !allowedExts.includes(ext)) {
    return {
      valid: false,
      error: `Unsupported file type for "${file.originalname}". Only JPG, PNG, and WEBP photographs are accepted.`,
    };
  }

  // Authoritative binary magic-byte inspection
  const magicMime = detectImageMagicBytes(file.buffer);
  if (!magicMime) {
    return {
      valid: false,
      error: `File "${file.originalname}" failed content verification (invalid or corrupted image bytes).`,
    };
  }

  const expectedNormalizedMime = declaredMime === "image/jpg" ? "image/jpeg" : declaredMime;
  if (magicMime !== expectedNormalizedMime) {
    return {
      valid: false,
      error: `File "${file.originalname}" content (${magicMime}) does not match its declared format (${expectedNormalizedMime}).`,
    };
  }

  return {
    valid: true,
    detectedMime: magicMime,
    sanitizedFilename: sanitizeImageFilename(file.originalname),
  };
}

// =========================================================================
// STATELESS HMAC-SIGNED CAPTCHA CHALLENGE + ANTI-REPLAY NONCE STORE
// =========================================================================

const CAPTCHA_SECRET =
  process.env.GALLERY_CAPTCHA_SECRET || crypto.randomBytes(32).toString("hex");
const CAPTCHA_TTL_MS = 10 * 60 * 1000; // 10 minutes
const usedCaptchaNonces = new Map<string, number>();

function cleanupExpiredNonces(now: number) {
  for (const [nonce, exp] of usedCaptchaNonces.entries()) {
    if (exp <= now) {
      usedCaptchaNonces.delete(nonce);
    }
  }
}

export function generateCaptchaChallenge(): {
  token: string;
  question: string;
  expiresInSeconds: number;
} {
  const now = Date.now();
  cleanupExpiredNonces(now);

  const a = crypto.randomInt(2, 16);
  const b = crypto.randomInt(2, 13);
  const isAdd = crypto.randomInt(0, 2) === 0;

  let question: string;
  let answer: number;
  if (isAdd) {
    question = `What is ${a} + ${b}?`;
    answer = a + b;
  } else {
    const high = Math.max(a, b) + 3;
    const low = Math.min(a, b);
    question = `What is ${high} - ${low}?`;
    answer = high - low;
  }

  const nonce = crypto.randomBytes(12).toString("hex");
  const exp = now + CAPTCHA_TTL_MS;
  const payloadB64 = Buffer.from(
    JSON.stringify({ nonce, answer, exp }),
    "utf-8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", CAPTCHA_SECRET)
    .update(payloadB64)
    .digest("base64url");

  return {
    token: `${payloadB64}.${sig}`,
    question,
    expiresInSeconds: Math.floor(CAPTCHA_TTL_MS / 1000),
  };
}

export function verifyCaptchaChallenge(
  token: string,
  userAnswer: string
): { valid: boolean; error?: string } {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return { valid: false, error: "Security verification challenge is missing. Please refresh and try again." };
  }

  const [payloadB64, providedSig] = token.split(".");
  if (!payloadB64 || !providedSig) {
    return { valid: false, error: "Invalid verification token." };
  }

  const expectedSig = crypto
    .createHmac("sha256", CAPTCHA_SECRET)
    .update(payloadB64)
    .digest("base64url");

  const sigA = Buffer.from(providedSig);
  const sigB = Buffer.from(expectedSig);
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return { valid: false, error: "Verification signature check failed. Please solve a new challenge." };
  }

  let parsed: { nonce: string; answer: number; exp: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8"));
  } catch {
    return { valid: false, error: "Malformed verification challenge." };
  }

  const now = Date.now();
  cleanupExpiredNonces(now);

  if (!parsed.exp || parsed.exp < now) {
    return { valid: false, error: "Verification challenge expired. Please refresh the question and try again." };
  }

  if (usedCaptchaNonces.has(parsed.nonce)) {
    return { valid: false, error: "Verification challenge has already been used. Please refresh and try again." };
  }

  const numericAnswer = Number(String(userAnswer || "").trim());
  if (!Number.isFinite(numericAnswer) || numericAnswer !== parsed.answer) {
    return { valid: false, error: "Incorrect security answer. Please check the calculation and try again." };
  }

  // Consume single-use nonce only upon valid answer
  usedCaptchaNonces.set(parsed.nonce, parsed.exp);
  return { valid: true };
}

// =========================================================================
// ANONYMOUS UPLOAD RATE LIMITER (SLIDING WINDOW PER IP)
// =========================================================================

const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_SUBMISSIONS_PER_WINDOW = 5;
const MAX_PHOTOS_PER_WINDOW = 20;

interface RateEntry {
  submissions: number[];
  photos: Array<{ ts: number; count: number }>;
}

const ipRateLimits = new Map<string, RateEntry>();

export function getClientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

export function checkAndRecordGuestRateLimit(
  ip: string,
  incomingPhotoCount: number
): { allowed: boolean; retryAfterSeconds?: number; error?: string } {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;

  const entry = ipRateLimits.get(ip) || { submissions: [], photos: [] };
  entry.submissions = entry.submissions.filter((ts) => ts > cutoff);
  entry.photos = entry.photos.filter((p) => p.ts > cutoff);

  const totalRecentPhotos = entry.photos.reduce((acc, p) => acc + p.count, 0);

  if (entry.submissions.length >= MAX_SUBMISSIONS_PER_WINDOW) {
    const oldest = entry.submissions[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - now) / 1000));
    ipRateLimits.set(ip, entry);
    return {
      allowed: false,
      retryAfterSeconds,
      error: `Upload rate limit reached (${MAX_SUBMISSIONS_PER_WINDOW} submissions per 15 minutes). Please try again in ${Math.ceil(retryAfterSeconds / 60)} minute(s).`,
    };
  }

  if (totalRecentPhotos + incomingPhotoCount > MAX_PHOTOS_PER_WINDOW) {
    const oldest = entry.photos[0]?.ts || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - now) / 1000));
    ipRateLimits.set(ip, entry);
    return {
      allowed: false,
      retryAfterSeconds,
      error: `Photo quota exceeded (max ${MAX_PHOTOS_PER_WINDOW} photos per 15 minutes). Please wait a few minutes before uploading more.`,
    };
  }

  entry.submissions.push(now);
  entry.photos.push({ ts: now, count: incomingPhotoCount });
  ipRateLimits.set(ip, entry);

  // Periodic map hygiene
  if (ipRateLimits.size > 2000) {
    for (const [key, val] of ipRateLimits.entries()) {
      if (val.submissions.every((ts) => ts <= cutoff)) {
        ipRateLimits.delete(key);
      }
    }
  }

  return { allowed: true };
}

export function generateSubmissionReferenceNumber(): string {
  const year = new Date().getFullYear();
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return `SUB-${year}-${code}`;
}
