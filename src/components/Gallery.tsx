import React from "react";
import { useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  ImageIcon,
  X,
  User as UserIcon,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Search,
  Maximize2,
  Clock,
  ShieldCheck,
  Camera,
  RefreshCw,
  Copy,
  Check,
  Trash2,
} from "lucide-react";
import { subscribeToCollection } from "../firebaseService";
import { GalleryItem, User } from "../types";
import { validateImageFile } from "../utils/fileValidation";
import { apiUrl, parseApiJson } from "../utils/apiClient";
import ImageDetailsModal from "./ImageDetailsModal";
import SEO from "./SEO";

const GALLERY_CATEGORIES = [
  "Drill",
  "Parade",
  "Camp",
  "Social Activity",
  "Training",
  "National Events",
];

const MAX_FILES_PER_BATCH = 8;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

const DEFAULT_GALLERY_PHOTOS: GalleryItem[] = [
  {
    id: "gal_1",
    title: "Annual Victory Day Parade 2025",
    category: "Parade",
    imageUrl: "",
    description:
      "UGC BNCC Contingent marching at the National Parade Ground under Ramna Regiment command.",
    uploaderName: "UGC BNCC Command",
    status: "Approved",
    createdAt: "2025-12-16",
    date: "2025-12-16",
  },
  {
    id: "gal_2",
    title: "Winter Regiment Training Camp",
    category: "Camp",
    imageUrl: "",
    description:
      "Cadets participating in tactical field maneuvers and night navigation exercises during central camp.",
    uploaderName: "UGC BNCC Command",
    status: "Approved",
    createdAt: "2025-01-20",
    date: "2025-01-20",
  },
  {
    id: "gal_3",
    title: "Voluntary Blood Donation Drive",
    category: "Social Activity",
    imageUrl: "",
    description:
      "Platoon cadets organized a voluntary blood donation drive collecting 120+ units for emergency hospital supplies.",
    uploaderName: "UGC BNCC Command",
    status: "Approved",
    createdAt: "2025-11-20",
    date: "2025-11-20",
  },
  {
    id: "gal_4",
    title: "Infantry Drill & Arms Training",
    category: "Drill",
    imageUrl: "",
    description:
      "Cadets undergoing rigorous weapon handling SOP and synchronized squad drill at campus grounds.",
    uploaderName: "UGC BNCC Command",
    status: "Approved",
    createdAt: "2025-09-10",
    date: "2025-09-10",
  },
  {
    id: "gal_5",
    title: "Leadership & First Aid Workshop",
    category: "Training",
    imageUrl: "",
    description:
      "Emergency disaster rescue, CPR certification, and battlefield first aid training conducted by Battalion medical officers.",
    uploaderName: "UGC BNCC Command",
    status: "Approved",
    createdAt: "2025-05-18",
    date: "2025-05-18",
  },
  {
    id: "gal_6",
    title: "National Independence Day Ceremony",
    category: "National Events",
    imageUrl: "",
    description:
      "Color Guard squad presenting ceremonial arms and national flag salute at college premises.",
    uploaderName: "UGC BNCC Command",
    status: "Approved",
    createdAt: "2025-03-26",
    date: "2025-03-26",
  },
];

interface SelectedPhotoPreview {
  id: string;
  file: File;
  previewUrl: string;
}

interface SubmissionSuccess {
  referenceNumber: string;
  submittedCount: number;
  title: string;
  category: string;
  contributorName: string;
}

interface GalleryProps {
  currentUser?: User | null;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Gallery({ currentUser }: GalleryProps) {
  const [searchParams, setSearchParams] = useSearchParams();

  const [photos, setPhotos] = React.useState<GalleryItem[]>([]);
  const [hasLoadedFirestore, setHasLoadedFirestore] = React.useState(false);
  const [events, setEvents] = React.useState<any[]>([]);
  const [camps, setCamps] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [activeFilter, setActiveFilter] = React.useState<string>("All");
  const [searchTerm, setSearchTerm] = React.useState("");
  const [lightboxPhoto, setLightboxPhoto] = React.useState<GalleryItem | null>(null);

  // Guest Photo Contribution Modal State
  const [showUploadModal, setShowUploadModal] = React.useState(false);
  const [selectedFiles, setSelectedFiles] = React.useState<SelectedPhotoPreview[]>([]);
  const selectedFilesRef = React.useRef<SelectedPhotoPreview[]>([]);
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<string>("Parade");
  const [contributorName, setContributorName] = React.useState("");
  const [contributorEmail, setContributorEmail] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [permissionConfirmed, setPermissionConfirmed] = React.useState(false);
  const [honeypotWebsite, setHoneypotWebsite] = React.useState("");

  // CAPTCHA Challenge State
  const [captchaToken, setCaptchaToken] = React.useState("");
  const [captchaQuestion, setCaptchaQuestion] = React.useState("");
  const [captchaAnswer, setCaptchaAnswer] = React.useState("");
  const [loadingCaptcha, setLoadingCaptcha] = React.useState(false);

  const [dragActive, setDragActive] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = React.useState<SubmissionSuccess | null>(null);
  const [copiedRef, setCopiedRef] = React.useState(false);
  const [statusNotice, setStatusNotice] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    selectedFilesRef.current = selectedFiles;
  }, [selectedFiles]);

  // Revoke any remaining object URLs on unmount
  React.useEffect(() => {
    return () => {
      selectedFilesRef.current.forEach((item) => {
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {
          // ignore
        }
      });
    };
  }, []);

  const fetchCaptchaChallenge = React.useCallback(async () => {
    setLoadingCaptcha(true);
    setCaptchaAnswer("");
    try {
      const res = await fetch(apiUrl("/api/gallery/captcha"), { cache: "no-store" });
      const data = await parseApiJson<any>(res, "Failed to load verification challenge.");
      setCaptchaToken(data.token || "");
      setCaptchaQuestion(data.question || "");
    } catch (err: any) {
      setCaptchaQuestion(err?.message || "Unable to load security check. Click refresh.");
      setCaptchaToken("");
    } finally {
      setLoadingCaptcha(false);
    }
  }, []);

  const resetUploadForm = React.useCallback(() => {
    selectedFilesRef.current.forEach((item) => {
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        // ignore
      }
    });
    setSelectedFiles([]);
    setTitle("");
    setCategory("Parade");
    setContributorName(currentUser?.email ? currentUser.email.split("@")[0] : "");
    setContributorEmail(currentUser?.email || "");
    setDescription("");
    setPermissionConfirmed(false);
    setHoneypotWebsite("");
    setCaptchaAnswer("");
    setFormError(null);
    setSubmittedRecord(null);
    setCopiedRef(false);
  }, [currentUser?.email]);

  const openContributeModal = React.useCallback(() => {
    resetUploadForm();
    setShowUploadModal(true);
    fetchCaptchaChallenge();
  }, [resetUploadForm, fetchCaptchaChallenge]);

  React.useEffect(() => {
    if (searchParams.get("upload") === "1") {
      openContributeModal();
      const next = new URLSearchParams(searchParams);
      next.delete("upload");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, openContributeModal]);

  React.useEffect(() => {
    const unsub = subscribeToCollection<GalleryItem>("gallery", (data) => {
      setPhotos(data || []);
      setHasLoadedFirestore(true);
      setLoading(false);
    });
    const unsubEvents = subscribeToCollection<any>("events", (data) => {
      setEvents(data || []);
    });
    const unsubCamps = subscribeToCollection<any>("camps", (data) => {
      setCamps(data || []);
    });
    return () => {
      unsub();
      unsubEvents();
      unsubCamps();
    };
  }, []);

  // Only show Approved (or legacy photos without status field) in the public gallery
  const displayPhotos = React.useMemo(() => {
    const source =
      hasLoadedFirestore && photos.length > 0
        ? photos.filter((p) => !p.status || p.status.toLowerCase() === "approved")
        : hasLoadedFirestore
        ? DEFAULT_GALLERY_PHOTOS
        : [];

    return [...source].sort((a, b) => {
      const dateA = new Date(a.createdAt || a.date || 0).getTime();
      const dateB = new Date(b.createdAt || b.date || 0).getTime();
      return (isNaN(dateB) ? 0 : dateB) - (isNaN(dateA) ? 0 : dateA);
    });
  }, [photos, hasLoadedFirestore]);

  const categories = ["All", ...GALLERY_CATEGORIES];

  const categoryCounts = React.useMemo(() => {
    const counts: Record<string, number> = { All: displayPhotos.length };
    GALLERY_CATEGORIES.forEach((cat) => {
      counts[cat] = displayPhotos.filter(
        (p) => (p.category || "").toLowerCase() === cat.toLowerCase()
      ).length;
    });
    return counts;
  }, [displayPhotos]);

  const filteredPhotos = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return displayPhotos.filter((p) => {
      const matchesCat =
        activeFilter === "All" ||
        (p.category || "").toLowerCase() === activeFilter.toLowerCase();
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        (p.title || "").toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q) ||
        (p.uploaderName || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
      );
    });
  }, [displayPhotos, activeFilter, searchTerm]);

  const handleCloseUploadModal = () => {
    if (submitting) return;
    setShowUploadModal(false);
    resetUploadForm();
  };

  const addSelectedFiles = (incomingList: FileList | File[]) => {
    setFormError(null);
    const incoming = Array.from(incomingList || []);
    if (incoming.length === 0) return;

    const currentCount = selectedFiles.length;
    const availableSlots = MAX_FILES_PER_BATCH - currentCount;
    if (availableSlots <= 0) {
      setFormError(`You can upload up to ${MAX_FILES_PER_BATCH} photographs per submission.`);
      return;
    }

    const accepted: SelectedPhotoPreview[] = [];
    const errors: string[] = [];

    for (const file of incoming.slice(0, availableSlots)) {
      const validation = validateImageFile(file, MAX_FILE_BYTES);
      if (!validation.valid) {
        errors.push(`${file.name}: ${validation.error || "Invalid format"}`);
        continue;
      }
      const allowedMimes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
      if (!allowedMimes.includes((file.type || "").toLowerCase())) {
        errors.push(`${file.name}: Only JPG, PNG, or WEBP photographs are supported.`);
        continue;
      }
      accepted.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (incoming.length > availableSlots) {
      errors.push(`Only the first ${availableSlots} photo(s) were added (max ${MAX_FILES_PER_BATCH} per submission).`);
    }

    if (accepted.length > 0) {
      setSelectedFiles((prev) => [...prev, ...accepted]);
    }
    if (errors.length > 0) {
      setFormError(errors.join(" "));
    }
  };

  const handleRemoveFile = (id: string) => {
    setSelectedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // ignore
        }
      }
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addSelectedFiles(e.target.files);
    }
    if (e.target) e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addSelectedFiles(e.dataTransfer.files);
    }
  };

  const handleSubmitPhotos = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (selectedFiles.length === 0) {
      setFormError("Please select at least one photograph (JPG, PNG, or WEBP).");
      return;
    }
    if (!contributorName.trim() || contributorName.trim().length < 2) {
      setFormError("Please enter your contributor name.");
      return;
    }
    if (!title.trim() || title.trim().length < 2) {
      setFormError("Please enter a title for your photo contribution.");
      return;
    }
    if (!permissionConfirmed) {
      setFormError("Please confirm that you have permission to share these photographs.");
      return;
    }
    if (!captchaToken || !captchaAnswer.trim()) {
      setFormError("Please solve the security verification question.");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      selectedFiles.forEach((item) => {
        // Upload original untouched file bytes to Google Drive Pending Review folder via server
        formData.append("photos", item.file, item.file.name);
      });
      formData.append("contributorName", contributorName.trim());
      if (contributorEmail.trim()) {
        formData.append("contributorEmail", contributorEmail.trim());
      }
      formData.append("title", title.trim());
      formData.append("category", category);
      if (description.trim()) {
        formData.append("description", description.trim());
      }
      formData.append("permissionConfirmed", "true");
      formData.append("captchaToken", captchaToken);
      formData.append("captchaAnswer", captchaAnswer.trim());
      formData.append("website", honeypotWebsite);

      const res = await fetch(apiUrl("/api/gallery/guest-submit"), {
        method: "POST",
        body: formData,
      });

      let payload: any;
      try {
        payload = await parseApiJson<any>(res, `Submission failed (HTTP ${res.status})`);
      } catch (err) {
        fetchCaptchaChallenge();
        throw err;
      }

      selectedFilesRef.current.forEach((item) => {
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {
          // ignore
        }
      });
      setSelectedFiles([]);

      const successData: SubmissionSuccess = {
        referenceNumber: payload.referenceNumber,
        submittedCount: payload.submittedCount || 1,
        title: payload.title || title.trim(),
        category: payload.category || category,
        contributorName: payload.contributorName || contributorName.trim(),
      };
      setSubmittedRecord(successData);
      setStatusNotice(
        `Submission ${successData.referenceNumber} received (${successData.submittedCount} ${
          successData.submittedCount === 1 ? "photo" : "photos"
        }). Pending administrator review before publication.`
      );
      setTimeout(() => setStatusNotice(null), 10000);
    } catch (err: any) {
      setFormError(err?.message || "Failed to submit photographs. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyReference = async (refNum: string) => {
    try {
      await navigator.clipboard.writeText(refNum);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-5 sm:space-y-7" id="media-gallery-section">
      <SEO
        title="Media Gallery & Photographic Archives | UGC BNCC"
        description="Explore photographic records of parade drills, winter training camps, social welfare drives, and cadet training exercises at Uttara Government College BNCC Platoon."
        canonicalPath="/gallery"
        breadcrumbs={[
          { name: "Home", url: "/" },
          { name: "Gallery", url: "/gallery" },
        ]}
      />

      {/* Editorial Header Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center space-x-2 text-amber-600 dark:text-amber-400 text-[10px] font-mono font-bold tracking-widest uppercase">
              <ImageIcon className="h-3.5 w-3.5" />
              <span>Visual Archive · {displayPhotos.length} {displayPhotos.length === 1 ? "Photo" : "Photos"}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-display font-black text-army-950 dark:text-white uppercase tracking-tight">
              Media Gallery
            </h1>
            <p className="text-slate-600 dark:text-slate-400 text-xs font-light">
              Parades, camps, and platoon moments since 2018.
            </p>
          </div>

          <div className="w-full lg:w-72 shrink-0">
            <div className="relative w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search title or contributor..."
                className="w-full pl-9 pr-8 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500 transition-colors"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            {categories.map((cat) => {
              const isActive =
                (cat === "All" && activeFilter === "All") ||
                cat.toLowerCase() === activeFilter.toLowerCase();
              const count = categoryCounts[cat] ?? 0;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveFilter(cat)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-semibold tracking-wide transition-all cursor-pointer whitespace-nowrap shrink-0 flex items-center space-x-1.5 border ${
                    isActive
                      ? "bg-army-900 dark:bg-amber-500 text-white dark:text-slate-950 border-army-900 dark:border-amber-500 font-bold shadow-xs"
                      : "bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-amber-500/40 hover:text-amber-600 dark:hover:text-amber-400"
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`text-[10px] ${
                      isActive ? "opacity-80" : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Compact Community Contribution Banner */}
      <section className="relative overflow-hidden rounded-xl bg-slate-950 border border-amber-500/30 p-3.5 sm:px-5 sm:py-4 shadow-sm">
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-400 flex items-center justify-center shrink-0">
              <Camera className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-display font-black text-white uppercase tracking-tight">
                Have BNCC photos to share?
              </h2>
              <p className="text-xs text-slate-300 font-light">
                Submit photographs to the BNCC archive for review.
              </p>
            </div>
          </div>

          <div className="flex items-center sm:justify-end shrink-0">
            <button
              type="button"
              onClick={openContributeModal}
              className="w-full sm:w-auto inline-flex items-center justify-center space-x-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono font-extrabold text-[11px] uppercase tracking-wider px-4 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Contribute Your Photos</span>
            </button>
          </div>
        </div>
      </section>

      {/* Submission Confirmation Toast Banner */}
      <AnimatePresence>
        {statusNotice && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 px-4 py-3 rounded-xl flex items-center justify-between gap-3 text-xs font-medium"
          >
            <div className="flex items-center space-x-2.5">
              <CheckCircle2 className="h-4.5 w-4.5 text-emerald-500 shrink-0" />
              <span>{statusNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-emerald-600 dark:text-emerald-400 hover:opacity-75 cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Media Grid: Clean 3-Column Phone Gallery on Mobile, Editorial Cards on Tablet/Desktop */}
      {loading ? (
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="bg-slate-200 dark:bg-slate-800 aspect-square sm:aspect-auto sm:bg-white sm:dark:bg-slate-900 rounded-lg sm:rounded-2xl sm:border sm:border-slate-200 sm:dark:border-slate-800 overflow-hidden animate-pulse flex flex-col"
            >
              <div className="w-full h-full sm:aspect-[4/3] bg-slate-200 dark:bg-slate-800"></div>
              <div className="hidden sm:block p-5 space-y-3">
                <div className="h-4 w-3/4 bg-slate-200 dark:bg-slate-800 rounded"></div>
                <div className="h-3 w-full bg-slate-200 dark:bg-slate-800 rounded"></div>
              </div>
            </div>
          ))}
        </div>
      ) : filteredPhotos.length === 0 ? (
        <div className="text-center py-16 px-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm space-y-3">
          <ImageIcon className="h-10 w-10 text-slate-300 dark:text-slate-700 mx-auto" />
          <p className="text-slate-800 dark:text-slate-200 font-display font-bold text-sm uppercase">
            No Published Photos Matching Filter
          </p>
          <p className="text-slate-500 dark:text-slate-400 text-xs max-w-md mx-auto">
            {searchTerm
              ? `No approved gallery photos matched "${searchTerm}".`
              : "No approved photos in this category yet. Submit a photograph for staff review!"}
          </p>
          {(activeFilter !== "All" || searchTerm) && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setActiveFilter("All");
                  setSearchTerm("");
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Show All Categories
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
          {filteredPhotos.map((photo) => (
            <motion.article
              layout
              key={photo.id}
              onClick={() => setLightboxPhoto(photo)}
              className="bg-slate-900 sm:bg-white sm:dark:bg-slate-900 rounded-lg sm:rounded-2xl sm:border sm:border-slate-200 sm:dark:border-slate-800 overflow-hidden shadow-xs sm:shadow-sm sm:hover:shadow-md transition-all group flex flex-col justify-between cursor-pointer"
            >
              <div className="relative aspect-square sm:aspect-[4/3] bg-slate-950/60 dark:bg-slate-800 overflow-hidden sm:border-b sm:border-slate-100 sm:dark:border-slate-800 flex items-center justify-center">
                {photo.imageUrl && !photo.imageUrl.includes("unsplash") ? (
                  <img
                    src={photo.imageUrl}
                    alt={`${photo.title} (${photo.category})`}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center p-2 sm:p-6 text-center text-amber-500/70">
                    <ImageIcon className="h-6 w-6 sm:h-12 sm:w-12 mb-1 sm:mb-2 text-amber-500/40" />
                    <span className="font-mono text-[8px] sm:text-[10px] text-army-300 uppercase tracking-wider font-semibold line-clamp-2">
                      {photo.title}
                    </span>
                  </div>
                )}

                {/* Mobile Phone-Gallery Title Scrim */}
                <div className="sm:hidden absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-1.5 pt-4 pointer-events-none">
                  <p className="text-[9.5px] font-medium text-white truncate leading-tight">
                    {photo.title}
                  </p>
                </div>

                {/* Desktop Hover Overlay */}
                <div className="hidden sm:flex absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity items-end justify-between p-4">
                  <span className="text-white text-[10px] font-mono uppercase tracking-wider font-bold">
                    View Details
                  </span>
                  <span className="h-7 w-7 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center shadow-sm">
                    <Maximize2 className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>

              {/* Desktop / Tablet Editorial Details */}
              <div className="hidden sm:flex p-5 flex-1 flex-col justify-between space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-amber-600 dark:text-amber-400 uppercase font-bold tracking-wider">
                    <span>{photo.category}</span>
                    {photo.date && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">&middot;</span>
                        <span className="text-slate-400 font-normal">{photo.date}</span>
                      </>
                    )}
                  </div>
                  <h3 className="font-display font-black text-slate-900 dark:text-white text-sm uppercase leading-snug tracking-wide group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors line-clamp-1">
                    {photo.title}
                  </h3>
                  <p className="text-slate-600 dark:text-slate-400 text-xs leading-relaxed font-light line-clamp-2">
                    {photo.description ||
                      "Official photograph representing platoon exercises and ceremonial achievements."}
                  </p>
                </div>

                <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/70 pt-3 font-mono gap-2">
                  <div className="flex items-center space-x-1.5 min-w-0">
                    <UserIcon className="h-3 w-3 text-amber-500 shrink-0" />
                    <span className="truncate">
                      {photo.uploaderName?.trim() || "UGC BNCC Command"}
                    </span>
                  </div>
                  <span className="text-amber-600 dark:text-amber-400 font-bold shrink-0">
                    VIEW &raquo;
                  </span>
                </div>
              </div>
            </motion.article>
          ))}
        </div>
      )}

      {/* Guest Photo Contribution Modal (Multi-Photo Original Drive Upload) */}
      <AnimatePresence>
        {showUploadModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4"
            onClick={handleCloseUploadModal}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: 12 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 12 }}
              className="bg-slate-900 text-slate-100 rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto border border-amber-500/25 shadow-2xl p-5 sm:p-6 space-y-5"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between border-b border-slate-800 pb-3.5 gap-3">
                <div>
                  <span className="block text-[10px] font-mono uppercase tracking-widest text-amber-400 font-bold">
                    BNCC Community Archive Contribution
                  </span>
                  <h2 className="text-base sm:text-lg font-display font-black text-white uppercase tracking-tight mt-0.5">
                    Contribute Your Photos
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    No account or sign-in required · Original photos are reviewed by an Admin before publication.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCloseUploadModal}
                  disabled={submitting}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                  aria-label="Close contribution modal"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {submittedRecord ? (
                <div className="py-4 text-center space-y-5">
                  <div className="h-14 w-14 rounded-2xl mx-auto flex items-center justify-center bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-base sm:text-lg font-display font-black text-white uppercase tracking-tight">
                      Contribution Received
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-md mx-auto">
                      Thank you, <strong>{submittedRecord.contributorName}</strong>.{" "}
                      <strong>{submittedRecord.submittedCount}</strong>{" "}
                      {submittedRecord.submittedCount === 1 ? "photograph" : "photographs"} for{" "}
                      &ldquo;<strong>{submittedRecord.title}</strong>&rdquo; stored securely for administrator review.
                    </p>
                  </div>

                  {/* Reference Number Card */}
                  <div className="max-w-sm mx-auto rounded-xl bg-slate-950 border border-amber-500/35 p-4 space-y-1.5">
                    <span className="block text-[10px] font-mono uppercase tracking-widest text-slate-400">
                      Submission Reference Number
                    </span>
                    <div className="flex items-center justify-center gap-2">
                      <code className="text-base sm:text-lg font-mono font-black tracking-wider text-amber-400">
                        {submittedRecord.referenceNumber}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyReference(submittedRecord.referenceNumber)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer transition-colors"
                        title="Copy reference number"
                      >
                        {copiedRef ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] font-mono text-slate-400 pt-1">
                      Status: Pending Admin Review · Category: {submittedRecord.category}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetUploadForm();
                        fetchCaptchaChallenge();
                      }}
                      className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-mono font-bold text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      Submit More Photos
                    </button>
                    <button
                      type="button"
                      onClick={handleCloseUploadModal}
                      className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-mono font-extrabold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                    >
                      Back to Gallery
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Moderation Policy Banner */}
                  <div className="p-3 rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-200 text-[11px] flex items-start space-x-2.5">
                    <Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Your original photographs are stored privately in the BNCC archive queue until verified and approved by a Platoon Administrator.
                    </span>
                  </div>

                  {formError && (
                    <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-start space-x-2">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <form onSubmit={handleSubmitPhotos} className="space-y-4">
                    {/* Hidden Honeypot Anti-Spam Field */}
                    <div className="hidden" aria-hidden="true">
                      <label htmlFor="guest-website-field">Website</label>
                      <input
                        id="guest-website-field"
                        type="text"
                        name="website"
                        tabIndex={-1}
                        autoComplete="off"
                        value={honeypotWebsite}
                        onChange={(e) => setHoneypotWebsite(e.target.value)}
                      />
                    </div>

                    {/* Multi-Photo Dropzone */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <label className="font-bold text-slate-200 uppercase tracking-wider">
                          Photographs * ({selectedFiles.length}/{MAX_FILES_PER_BATCH})
                        </label>
                        <span className="text-slate-400">JPG, PNG, WEBP · Max 15 MB each</span>
                      </div>

                      <div
                        onDragEnter={(e) => {
                          e.preventDefault();
                          setDragActive(true);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragActive(true);
                        }}
                        onDragLeave={(e) => {
                          e.preventDefault();
                          setDragActive(false);
                        }}
                        onDrop={handleDrop}
                        onClick={() => !submitting && fileInputRef.current?.click()}
                        className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-all ${
                          dragActive
                            ? "border-amber-400 bg-amber-500/10"
                            : "border-slate-700 hover:border-amber-500/60 bg-slate-950/70"
                        } ${submitting ? "opacity-60 cursor-not-allowed" : ""}`}
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleFileChange}
                          className="hidden"
                          disabled={submitting}
                        />
                        <div className="py-2 flex flex-col items-center space-y-1.5">
                          <Upload className="h-6 w-6 text-amber-400" />
                          <p className="text-xs font-semibold text-slate-200">
                            Tap to choose photos from your device or drag &amp; drop here
                          </p>
                          <p className="text-[10px] text-slate-400 font-mono">
                            Select up to {MAX_FILES_PER_BATCH} original photos in one submission
                          </p>
                        </div>
                      </div>

                      {/* Selected Photos Preview Grid */}
                      {selectedFiles.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                          {selectedFiles.map((item) => (
                            <div
                              key={item.id}
                              className="relative group rounded-lg overflow-hidden border border-slate-700 bg-slate-950"
                            >
                              <img
                                src={item.previewUrl}
                                alt={item.file.name}
                                className="w-full aspect-square object-cover"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveFile(item.id);
                                }}
                                disabled={submitting}
                                className="absolute top-1.5 right-1.5 p-1 rounded-md bg-slate-950/85 hover:bg-rose-600 text-white border border-white/15 cursor-pointer transition-colors"
                                aria-label={`Remove ${item.file.name}`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                              <div className="px-1.5 py-1 bg-slate-950/90 text-[9.5px] font-mono text-slate-300 truncate flex justify-between gap-1">
                                <span className="truncate">{item.file.name}</span>
                                <span className="text-amber-400 shrink-0">
                                  {formatFileSize(item.file.size)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Contributor Details */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-mono font-bold text-slate-300 uppercase tracking-wider">
                          Contributor Name *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={120}
                          value={contributorName}
                          onChange={(e) => setContributorName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-mono font-bold text-slate-300 uppercase tracking-wider">
                          Email (Optional)
                        </label>
                        <input
                          type="email"
                          maxLength={200}
                          value={contributorEmail}
                          onChange={(e) => setContributorEmail(e.target.value)}
                          placeholder="For archive attribution inquiry only"
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    {/* Photo Title & Category */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-mono font-bold text-slate-300 uppercase tracking-wider">
                          Photo Title *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={200}
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder="e.g., Independence Day Parade 2025"
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-mono font-bold text-slate-300 uppercase tracking-wider">
                          Category *
                        </label>
                        <select
                          required
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                        >
                          {GALLERY_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Description (Optional) */}
                    <div className="space-y-1">
                      <label className="block text-[11px] font-mono font-bold text-slate-300 uppercase tracking-wider">
                        Description (Optional)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Event context, year, location, or names of participants..."
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500 resize-none"
                      />
                    </div>

                    {/* Permission Confirmation */}
                    <label className="flex items-start space-x-2.5 p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        required
                        checked={permissionConfirmed}
                        onChange={(e) => setPermissionConfirmed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500 cursor-pointer shrink-0"
                      />
                      <span className="text-[11px] text-slate-300 leading-relaxed">
                        I confirm that I took these photographs or have permission from the copyright holder to share them publicly in the UGC BNCC community archive. *
                      </span>
                    </label>

                    {/* Anti-Spam Security Verification */}
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-amber-400 flex items-center space-x-1.5">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Anti-Spam Check *</span>
                        </span>
                        <button
                          type="button"
                          onClick={fetchCaptchaChallenge}
                          disabled={loadingCaptcha || submitting}
                          className="text-[10px] font-mono text-slate-400 hover:text-amber-400 flex items-center space-x-1 cursor-pointer"
                        >
                          <RefreshCw className={`h-3 w-3 ${loadingCaptcha ? "animate-spin" : ""}`} />
                          <span>New Question</span>
                        </button>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                        <span className="text-xs font-mono text-white bg-slate-900 border border-slate-700 px-3 py-2 rounded-lg shrink-0">
                          {loadingCaptcha ? "Loading..." : captchaQuestion}
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          value={captchaAnswer}
                          onChange={(e) => setCaptchaAnswer(e.target.value)}
                          placeholder="Enter answer"
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={handleCloseUploadModal}
                        disabled={submitting}
                        className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-mono font-bold text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting || !permissionConfirmed || selectedFiles.length === 0}
                        title={
                          !permissionConfirmed
                            ? "Please tick the permission confirmation checkbox to enable submission"
                            : undefined
                        }
                        className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-mono font-extrabold uppercase tracking-wider shadow-sm transition-colors cursor-pointer flex items-center space-x-1.5 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-amber-500 whitespace-nowrap"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Uploading Originals...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="h-3.5 w-3.5" />
                            <span>Submit for Review</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Responsive Image Details Popup Modal (Lightbox) */}
      <ImageDetailsModal
        photo={lightboxPhoto}
        photos={filteredPhotos}
        onClose={() => setLightboxPhoto(null)}
        onSelectPhoto={setLightboxPhoto}
        events={events}
        camps={camps}
      />
    </div>
  );
}
