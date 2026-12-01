import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../../firebase";
import { TrashItem } from "../../types";
import { generateId, subscribeToCollection, deleteDocument } from "./firestore";
import { logActivity } from "./audit";
import { removeCadetAchievements } from "./achievements";

function sanitizeForFirestore(value: any): any {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForFirestore(item)).filter((item) => item !== undefined);
  }
  if (value && typeof value === "object") {
    const cleaned: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        cleaned[k] = sanitizeForFirestore(v);
      }
    }
    return cleaned;
  }
  return value;
}

/**
 * Moves an existing document to the Recycle Bin (trash collection) without permanent loss
 */
export async function softDeleteRecord(
  collectionName: string,
  recordId: string,
  title: string,
  data: any,
  userEmail: string,
  userId: string
): Promise<string | undefined> {
  const path = `trash/${recordId}`;
  try {
    const trashId = generateId("tr");
    const sanitizedData = sanitizeForFirestore({ ...(data || {}), id: recordId });
    const trashItem: TrashItem = {
      id: trashId,
      type: collectionName as any,
      title: title || "Unnamed Record",
      deletedAt: new Date().toISOString(),
      data: sanitizedData
    };

    // 1. Write to Trash collection
    await setDoc(doc(db, "trash", trashId), trashItem);

    // 2. Delete original document and sync local cache/shared subscriptions
    try {
      await deleteDocument(collectionName, recordId);
    } catch (deleteErr) {
      await deleteDoc(doc(db, "trash", trashId)).catch(() => {});
      throw deleteErr;
    }

    // 3. If deleting a cadet/member, soft-delete all related achievements and linked application records
    if (collectionName === "cadets" || collectionName === "members") {
      await removeCadetAchievements(recordId, true, userEmail, userId);
      await removeLinkedApplications(recordId, data, true, userEmail, userId);
    }

    // 4. Log Audit Activity
    await logActivity(
      userId,
      userEmail,
      "Soft Delete Record",
      collectionName,
      recordId,
      `Soft-deleted ${collectionName} item: "${title}"`
    );

    return trashId;
  } catch (error) {
    console.warn("[RecycleBin] Soft-delete failed:", error);
    throw error;
  }
}

/**
 * Deletes or soft-deletes any application dossier linked to a decommissioned cadet record
 */
async function removeLinkedApplications(
  cadetId: string,
  cadetData: any,
  softDelete: boolean = true,
  userEmail: string,
  userId: string
): Promise<void> {
  try {
    const appsToProcess = new Map<string, any>();

    // 1. Match by cadetId field
    const q1 = query(collection(db, "applications"), where("cadetId", "==", cadetId));
    const snap1 = await getDocs(q1);
    snap1.forEach((d) => appsToProcess.set(d.id, { ...d.data(), id: d.id }));

    // 2. Match by linkedCadetId field
    const q2 = query(collection(db, "applications"), where("linkedCadetId", "==", cadetId));
    const snap2 = await getDocs(q2);
    snap2.forEach((d) => appsToProcess.set(d.id, { ...d.data(), id: d.id }));

    // 3. Match by direct applicationId stored on cadet document
    if (cadetData?.applicationId && !appsToProcess.has(cadetData.applicationId)) {
      try {
        const appDoc = await getDoc(doc(db, "applications", cadetData.applicationId));
        if (appDoc.exists()) {
          appsToProcess.set(appDoc.id, { ...appDoc.data(), id: appDoc.id });
        }
      } catch {}
    }

    // 4. Match by cadet email if present
    const cleanEmail = cadetData?.email?.toLowerCase()?.trim();
    if (cleanEmail) {
      const q3 = query(collection(db, "applications"), where("email", "==", cleanEmail));
      const snap3 = await getDocs(q3);
      snap3.forEach((d) => appsToProcess.set(d.id, { ...d.data(), id: d.id }));
    }

    for (const [appId, appData] of appsToProcess.entries()) {
      if (softDelete) {
        const trashId = generateId("tr");
        const trashItem: TrashItem = {
          id: trashId,
          type: "applications" as any,
          title: `Admission Application: ${appData.fullName || "Cadet"} (${cadetId})`,
          deletedAt: new Date().toISOString(),
          data: { ...appData, id: appId, cadetId, linkedCadetId: cadetId }
        };
        await setDoc(doc(db, "trash", trashId), trashItem);
      }
      await deleteDoc(doc(db, "applications", appId));

      await logActivity(
        userId,
        userEmail,
        "Cascade Delete Application",
        "applications",
        appId,
        `Deleted linked application for decommissioned cadet dossier ${cadetId} ("${appData.fullName || appId}")`
      );
    }
  } catch (err) {
    console.warn(`[RecycleBin] Error removing linked applications for cadet ${cadetId}:`, err);
  }
}

/**
 * Restores a soft-deleted item from the trash collection back into its original collection
 */
export async function restoreRecordFromTrash(
  trashId: string,
  userEmail: string,
  userId: string
): Promise<string | undefined> {
  const path = `trash/${trashId}`;
  try {
    const trashDocRef = doc(db, "trash", trashId);
    const trashSnap = await getDoc(trashDocRef);

    if (!trashSnap.exists()) {
      throw new Error("Target trash record no longer exists.");
    }

    const trashItem = trashSnap.data() as TrashItem;
    const { type, data } = trashItem;
    const originalId = data.id || generateId("rec");

    // 1. Restore to original collection
    await setDoc(doc(db, type, originalId), data);

    // 2. Remove from Trash
    await deleteDoc(trashDocRef);

    // 3. If restoring a cadet, also restore any soft-deleted achievements and linked applications belonging to this cadet
    if ((type as string) === "cadets" || (type as string) === "cadet" || (type as string) === "members") {
      try {
        const trashSnapAll = await getDocs(collection(db, "trash"));
        for (const trDoc of trashSnapAll.docs) {
          const item = trDoc.data();
          if (item.type === "achievements" && item.data) {
            const achData = item.data;
            if (achData.memberId === originalId || achData.recipientId === originalId || achData.cadetId === originalId) {
              await restoreRecordFromTrash(trDoc.id, userEmail, userId).catch(() => {});
            }
          } else if (item.type === "applications" && item.data) {
            const appData = item.data;
            if (
              appData.cadetId === originalId ||
              appData.linkedCadetId === originalId ||
              (data.applicationId && appData.id === data.applicationId) ||
              (data.email && appData.email && appData.email.toLowerCase().trim() === data.email.toLowerCase().trim())
            ) {
              await restoreRecordFromTrash(trDoc.id, userEmail, userId).catch(() => {});
            }
          }
        }
      } catch (err) {
        console.warn("Failed restoring cadet achievements/applications from trash:", err);
      }
    }

    // 4. Log Audit Activity
    await logActivity(
      userId,
      userEmail,
      "Restore Record",
      type,
      originalId,
      `Restored ${type} item: "${trashItem.title}" from Recycle Bin`
    );

    return originalId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Permanently purges a record from the trash collection
 */
export async function permanentPurgeRecord(
  trashId: string,
  userEmail: string,
  userId: string
): Promise<void> {
  const path = `trash/${trashId}`;
  try {
    const trashDocRef = doc(db, "trash", trashId);
    let trashItem: TrashItem | null = null;
    try {
      const trashSnap = await getDoc(trashDocRef);
      if (trashSnap.exists()) {
        trashItem = trashSnap.data() as TrashItem;
      }
    } catch (getErr) {
      console.warn(`[RecycleBinService] Error reading trash doc prior to purge:`, getErr);
    }

    // Always unconditionally delete from Firestore trash collection
    await deleteDoc(trashDocRef);

    // If purging a cadet, also purge any related achievement and application trash items
    if (
      trashItem &&
      ((trashItem.type as string) === "cadets" ||
        (trashItem.type as string) === "cadet" ||
        (trashItem.type as string) === "members")
    ) {
      const cadetId = trashItem.data?.id;
      if (cadetId) {
        try {
          const trashSnapAll = await getDocs(collection(db, "trash"));
          for (const trDoc of trashSnapAll.docs) {
            const item = trDoc.data();
            if (item.type === "achievements" && item.data) {
              const achData = item.data;
              if (achData.memberId === cadetId || achData.recipientId === cadetId || achData.cadetId === cadetId) {
                await deleteDoc(doc(db, "trash", trDoc.id)).catch(() => {});
              }
            } else if (item.type === "applications" && item.data) {
              const appData = item.data;
              if (appData.cadetId === cadetId || appData.linkedCadetId === cadetId) {
                await deleteDoc(doc(db, "trash", trDoc.id)).catch(() => {});
              }
            }
          }
        } catch (e) {
          console.warn("Failed purging cadet related achievement/application trash items:", e);
        }
      }
    }

    // Log Audit Activity safely
    const itemTitle = trashItem?.title || trashId;
    const itemType = trashItem?.type || "Trash";
    const targetDocId = trashItem?.data?.id || trashId;

    await logActivity(
      userId,
      userEmail,
      "Permanent Purge",
      itemType,
      targetDocId,
      `Permanently purged ${itemType} item: "${itemTitle}" from physical memory`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Real-time subscription to Recycle Bin trash items
 */
export function subscribeToTrash(callback: (items: TrashItem[]) => void): () => void {
  return subscribeToCollection<TrashItem>("trash", callback);
}

export const recycleBinService = {
  softDelete: softDeleteRecord,
  restore: restoreRecordFromTrash,
  permanentPurge: permanentPurgeRecord,
  subscribe: subscribeToTrash
};
