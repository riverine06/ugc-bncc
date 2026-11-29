import React from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  X,
  Tag,
  Calendar,
  User as UserIcon,
  ImageIcon,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { GalleryItem, PlatoonEvent } from "../types";

interface ImageDetailsModalProps {
  photo: GalleryItem | null;
  photos?: GalleryItem[];
  onClose: () => void;
  onSelectPhoto?: (photo: GalleryItem) => void;
  events?: PlatoonEvent[];
  camps?: any[];
}

export default function ImageDetailsModal({
  photo,
  photos = [],
  onClose,
  onSelectPhoto,
}: ImageDetailsModalProps) {
  const activeIndex = React.useMemo(() => {
    if (!photo || photos.length === 0) return -1;
    return photos.findIndex((p) => p.id === photo.id);
  }, [photo, photos]);

  const handleNavigate = React.useCallback(
    (direction: -1 | 1) => {
      if (!onSelectPhoto || photos.length <= 1 || activeIndex === -1) return;
      const nextIndex = (activeIndex + direction + photos.length) % photos.length;
      onSelectPhoto(photos[nextIndex]);
    },
    [onSelectPhoto, photos, activeIndex]
  );

  // Lock background page scroll while modal is open and restore on close/unmount
  React.useEffect(() => {
    if (!photo) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [photo]);

  // Keyboard shortcuts: Escape closes modal, Left/Right arrows cycle images
  React.useEffect(() => {
    if (!photo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        handleNavigate(-1);
      } else if (e.key === "ArrowRight") {
        handleNavigate(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [photo, onClose, handleNavigate]);

  const hasMultiple = photos.length > 1 && activeIndex !== -1;
  const displayDate =
    photo?.date || photo?.createdAt?.split("T")[0] || "OFFICIAL ARCHIVE";
  const displayUploader = photo?.uploaderName?.trim() || "UGC BNCC Command";

  const modalContent = (
    <AnimatePresence>
      {photo && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="image-details-modal-title"
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg sm:max-w-xl md:max-w-2xl max-h-[88vh] bg-[#0a1322] text-slate-100 rounded-2xl border border-slate-700/60 shadow-2xl p-3.5 sm:p-5 flex flex-col gap-3 overflow-hidden"
          >
            {/* Top Header: Category & Title on left, Counter & Close (X) on right */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-2.5 shrink-0">
              <div className="min-w-0 space-y-1">
                <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 font-mono text-[10px] font-bold uppercase tracking-wider">
                  <Tag className="h-3 w-3 shrink-0" />
                  <span>{photo.category}</span>
                </span>
                <h3
                  id="image-details-modal-title"
                  className="text-sm sm:text-base font-display font-black text-white uppercase tracking-tight leading-snug truncate"
                  title={photo.title}
                >
                  {photo.title}
                </h3>
              </div>

              <div className="flex items-center space-x-2 shrink-0 pt-0.5">
                {hasMultiple && (
                  <span className="px-2.5 py-1 rounded-full bg-slate-900 border border-slate-700/80 text-slate-300 font-mono text-[10.5px] font-semibold">
                    {activeIndex + 1} / {photos.length}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 w-8 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 flex items-center justify-center transition-colors cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Center Photo Stage with flanking navigation arrows */}
            <div className="flex-1 min-h-0 flex items-center justify-center gap-2 sm:gap-3.5 py-0.5">
              {hasMultiple && (
                <button
                  type="button"
                  onClick={() => handleNavigate(-1)}
                  className="hidden sm:flex shrink-0 h-9 w-9 rounded-full bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700/80 items-center justify-center transition-colors cursor-pointer shadow-sm"
                  aria-label="Previous photo"
                >
                  <ChevronLeft className="h-4.5 w-4.5" />
                </button>
              )}

              {/* Photo container hugs image dimensions so bottom metadata sits cleanly inside the photo */}
              <div className="relative inline-flex items-center justify-center rounded-xl overflow-hidden bg-slate-950 border border-slate-800/90 shadow-lg max-w-full max-h-[54vh] sm:max-h-[58vh]">
                {photo.imageUrl && !photo.imageUrl.includes("unsplash") ? (
                  <img
                    src={photo.imageUrl}
                    alt={photo.title}
                    className="block max-w-full max-h-[54vh] sm:max-h-[58vh] w-auto h-auto object-contain"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-72 h-52 sm:w-96 sm:h-64 flex flex-col items-center justify-center p-6 text-center text-amber-500/70">
                    <ImageIcon className="h-12 w-12 mb-2 text-amber-500/50" />
                    <span className="font-mono text-xs text-army-300 uppercase tracking-widest font-bold">
                      UGC BNCC Archive Frame
                    </span>
                  </div>
                )}

                {/* Mobile prev/next overlay arrows */}
                {hasMultiple && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleNavigate(-1);
                      }}
                      className="sm:hidden absolute left-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-slate-950/75 hover:bg-slate-900 text-white border border-white/15 flex items-center justify-center cursor-pointer"
                      aria-label="Previous photo"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleNavigate(1);
                      }}
                      className="sm:hidden absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-slate-950/75 hover:bg-slate-900 text-white border border-white/15 flex items-center justify-center cursor-pointer"
                      aria-label="Next photo"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </>
                )}

                {/* Uploader Name & Upload Date inside the bottom of the photo */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-3 py-2.5 pt-7 flex items-center justify-between gap-2 text-white pointer-events-none">
                  <div className="flex items-center space-x-1.5 min-w-0">
                    <UserIcon className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span className="text-[11px] sm:text-xs font-medium truncate">
                      {displayUploader}
                    </span>
                  </div>
                  <div className="flex items-center space-x-1 shrink-0 font-mono text-[10px] sm:text-[11px] text-slate-200">
                    <Calendar className="h-3 w-3 text-amber-400 shrink-0" />
                    <span>{displayDate}</span>
                  </div>
                </div>
              </div>

              {hasMultiple && (
                <button
                  type="button"
                  onClick={() => handleNavigate(1)}
                  className="hidden sm:flex shrink-0 h-9 w-9 rounded-full bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700/80 items-center justify-center transition-colors cursor-pointer shadow-sm"
                  aria-label="Next photo"
                >
                  <ChevronRight className="h-4.5 w-4.5" />
                </button>
              )}
            </div>

            {/* Compact Footer Strip (Scrollable caption if needed + Keyboard hint) */}
            {(photo.description?.trim() || hasMultiple) && (
              <div className="border-t border-slate-800/80 pt-2.5 flex items-center justify-between gap-3 shrink-0 text-[11px]">
                <div className="min-w-0 max-h-14 overflow-y-auto pr-1 text-slate-300 font-light leading-relaxed">
                  {photo.description?.trim() ? (
                    <p>{photo.description}</p>
                  ) : (
                    <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                      UGC BNCC Verified Community Archive
                    </span>
                  )}
                </div>
                {hasMultiple && (
                  <span className="hidden sm:inline-block shrink-0 font-mono text-[9.5px] uppercase tracking-wider text-slate-400">
                    Use arrow keys &larr; &rarr;
                  </span>
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modalContent, document.body);
}
