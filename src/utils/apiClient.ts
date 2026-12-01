/// <reference types="vite/client" />

/**
 * Centralized API URL resolver & response parser so the frontend works seamlessly
 * both on same-origin Express/Cloud Run and on static Firebase Hosting (`web.app`).
 */

function normalizeBaseUrl(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))
    ) {
      return parsed.origin;
    }
  } catch {
    // ignore malformed URL
  }
  return "";
}

export function getApiBaseUrl(): string {
  return normalizeBaseUrl(import.meta.env?.VITE_API_BASE_URL);
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function isCrossOriginApiConfigured(): boolean {
  return Boolean(getApiBaseUrl());
}

const STATIC_HOST_API_ERROR =
  "Backend API is not connected on this domain. Configure VITE_API_BASE_URL with your Cloud Run server URL or deploy with Firebase Hosting API rewrites.";

export async function parseApiJson<T = any>(
  res: Response,
  fallbackMessage?: string
): Promise<T> {
  const contentType = (res.headers.get("content-type") || "").toLowerCase();

  if (contentType.includes("text/html")) {
    throw new Error(STATIC_HOST_API_ERROR);
  }

  let data: any = null;
  if (contentType.includes("application/json")) {
    data = await res.json().catch(() => null);
  } else {
    const text = await res.text().catch(() => "");
    if (text.trim().startsWith("<")) {
      throw new Error(STATIC_HOST_API_ERROR);
    }
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }
  }

  if (!res.ok) {
    throw new Error(
      data?.error ||
        data?.message ||
        fallbackMessage ||
        `Request failed (HTTP ${res.status})`
    );
  }

  return (data ?? {}) as T;
}

export async function apiFetch(
  path: string,
  init?: RequestInit
): Promise<Response> {
  return fetch(apiUrl(path), init);
}
