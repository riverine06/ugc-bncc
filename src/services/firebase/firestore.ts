import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { auth, db, handleFirestoreError, OperationType } from "../../firebase";

/**
 * Detects if a Firestore error is related to project quota exhaustion or rate limits
 */
export function isQuotaOrRateLimitError(err: any): boolean {
  if (!err) return false;
  const msg = (err?.message || "").toLowerCase();
  const code = (err?.code || "").toLowerCase();
  return (
    code === "resource-exhausted" ||
    code.includes("resource-exhausted") ||
    code.includes("quota") ||
    msg.includes("quota limit exceeded") ||
    msg.includes("quota exceeded") ||
    msg.includes("free daily read units") ||
    msg.includes("too many requests") ||
    msg.includes("limit exceeded")
  );
}

const CACHE_KEY_PREFIX = "ugc_bncc_db_cache_";

export function getFromLocalCache<T>(collectionName: string): T[] | null {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY_PREFIX}${collectionName}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as T[];
    }
  } catch {
    // ignore parse or storage errors
  }
  return null;
}

export function saveToLocalCache(collectionName: string, items: any[]): void {
  try {
    if (Array.isArray(items)) {
      localStorage.setItem(`${CACHE_KEY_PREFIX}${collectionName}`, JSON.stringify(items));
    }
  } catch {
    // ignore quota/storage write errors
  }
}

export function updateLocalCacheItem(collectionName: string, id: string, data: any): void {
  try {
    const items = getFromLocalCache<any>(collectionName) || [];
    const index = items.findIndex((item) => item.id === id);
    if (index >= 0) {
      items[index] = { ...items[index], ...data, id };
    } else {
      items.push({ ...data, id });
    }
    saveToLocalCache(collectionName, items);
  } catch {}
}

export function removeLocalCacheItem(collectionName: string, id: string): void {
  try {
    const items = getFromLocalCache<any>(collectionName) || [];
    const filtered = items.filter((item) => item.id !== id);
    saveToLocalCache(collectionName, filtered);
  } catch {}
}

/**
 * Standard unique ID generator for Firestore documents
 */
export function generateId(prefix: string = "id"): string {
  return `${prefix}_${Math.random().toString(36).substring(2, 11)}`;
}

/**
 * Executes a Firestore asynchronous operation with automatic retries for transient errors
 */
export async function runWithRetry<T>(
  fn: () => Promise<T>,
  retries: number = 3,
  delayMs: number = 1000
): Promise<T> {
  let lastError: any;
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const errMsg = err?.message?.toLowerCase() || "";
      if (
        errMsg.includes("permission-denied") ||
        errMsg.includes("permission") ||
        errMsg.includes("insufficient permissions") ||
        errMsg.includes("no document to update") ||
        errMsg.includes("not-found") ||
        err?.code === "permission-denied" ||
        err?.code === "not-found" ||
        isQuotaOrRateLimitError(err)
      ) {
        throw err;
      }
      console.warn(
        `[FirestoreService] Operation transient failure. Retrying (${i + 1}/${retries}) in ${delayMs * (i + 1)}ms...`,
        err
      );
      if (i < retries - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * (i + 1)));
      }
    }
  }
  throw lastError;
}

// Hook registry for collection post-update listeners (e.g. rank sync in achievements)
type UpdateHook = (collectionName: string, id: string, data: any) => Promise<void>;
const updateHooks: UpdateHook[] = [];

export function registerUpdateHook(hook: UpdateHook) {
  updateHooks.push(hook);
}

/**
 * Generic document creation with auto-retry and ID generation
 */
export async function createDocument(collectionName: string, data: any, id?: string): Promise<string> {
  const docId = id || data.id || generateId(collectionName.substring(0, 3));
  const path = `${collectionName}/${docId}`;
  const finalData = { ...data, id: docId };

  // Keep snapshot of previous data so we can roll back if Firestore rejects the write
  const activeSub = sharedSubscriptions.get(collectionName);
  const prevLastData = activeSub?.lastData ? [...activeSub.lastData] : null;

  // Optimistic local cache & broadcast for fast UI
  updateLocalCacheItem(collectionName, docId, finalData);
  if (activeSub && activeSub.lastData) {
    const updated = [finalData, ...activeSub.lastData.filter((d) => d.id !== docId)];
    activeSub.lastData = updated;
    activeSub.listeners.forEach((l) => {
      try { l(updated); } catch {}
    });
  }

  try {
    return await runWithRetry(async () => {
      await setDoc(doc(db, collectionName, docId), finalData);
      return docId;
    });
  } catch (error) {
    if (isQuotaOrRateLimitError(error)) {
      console.warn(`[FirestoreService] Saved ${path} to local cache (cloud write skipped due to quota limits).`);
      return docId;
    }
    if (collectionName === "correspondence") {
      console.warn(`[FirestoreService] Correspondence ${path} saved to local cache.`);
      return docId;
    }
    // Roll back optimistic local cache & UI listeners on failure
    removeLocalCacheItem(collectionName, docId);
    if (activeSub && prevLastData) {
      activeSub.lastData = prevLastData;
      activeSub.listeners.forEach((l) => {
        try { l(prevLastData); } catch {}
      });
    }
    handleFirestoreError(error, OperationType.CREATE, path);
    throw error;
  }
}

/**
 * Generic document update with auto-retry and post-update hooks
 */
export async function updateDocument(collectionName: string, id: string, data: any): Promise<void> {
  const path = `${collectionName}/${id}`;

  // Always update local cache & broadcast immediately
  updateLocalCacheItem(collectionName, id, data);
  const activeSub = sharedSubscriptions.get(collectionName);
  if (activeSub && activeSub.lastData) {
    const updated = activeSub.lastData.map((d) => (d.id === id ? { ...d, ...data } : d));
    activeSub.lastData = updated;
    activeSub.listeners.forEach((l) => {
      try { l(updated); } catch {}
    });
  }

  try {
    await runWithRetry(async () => {
      await setDoc(doc(db, collectionName, id), data, { merge: true });
    });

    for (const hook of updateHooks) {
      try {
        await hook(collectionName, id, data);
      } catch (hookErr) {
        console.warn(`[FirestoreService] Update hook warning for ${collectionName}/${id}:`, hookErr);
      }
    }
  } catch (error: any) {
    const errMsg = (error instanceof Error ? error.message : String(error)).toLowerCase();
    const errCode = error?.code;
    if (errCode === "not-found" || errMsg.includes("no document to update")) {
      console.warn(`[FirestoreService] Document ${path} does not exist in Firestore. Skipping update.`);
      return;
    }
    if (isQuotaOrRateLimitError(error) || collectionName === "correspondence") {
      console.warn(`[FirestoreService] Updated ${path} in local cache.`);
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

/**
 * Generic document deletion with auto-retry
 */
export async function deleteDocument(collectionName: string, id: string): Promise<void> {
  const path = `${collectionName}/${id}`;

  // Always update local cache & broadcast immediately
  removeLocalCacheItem(collectionName, id);
  const activeSub = sharedSubscriptions.get(collectionName);
  if (activeSub && activeSub.lastData) {
    const updated = activeSub.lastData.filter((d) => d.id !== id);
    activeSub.lastData = updated;
    activeSub.listeners.forEach((l) => {
      try { l(updated); } catch {}
    });
  }

  try {
    await runWithRetry(async () => {
      await deleteDoc(doc(db, collectionName, id));
    });

    // If deleting a cadet dossier, delete any linked application records as well
    if (collectionName === "cadets" || collectionName === "members") {
      try {
        const q1 = query(collection(db, "applications"), where("cadetId", "==", id));
        const s1 = await getDocs(q1);
        for (const docSnap of s1.docs) {
          await deleteDoc(doc(db, "applications", docSnap.id)).catch(() => {});
          removeLocalCacheItem("applications", docSnap.id);
        }
        const q2 = query(collection(db, "applications"), where("linkedCadetId", "==", id));
        const s2 = await getDocs(q2);
        for (const docSnap of s2.docs) {
          await deleteDoc(doc(db, "applications", docSnap.id)).catch(() => {});
          removeLocalCacheItem("applications", docSnap.id);
        }
      } catch (cascadeErr) {
        console.warn("[FirestoreService] Cascade application deletion warning:", cascadeErr);
      }
    }
  } catch (error) {
    if (isQuotaOrRateLimitError(error) || collectionName === "correspondence") {
      console.warn(`[FirestoreService] Removed ${path} from local cache.`);
      return;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
}

/**
 * Single document fetch with auto-retry and cache fallback
 */
export async function getSingleDocument(collectionName: string, id: string): Promise<any> {
  const docRef = doc(db, collectionName, id);
  const path = `${collectionName}/${id}`;
  try {
    return await runWithRetry(async () => {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        return snap.data();
      }
      return null;
    });
  } catch (error) {
    if (isQuotaOrRateLimitError(error)) {
      const cached = getFromLocalCache<any>(collectionName);
      const docMatch = cached?.find((d) => d.id === id);
      if (docMatch) {
        console.warn(`[FirestoreService] Retrieved ${path} from local cache due to quota limit.`);
        return docMatch;
      }
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
    throw error;
  }
}

/**
 * Single document set (upsert) with merge option and auto-retry
 */
export async function setSingleDocument(collectionName: string, id: string, data: any): Promise<void> {
  const path = `${collectionName}/${id}`;
  const activeSub = sharedSubscriptions.get(collectionName);
  const prevLastData = activeSub?.lastData ? [...activeSub.lastData] : null;
  const prevCache = getFromLocalCache<any>(collectionName);

  updateLocalCacheItem(collectionName, id, data);

  if (activeSub && activeSub.lastData) {
    const idx = activeSub.lastData.findIndex((d) => d.id === id);
    const updated =
      idx >= 0
        ? activeSub.lastData.map((d) => (d.id === id ? { ...d, ...data, id } : d))
        : [{ ...data, id }, ...activeSub.lastData];
    activeSub.lastData = updated;
    activeSub.listeners.forEach((l) => {
      try {
        l(updated);
      } catch {}
    });
  }

  try {
    await runWithRetry(async () => {
      await setDoc(doc(db, collectionName, id), data, { merge: true });
    });
  } catch (error) {
    if (isQuotaOrRateLimitError(error) || collectionName === "correspondence") {
      console.warn(`[FirestoreService] Set ${path} in local cache.`);
      return;
    }
    if (prevCache) {
      saveToLocalCache(collectionName, prevCache);
    }
    if (activeSub && prevLastData) {
      activeSub.lastData = prevLastData;
      activeSub.listeners.forEach((l) => {
        try {
          l(prevLastData);
        } catch {}
      });
    }
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

interface SharedSubscriptionEntry {
  unsubscribe: () => void;
  listeners: Set<(items: any[]) => void>;
  lastData: any[] | null;
  cleanupTimer: any;
}

const sharedSubscriptions = new Map<string, SharedSubscriptionEntry>();

let lastTrackedUid: string | null | undefined = undefined;
if (auth) {
  onAuthStateChanged(auth, (user) => {
    const nextUid = user?.uid ?? null;
    if (lastTrackedUid !== undefined && lastTrackedUid !== nextUid) {
      for (const [col, entry] of sharedSubscriptions.entries()) {
        if (entry.cleanupTimer) clearTimeout(entry.cleanupTimer);
        try {
          entry.unsubscribe();
        } catch {
          // ignore
        }
        sharedSubscriptions.delete(col);
      }
    }
    lastTrackedUid = nextUid;
  });
}

/**
 * Real-time collection subscription listener with listener reuse,
 * multicast broadcasting, persistent local caching, query limits, and grace-period cleanup.
 */
export function subscribeToCollection<T>(collectionName: string, callback: (items: T[]) => void): () => void {
  let entry = sharedSubscriptions.get(collectionName);

  if (!entry) {
    const colRef = collection(db, collectionName);
    let q = query(colRef);
    if (collectionName === "activityLogs") {
      q = query(colRef, orderBy("timestamp", "desc"), limit(100));
    } else if (collectionName === "notices" || collectionName === "news") {
      q = query(colRef, orderBy("date", "desc"), limit(60));
    }

    const listeners = new Set<(items: any[]) => void>();
    listeners.add(callback as (items: any[]) => void);

    // Initial seed from local cache to provide instant 0-latency UI & offline resiliency
    const cachedSeed = getFromLocalCache<T>(collectionName);

    const newEntry: SharedSubscriptionEntry = {
      unsubscribe: () => {},
      listeners,
      lastData: cachedSeed,
      cleanupTimer: null,
    };

    if (cachedSeed && cachedSeed.length > 0) {
      try {
        callback(cachedSeed);
      } catch (e) {
        console.warn(`[FirestoreService] Initial cache dispatch error on ${collectionName}:`, e);
      }
    }

    let unsubscribeSnapshot = () => {};
    try {
      unsubscribeSnapshot = onSnapshot(
        q,
        (snapshot) => {
          const items: T[] = snapshot.docs.map((d) => ({
            ...d.data(),
            id: d.id,
          } as any));
          newEntry.lastData = items;
          saveToLocalCache(collectionName, items);

          // Broadcast to all active listeners
          newEntry.listeners.forEach((listener) => {
            try {
              listener(items);
            } catch (err) {
              console.warn(`[FirestoreService] Listener error on ${collectionName}:`, err);
            }
          });
        },
        (error) => {
          const isPermissionErr =
            error?.code === "permission-denied" ||
            error?.message?.toLowerCase().includes("permission") ||
            error?.message?.toLowerCase().includes("insufficient");

          const isQuota = isQuotaOrRateLimitError(error);

          if (isPermissionErr) {
            if (collectionName === "gallery") {
              try {
                const approvedQuery = query(colRef, where("status", "in", ["Approved", "approved"]));
                newEntry.unsubscribe = onSnapshot(
                  approvedQuery,
                  (approvedSnap) => {
                    const approvedItems: T[] = approvedSnap.docs.map((d) => ({
                      ...d.data(),
                      id: d.id,
                    } as any));
                    newEntry.lastData = approvedItems;
                    saveToLocalCache(collectionName, approvedItems);
                    newEntry.listeners.forEach((listener) => {
                      try { listener(approvedItems); } catch {}
                    });
                  },
                  () => {
                    const fallbackData = newEntry.lastData || getFromLocalCache<T>(collectionName) || [];
                    newEntry.listeners.forEach((listener) => {
                      try { listener(fallbackData); } catch {}
                    });
                  }
                );
                return;
              } catch {
                // fall through to cached fallback
              }
            }
            console.warn(
              `[FirestoreService] Restricted collection subscription on '${collectionName}' (insufficient permissions or auth initializing). Using cached fallback.`
            );
            // Evict dead terminated listener so subsequent mounts re-subscribe once auth/rules settle
            sharedSubscriptions.delete(collectionName);
            const fallbackData = newEntry.lastData || getFromLocalCache<T>(collectionName) || [];
            newEntry.listeners.forEach((listener) => {
              try { listener(fallbackData); } catch {}
            });
          } else if (isQuota) {
            console.warn(
              `[FirestoreService] Firestore daily read quota reached for '${collectionName}'. Serving from local cache.`
            );
            const fallbackData = newEntry.lastData || getFromLocalCache<T>(collectionName) || [];
            newEntry.lastData = fallbackData;
            newEntry.listeners.forEach((listener) => {
              try { listener(fallbackData); } catch {}
            });
          } else {
            console.warn(`[FirestoreService] Real-time subscription issue on ${collectionName}:`, error?.message || error);
            const fallbackData = newEntry.lastData || getFromLocalCache<T>(collectionName) || [];
            newEntry.lastData = fallbackData;
            newEntry.listeners.forEach((listener) => {
              try { listener(fallbackData); } catch {}
            });
          }
        }
      );
    } catch (subscribeErr: any) {
      if (isQuotaOrRateLimitError(subscribeErr)) {
        console.warn(`[FirestoreService] Could not establish onSnapshot for '${collectionName}' due to quota. Using local cache.`);
      } else {
        console.warn(`[FirestoreService] onSnapshot setup issue for '${collectionName}':`, subscribeErr?.message || subscribeErr);
      }
      const fallbackData = newEntry.lastData || getFromLocalCache<T>(collectionName) || [];
      newEntry.lastData = fallbackData;
      newEntry.listeners.forEach((listener) => {
        try { listener(fallbackData); } catch {}
      });
    }

    newEntry.unsubscribe = unsubscribeSnapshot;
    sharedSubscriptions.set(collectionName, newEntry);
  } else {
    // Cancel pending teardown if subscriber arrived during grace period
    if (entry.cleanupTimer) {
      clearTimeout(entry.cleanupTimer);
      entry.cleanupTimer = null;
    }

    entry.listeners.add(callback as (items: any[]) => void);

    // Instant data delivery if already cached (zero network latency / 0 reads)
    if (entry.lastData !== null) {
      try {
        callback(entry.lastData as T[]);
      } catch (err) {
        console.warn(`[FirestoreService] Cached replay callback error on ${collectionName}:`, err);
      }
    }
  }

  // Return unregister callback for this specific subscriber
  return () => {
    const currentEntry = sharedSubscriptions.get(collectionName);
    if (!currentEntry) return;

    currentEntry.listeners.delete(callback as (items: any[]) => void);

    // If no more listeners remain, keep connection alive for 6s grace period to survive route transitions
    if (currentEntry.listeners.size === 0) {
      if (currentEntry.cleanupTimer) {
        clearTimeout(currentEntry.cleanupTimer);
      }
      currentEntry.cleanupTimer = setTimeout(() => {
        if (currentEntry.listeners.size === 0) {
          try {
            currentEntry.unsubscribe();
          } catch {}
          sharedSubscriptions.delete(collectionName);
        }
      }, 6000);
    }
  };
}
