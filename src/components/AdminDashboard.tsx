import React from "react";
import {
  Compass,
  Users,
  ClipboardList,
  ShieldAlert,
  Calendar,
  Bell,
  Award,
  Image as ImageIcon,
  FileText,
  History,
  Settings,
  Trash2,
  LogOut,
  Menu,
  X,
  ExternalLink,
  Tent,
  Cloud,
  HardDrive,
  Loader2,
  CheckCircle2,
  FolderKanban,
  ArrowUpRight,
  Inbox,
  ShieldCheck,
} from "lucide-react";
import { User, UserRole, Member, PlatoonEvent, PlatoonApplication, BNCCRank, MemberStatus } from "../types";
import { isGoogleDriveConnected, authService, getGoogleAccessToken } from "../services/auth";
import { uploadFileToStorage, auth } from "../firebase";
import { apiUrl, parseApiJson } from "../utils/apiClient";

// Import primary overview panel directly for instant tab render
import DashboardOverview from "./admin/DashboardOverview";

// Code-split specialized administrative sub-panels on demand
const MembersManager = React.lazy(() => import("./admin/MembersManager"));
const AdmissionsInbox = React.lazy(() => import("./admin/AdmissionsInbox"));
const SecureInbox = React.lazy(() => import("./admin/SecureInbox"));
const LeadershipReferences = React.lazy(() => import("./admin/LeadershipReferences"));
const OperationsScheduler = React.lazy(() => import("./admin/OperationsScheduler"));
const NoticeBoardCMS = React.lazy(() => import("./admin/NoticeBoardCMS"));
const AchievementsCMS = React.lazy(() => import("./admin/AchievementsCMS"));
const GalleryCMS = React.lazy(() => import("./admin/GalleryCMS"));
const DocumentVaultCMS = React.lazy(() => import("./admin/DocumentVaultCMS"));
const AuditLogsTrail = React.lazy(() => import("./admin/AuditLogsTrail"));
const CmsSettingsPanel = React.lazy(() => import("./admin/CmsSettingsPanel"));
const RecycleBinCMS = React.lazy(() => import("./admin/RecycleBinCMS"));
const CampsCMS = React.lazy(() => import("./admin/CampsCMS"));

function AdminPanelSkeleton() {
  return (
    <div className="space-y-4 animate-pulse p-4">
      <div className="h-7 w-48 bg-slate-200 dark:bg-slate-800 rounded"></div>
      <div className="h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"></div>
      <div className="h-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"></div>
    </div>
  );
}

class AdminPanelErrorBoundary extends React.Component<
  { resetKey: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  declare props: { resetKey: string; children: React.ReactNode };
  declare state: { hasError: boolean; message: string };
  declare setState: (
    nextState:
      | { hasError: boolean; message: string }
      | ((prev: { hasError: boolean; message: string }) => { hasError: boolean; message: string })
  ) => void;

  constructor(props: { resetKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || "An unexpected module rendering error occurred.",
    };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: "" });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-xl p-6 text-center space-y-3 font-mono my-4">
          <ShieldAlert className="h-7 w-7 text-rose-500 mx-auto" />
          <h4 className="text-rose-700 dark:text-rose-400 font-bold text-xs uppercase tracking-wider">
            MODULE RENDERING RECOVERY
          </h4>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 max-w-lg mx-auto break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold uppercase rounded cursor-pointer transition-colors"
          >
            Retry Module
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
import { generateId, createDocument, updateDocument, softDeleteRecord, subscribeToCollection } from "../firebaseService";

import { AdminFeedbackProvider, useAdminFeedback } from "./admin/AdminUIFeedback";
import SEO from "./SEO";

interface AdminDashboardProps {
  stats: {
    totalMembers: number;
    activeCadets: number;
    alumni: number;
    events: number;
    camps: number;
    pendingApprovals: number;
    totalAwards: number;
  };
  members: Member[];
  events: PlatoonEvent[];
  applications: PlatoonApplication[];
  onRefresh: () => void;
  onLogout: () => void;
  onViewPublicSite: () => void;
  currentUser: User | null;
}

type TabType =
  | "overview"
  | "members"
  | "admissions"
  | "inbox"
  | "leadership"
  | "events"
  | "camps"
  | "notices"
  | "achievements"
  | "gallery"
  | "documents"
  | "audit"
  | "settings"
  | "trash";

function AdminDashboardContent({
  stats,
  members,
  events,
  applications,
  onRefresh,
  onLogout,
  onViewPublicSite,
  currentUser,
}: AdminDashboardProps) {
  const { showToast, confirmAction, isBusy, setIsBusy } = useAdminFeedback();
  const [activeTab, setActiveTab] = React.useState<TabType>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [isSubmittingEvent, setIsSubmittingEvent] = React.useState(false);
  const [unreadInboxCount, setUnreadInboxCount] = React.useState<number>(0);
  const [pendingGalleryCount, setPendingGalleryCount] = React.useState<number>(0);

  // Subscribe in real-time to correspondence unread counter & pending gallery review counter
  React.useEffect(() => {
    let pendingLegacy = 0;
    let pendingGuest = 0;
    const updateGalleryBadge = () => {
      setPendingGalleryCount(pendingLegacy + pendingGuest);
    };

    const unsubInbox = subscribeToCollection<any>("correspondence", (items) => {
      const unread = (items || []).filter((m: any) => m.status === "Unread").length;
      setUnreadInboxCount(unread);
    });
    const unsubGallery = subscribeToCollection<any>("gallery", (items) => {
      pendingLegacy = (items || []).filter(
        (g: any) => String(g.status || "").toLowerCase() === "pending"
      ).length;
      updateGalleryBadge();
    });
    const unsubSubmissions = subscribeToCollection<any>("gallery_submissions", (items) => {
      pendingGuest = (items || []).filter(
        (g: any) => String(g.status || "").toLowerCase() === "pending"
      ).length;
      updateGalleryBadge();
    });
    return () => {
      unsubInbox();
      unsubGallery();
      unsubSubmissions();
    };
  }, []);

  // Google Drive Cloud State & Photo Migration
  const [driveConnected, setDriveConnected] = React.useState<boolean>(isGoogleDriveConnected());
  const [connectingDrive, setConnectingDrive] = React.useState<boolean>(false);
  const [showDriveModal, setShowDriveModal] = React.useState<boolean>(false);
  const [syncingAllPhotos, setSyncingAllPhotos] = React.useState<boolean>(false);
  const [syncProgressText, setSyncProgressText] = React.useState<string>("");

  // Check Drive connection health via server proxy (uses active server token or in-memory Super Admin token)
  const verifyTokenHealth = async (): Promise<boolean> => {
    try {
      const headers: Record<string, string> = {};
      const token = getGoogleAccessToken();
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
      const res = await fetch(apiUrl("/api/drive/status?verify=1"), { headers });
      if (!res.ok) return false;
      const data = await parseApiJson<any>(res).catch(() => ({}));
      return Boolean(data.connected);
    } catch {
      return false;
    }
  };

  React.useEffect(() => {
    let isMounted = true;
    const check = async () => {
      const healthy = await verifyTokenHealth();
      if (isMounted) setDriveConnected(healthy);
    };
    check();
    window.addEventListener("focus", check);
    return () => {
      isMounted = false;
      window.removeEventListener("focus", check);
    };
  }, []);

  const handleConnectDrive = async () => {
    setConnectingDrive(true);
    try {
      const token = await authService.requestGoogleDriveAuthorization();
      if (token) {
        setDriveConnected(true);
        showToast("Google Drive Connected! All photo uploads now store directly in My Drive > UGC BNCC", "success");
      } else {
        showToast("Google Drive authorization was not granted.", "error");
      }
    } catch (err: any) {
      showToast(`Drive connection note: ${err?.message || "Popup cancelled"}`, "error");
    } finally {
      setConnectingDrive(false);
    }
  };

  const isDriveUrl = (url?: string) => {
    if (!url) return false;
    return url.includes("drive.google.com") || url.includes("googleusercontent.com");
  };

  // Direct server-side upload: passes dataUrl or remote imageUrl to /api/drive/upload
  const uploadPhotoToDriveServer = async (photoSource: string, folder: string, filename: string): Promise<string> => {
    if (isDriveUrl(photoSource)) {
      return photoSource;
    }

    const token = getGoogleAccessToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      if (idToken) {
        headers["X-Firebase-Auth"] = idToken;
      }
    }

    const bodyPayload: any = { folder, filename };
    if (photoSource.startsWith("data:")) {
      bodyPayload.dataUrl = photoSource;
    } else {
      bodyPayload.imageUrl = photoSource;
    }

    const res = await fetch(apiUrl("/api/drive/upload"), {
      method: "POST",
      headers,
      body: JSON.stringify(bodyPayload),
    });

    const data = await parseApiJson<any>(res, `Upload failed (${res.status})`);
    return data.url;
  };

  const handleSyncAllExistingPhotos = async () => {
    // 1. Verify server/session Drive connection before running migration
    setSyncProgressText("Checking Google Drive connection...");
    const isHealthy = await verifyTokenHealth();

    if (!isHealthy) {
      setSyncProgressText("Connecting to Google Drive...");
      try {
        const currentToken = await authService.requestGoogleDriveAuthorization();
        if (currentToken) {
          setDriveConnected(true);
        } else {
          showToast("Google Drive authorization is required to sync photos.", "error");
          setSyncProgressText("");
          return;
        }
      } catch (err: any) {
        showToast(`Authorization required: ${err?.message || "Popup closed or blocked"}`, "error");
        setSyncProgressText("");
        return;
      }
    }

    setSyncingAllPhotos(true);
    setSyncProgressText("Scanning database for photos...");
    let syncedCount = 0;
    let failedCount = 0;
    let firstErrorMsg = "";

    try {
      const { collection, getDocs } = await import("firebase/firestore");
      const { db } = await import("../firebase");

      // 1. Cadets / Members photos & ID documents
      const cadetsSnap = await getDocs(collection(db, "cadets"));
      const cadetsToSync: any[] = [];
      const cadetIdsToSync: any[] = [];
      cadetsSnap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.photoUrl && !isDriveUrl(data.photoUrl)) {
          cadetsToSync.push({ id: docSnap.id, ...data });
        }
        if (data.cadetIdImage && !isDriveUrl(data.cadetIdImage)) {
          cadetIdsToSync.push({ id: docSnap.id, ...data });
        }
      });

      // 2. Applications photos
      const appsSnap = await getDocs(collection(db, "applications"));
      const appsToSync: any[] = [];
      appsSnap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.photoUrl && !isDriveUrl(data.photoUrl)) {
          appsToSync.push({ id: docSnap.id, ...data });
        }
      });

      // 3. Gallery photos
      const gallerySnap = await getDocs(collection(db, "gallery"));
      const galleryToSync: any[] = [];
      gallerySnap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.imageUrl && !isDriveUrl(data.imageUrl)) {
          galleryToSync.push({ id: docSnap.id, ...data });
        }
      });

      // 4. Events photos
      const eventsSnap = await getDocs(collection(db, "events"));
      const eventsToSync: any[] = [];
      eventsSnap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.imageUrl && !isDriveUrl(data.imageUrl)) {
          eventsToSync.push({ id: docSnap.id, ...data });
        }
      });

      const totalToSync = cadetsToSync.length + cadetIdsToSync.length + appsToSync.length + galleryToSync.length + eventsToSync.length;
      if (totalToSync === 0) {
        showToast("All photos across the database are already stored in Google Drive!", "success");
        setSyncingAllPhotos(false);
        setSyncProgressText("");
        return;
      }

      setSyncProgressText(`Found ${totalToSync} photos. Transferring directly to Google Drive...`);

      // Sync Cadets Profile Portraits
      for (const cadet of cadetsToSync) {
        try {
          setSyncProgressText(`Uploading portrait for ${cadet.fullName || cadet.id}...`);
          const cleanId = (cadet.id || "cadet").replace(/[^a-zA-Z0-9_-]/g, "_");
          const cleanName = (cadet.fullName || "member").replace(/[^a-zA-Z0-9_-]/g, "_");
          const targetName = `${cleanId}_${cleanName}.jpg`;
          const cadetFolder = cadet.status === MemberStatus.ALUMNI 
            ? "alumni" 
            : (cadet.status === MemberStatus.PLATOON_OFFICER || cadet.status === MemberStatus.FORMER_PUO || cadet.rank === BNCCRank.PLATOON_UNDER_OFFICER)
              ? "puo"
              : "active_cadets";
          const driveUrl = await uploadPhotoToDriveServer(cadet.photoUrl, cadetFolder, targetName);
          if (driveUrl && driveUrl.startsWith("http")) {
            await updateDocument("cadets", cadet.id, { photoUrl: driveUrl });
            syncedCount++;
          }
        } catch (e: any) {
          if (!firstErrorMsg) firstErrorMsg = e?.message || "Failed";
          console.error("Cadet photo sync failed:", e);
          failedCount++;
          if (e?.message?.includes("expired") || e?.message?.includes("401")) {
            setDriveConnected(false);
            break;
          }
        }
      }

      // Sync Cadet ID Documents (Private > Cadet Records)
      for (const cadet of cadetIdsToSync) {
        try {
          setSyncProgressText(`Uploading ID card for ${cadet.fullName || cadet.id}...`);
          const cleanId = (cadet.id || "cadet").replace(/[^a-zA-Z0-9_-]/g, "_");
          const targetName = `${cleanId}_id_reference.jpg`;
          const driveUrl = await uploadPhotoToDriveServer(cadet.cadetIdImage, "cadet_records", targetName);
          if (driveUrl && driveUrl.startsWith("http")) {
            await updateDocument("cadets", cadet.id, { cadetIdImage: driveUrl });
            syncedCount++;
          }
        } catch (e: any) {
          if (!firstErrorMsg) firstErrorMsg = e?.message || "Failed";
          console.error("Cadet ID sync failed:", e);
          failedCount++;
          if (e?.message?.includes("expired") || e?.message?.includes("401")) {
            setDriveConnected(false);
            break;
          }
        }
      }

      // Sync Applications
      for (const app of appsToSync) {
        try {
          setSyncProgressText(`Uploading application photo for ${app.fullName || app.id}...`);
          const cleanId = (app.cadetId || app.id || "app").replace(/[^a-zA-Z0-9_-]/g, "_");
          const cleanName = (app.fullName || "applicant").replace(/[^a-zA-Z0-9_-]/g, "_");
          const targetName = `${cleanId}_${cleanName}.jpg`;
          const appFolder = app.type === "Alumni"
            ? "alumni"
            : (app.highestRank && app.highestRank.includes("PUO"))
              ? "puo"
              : "active_cadets";
          const driveUrl = await uploadPhotoToDriveServer(app.photoUrl, appFolder, targetName);
          if (driveUrl && driveUrl.startsWith("http")) {
            await updateDocument("applications", app.id, { photoUrl: driveUrl });
            if (app.cadetId) {
              try {
                const { collection, getDocs, query, where, doc, getDoc } = await import("firebase/firestore");
                const { db } = await import("../firebase");
                const cDoc = await getDoc(doc(db, "cadets", app.cadetId));
                if (cDoc.exists()) {
                  await updateDocument("cadets", app.cadetId, { photoUrl: driveUrl });
                } else {
                  const q = query(collection(db, "cadets"), where("id", "==", app.cadetId));
                  const snap = await getDocs(q);
                  for (const d of snap.docs) {
                    await updateDocument("cadets", d.id, { photoUrl: driveUrl });
                  }
                }
              } catch (_) {}
            }
            syncedCount++;
          }
        } catch (e: any) {
          if (!firstErrorMsg) firstErrorMsg = e?.message || "Failed";
          console.error("App photo sync failed:", e);
          failedCount++;
          if (e?.message?.includes("expired") || e?.message?.includes("401")) {
            setDriveConnected(false);
            break;
          }
        }
      }

      // Sync Gallery
      for (const item of galleryToSync) {
        try {
          setSyncProgressText(`Uploading gallery photo "${item.title || item.id}"...`);
          const cleanTitle = (item.title || "gallery_photo").replace(/[^a-zA-Z0-9_-]/g, "_");
          const targetName = `gallery_${cleanTitle}.jpg`;
          const driveUrl = await uploadPhotoToDriveServer(item.imageUrl, "gallery", targetName);
          if (driveUrl && driveUrl.startsWith("http")) {
            await updateDocument("gallery", item.id, { imageUrl: driveUrl });
            syncedCount++;
          }
        } catch (e: any) {
          if (!firstErrorMsg) firstErrorMsg = e?.message || "Failed";
          console.error("Gallery sync failed:", e);
          failedCount++;
          if (e?.message?.includes("expired") || e?.message?.includes("401")) {
            setDriveConnected(false);
            break;
          }
        }
      }

      // Sync Events
      for (const evt of eventsToSync) {
        try {
          setSyncProgressText(`Uploading event photo "${evt.name || evt.id}"...`);
          const cleanName = (evt.name || "event").replace(/[^a-zA-Z0-9_-]/g, "_");
          const targetName = `event_${cleanName}.jpg`;
          const driveUrl = await uploadPhotoToDriveServer(evt.imageUrl, "events", targetName);
          if (driveUrl && driveUrl.startsWith("http")) {
            await updateDocument("events", evt.id, { imageUrl: driveUrl });
            syncedCount++;
          }
        } catch (e: any) {
          if (!firstErrorMsg) firstErrorMsg = e?.message || "Failed";
          console.error("Event image sync failed:", e);
          failedCount++;
          if (e?.message?.includes("expired") || e?.message?.includes("401")) {
            setDriveConnected(false);
            break;
          }
        }
      }

      onRefresh();
      if (failedCount === 0) {
        showToast(`Drive Migration Complete! Stored ${syncedCount} photos in Google Drive.`, "success");
      } else {
        showToast(`Stored ${syncedCount} photos in Google Drive (${failedCount} failed: ${firstErrorMsg}). Please click Re-Authorize if session expired.`, "error");
      }
    } catch (err: any) {
      showToast(`Drive migration error: ${err.message}`, "error");
    } finally {
      setSyncingAllPhotos(false);
      setSyncProgressText("");
    }
  };

  // Events Form State (shared)
  const [editingEventId, setEditingEventId] = React.useState<string | null>(null);
  const [eventForm, setEventForm] = React.useState({
    name: "",
    description: "",
    eventType: "Training",
    date: "",
    time: "",
    venue: "",
    registrationDeadline: "",
    maxParticipants: "50",
    isUnlimited: false,
    isPastEvent: false,
    requiresRegistration: false,
    imageUrl: "",
    registrationFee: "0",
    eligibilityRequirements: "Active Cadets Only",
  });

  const handleStartEditEvent = (evt: PlatoonEvent) => {
    setEditingEventId(evt.id);
    const isUnlim = evt.isUnlimited ?? (!evt.maxParticipants || evt.maxParticipants <= 0);
    const isPast = evt.isPastEvent ?? (Boolean(evt.date) && new Date(evt.date) < new Date());
    setEventForm({
      name: evt.name,
      description: evt.description,
      eventType: evt.eventType,
      date: evt.date,
      time: evt.time || "",
      venue: evt.venue,
      registrationDeadline: evt.registrationDeadline || "",
      maxParticipants: isUnlim ? "" : String(evt.maxParticipants || 50),
      isUnlimited: isUnlim,
      isPastEvent: isPast,
      requiresRegistration: Boolean(evt.requiresRegistration),
      imageUrl: evt.imageUrl || "",
      registrationFee: String(evt.registrationFee || 0),
      eligibilityRequirements: evt.eligibilityRequirements || "Active Cadets Only",
    });
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingEvent || isBusy) return;
    setIsSubmittingEvent(true);
    setIsBusy(true);

    try {
      const isPast = Boolean(eventForm.isPastEvent) || (Boolean(eventForm.date) && new Date(eventForm.date) < new Date());
      const isUnlim = Boolean(eventForm.isUnlimited) || !eventForm.maxParticipants || Number(eventForm.maxParticipants) <= 0;
      const maxCount = isUnlim ? 0 : Number(eventForm.maxParticipants);
      const reqReg = !isPast && Boolean(eventForm.requiresRegistration);

      const eventPayload = {
        name: eventForm.name.trim(),
        description: eventForm.description.trim(),
        eventType: eventForm.eventType,
        date: eventForm.date,
        time: eventForm.time ? eventForm.time.trim() : (isPast ? "Day-long" : "08:00 AM"),
        venue: eventForm.venue.trim(),
        registrationDeadline: reqReg ? (eventForm.registrationDeadline || "") : "",
        maxParticipants: maxCount,
        isUnlimited: isUnlim,
        isPastEvent: isPast,
        requiresRegistration: reqReg,
        imageUrl: eventForm.imageUrl || "",
        registrationFee: reqReg ? Number(eventForm.registrationFee || 0) : 0,
        eligibilityRequirements: eventForm.eligibilityRequirements || "Active Cadets Only",
      };

      if (editingEventId) {
        await updateDocument("events", editingEventId, eventPayload);
        showToast(
          `Operation "${eventForm.name}" details updated successfully.`,
          "success",
          "OPERATION SYNCHRONIZED"
        );
      } else {
        const id = generateId("evt");
        await createDocument("events", { id, ...eventPayload }, id);
        showToast(
          `Operation "${eventForm.name}" has been registered in the schedule.`,
          "success",
          isPast ? "HISTORICAL ARCHIVE SAVED" : "OPERATION SCHEDULED"
        );
      }

      setEditingEventId(null);
      setEventForm({
        name: "",
        description: "",
        eventType: "Training",
        date: "",
        time: "",
        venue: "",
        registrationDeadline: "",
        maxParticipants: "50",
        isUnlimited: false,
        isPastEvent: false,
        requiresRegistration: false,
        imageUrl: "",
        registrationFee: "0",
        eligibilityRequirements: "Active Cadets Only",
      });
      onRefresh();
    } catch (err: any) {
      showToast(err.message || "Failed to save operation details.", "error", "OPERATION FAILED");
    } finally {
      setIsSubmittingEvent(false);
      setIsBusy(false);
    }
  };

  const handleDeleteEvent = (id: string, name: string) => {
    confirmAction({
      title: "TRASH TACTICAL OPERATION",
      message: `Are you sure you want to move operation "${name}" to the Recycle Bin? All event rosters and participant records will be retained in audit history.`,
      confirmLabel: "Move to Trash",
      isDestructive: true,
      onConfirm: async () => {
        const itemToDel = events.find((e) => e.id === id);
        if (itemToDel) {
          await softDeleteRecord(
            "events",
            id,
            name,
            itemToDel,
            currentUser?.email || "admin@ugcbncc.org",
            currentUser?.id || "admin"
          );
          showToast(`Operation "${name}" moved to Recycle Bin.`, "success", "OPERATION ARCHIVED");
          onRefresh();
        }
      },
    });
  };

  const handleDeleteMember = (id: string, name: string) => {
    confirmAction({
      title: "ARCHIVE CADET TO TRASH",
      message: `Move Cadet "${name}" to the Recycle Bin? Associated achievements and participation honors will be safely archived without permanent data loss.`,
      confirmLabel: "Archive Cadet",
      isDestructive: true,
      onConfirm: async () => {
        const itemToDel = members.find((m) => m.id === id);
        if (itemToDel) {
          await softDeleteRecord(
            "cadets",
            id,
            name,
            itemToDel,
            currentUser?.email || "admin@ugcbncc.org",
            currentUser?.id || "admin"
          );
          showToast(`Cadet "${name}" archived into Recycle Bin.`, "success", "CADET ARCHIVED");
          onRefresh();
        }
      },
    });
  };

  const isSuperAdmin = currentUser?.role === UserRole.SUPER_ADMIN || currentUser?.email === "faisal.ab4303@gmail.com";
  const isModerator = currentUser?.role === UserRole.MODERATOR;

  // Nav Links List - Moderators cannot access settings or audit logs
  const allNavLinks: { id: TabType; label: string; icon: any; badge?: number; superAdminOnly?: boolean; adminOnly?: boolean }[] = [
    { id: "overview", label: "Dashboard", icon: Compass },
    { id: "members", label: "Members", icon: Users },
    { id: "admissions", label: "Applications", icon: ClipboardList },
    { id: "inbox", label: "Secure Inbox", icon: Inbox, badge: unreadInboxCount > 0 ? unreadInboxCount : undefined },
    { id: "leadership", label: "Leadership", icon: ShieldAlert },
    { id: "events", label: "Events", icon: Calendar },
    { id: "camps", label: "Camp Registry", icon: Tent },
    { id: "notices", label: "Announcements", icon: Bell },
    { id: "achievements", label: "Achievements", icon: Award },
    { id: "gallery", label: "Gallery", icon: ImageIcon, badge: pendingGalleryCount > 0 ? pendingGalleryCount : undefined },
    { id: "documents", label: "Documents", icon: FileText },
    { id: "audit", label: "Audit Logs", icon: History, adminOnly: true },
    { id: "settings", label: "Settings", icon: Settings, adminOnly: true },
    { id: "trash", label: "Recycle Bin", icon: Trash2 },
  ];

  const navLinks = allNavLinks.filter((link) => {
    // Moderators can access all modules EXCEPT settings and audit logs
    if (isModerator && (link.id === "settings" || link.id === "audit")) {
      return false;
    }
    return true;
  });

  const renderActivePanel = () => {
    // Guard against direct activeTab injection if moderator attempts settings/audit
    if (isModerator && (activeTab === "settings" || activeTab === "audit")) {
      return (
        <div className="bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 p-8 rounded-xl text-center font-mono space-y-2 mt-4">
          <ShieldAlert className="h-8 w-8 text-red-500 mx-auto" />
          <h4 className="text-red-700 dark:text-red-400 font-bold text-sm uppercase">RESTRICTED COMMAND CLEARANCE</h4>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Moderator clearance permits management of operational dossiers, events, rosters, and admissions.
            System Settings and Security Audit Trail are restricted to Administrators and Super Administrators.
          </p>
        </div>
      );
    }

    switch (activeTab) {
      case "overview":
        return (
          <DashboardOverview
            stats={stats}
            pendingGalleryCount={pendingGalleryCount}
            unreadInboxCount={unreadInboxCount}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        );
      case "members":
        return <MembersManager members={members} onRefresh={onRefresh} onDeleteMember={handleDeleteMember} currentUser={currentUser} />;
      case "admissions":
        return <AdmissionsInbox applications={applications} onRefresh={onRefresh} />;
      case "inbox":
        return <SecureInbox onRefresh={onRefresh} />;
      case "leadership":
        return <LeadershipReferences members={members} onRefresh={onRefresh} />;
      case "events":
        return (
          <OperationsScheduler
            events={events}
            members={members}
            onRefresh={onRefresh}
            onDeleteEvent={handleDeleteEvent}
            onStartEdit={handleStartEditEvent}
            form={eventForm}
            setForm={setEventForm}
            editingId={editingEventId}
            setEditingId={setEditingEventId}
            onSubmit={handleSaveEvent}
          />
        );
      case "camps":
        return <CampsCMS onRefresh={onRefresh} />;
      case "notices":
        return <NoticeBoardCMS onRefresh={onRefresh} />;
      case "achievements":
        return <AchievementsCMS members={members} onRefresh={onRefresh} />;
      case "gallery":
        return <GalleryCMS onRefresh={onRefresh} currentUser={currentUser} />;
      case "documents":
        return <DocumentVaultCMS onRefresh={onRefresh} />;
      case "audit":
        return <AuditLogsTrail currentUser={currentUser} members={members} onRefresh={onRefresh} />;
      case "settings":
        return <CmsSettingsPanel onRefresh={onRefresh} currentUser={currentUser} members={members} />;
      case "trash":
        return <RecycleBinCMS onRefresh={onRefresh} />;
      default:
        return <div className="text-center py-10 font-mono text-xs">MODULE UNDER REVIEW</div>;
    }
  };

  const getActiveTabTitle = () => {
    const found = navLinks.find((n) => n.id === activeTab);
    return found ? found.label : "HQ Command Panel";
  };

  return (
    <div className="flex h-screen w-full bg-slate-50 dark:bg-slate-950 overflow-hidden text-slate-800 dark:text-slate-100">
      <SEO
        title="HQ Command Administration | Restricted Access"
        description="Restricted administrative control system for authorized UGC BNCC Platoon leadership only."
        noIndex={true}
      />
      {/* 1. SIDEBAR (Desktop) */}
      <aside className="hidden md:flex w-64 shrink-0 bg-[#081e13] border-r border-[#0d2a1d] flex-col justify-between text-[#a3b899] font-sans h-full">
        <div className="flex flex-col h-full overflow-hidden">
          {/* Logo Header */}
          <div className="h-16 px-5 border-b border-[#0d2a1d] flex items-center justify-between shrink-0">
            <span className="font-display font-black text-amber-500 uppercase tracking-wider flex items-center space-x-2 text-xs">
              <ShieldAlert className="h-4.5 w-4.5 text-amber-500 shrink-0" />
              <span>BNCC COMMAND</span>
            </span>
            <span className={`text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full border shrink-0 ${
              isSuperAdmin
                ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                : isModerator
                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                : "bg-blue-500/15 text-blue-300 border-blue-500/40"
            }`}>
              {isSuperAdmin ? "SUPER ADMIN" : isModerator ? "MODERATOR" : currentUser?.role || "ADMIN"}
            </span>
          </div>

          {/* User Role Card banner inside sidebar */}
          <div className="mx-3 mt-3 p-2.5 rounded-lg bg-[#06170e] border border-[#0d2a1d] flex items-center space-x-2">
            <div className={`p-1.5 rounded-md ${
              isSuperAdmin ? "bg-amber-500/20 text-amber-400" : isModerator ? "bg-emerald-500/20 text-emerald-400" : "bg-blue-500/20 text-blue-400"
            }`}>
              {isSuperAdmin ? <ShieldAlert className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[9px] font-mono uppercase text-slate-400 font-bold leading-tight">Clearance Tier</div>
              <div className="text-[11px] font-display font-black text-white uppercase tracking-wider truncate">
                {isSuperAdmin ? "Super Administrator" : isModerator ? "Staff Moderator" : currentUser?.role || "Administrator"}
              </div>
            </div>
          </div>

          {/* Navigation links */}
          <nav className="flex-1 py-3 overflow-y-auto space-y-0.5 px-3">
            {navLinks.map((link) => {
              const LinkIcon = link.icon;
              const isActive = activeTab === link.id;
              return (
                <button
                  key={link.id}
                  onClick={() => setActiveTab(link.id)}
                  className={`w-full flex items-center justify-between px-4 py-2 text-xs font-semibold uppercase tracking-wider font-mono rounded transition-all text-left cursor-pointer ${
                    isActive
                      ? "bg-amber-500 text-slate-950 shadow-sm font-bold"
                      : "text-[#a3b899] hover:bg-[#0c2e1d] hover:text-white"
                  }`}
                >
                  <div className="flex items-center space-x-3 truncate">
                    <LinkIcon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{link.label}</span>
                  </div>
                  {link.badge !== undefined && link.badge > 0 && (
                    <span className="bg-rose-600 text-white font-mono text-[9px] font-black px-1.5 py-0.5 rounded-full ml-2 shrink-0 tabular-nums">
                      {link.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Profile and Logout info footer */}
        <div className="p-4 border-t border-[#0d2a1d] bg-[#06170e] shrink-0 flex items-center justify-between">
          <div className="flex items-center space-x-2.5 overflow-hidden">
            <div className="h-8 w-8 rounded-full bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 font-bold font-mono text-xs uppercase shrink-0">
              {currentUser?.email ? currentUser.email.charAt(0) : "A"}
            </div>
            <div className="overflow-hidden min-w-0">
              <span className="block text-[11px] text-white font-bold truncate">
                {currentUser?.email || "Admin User"}
              </span>
              <span className={`inline-block text-[8.5px] font-mono uppercase tracking-wider font-extrabold px-1.5 py-0.2 rounded mt-0.5 ${
                isSuperAdmin
                  ? "bg-amber-500/20 text-amber-300"
                  : isModerator
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-blue-500/20 text-blue-300"
              }`}>
                {isSuperAdmin ? "SUPER ADMIN" : isModerator ? "MODERATOR" : currentUser?.role || "ADMIN"}
              </span>
            </div>
          </div>
          <button
            onClick={onLogout}
            className="text-slate-400 hover:text-red-400 p-1.5 hover:bg-[#0c2e1d] rounded transition-all cursor-pointer"
            title="Log Out of HQ Session"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* 2. MOBILE HEADER & MOBILE MENU */}
      <div className="md:hidden flex flex-col w-full min-w-0 h-full overflow-hidden">
        <header className="relative z-50 h-16 bg-[#081e13] border-b border-[#0d2a1d] px-4 flex items-center justify-between text-[#a3b899] shrink-0">
          <div className="flex items-center space-x-2 min-w-0">
            <span className="font-display font-black text-amber-500 uppercase tracking-wider flex items-center space-x-1.5 text-xs shrink-0">
              <ShieldAlert className="h-4.5 w-4.5 text-amber-500" />
              <span>BNCC COMMAND</span>
            </span>
            <span className={`text-[8.5px] font-mono font-black uppercase px-2 py-0.5 rounded-full border shrink-0 ${
              isSuperAdmin
                ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                : isModerator
                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                : "bg-blue-500/15 text-blue-300 border-blue-500/40"
            }`}>
              {isSuperAdmin ? "SUPER ADMIN" : isModerator ? "MODERATOR" : currentUser?.role || "ADMIN"}
            </span>
          </div>
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-1.5 text-white bg-slate-900/60 border border-slate-700/60 rounded-lg outline-none z-50 relative shrink-0"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5 text-amber-400" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 bg-[#081e13] pt-16 flex flex-col justify-between">
            {/* Mobile Drawer Top Role Banner */}
            <div className="px-4 pt-3 pb-1">
              <div className="p-2.5 rounded-lg bg-[#06170e] border border-[#0d2a1d] flex items-center space-x-2">
                <div className={`p-1.5 rounded-md ${
                  isSuperAdmin ? "bg-amber-500/20 text-amber-400" : isModerator ? "bg-emerald-500/20 text-emerald-400" : "bg-blue-500/20 text-blue-400"
                }`}>
                  {isSuperAdmin ? <ShieldAlert className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[9px] font-mono uppercase text-slate-400 font-bold leading-tight">Current Clearance</div>
                  <div className="text-[11px] font-display font-black text-white uppercase tracking-wider truncate">
                    {isSuperAdmin ? "Super Administrator" : isModerator ? "Staff Moderator" : currentUser?.role || "Administrator"}
                  </div>
                </div>
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto py-3 px-4 space-y-1">
              {navLinks.map((link) => {
                const LinkIcon = link.icon;
                const isActive = activeTab === link.id;
                return (
                  <button
                    key={link.id}
                    onClick={() => {
                      setActiveTab(link.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold uppercase tracking-wider font-mono rounded transition-all text-left ${
                      isActive
                        ? "bg-amber-500 text-slate-950 font-bold"
                        : "text-[#a3b899] hover:bg-[#0c2e1d]"
                    }`}
                  >
                    <div className="flex items-center space-x-3 truncate">
                      <LinkIcon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{link.label}</span>
                    </div>
                    {link.badge !== undefined && link.badge > 0 && (
                      <span className="bg-rose-600 text-white font-mono text-[9px] font-black px-1.5 py-0.5 rounded-full ml-2 shrink-0 tabular-nums">
                        {link.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#0d2a1d] bg-[#06170e] flex items-center justify-between">
              <div className="overflow-hidden min-w-0 pr-2">
                <div className="flex items-center space-x-1.5">
                  <span className={`text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full border shrink-0 ${
                    isSuperAdmin
                      ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                      : isModerator
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                      : "bg-blue-500/15 text-blue-300 border-blue-500/40"
                  }`}>
                    {isSuperAdmin ? "SUPER ADMIN" : isModerator ? "MODERATOR" : currentUser?.role || "ADMIN"}
                  </span>
                </div>
                <span className="text-[10px] text-white font-bold truncate block mt-0.5">{currentUser?.email}</span>
              </div>
              <button onClick={onLogout} className="text-red-400 hover:text-red-300 font-bold text-xs flex items-center space-x-1.5 font-mono shrink-0 cursor-pointer">
                <LogOut className="h-4 w-4" />
                <span>LOGOUT</span>
              </button>
            </div>
          </div>
        )}

        {/* Content pane for mobile */}
        {!mobileMenuOpen && (
          <main className="flex-1 flex flex-col overflow-hidden min-w-0">
            <div className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 flex justify-between items-center shrink-0 gap-2">
              <h2 className="font-display font-black text-slate-900 dark:text-white uppercase text-xs truncate min-w-0">
                {getActiveTabTitle()}
              </h2>
              <div className="flex items-center space-x-1.5 shrink-0">
                {isSuperAdmin && (
                  <button
                    onClick={() => setShowDriveModal(true)}
                    className={`px-2.5 py-1.5 rounded text-[9px] font-bold font-mono uppercase tracking-wider flex items-center space-x-1 border transition-all cursor-pointer whitespace-nowrap ${
                      driveConnected
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20"
                        : "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20"
                    }`}
                    title="Google Drive Cloud Photos & Sync (Super Admin exclusive)"
                  >
                    <Cloud className="h-3 w-3 shrink-0" />
                    <span>{driveConnected ? "DRIVE" : "CONNECT DRIVE"}</span>
                  </button>
                )}
                <button
                  onClick={onViewPublicSite}
                  className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 rounded text-[9px] font-bold font-mono uppercase tracking-wider flex items-center space-x-1 transition-all cursor-pointer whitespace-nowrap"
                >
                  <span>Live</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 bg-slate-50 dark:bg-slate-950">
              <AdminPanelErrorBoundary resetKey={activeTab}>
                <React.Suspense fallback={<AdminPanelSkeleton />}>
                  {renderActivePanel()}
                </React.Suspense>
              </AdminPanelErrorBoundary>
            </div>
          </main>
        )}
      </div>

      {/* 3. DESKTOP RIGHT VIEW AREA */}
      <div className="hidden md:flex flex-col flex-1 min-w-0 h-full overflow-hidden">
        {/* Top Header */}
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 flex justify-between items-center shrink-0">
          <h2 className="font-display font-black text-slate-900 dark:text-white uppercase tracking-wider text-xs">
            {getActiveTabTitle()}
          </h2>
          <div className="flex items-center space-x-3">
            {isSuperAdmin && (
              <button
                onClick={() => setShowDriveModal(true)}
                className={`px-3.5 py-2 rounded-lg text-[10px] font-bold font-mono uppercase tracking-wider flex items-center space-x-2 border transition-all cursor-pointer shadow-xs ${
                  driveConnected
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                }`}
                title="Manage Google Drive Cloud Storage and Photo Synchronization (Super Admin exclusive)"
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>{driveConnected ? "DRIVE CLOUD ACTIVE" : "CONNECT GOOGLE DRIVE"}</span>
              </button>
            )}
            <button
              onClick={onViewPublicSite}
              className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 px-4 py-2 rounded-lg text-[10px] font-bold font-mono uppercase tracking-wider flex items-center space-x-1.5 transition-all cursor-pointer"
            >
              <span>VIEW PUBLIC PORTAL</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Scroll Content panel */}
        <div className="flex-1 overflow-y-auto p-6 lg:p-8 bg-slate-50 dark:bg-slate-950">
          <AdminPanelErrorBoundary resetKey={activeTab}>
            <React.Suspense fallback={<AdminPanelSkeleton />}>
              {renderActivePanel()}
            </React.Suspense>
          </AdminPanelErrorBoundary>
        </div>
      </div>

      {/* 4. GOOGLE DRIVE CLOUD STORAGE & PHOTO MIGRATION MODAL (SUPER ADMIN ONLY) */}
      {isSuperAdmin && showDriveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-w-xl w-full p-6 space-y-5 text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center space-x-3">
                <div className={`p-2.5 rounded-lg ${driveConnected ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"}`}>
                  <Cloud className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="font-display font-black text-sm uppercase tracking-wider text-slate-900 dark:text-white">
                    Google Drive Cloud Photo Storage
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    Central Platoon Repository &amp; Photo Synchronization
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowDriveModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Connection Status Card */}
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div className="flex items-start sm:items-center space-x-3 min-w-0 flex-1">
                <HardDrive className="h-5 w-5 text-amber-500 shrink-0 mt-0.5 sm:mt-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                      Target Repository:
                    </span>
                    {driveConnected ? (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Connected</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
                        <span>Authorization Required</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                    My Drive &gt; UGC BNCC &gt; Public &amp; Private Folders
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleConnectDrive}
                disabled={connectingDrive}
                className="w-full sm:w-auto justify-center shrink-0 px-3 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-mono font-bold text-xs uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center space-x-1.5 disabled:opacity-50"
              >
                {connectingDrive ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Connecting...</span>
                  </>
                ) : (
                  <>
                    <Cloud className="h-3.5 w-3.5" />
                    <span>{driveConnected ? "Re-Authorize" : "Connect Drive"}</span>
                  </>
                )}
              </button>
            </div>

            {/* Folder Structure Preview */}
            <div className="space-y-1.5 font-mono text-[11px] bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800/80 text-slate-600 dark:text-slate-300">
              <div className="font-bold text-slate-700 dark:text-slate-200 mb-1 flex items-center space-x-1.5">
                <FolderKanban className="h-3.5 w-3.5 text-amber-500" />
                <span>Drive Storage Schema (Organized by Category):</span>
              </div>
              <div className="pl-2 space-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                <div>📁 <span className="font-bold text-slate-700 dark:text-slate-300">My Drive / UGC BNCC / Public / Profiles:</span> Cadet, Recruit &amp; Alumni portraits</div>
                <div>📁 <span className="font-bold text-slate-700 dark:text-slate-300">My Drive / UGC BNCC / Public / Gallery:</span> Approved platoon &amp; community images</div>
                <div>📁 <span className="font-bold text-slate-700 dark:text-slate-300">My Drive / UGC BNCC / Public / Camps:</span> Camp &amp; Training photography</div>
                <div>📁 <span className="font-bold text-slate-700 dark:text-slate-300">My Drive / UGC BNCC / Public / Events:</span> Tactical Operations &amp; notices</div>
                <div>📁 <span className="font-bold text-slate-700 dark:text-slate-300">My Drive / UGC BNCC / Community Submissions / Pending Review:</span> Private guest contributions awaiting admin review</div>
                <div>📁 <span className="font-bold text-slate-700 dark:text-slate-300">My Drive / UGC BNCC / Private / Cadet Records:</span> Identity cards &amp; service records</div>
              </div>
            </div>

            {/* Sync Progress Status */}
            {syncProgressText && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center space-x-2.5 text-amber-700 dark:text-amber-300 text-xs font-mono">
                <Loader2 className="h-4 w-4 animate-spin shrink-0 text-amber-500" />
                <span className="truncate">{syncProgressText}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleSyncAllExistingPhotos}
                disabled={syncingAllPhotos}
                className="flex-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-display font-black text-xs uppercase tracking-wider py-2.5 px-4 rounded-lg flex items-center justify-center space-x-2 transition-all cursor-pointer shadow-sm disabled:opacity-50"
              >
                {syncingAllPhotos ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Migrating All Photos to Drive...</span>
                  </>
                ) : (
                  <>
                    <HardDrive className="h-4 w-4" />
                    <span>Sync All Database Photos to Drive</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowDriveModal(false)}
                className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono text-xs uppercase font-bold rounded-lg cursor-pointer transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminDashboard(props: AdminDashboardProps) {
  return (
    <AdminFeedbackProvider>
      <AdminDashboardContent {...props} />
    </AdminFeedbackProvider>
  );
}
