import React from "react";
import {
  Plus,
  Image as ImageIcon,
  Trash2,
  Edit,
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  AlertTriangle,
  Loader2,
  X,
  Eye,
  UploadCloud,
  FolderKanban,
  Tent,
  Cloud,
  HardDrive,
  ExternalLink,
  CheckCircle2,
  Check,
  XCircle,
  Clock,
  User as UserIcon,
  ShieldCheck,
  Mail,
  Hash,
} from "lucide-react";
import {
  subscribeToCollection,
  createDocument,
  updateDocument,
  deleteDocument,
  softDeleteRecord,
  removeLocalCacheItem,
  updateLocalCacheItem,
  generateId,
  logActivity,
} from "../../firebaseService";
import { auth, uploadFileToStorage } from "../../firebase";
import { validateImageFile } from "../../utils/fileValidation";
import {
  authService,
  getGoogleAccessToken,
  isGoogleDriveConnected,
  isSuperAdminOnly,
} from "../../services/auth";
import { apiUrl, parseApiJson } from "../../utils/apiClient";
import { User } from "../../types";

interface GalleryCMSProps {
  onRefresh: () => void;
  currentUser?: User | null;
}

interface ToastMessage {
  id: string;
  message: string;
  type: "success" | "error" | "info";
}

interface ConfirmConfig {
  title: string;
  message: string;
  onConfirm: () => void;
}

function normalizeStatus(raw?: string): "Pending" | "Approved" | "Rejected" {
  const clean = (raw || "").toLowerCase().trim();
  if (clean === "pending") return "Pending";
  if (clean === "rejected") return "Rejected";
  return "Approved";
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Renders either a public Gallery image URL or an authenticated proxy preview
 * for private Pending/Rejected guest submissions stored in Google Drive.
 */
function GalleryMediaImage({
  item,
  alt,
  className,
}: {
  item: any;
  alt: string;
  className: string;
}) {
  const status = normalizeStatus(item.status);
  const directUrl = item.publicImageUrl || item.imageUrl || "";
  const needsPrivateProxy = item._source === "submission" && status !== "Approved";

  const [blobUrl, setBlobUrl] = React.useState<string>("");
  const [loadingProxy, setLoadingProxy] = React.useState<boolean>(needsPrivateProxy);
  const [proxyError, setProxyError] = React.useState<string | null>(null);
  const [imgError, setImgError] = React.useState<boolean>(false);

  React.useEffect(() => {
    setImgError(false);
  }, [directUrl, blobUrl, item.id]);

  React.useEffect(() => {
    if (!needsPrivateProxy) {
      setBlobUrl("");
      setLoadingProxy(false);
      setProxyError(null);
      return;
    }

    let cancelled = false;
    let createdObjectUrl = "";

    const loadPrivatePreview = async () => {
      setLoadingProxy(true);
      setProxyError(null);
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) {
          throw new Error("Admin sign-in required for private preview.");
        }
        const headers: Record<string, string> = {
          "X-Firebase-Auth": idToken,
        };
        const driveToken = getGoogleAccessToken();
        if (driveToken) {
          headers["Authorization"] = `Bearer ${driveToken}`;
        }

        const res = await fetch(
          apiUrl(`/api/gallery/submissions/${encodeURIComponent(item.id)}/preview`),
          { headers }
        );
        const contentType = (res.headers.get("content-type") || "").toLowerCase();
        if (!res.ok) {
          await parseApiJson(res, `Preview unavailable (${res.status})`);
        }
        if (contentType.includes("text/html") || !contentType.startsWith("image/")) {
          throw new Error("Backend API connection required for private preview.");
        }
        const blob = await res.blob();
        createdObjectUrl = URL.createObjectURL(blob);
        if (!cancelled) {
          setBlobUrl(createdObjectUrl);
        } else {
          URL.revokeObjectURL(createdObjectUrl);
        }
      } catch (err: any) {
        if (!cancelled) {
          setProxyError(err?.message || "Private preview unavailable");
        }
      } finally {
        if (!cancelled) {
          setLoadingProxy(false);
        }
      }
    };

    loadPrivatePreview();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        try {
          URL.revokeObjectURL(createdObjectUrl);
        } catch {
          // ignore
        }
      }
    };
  }, [item.id, item.driveFileId, needsPrivateProxy]);

  if (!needsPrivateProxy) {
    if (!directUrl || imgError) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-slate-400 bg-slate-950">
          <ImageIcon className="h-7 w-7 mb-1 opacity-50" />
          <span className="font-mono text-[9px] uppercase">
            {imgError ? "Preview Unavailable" : "No Preview URL"}
          </span>
        </div>
      );
    }
    return (
      <img
        src={directUrl}
        alt={alt}
        className={className}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
      />
    );
  }

  if (loadingProxy) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-amber-400/80 bg-slate-950">
        <Loader2 className="h-5 w-5 animate-spin mb-1.5" />
        <span className="font-mono text-[9px] uppercase tracking-wider">Loading Private Drive Asset</span>
      </div>
    );
  }

  if (proxyError || !blobUrl || imgError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center text-slate-400 bg-slate-950">
        <Cloud className="h-6 w-6 mb-1.5 text-amber-500/60" />
        <span className="font-mono text-[9px] leading-tight text-slate-300 max-w-[190px]">
          {proxyError || "Private Drive asset unavailable"}
        </span>
      </div>
    );
  }

  return <img src={blobUrl} alt={alt} className={className} onError={() => setImgError(true)} />;
}

export default function GalleryCMS({ onRefresh, currentUser }: GalleryCMSProps) {
  const isSuperAdmin = isSuperAdminOnly(currentUser?.role);
  const reviewerEmail = currentUser?.email || auth.currentUser?.email || "Staff";
  const reviewerId = currentUser?.id || auth.currentUser?.uid || "staff";

  const [galleryDocs, setGalleryDocs] = React.useState<any[]>([]);
  const [submissionDocs, setSubmissionDocs] = React.useState<any[]>([]);
  const [events, setEvents] = React.useState<any[]>([]);
  const [camps, setCamps] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [showForm, setShowForm] = React.useState(false);
  const [editingPhoto, setEditingPhoto] = React.useState<any | null>(null);

  // Search, Filters, Sorting, Selection, Pagination
  const [searchTerm, setSearchTerm] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"All" | "Pending" | "Approved" | "Rejected">("All");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("All");
  const [sortBy, setSortBy] = React.useState<"date" | "title" | "category">("date");
  const [sortOrder, setSortOrder] = React.useState<"asc" | "desc">("desc");
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [currentPage, setCurrentPage] = React.useState(1);
  const [itemsPerPage] = React.useState(6);
  const [moderatingId, setModeratingId] = React.useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = React.useState<string>("");

  // Image Lightbox state
  const [lightboxPhoto, setLightboxPhoto] = React.useState<any | null>(null);

  // Toast & Confirm state
  const [toasts, setToasts] = React.useState<ToastMessage[]>([]);
  const [confirmDialog, setConfirmDialog] = React.useState<ConfirmConfig | null>(null);
  const [confirmBusy, setConfirmBusy] = React.useState(false);

  // Drag & drop highlight state & upload progress
  const [isDragActive, setIsDragActive] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState<number | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Batch moderation & Bulk Reject Modal state
  const [batchProgress, setBatchProgress] = React.useState<{
    action: string;
    completed: number;
    total: number;
  } | null>(null);
  const [showBulkRejectModal, setShowBulkRejectModal] = React.useState(false);
  const [bulkRejectReason, setBulkRejectReason] = React.useState("");

  // Google Drive Integration State (Super Admin controls, server health check for staff queue)
  const [driveConnected, setDriveConnected] = React.useState<boolean>(isGoogleDriveConnected());
  const [connectingDrive, setConnectingDrive] = React.useState<boolean>(false);

  const checkDriveStatus = React.useCallback(async () => {
    try {
      const localToken = getGoogleAccessToken();
      const headers: Record<string, string> = {};
      if (localToken) {
        headers["Authorization"] = `Bearer ${localToken}`;
      }
      const res = await fetch(apiUrl("/api/drive/status?verify=1"), { headers });
      if (res.ok) {
        const data = await parseApiJson<any>(res).catch(() => ({}));
        setDriveConnected(Boolean(data.connected));
        return;
      }
    } catch {
      // ignore
    }
    setDriveConnected(isGoogleDriveConnected());
  }, []);

  React.useEffect(() => {
    checkDriveStatus();
    window.addEventListener("focus", checkDriveStatus);
    return () => window.removeEventListener("focus", checkDriveStatus);
  }, [checkDriveStatus]);

  const showToast = (message: string, type: "success" | "error" | "info" = "success") => {
    const id = generateId("tst");
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const handleConnectDrive = async () => {
    setConnectingDrive(true);
    try {
      const token = await authService.requestGoogleDriveAuthorization();
      if (token) {
        setDriveConnected(true);
        showToast("Google Drive connected for community archive & official uploads.", "success");
      } else {
        showToast("Google Drive authorization was not granted.", "error");
      }
    } catch (err: any) {
      showToast(`Drive connection note: ${err?.message || "Popup closed or cancelled"}`, "error");
    } finally {
      setConnectingDrive(false);
    }
  };

  // Form State
  const [form, setForm] = React.useState({
    title: "",
    imageUrl: "",
    category: "Drill",
    description: "",
    uploaderName: "",
    eventId: "",
    campId: "",
  });

  React.useEffect(() => {
    setLoading(true);
    const unsubGallery = subscribeToCollection<any>("gallery", (data) => {
      setGalleryDocs(data || []);
      setLoading(false);
    });
    const unsubSubmissions = subscribeToCollection<any>("gallery_submissions", (data) => {
      setSubmissionDocs(data || []);
      setLoading(false);
    });
    const unsubEvents = subscribeToCollection<any>("events", (data) => {
      setEvents(data || []);
    });
    const unsubCamps = subscribeToCollection<any>("camps", (data) => {
      setCamps(data || []);
    });
    return () => {
      unsubGallery();
      unsubSubmissions();
      unsubEvents();
      unsubCamps();
    };
  }, []);

  // Merge guest submissions + official gallery documents without double-counting approved guest submissions
  const photos = React.useMemo(() => {
    const publishedGalleryIdsFromSubmissions = new Set(
      submissionDocs
        .map((s) => s.publishedGalleryId)
        .filter((v): v is string => typeof v === "string" && v.length > 0)
    );

    const normalizedSubmissions = submissionDocs.map((s) => ({
      ...s,
      _source: "submission" as const,
      uploaderName: s.contributorName || s.uploaderName || "Community Contributor",
      imageUrl: s.publicImageUrl || "",
      date: s.submittedAt ? String(s.submittedAt).split("T")[0] : s.date || "",
      status: normalizeStatus(s.status),
    }));

    const standaloneGalleryDocs = galleryDocs
      .filter((g) => !g.submissionId && !publishedGalleryIdsFromSubmissions.has(g.id))
      .map((g) => ({
        ...g,
        _source: "gallery" as const,
        status: normalizeStatus(g.status),
      }));

    return [...normalizedSubmissions, ...standaloneGalleryDocs];
  }, [submissionDocs, galleryDocs]);

  const handleStartEdit = (photo: any) => {
    setEditingPhoto(photo);
    setForm({
      title: photo.title || "",
      imageUrl: photo.publicImageUrl || photo.imageUrl || "",
      category: photo.category || "Drill",
      description: photo.description || "",
      uploaderName: photo.uploaderName || photo.contributorName || "",
      eventId: photo.eventId || "",
      campId: photo.campId || "",
    });
    setShowForm(true);
    showToast(`Loaded photo "${photo.title}" for editing`, "info");
  };

  const handleCancelEdit = () => {
    setEditingPhoto(null);
    setForm({
      title: "",
      imageUrl: "",
      category: "Drill",
      description: "",
      uploaderName: "",
      eventId: "",
      campId: "",
    });
  };

  const handleCreateOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title || (!form.imageUrl && editingPhoto?._source !== "submission")) {
      showToast("Please provide at least a title and image URL link.", "error");
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      const uploaderValue = form.uploaderName.trim() || reviewerEmail || "UGC BNCC Command";
      if (editingPhoto) {
        if (editingPhoto._source === "submission") {
          await updateDocument("gallery_submissions", editingPhoto.id, {
            title: form.title,
            category: form.category,
            description: form.description,
          });
          if (editingPhoto.publishedGalleryId) {
            await updateDocument("gallery", editingPhoto.publishedGalleryId, {
              title: form.title,
              category: form.category,
              description: form.description,
            });
          }
        } else {
          await updateDocument("gallery", editingPhoto.id, {
            ...form,
            uploaderName: uploaderValue,
            status: editingPhoto.status || "Approved",
          });
        }
        await logActivity(
          reviewerId,
          reviewerEmail,
          "UPDATE_GALLERY_PHOTO",
          editingPhoto._source === "submission" ? "gallery_submissions" : "gallery",
          editingPhoto.id,
          `Updated gallery photo "${form.title}"`
        );
        showToast("Gallery photo entry updated successfully!", "success");
      } else {
        const id = generateId("gal");
        await createDocument(
          "gallery",
          {
            ...form,
            uploaderName: uploaderValue,
            status: "Approved",
            reviewedBy: reviewerEmail,
            reviewedAt: nowIso,
            date: nowIso.split("T")[0],
            createdAt: nowIso,
            id,
          },
          id
        );
        await logActivity(
          reviewerId,
          reviewerEmail,
          "CREATE_GALLERY_PHOTO",
          "gallery",
          id,
          `Published official gallery photo "${form.title}"`
        );
        showToast("Gallery photo published directly!", "success");
      }
      handleCancelEdit();
      setShowForm(false);
      onRefresh();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  const executeServerModeration = async (
    photo: any,
    action: "approve" | "reject" | "delete",
    reason?: string
  ) => {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) {
      throw new Error("Administrator session required.");
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Firebase-Auth": idToken,
    };
    const driveToken = getGoogleAccessToken();
    if (driveToken) {
      headers["Authorization"] = `Bearer ${driveToken}`;
    }

    const res = await fetch(
      apiUrl(`/api/gallery/submissions/${encodeURIComponent(photo.id)}/moderate`),
      {
        method: "POST",
        headers,
        body: JSON.stringify({ action, reason }),
      }
    );

    return await parseApiJson<any>(res, `Moderation failed (HTTP ${res.status})`);
  };

  const removeSubmissionFromLocalState = (photo: any) => {
    const publishedId =
      String(photo.publishedGalleryId || "").trim() ||
      `gal_${String(photo.id).replace(/^sub_/, "")}`;
    removeLocalCacheItem("gallery_submissions", photo.id);
    removeLocalCacheItem("gallery", publishedId);
    setSubmissionDocs((prev) => prev.filter((s) => s.id !== photo.id));
    setGalleryDocs((prev) => prev.filter((g) => g.id !== publishedId));
    setSelectedIds((prev) => prev.filter((item) => item !== photo.id));
    if (lightboxPhoto?.id === photo.id) {
      setLightboxPhoto(null);
    }
  };

  const deleteSubmissionWithFallback = async (photo: any) => {
    try {
      await executeServerModeration(photo, "delete");
    } catch (serverErr: any) {
      // Fallback to direct Firestore deletion for Admin/Moderator when server/Drive is unreachable
      const publishedId =
        String(photo.publishedGalleryId || "").trim() ||
        `gal_${String(photo.id).replace(/^sub_/, "")}`;
      try {
        await deleteDocument("gallery_submissions", photo.id);
        await deleteDocument("gallery", publishedId).catch(() => {});
        await logActivity(
          reviewerId,
          reviewerEmail,
          "DELETE_GUEST_GALLERY_SUBMISSION",
          "gallery_submissions",
          photo.id,
          `Deleted guest submission ${photo.referenceNumber || photo.id} ("${photo.title}")`
        ).catch(() => {});
      } catch {
        throw serverErr;
      }
    }
    removeSubmissionFromLocalState(photo);
  };

  const handleApprovePhoto = async (photo: any) => {
    setModeratingId(photo.id);
    try {
      if (photo._source === "submission") {
        const result = await executeServerModeration(photo, "approve");
        const updatedPatch = {
          status: "approved",
          publishedGalleryId: result.publishedGalleryId,
          publicImageUrl: result.publicImageUrl,
          reviewedBy: result.reviewedBy,
          reviewedAt: result.reviewedAt,
          driveFolderPath: "UGC BNCC/Public/Gallery",
        };
        updateLocalCacheItem("gallery_submissions", photo.id, updatedPatch);
        setSubmissionDocs((prev) =>
          prev.map((s) => (s.id === photo.id ? { ...s, ...updatedPatch } : s))
        );
        if (lightboxPhoto?.id === photo.id) {
          setLightboxPhoto({
            ...photo,
            ...updatedPatch,
            status: "Approved",
            imageUrl: result.publicImageUrl,
          });
        }
        showToast(`"${photo.title}" moved to Public Gallery on Google Drive and published!`, "success");
      } else {
        const nowIso = new Date().toISOString();
        await updateDocument("gallery", photo.id, {
          status: "Approved",
          reviewedBy: reviewerEmail,
          reviewedAt: nowIso,
        });
        await logActivity(
          reviewerId,
          reviewerEmail,
          "APPROVE_GALLERY_PHOTO",
          "gallery",
          photo.id,
          `Approved & published visitor upload "${photo.title}" by ${photo.uploaderName || "Visitor"}`
        );
        if (lightboxPhoto?.id === photo.id) {
          setLightboxPhoto({ ...photo, status: "Approved", reviewedBy: reviewerEmail, reviewedAt: nowIso });
        }
        showToast(`"${photo.title}" approved and published to the public gallery!`, "success");
      }
      onRefresh();
    } catch (err: any) {
      showToast(err?.message || "Failed to approve photo.", "error");
    } finally {
      setModeratingId(null);
    }
  };

  const handleRejectPhoto = async (photo: any, reason?: string) => {
    setModeratingId(photo.id);
    try {
      if (photo._source === "submission") {
        const result = await executeServerModeration(photo, "reject", reason);
        const publishedId =
          String(photo.publishedGalleryId || "").trim() ||
          `gal_${String(photo.id).replace(/^sub_/, "")}`;
        const rejectedPatch: Record<string, any> = {
          status: "rejected",
          reviewedBy: result.reviewedBy || reviewerEmail,
          reviewedAt: result.reviewedAt || new Date().toISOString(),
          publishedGalleryId: "",
          publicImageUrl: "",
        };
        if (reason?.trim()) {
          rejectedPatch.rejectionReason = reason.trim();
        }
        if (result.driveSynced) {
          rejectedPatch.driveFolderPath = "UGC BNCC/Community Submissions/Rejected";
        }
        updateLocalCacheItem("gallery_submissions", photo.id, rejectedPatch);
        removeLocalCacheItem("gallery", publishedId);
        setSubmissionDocs((prev) =>
          prev.map((s) => (s.id === photo.id ? { ...s, ...rejectedPatch } : s))
        );
        setGalleryDocs((prev) => prev.filter((g) => g.id !== publishedId));
        if (lightboxPhoto?.id === photo.id) {
          setLightboxPhoto({
            ...photo,
            ...rejectedPatch,
            status: "Rejected",
          });
        }
        setRejectionReason("");
        showToast(
          result.driveSynced
            ? `"${photo.title}" rejected and kept private in Community Submissions/Rejected.`
            : `"${photo.title}" marked as Rejected and removed from pending queue.`,
          "info"
        );
      } else {
        const nowIso = new Date().toISOString();
        await updateDocument("gallery", photo.id, {
          status: "Rejected",
          reviewedBy: reviewerEmail,
          reviewedAt: nowIso,
        });
        await logActivity(
          reviewerId,
          reviewerEmail,
          "REJECT_GALLERY_PHOTO",
          "gallery",
          photo.id,
          `Rejected visitor upload "${photo.title}" by ${photo.uploaderName || "Visitor"}`
        );
        setGalleryDocs((prev) =>
          prev.map((g) =>
            g.id === photo.id ? { ...g, status: "Rejected", reviewedBy: reviewerEmail, reviewedAt: nowIso } : g
          )
        );
        if (lightboxPhoto?.id === photo.id) {
          setLightboxPhoto({ ...photo, status: "Rejected", reviewedBy: reviewerEmail, reviewedAt: nowIso });
        }
        showToast(`"${photo.title}" marked as Rejected and hidden from public gallery.`, "info");
      }
      onRefresh();
    } catch (err: any) {
      showToast(err?.message || "Failed to reject photo.", "error");
    } finally {
      setModeratingId(null);
    }
  };

  const handleDuplicate = async (photo: any) => {
    if (photo._source === "submission" && normalizeStatus(photo.status) !== "Approved") {
      showToast("Approve a guest submission before duplicating into official gallery.", "info");
      return;
    }
    try {
      const id = generateId("gal");
      const duplicateData = {
        title: `${photo.title} (Copy)`,
        imageUrl: photo.publicImageUrl || photo.imageUrl,
        category: photo.category,
        description: photo.description || "",
        uploaderName: photo.uploaderName || reviewerEmail,
        status: "Approved",
        date: photo.date || new Date().toISOString().split("T")[0],
        createdAt: new Date().toISOString(),
        id,
      };
      await createDocument("gallery", duplicateData, id);
      showToast(`Duplicated "${photo.title}" successfully`, "success");
      onRefresh();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  const handleDelete = (photo: any) => {
    const isGuestSub = photo._source === "submission";
    setConfirmDialog({
      title: isGuestSub ? "Delete Guest Submission" : "Soft Delete Photo Asset",
      message: isGuestSub
        ? `Permanently delete guest submission "${photo.title}" (${photo.referenceNumber || photo.id}) from moderation records (and Google Drive if connected)?`
        : `Are you sure you want to move photo "${photo.title}" to the Recycle Bin?`,
      onConfirm: async () => {
        setConfirmBusy(true);
        try {
          if (isGuestSub) {
            await deleteSubmissionWithFallback(photo);
            showToast(`Deleted submission "${photo.title}".`, "success");
          } else {
            await softDeleteRecord(
              "gallery",
              photo.id,
              photo.title,
              photo,
              auth.currentUser?.email || "admin@ugcbncc.org",
              auth.currentUser?.uid || "admin"
            );
            removeLocalCacheItem("gallery", photo.id);
            setGalleryDocs((prev) => prev.filter((g) => g.id !== photo.id));
            setSelectedIds((prev) => prev.filter((item) => item !== photo.id));
            if (lightboxPhoto?.id === photo.id) {
              setLightboxPhoto(null);
            }
            showToast(`Moved "${photo.title}" to Recycle Bin`, "success");
          }
          onRefresh();
        } catch (err: any) {
          showToast(err?.message || "Failed to delete photo asset.", "error");
        } finally {
          setConfirmBusy(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  const handleBulkApprove = async () => {
    const targets = selectedIds
      .map((id) => photos.find((p) => p.id === id))
      .filter((p): p is any => Boolean(p) && normalizeStatus(p.status) !== "Approved");

    if (targets.length === 0) {
      showToast("All selected photos are already approved and published.", "info");
      return;
    }

    setBatchProgress({ action: "Approving", completed: 0, total: targets.length });
    let succeeded = 0;
    let failed = 0;
    let firstError = "";
    const succeededIds: string[] = [];

    for (let i = 0; i < targets.length; i++) {
      const photo = targets[i];
      try {
        if (photo._source === "submission") {
          const result = await executeServerModeration(photo, "approve");
          const updatedPatch = {
            status: "approved",
            publishedGalleryId: result.publishedGalleryId,
            publicImageUrl: result.publicImageUrl,
            reviewedBy: result.reviewedBy,
            reviewedAt: result.reviewedAt,
            driveFolderPath: "UGC BNCC/Public/Gallery",
          };
          updateLocalCacheItem("gallery_submissions", photo.id, updatedPatch);
          setSubmissionDocs((prev) =>
            prev.map((s) => (s.id === photo.id ? { ...s, ...updatedPatch } : s))
          );
        } else {
          const nowIso = new Date().toISOString();
          await updateDocument("gallery", photo.id, {
            status: "Approved",
            reviewedBy: reviewerEmail,
            reviewedAt: nowIso,
          });
          setGalleryDocs((prev) =>
            prev.map((g) =>
              g.id === photo.id ? { ...g, status: "Approved", reviewedBy: reviewerEmail, reviewedAt: nowIso } : g
            )
          );
        }
        succeeded++;
        succeededIds.push(photo.id);
      } catch (err: any) {
        failed++;
        if (!firstError) firstError = err?.message || "Approval failed";
      } finally {
        setBatchProgress({ action: "Approving", completed: i + 1, total: targets.length });
      }
    }

    setBatchProgress(null);
    if (succeededIds.length > 0) {
      setSelectedIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
      onRefresh();
    }

    if (failed === 0) {
      showToast(`Approved and published ${succeeded} photo(s) to the Public Gallery.`, "success");
    } else {
      showToast(
        `Approved ${succeeded} of ${targets.length} (${failed} failed: ${firstError}).`,
        succeeded > 0 ? "info" : "error"
      );
    }
  };

  const handleConfirmBulkReject = async () => {
    const targets = selectedIds
      .map((id) => photos.find((p) => p.id === id))
      .filter((p): p is any => Boolean(p) && normalizeStatus(p.status) !== "Rejected");

    if (targets.length === 0) {
      setShowBulkRejectModal(false);
      return;
    }

    const reasonText = bulkRejectReason.trim();
    setBatchProgress({ action: "Rejecting", completed: 0, total: targets.length });
    let succeeded = 0;
    let failed = 0;
    let firstError = "";
    const succeededIds: string[] = [];

    for (let i = 0; i < targets.length; i++) {
      const photo = targets[i];
      try {
        if (photo._source === "submission") {
          const result = await executeServerModeration(photo, "reject", reasonText);
          const publishedId =
            String(photo.publishedGalleryId || "").trim() ||
            `gal_${String(photo.id).replace(/^sub_/, "")}`;
          const rejectedPatch: Record<string, any> = {
            status: "rejected",
            reviewedBy: result.reviewedBy || reviewerEmail,
            reviewedAt: result.reviewedAt || new Date().toISOString(),
            publishedGalleryId: "",
            publicImageUrl: "",
          };
          if (reasonText) rejectedPatch.rejectionReason = reasonText;
          if (result.driveSynced) rejectedPatch.driveFolderPath = "UGC BNCC/Community Submissions/Rejected";

          updateLocalCacheItem("gallery_submissions", photo.id, rejectedPatch);
          removeLocalCacheItem("gallery", publishedId);
          setSubmissionDocs((prev) =>
            prev.map((s) => (s.id === photo.id ? { ...s, ...rejectedPatch } : s))
          );
          setGalleryDocs((prev) => prev.filter((g) => g.id !== publishedId));
        } else {
          const nowIso = new Date().toISOString();
          await updateDocument("gallery", photo.id, {
            status: "Rejected",
            reviewedBy: reviewerEmail,
            reviewedAt: nowIso,
            ...(reasonText ? { rejectionReason: reasonText } : {}),
          });
          setGalleryDocs((prev) =>
            prev.map((g) =>
              g.id === photo.id ? { ...g, status: "Rejected", reviewedBy: reviewerEmail, reviewedAt: nowIso } : g
            )
          );
        }
        succeeded++;
        succeededIds.push(photo.id);
      } catch (err: any) {
        failed++;
        if (!firstError) firstError = err?.message || "Rejection failed";
      } finally {
        setBatchProgress({ action: "Rejecting", completed: i + 1, total: targets.length });
      }
    }

    setBatchProgress(null);
    setShowBulkRejectModal(false);
    setBulkRejectReason("");
    if (succeededIds.length > 0) {
      setSelectedIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
      onRefresh();
    }

    if (failed === 0) {
      showToast(`Rejected ${succeeded} selected submission(s).`, "info");
    } else {
      showToast(
        `Rejected ${succeeded} of ${targets.length} (${failed} failed: ${firstError}).`,
        succeeded > 0 ? "info" : "error"
      );
    }
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;
    setConfirmDialog({
      title: "Bulk Remove Selected Media Assets",
      message: `Remove ${selectedIds.length} selected gallery entries (guest submissions will be deleted from the queue; official photos move to Recycle Bin)?`,
      onConfirm: async () => {
        setConfirmBusy(true);
        const idsToProcess = [...selectedIds];
        setBatchProgress({ action: "Removing", completed: 0, total: idsToProcess.length });
        try {
          let count = 0;
          for (let i = 0; i < idsToProcess.length; i++) {
            const id = idsToProcess[i];
            const target = photos.find((p) => p.id === id);
            if (target) {
              if (target._source === "submission") {
                await deleteSubmissionWithFallback(target);
              } else {
                await softDeleteRecord(
                  "gallery",
                  id,
                  target.title,
                  target,
                  auth.currentUser?.email || "admin@ugcbncc.org",
                  auth.currentUser?.uid || "admin"
                );
                removeLocalCacheItem("gallery", id);
                setGalleryDocs((prev) => prev.filter((g) => g.id !== id));
              }
              count++;
            }
            setBatchProgress({ action: "Removing", completed: i + 1, total: idsToProcess.length });
          }
          showToast(`Successfully removed ${count} selected asset(s)`, "success");
          setSelectedIds([]);
          onRefresh();
        } catch (err: any) {
          showToast(err?.message || "Failed to remove selected assets.", "error");
        } finally {
          setBatchProgress(null);
          setConfirmBusy(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  // Direct File Upload handling for Official Admin Uploads
  const processSelectedFile = async (file: File) => {
    const validation = validateImageFile(file, 15 * 1024 * 1024);
    if (!validation.valid) {
      showToast(validation.error || "Please select a valid image under 15MB.", "error");
      return;
    }

    setUploadProgress(15);
    try {
      const url = await uploadFileToStorage(file, "gallery", validation.cleanFilename, (p) => {
        setUploadProgress(Math.max(15, Math.round(p)));
      });
      setForm((prev) => ({ ...prev, imageUrl: url }));
      setDriveConnected(true);
      showToast(
        `Photo "${file.name}" uploaded to Google Drive (My Drive > UGC BNCC > Public > Gallery)!`,
        "success"
      );
    } catch (err: any) {
      showToast(`Google Drive upload failed: ${err?.message || "Please verify Super Admin Drive connection."}`, "error");
    } finally {
      setUploadProgress(null);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processSelectedFile(e.target.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processSelectedFile(e.dataTransfer.files[0]);
      return;
    }

    const droppedUrl = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text");
    if (droppedUrl && droppedUrl.startsWith("http")) {
      setForm((prev) => ({ ...prev, imageUrl: droppedUrl }));
      showToast("Auto-populated Image URL from dropped source", "success");
    } else {
      showToast("Please drag & drop valid image files or web URLs", "info");
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const CATEGORIES = ["All", "Drill", "Parade", "Camp", "Social Activity", "Training", "National Events"];

  const pendingCount = photos.filter((p) => normalizeStatus(p.status) === "Pending").length;
  const approvedCount = photos.filter((p) => normalizeStatus(p.status) === "Approved").length;
  const rejectedCount = photos.filter((p) => normalizeStatus(p.status) === "Rejected").length;

  const filteredPhotos = photos.filter((p) => {
    const s = searchTerm.toLowerCase();
    const matchesSearch =
      (p.title || "").toLowerCase().includes(s) ||
      (p.description || "").toLowerCase().includes(s) ||
      (p.uploaderName || "").toLowerCase().includes(s) ||
      (p.contributorEmail || "").toLowerCase().includes(s) ||
      (p.referenceNumber || "").toLowerCase().includes(s);

    if (!matchesSearch) return false;
    const itemStatus = normalizeStatus(p.status);
    if (statusFilter === "All") {
      if (itemStatus === "Rejected") return false;
    } else if (itemStatus !== statusFilter) {
      return false;
    }
    if (categoryFilter !== "All" && p.category?.toLowerCase() !== categoryFilter.toLowerCase()) {
      return false;
    }
    return true;
  });

  const sortedPhotos = [...filteredPhotos].sort((a, b) => {
    let comp = 0;
    if (sortBy === "date") {
      const timeA = new Date(a.createdAt || a.submittedAt || a.date || 0).getTime() || 0;
      const timeB = new Date(b.createdAt || b.submittedAt || b.date || 0).getTime() || 0;
      comp = timeA - timeB;
    } else if (sortBy === "title") {
      comp = (a.title || "").localeCompare(b.title || "");
    } else if (sortBy === "category") {
      comp = (a.category || "").localeCompare(b.category || "");
    }
    return sortOrder === "asc" ? comp : -comp;
  });

  const totalItems = sortedPhotos.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedPhotos = sortedPhotos.slice(startIndex, startIndex + itemsPerPage);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, categoryFilter, sortBy, sortOrder]);

  const handleToggleSelectAll = () => {
    const pageIds = paginatedPhotos.map((p) => p.id);
    const allSelectedOnPage = pageIds.every((id) => selectedIds.includes(id));
    if (allSelectedOnPage) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const pendingPhotoIds = React.useMemo(
    () => photos.filter((p) => normalizeStatus(p.status) === "Pending").map((p) => p.id),
    [photos]
  );

  const allPendingSelected =
    pendingPhotoIds.length > 0 && pendingPhotoIds.every((id) => selectedIds.includes(id));

  const handleSelectAllPending = () => {
    if (pendingPhotoIds.length === 0) return;
    if (allPendingSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pendingPhotoIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pendingPhotoIds])));
    }
  };

  const selectedApprovableCount = React.useMemo(
    () =>
      selectedIds.filter((id) => {
        const p = photos.find((item) => item.id === id);
        return p && normalizeStatus(p.status) !== "Approved";
      }).length,
    [selectedIds, photos]
  );

  const selectedRejectableCount = React.useMemo(
    () =>
      selectedIds.filter((id) => {
        const p = photos.find((item) => item.id === id);
        return p && normalizeStatus(p.status) !== "Rejected";
      }).length,
    [selectedIds, photos]
  );

  const lightboxIndex = React.useMemo(
    () => (lightboxPhoto ? sortedPhotos.findIndex((p) => p.id === lightboxPhoto.id) : -1),
    [lightboxPhoto, sortedPhotos]
  );

  const handleStepLightbox = React.useCallback(
    (direction: -1 | 1) => {
      if (lightboxIndex < 0) return;
      const nextIndex = lightboxIndex + direction;
      if (nextIndex >= 0 && nextIndex < sortedPhotos.length) {
        setRejectionReason("");
        setLightboxPhoto(sortedPhotos[nextIndex]);
      }
    },
    [lightboxIndex, sortedPhotos]
  );

  React.useEffect(() => {
    if (!lightboxPhoto) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleStepLightbox(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleStepLightbox(1);
      } else if (e.key === "Escape") {
        setLightboxPhoto(null);
        setRejectionReason("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxPhoto, handleStepLightbox]);

  return (
    <div id="gallery-cms-panel" className="space-y-6 text-xs relative">
      {/* Toast notifications */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center space-x-2 px-4 py-3 rounded-lg shadow-lg text-white font-mono text-[11px] ${
              toast.type === "success"
                ? "bg-emerald-600 border border-emerald-500"
                : toast.type === "error"
                ? "bg-rose-600 border border-rose-500"
                : "bg-slate-800 border border-slate-700"
            }`}
          >
            <span>{toast.message}</span>
            <button
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className="text-white/60 hover:text-white cursor-pointer ml-2"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>

      {/* Confirmation Overlay */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center space-x-3 text-amber-500">
              <AlertTriangle className="h-5 w-5" />
              <h4 className="text-sm font-bold font-mono uppercase tracking-wider">{confirmDialog.title}</h4>
            </div>
            <p className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed">
              {confirmDialog.message}
            </p>
            <div className="flex justify-end gap-2.5 pt-2 font-mono">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 px-3.5 py-1.5 rounded text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50"
              >
                CANCEL
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={confirmDialog.onConfirm}
                className="bg-rose-600 hover:bg-rose-700 text-white px-4 py-1.5 rounded text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50 flex items-center space-x-1.5"
              >
                {confirmBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>{confirmBusy ? "REMOVING..." : "CONFIRM"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Reject Modal */}
      {showBulkRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center space-x-2.5 text-rose-500">
              <XCircle className="h-5 w-5 shrink-0" />
              <h4 className="text-sm font-bold font-mono uppercase tracking-wider">
                Bulk Reject {selectedRejectableCount} Item(s)
              </h4>
            </div>
            <p className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed">
              Selected submissions will be marked Rejected, kept private, and hidden from the public archive.
            </p>
            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase font-bold">
                Shared Rejection Note (Optional)
              </label>
              <input
                type="text"
                maxLength={250}
                value={bulkRejectReason}
                onChange={(e) => setBulkRejectReason(e.target.value)}
                placeholder="e.g., Duplicate upload or blurry image"
                disabled={Boolean(batchProgress)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2 font-mono">
              <button
                type="button"
                disabled={Boolean(batchProgress)}
                onClick={() => {
                  setShowBulkRejectModal(false);
                  setBulkRejectReason("");
                }}
                className="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-1.5 rounded text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(batchProgress)}
                onClick={handleConfirmBulkReject}
                className="bg-rose-600 hover:bg-rose-700 text-white px-4 py-1.5 rounded text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50 flex items-center space-x-1.5"
              >
                {batchProgress && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>
                  {batchProgress
                    ? `Rejecting ${batchProgress.completed}/${batchProgress.total}...`
                    : `Reject ${selectedRejectableCount} Selected`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox Image Preview with Moderation Actions & Stepper */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => {
            setLightboxPhoto(null);
            setRejectionReason("");
          }}
        >
          <div
            className="bg-slate-900 border border-slate-800 rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-800 gap-2">
              <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[9px] font-bold uppercase shrink-0 ${
                    normalizeStatus(lightboxPhoto.status) === "Pending"
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                      : normalizeStatus(lightboxPhoto.status) === "Rejected"
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                      : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                  }`}
                >
                  {normalizeStatus(lightboxPhoto.status)}
                </span>
                <h4 className="font-display font-bold text-white text-sm truncate">
                  {lightboxPhoto.title}
                </h4>
              </div>

              <div className="flex items-center space-x-1.5 shrink-0">
                {lightboxIndex >= 0 && sortedPhotos.length > 1 && (
                  <div className="flex items-center space-x-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5 mr-1">
                    <button
                      type="button"
                      disabled={lightboxIndex <= 0}
                      onClick={() => handleStepLightbox(-1)}
                      className="p-1 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      title="Previous submission (Left Arrow)"
                      aria-label="Previous submission"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="px-1.5 font-mono text-[10px] text-slate-300 tabular-nums whitespace-nowrap">
                      {lightboxIndex + 1} / {sortedPhotos.length}
                    </span>
                    <button
                      type="button"
                      disabled={lightboxIndex >= sortedPhotos.length - 1}
                      onClick={() => handleStepLightbox(1)}
                      className="p-1 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      title="Next submission (Right Arrow)"
                      aria-label="Next submission"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <button
                  className="text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 p-1.5 rounded-lg cursor-pointer shrink-0"
                  onClick={() => {
                    setLightboxPhoto(null);
                    setRejectionReason("");
                  }}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="bg-black flex items-center justify-center p-2 min-h-[240px] max-h-[54vh]">
              <GalleryMediaImage
                item={lightboxPhoto}
                alt={lightboxPhoto.title}
                className="max-h-[50vh] max-w-full rounded object-contain"
              />
            </div>

            <div className="p-5 space-y-4">
              {/* Metadata summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] font-mono text-slate-300 bg-slate-950/70 p-3.5 rounded-xl border border-slate-800">
                <div className="flex items-center space-x-2">
                  <UserIcon className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">
                    Contributor: <strong className="text-white">{lightboxPhoto.uploaderName || "UGC BNCC Command"}</strong>
                  </span>
                </div>
                {lightboxPhoto.contributorEmail && (
                  <div className="flex items-center space-x-2">
                    <Mail className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">{lightboxPhoto.contributorEmail}</span>
                  </div>
                )}
                {lightboxPhoto.referenceNumber && (
                  <div className="flex items-center space-x-2">
                    <Hash className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span>Ref: <strong className="text-amber-300">{lightboxPhoto.referenceNumber}</strong></span>
                  </div>
                )}
                <div className="flex items-center space-x-2">
                  <Clock className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <span>
                    {lightboxPhoto.category} &middot; {lightboxPhoto.date || lightboxPhoto.createdAt?.split("T")[0] || "N/A"}
                    {lightboxPhoto.fileSize ? ` · ${formatBytes(lightboxPhoto.fileSize)}` : ""}
                  </span>
                </div>
                {lightboxPhoto.driveFolderPath && (
                  <div className="flex items-center space-x-2 sm:col-span-2 text-slate-400 text-[10px]">
                    <Cloud className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">Drive Folder: {lightboxPhoto.driveFolderPath}</span>
                  </div>
                )}
                {lightboxPhoto.permissionConfirmed && (
                  <div className="flex items-center space-x-2 sm:col-span-2 text-emerald-400 text-[10px]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>Contributor confirmed copyright / sharing permission</span>
                  </div>
                )}
              </div>

              {lightboxPhoto.description && (
                <p className="text-slate-300 text-xs leading-relaxed bg-slate-950/70 p-3 rounded-lg border border-slate-800">
                  {lightboxPhoto.description}
                </p>
              )}

              {lightboxPhoto.reviewedBy && (
                <div className="text-[10px] font-mono text-slate-400">
                  Reviewed by {lightboxPhoto.reviewedBy}{" "}
                  {lightboxPhoto.reviewedAt ? `on ${lightboxPhoto.reviewedAt.split("T")[0]}` : ""}
                  {lightboxPhoto.rejectionReason ? ` · Note: ${lightboxPhoto.rejectionReason}` : ""}
                </div>
              )}

              {/* Optional rejection note when Pending */}
              {lightboxPhoto._source === "submission" && normalizeStatus(lightboxPhoto.status) !== "Rejected" && (
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-slate-400 uppercase">
                    Rejection Note (Optional, internal log)
                  </label>
                  <input
                    type="text"
                    maxLength={250}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="e.g., Duplicate upload or off-topic photo"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    const target = lightboxPhoto;
                    setLightboxPhoto(null);
                    handleDelete(target);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-rose-400 hover:border-rose-500/40 font-mono text-[10px] font-bold uppercase flex items-center space-x-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{lightboxPhoto._source === "submission" ? "Delete Submission" : "Move to Trash"}</span>
                </button>

                <div className="flex items-center space-x-2">
                  {normalizeStatus(lightboxPhoto.status) !== "Rejected" && (
                    <button
                      type="button"
                      disabled={moderatingId === lightboxPhoto.id}
                      onClick={() => handleRejectPhoto(lightboxPhoto, rejectionReason)}
                      className="px-3.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 font-mono text-[10px] font-bold uppercase flex items-center space-x-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Reject</span>
                    </button>
                  )}
                  {normalizeStatus(lightboxPhoto.status) !== "Approved" && (
                    <button
                      type="button"
                      disabled={moderatingId === lightboxPhoto.id}
                      onClick={() => handleApprovePhoto(lightboxPhoto)}
                      className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-[10px] font-bold uppercase flex items-center space-x-1.5 shadow-sm transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {moderatingId === lightboxPhoto.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      <span>Approve &amp; Publish</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top Header Controls Panel */}
      <div className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <h3 className="font-display font-black text-slate-900 dark:text-white text-xs uppercase tracking-wider">
            GALLERY ASSETS &amp; MODERATION QUEUE
          </h3>
          <p className="text-slate-400 text-[10px] mt-0.5">
            Preview private guest Drive submissions, approve into the public gallery, reject, or manage official platoon archives.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Google Drive Status & Connect (Super Admin Only) */}
          {isSuperAdmin && (
            driveConnected ? (
              <div className="flex items-center space-x-1.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold">
                <Cloud className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>Drive: <span className="text-emerald-600 dark:text-emerald-300">Connected</span></span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleConnectDrive}
                disabled={connectingDrive}
                className="flex items-center space-x-1.5 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-300 px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold transition cursor-pointer whitespace-nowrap"
              >
                {connectingDrive ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500 shrink-0" />
                ) : (
                  <Cloud className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                )}
                <span>{connectingDrive ? "Connecting..." : "Connect Google Drive"}</span>
              </button>
            )
          )}

          <button
            onClick={() => {
              handleCancelEdit();
              setShowForm(!showForm);
            }}
            className="w-full sm:w-auto bg-amber-500 hover:bg-amber-600 text-slate-950 font-mono font-extrabold uppercase px-4 py-2 rounded-lg flex items-center justify-center space-x-2 transition-all cursor-pointer text-[10px] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{showForm ? "Hide Register Form" : "REGISTER PHOTO ASSET"}</span>
          </button>
        </div>
      </div>

      {/* Pending Submissions Attention Banner */}
      {pendingCount > 0 && statusFilter !== "Pending" && (
        <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 text-amber-800 dark:text-amber-300">
            <Clock className="h-4.5 w-4.5 text-amber-500 shrink-0" />
            <span className="text-xs font-medium">
              <strong>{pendingCount}</strong> guest {pendingCount === 1 ? "submission is" : "submissions are"} waiting in{" "}
              <code className="font-mono text-[11px]">Pending Review</code> and stay private until approved.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter("Pending")}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-mono font-bold text-[10px] uppercase tracking-wider shrink-0 cursor-pointer transition whitespace-nowrap"
          >
            Review Pending Uploads
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main media assets panel */}
        <div className={`space-y-4 ${showForm ? "lg:col-span-2" : "lg:col-span-3"}`}>
          {/* Status Queue Tabs + Filters controls bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 shadow-sm">
            {/* Status Filter Tabs */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              {(
                [
                  { key: "All", label: "All Media", count: pendingCount + approvedCount },
                  { key: "Pending", label: "Pending Review", count: pendingCount },
                  { key: "Approved", label: "Approved", count: approvedCount },
                  { key: "Rejected", label: "Rejected", count: rejectedCount },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider flex items-center space-x-1.5 transition cursor-pointer whitespace-nowrap ${
                    statusFilter === tab.key
                      ? tab.key === "Pending"
                        ? "bg-amber-500 text-slate-950"
                        : tab.key === "Approved"
                        ? "bg-emerald-600 text-white"
                        : tab.key === "Rejected"
                        ? "bg-rose-600 text-white"
                        : "bg-amber-500 text-slate-950"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[9px] ${
                      statusFilter === tab.key
                        ? "bg-black/20 text-current"
                        : tab.key === "Pending" && tab.count > 0
                        ? "bg-amber-500 text-slate-950"
                        : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative w-full md:max-w-md">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search caption, ref number, contributor..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 pr-4 py-1.5 w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-850 rounded text-xs focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-slate-400 uppercase text-[10px]">Category:</span>
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold uppercase transition cursor-pointer whitespace-nowrap ${
                      categoryFilter === cat
                        ? "bg-amber-500 text-slate-950"
                        : "bg-slate-100 dark:bg-slate-850 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-850 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-slate-400 uppercase text-[10px]">Sort by:</span>
                <button
                  onClick={() => {
                    if (sortBy === "date") {
                      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                    } else {
                      setSortBy("date");
                      setSortOrder("desc");
                    }
                  }}
                  className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold border flex items-center space-x-1 cursor-pointer ${
                    sortBy === "date"
                      ? "border-amber-500 text-amber-500 bg-amber-500/5"
                      : "border-slate-200 dark:border-slate-800 text-slate-500"
                  }`}
                >
                  <span>Newest</span>
                  <ArrowUpDown className="h-3 w-3" />
                </button>
                <button
                  onClick={() => {
                    if (sortBy === "title") {
                      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                    } else {
                      setSortBy("title");
                      setSortOrder("asc");
                    }
                  }}
                  className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold border flex items-center space-x-1 cursor-pointer ${
                    sortBy === "title"
                      ? "border-amber-500 text-amber-500 bg-amber-500/5"
                      : "border-slate-200 dark:border-slate-800 text-slate-500"
                  }`}
                >
                  <span>Title</span>
                  <ArrowUpDown className="h-3 w-3" />
                </button>
                <button
                  onClick={() => {
                    if (sortBy === "category") {
                      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                    } else {
                      setSortBy("category");
                      setSortOrder("asc");
                    }
                  }}
                  className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold border flex items-center space-x-1 cursor-pointer ${
                    sortBy === "category"
                      ? "border-amber-500 text-amber-500 bg-amber-500/5"
                      : "border-slate-200 dark:border-slate-800 text-slate-500"
                  }`}
                >
                  <span>Category</span>
                  <ArrowUpDown className="h-3 w-3" />
                </button>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                <span className="tabular-nums">{filteredPhotos.length} photo logs matching</span>
              </div>
            </div>
          </div>

          {/* Selection & Bulk Moderation Bar */}
          {(paginatedPhotos.length > 0 || pendingPhotoIds.length > 0 || selectedIds.length > 0) && (
            <div className="bg-slate-100/70 dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  {paginatedPhotos.length > 0 && (
                    <label className="flex items-center space-x-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={paginatedPhotos.length > 0 && paginatedPhotos.every((p) => selectedIds.includes(p.id))}
                        onChange={handleToggleSelectAll}
                        className="rounded border-slate-300 dark:border-slate-700 text-amber-500 focus:ring-amber-500 h-4 w-4 cursor-pointer"
                      />
                      <span className="font-mono text-[10px] text-slate-700 dark:text-slate-300 uppercase font-bold whitespace-nowrap">
                        Select Page ({paginatedPhotos.length})
                      </span>
                    </label>
                  )}

                  {pendingPhotoIds.length > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(batchProgress)}
                      onClick={handleSelectAllPending}
                      className={`px-2.5 py-1 rounded-md font-mono text-[10px] font-bold uppercase border transition cursor-pointer whitespace-nowrap tabular-nums ${
                        allPendingSelected
                          ? "bg-amber-500 text-slate-950 border-amber-500"
                          : "bg-white dark:bg-slate-950 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/10"
                      }`}
                    >
                      {allPendingSelected
                        ? `Pending Selected (${pendingPhotoIds.length})`
                        : `Select All Pending (${pendingPhotoIds.length})`}
                    </button>
                  )}
                </div>

                {selectedIds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] font-bold text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap">
                      {batchProgress
                        ? `${batchProgress.action} ${batchProgress.completed}/${batchProgress.total}...`
                        : `${selectedIds.length} Selected`}
                    </span>

                    {selectedApprovableCount > 0 && (
                      <button
                        type="button"
                        disabled={Boolean(batchProgress)}
                        onClick={handleBulkApprove}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1.5 rounded-lg text-[10px] font-mono uppercase font-bold flex items-center space-x-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {batchProgress?.action === "Approving" ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                        <span>Approve ({selectedApprovableCount})</span>
                      </button>
                    )}

                    {selectedRejectableCount > 0 && (
                      <button
                        type="button"
                        disabled={Boolean(batchProgress)}
                        onClick={() => setShowBulkRejectModal(true)}
                        className="bg-rose-600/15 hover:bg-rose-600 text-rose-700 dark:text-rose-300 hover:text-white border border-rose-500/40 px-2.5 py-1.5 rounded-lg text-[10px] font-mono uppercase font-bold flex items-center space-x-1 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                      >
                        <XCircle className="h-3 w-3" />
                        <span>Reject ({selectedRejectableCount})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={Boolean(batchProgress)}
                      onClick={handleBulkDelete}
                      className="bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1.5 rounded-lg text-[10px] font-mono uppercase font-bold flex items-center space-x-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove ({selectedIds.length})</span>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(batchProgress)}
                      onClick={() => setSelectedIds([])}
                      className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-2 py-1 text-[10px] font-mono uppercase font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((idx) => (
                <div
                  key={idx}
                  className="bg-slate-100 dark:bg-slate-900 rounded-xl p-3 border border-slate-200 dark:border-slate-800 space-y-3 animate-pulse"
                >
                  <div className="aspect-video bg-slate-300 dark:bg-slate-800 rounded-lg"></div>
                  <div className="h-4 bg-slate-300 dark:bg-slate-800 rounded w-2/3"></div>
                  <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2"></div>
                </div>
              ))}
            </div>
          ) : paginatedPhotos.length === 0 ? (
            <div className="py-16 text-center text-slate-400 italic font-mono border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
              NO PHOTO MEDIA ASSETS INDEXED UNDER SPECIFIED CRITERIA.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {paginatedPhotos.map((photo) => {
                const isChecked = selectedIds.includes(photo.id);
                const photoStatus = normalizeStatus(photo.status);
                const isBusyThis = moderatingId === photo.id;
                return (
                  <div
                    key={photo.id}
                    className={`bg-white dark:bg-slate-900 rounded-xl border p-3 shadow-sm flex flex-col justify-between group relative overflow-hidden transition-all ${
                      isChecked
                        ? "border-amber-500 ring-2 ring-amber-500/20"
                        : photoStatus === "Pending"
                        ? "border-amber-500/50 dark:border-amber-500/40"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div>
                      <div className="relative aspect-video rounded-lg overflow-hidden bg-slate-950 border border-slate-800">
                        <GalleryMediaImage
                          item={photo}
                          alt={photo.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />

                        <button
                          onClick={() => setLightboxPhoto(photo)}
                          className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white space-x-1.5 text-[10px] uppercase font-mono tracking-wider cursor-pointer font-bold"
                        >
                          <Eye className="h-4 w-4" />
                          <span>REVIEW / PREVIEW</span>
                        </button>

                        <div className="absolute top-2 left-2 flex items-center space-x-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleSelect(photo.id)}
                            className="rounded border-slate-300 dark:border-slate-700 text-amber-500 focus:ring-amber-500 h-4 w-4 shadow-sm bg-black/60 cursor-pointer"
                          />
                          <span className="bg-slate-950/75 text-amber-400 font-mono text-[9px] px-1.5 py-0.5 rounded uppercase font-bold backdrop-blur-xs">
                            {photo.category}
                          </span>
                        </div>

                        <div className="absolute top-2 right-2 flex items-center space-x-1">
                          {photoStatus === "Pending" ? (
                            <span className="bg-amber-500 text-slate-950 font-mono text-[8.5px] px-2 py-0.5 rounded uppercase font-black flex items-center space-x-1 shadow-sm">
                              <Clock className="h-2.5 w-2.5" />
                              <span>Pending Review</span>
                            </span>
                          ) : photoStatus === "Rejected" ? (
                            <span className="bg-rose-600/95 text-white font-mono text-[8.5px] px-2 py-0.5 rounded uppercase font-bold flex items-center space-x-1 shadow-sm">
                              <XCircle className="h-2.5 w-2.5" />
                              <span>Rejected</span>
                            </span>
                          ) : (
                            <span className="bg-emerald-600/90 text-white font-mono text-[8.5px] px-2 py-0.5 rounded uppercase font-bold flex items-center space-x-1 shadow-sm">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              <span>Published</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pt-2.5 flex justify-between items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <h5 className="font-display font-bold text-slate-900 dark:text-white text-[11px] leading-tight line-clamp-1">
                            {photo.title}
                          </h5>
                          <p className="text-[10px] text-slate-400 font-mono line-clamp-1 mt-0.5">
                            {photo.referenceNumber ? `${photo.referenceNumber} · ` : ""}
                            {photo.description || "No description"}
                          </p>
                          <p className="text-[9.5px] text-amber-600 dark:text-amber-400 font-mono line-clamp-1 mt-0.5">
                            By {photo.uploaderName || "UGC BNCC Command"}
                            {photo.contributorEmail ? ` (${photo.contributorEmail})` : ""}
                          </p>
                        </div>

                        <div className="flex items-center space-x-0.5 shrink-0">
                          <button
                            onClick={() => handleDuplicate(photo)}
                            className="text-slate-400 hover:text-blue-500 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Duplicate Asset"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => handleStartEdit(photo)}
                            className="text-slate-400 hover:text-amber-500 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Edit details"
                          >
                            <Edit className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(photo)}
                            className="text-slate-400 hover:text-red-500 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title={photo._source === "submission" ? "Delete submission" : "Move to Recycle Bin"}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Inline Review Action Buttons for Pending or Rejected items */}
                    {(photoStatus === "Pending" || photoStatus === "Rejected") && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusyThis}
                          onClick={() => handleApprovePhoto(photo)}
                          className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-mono font-bold text-[9.5px] uppercase tracking-wider py-1.5 px-2.5 rounded-lg flex items-center justify-center space-x-1 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          {isBusyThis ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                          <span>Approve &amp; Publish</span>
                        </button>
                        {photoStatus === "Pending" && (
                          <button
                            type="button"
                            disabled={isBusyThis}
                            onClick={() => handleRejectPhoto(photo)}
                            className="bg-rose-500/10 hover:bg-rose-600 text-rose-600 dark:text-rose-400 hover:text-white border border-rose-500/30 font-mono font-bold text-[9.5px] uppercase tracking-wider py-1.5 px-2.5 rounded-lg flex items-center justify-center space-x-1 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <XCircle className="h-3 w-3" />
                            <span>Reject</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination controls */}
          {totalPages > 1 && (
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex items-center justify-between shadow-sm">
              <span className="text-[10px] font-mono text-slate-400">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center space-x-1">
                <button
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => p - 1)}
                  className="p-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 disabled:opacity-40 cursor-pointer text-slate-600 dark:text-slate-400"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((p) => p + 1)}
                  className="p-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 disabled:opacity-40 cursor-pointer text-slate-600 dark:text-slate-400"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Register/Edit Photo Form side-panel */}
        {showForm && (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4 h-fit">
            <div className="flex justify-between items-center border-b border-slate-100 dark:border-slate-800 pb-2">
              <h4 className="font-display font-black text-slate-900 dark:text-white text-xs uppercase tracking-wider">
                {editingPhoto ? "UPDATE PHOTO ASSET" : "REGISTER PHOTO"}
              </h4>
              {editingPhoto && (
                <button
                  onClick={handleCancelEdit}
                  className="text-red-500 hover:text-red-600 font-mono text-[9px] font-bold uppercase tracking-wider cursor-pointer"
                >
                  [Cancel Edit]
                </button>
              )}
            </div>

            {editingPhoto?._source !== "submission" && (
              <>
                <input
                  type="file"
                  accept="image/*"
                  ref={fileInputRef}
                  onChange={handleFileInputChange}
                  className="hidden"
                />

                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`p-4 rounded-lg border-2 border-dashed font-sans text-center transition flex flex-col items-center justify-center space-y-2 cursor-pointer ${
                    isDragActive
                      ? "border-amber-500 bg-amber-500/10 text-amber-500"
                      : "border-slate-200 dark:border-slate-800 hover:border-amber-500/50 text-slate-400 dark:text-slate-500 bg-slate-50/50 dark:bg-slate-900/50"
                  }`}
                >
                  <UploadCloud className="h-7 w-7 text-amber-500" />
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 block text-[11px]">
                      Click to browse image or drag &amp; drop file
                    </span>
                    <span className="text-[9.5px] text-slate-400 block mt-0.5">
                      Uploads original to Google Drive &gt; Public &gt; Gallery
                    </span>
                  </div>
                  {uploadProgress !== null && (
                    <div className="w-full max-w-xs bg-slate-200 dark:bg-slate-800 rounded-full h-2 mt-2 overflow-hidden">
                      <div
                        className="bg-amber-500 h-2 transition-all duration-300"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            <form onSubmit={handleCreateOrUpdate} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="font-mono text-slate-500 uppercase text-[9px]">Photo Caption / Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Winter Campout 2024 Drill"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              {editingPhoto?._source !== "submission" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-mono text-slate-500 uppercase text-[9px]">Image URL Link / Direct Asset</label>
                    <div className="flex items-center space-x-2">
                      {isSuperAdmin && !driveConnected && (
                        <button
                          type="button"
                          onClick={handleConnectDrive}
                          disabled={connectingDrive}
                          className="text-[9px] font-mono font-semibold text-amber-600 dark:text-amber-400 hover:underline flex items-center space-x-1 cursor-pointer"
                        >
                          <Cloud className="h-2.5 w-2.5" />
                          <span>Connect Drive</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-[9px] font-mono font-bold text-amber-500 hover:underline cursor-pointer uppercase flex items-center space-x-1"
                      >
                        <UploadCloud className="h-2.5 w-2.5" />
                        <span>+ Direct Upload</span>
                      </button>
                    </div>
                  </div>

                  {isSuperAdmin && (
                    <div className="text-[9px] font-mono px-2 py-1 rounded bg-slate-100 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-slate-500">Destination:</span>
                      {driveConnected ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center space-x-1">
                          <Cloud className="h-2.5 w-2.5" />
                          <span>My Drive &gt; UGC BNCC &gt; Public &gt; Gallery</span>
                        </span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400 font-semibold flex items-center space-x-1">
                          <HardDrive className="h-2.5 w-2.5" />
                          <span>Drive Disconnected</span>
                        </span>
                      )}
                    </div>
                  )}

                  <input
                    type="text"
                    required
                    placeholder="https://lh3.googleusercontent.com/d/..."
                    value={form.imageUrl}
                    onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                    className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500 text-xs"
                  />
                  {form.imageUrl && (
                    <div className="mt-1.5 relative w-full h-28 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-black/40 flex items-center justify-center">
                      <img src={form.imageUrl} alt="Thumbnail preview" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                      <div className="absolute bottom-1.5 right-1.5 flex items-center space-x-1">
                        {form.imageUrl.includes("googleusercontent.com") || form.imageUrl.includes("drive.google.com") ? (
                          <span className="bg-emerald-950/90 border border-emerald-500/40 text-emerald-400 text-[8px] font-mono px-1.5 py-0.5 rounded flex items-center space-x-1 font-semibold">
                            <Cloud className="h-2.5 w-2.5" />
                            <span>Google Drive Asset</span>
                          </span>
                        ) : (
                          <span className="bg-blue-950/90 border border-blue-500/40 text-blue-300 text-[8px] font-mono px-1.5 py-0.5 rounded flex items-center space-x-1 font-semibold">
                            <ExternalLink className="h-2.5 w-2.5" />
                            <span>Web Link Asset</span>
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <label className="font-mono text-slate-500 uppercase text-[9px]">Media Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-2 w-full text-slate-700 dark:text-slate-300 focus:outline-none focus:border-amber-500"
                >
                  <option value="Drill">Drill (Silent drill &amp; choreography)</option>
                  <option value="Parade">Parade (Ceremonial Parades)</option>
                  <option value="Camp">Camp (National &amp; Regiment Campouts)</option>
                  <option value="Social Activity">Social Activity (Blood donation &amp; Social drives)</option>
                  <option value="Training">Training (Specialized Cadre &amp; Field Workshops)</option>
                  <option value="National Events">National Events (Independence &amp; Victory Day)</option>
                </select>
              </div>

              {editingPhoto?._source !== "submission" && (
                <>
                  <div className="space-y-3 pt-1">
                    <div className="space-y-1">
                      <label className="font-mono text-slate-500 uppercase text-[9px] flex items-center space-x-1">
                        <FolderKanban className="h-3 w-3 text-amber-500" />
                        <span>Linked Platoon Event (Optional)</span>
                      </label>
                      <select
                        value={form.eventId}
                        onChange={(e) => setForm({ ...form, eventId: e.target.value })}
                        className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-2 w-full text-slate-700 dark:text-slate-300 focus:outline-none focus:border-amber-500"
                      >
                        <option value="">-- No linked event (Generic) --</option>
                        {events.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {ev.name} ({ev.date})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="font-mono text-slate-500 uppercase text-[9px] flex items-center space-x-1">
                        <Tent className="h-3 w-3 text-emerald-500" />
                        <span>Linked Camp (Optional)</span>
                      </label>
                      <select
                        value={form.campId}
                        onChange={(e) => setForm({ ...form, campId: e.target.value })}
                        className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-2 w-full text-slate-700 dark:text-slate-300 focus:outline-none focus:border-amber-500"
                      >
                        <option value="">-- No linked camp (Generic) --</option>
                        {camps.map((camp) => (
                          <option key={camp.id} value={camp.id}>
                            {camp.name} ({camp.year || camp.startDate || camp.location || "Camp"})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-mono text-slate-500 uppercase text-[9px]">Uploader Name</label>
                    <input
                      type="text"
                      placeholder="e.g., Cadet Karim / UGC BNCC Command"
                      value={form.uploaderName}
                      onChange={(e) => setForm({ ...form, uploaderName: e.target.value })}
                      className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </>
              )}

              <div className="space-y-1">
                <label className="font-mono text-slate-500 uppercase text-[9px]">Brief Description</label>
                <textarea
                  placeholder="Summarize context of this photo asset..."
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500 h-16 resize-none"
                />
              </div>

              <div className="flex space-x-2">
                <button
                  type="submit"
                  className="flex-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-mono font-black uppercase py-2 text-[10px] tracking-wider transition-all cursor-pointer rounded"
                >
                  {editingPhoto ? "SAVE CHANGES" : "REGISTER PHOTO"}
                </button>
                {editingPhoto && (
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    className="bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono font-black uppercase px-3 py-2 text-[10px] tracking-wider transition-all cursor-pointer rounded"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
