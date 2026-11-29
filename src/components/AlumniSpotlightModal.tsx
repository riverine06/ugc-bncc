import React from "react";
import { createPortal } from "react-dom";
import {
  X,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Search,
  Check,
  Star,
  Loader2,
  AlertTriangle,
  Users,
} from "lucide-react";
import { Member, MemberStatus, User } from "../types";
import { setSingleDocument, logActivity } from "../firebaseService";

interface AlumniSpotlightModalProps {
  isOpen: boolean;
  onClose: () => void;
  alumniPool: Member[];
  currentIds?: string[];
  defaultFallbackIds?: string[];
  onSaved?: (savedIds: string[]) => void;
  currentUser?: User | null;
}

export default function AlumniSpotlightModal({
  isOpen,
  onClose,
  alumniPool,
  currentIds,
  defaultFallbackIds,
  onSaved,
  currentUser,
}: AlumniSpotlightModalProps) {
  const [orderedIds, setOrderedIds] = React.useState<string[]>([]);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const memberMap = React.useMemo(() => {
    const map = new Map<string, Member>();
    (alumniPool || []).forEach((m) => {
      if (m && m.id) {
        map.set(m.id, m);
      }
    });
    return map;
  }, [alumniPool]);

  // Initialize selection ONLY when the modal transitions from closed -> open
  // so parent re-renders (e.g. hero slideshow timer or background snapshots)
  // never reset the user's in-progress selection or ordering.
  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!justOpened) return;

    const initialSource = Array.isArray(currentIds)
      ? currentIds
      : Array.isArray(defaultFallbackIds)
      ? defaultFallbackIds
      : [];
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const id of initialSource) {
      if (typeof id === "string" && id && !seen.has(id) && memberMap.has(id)) {
        seen.add(id);
        deduped.push(id);
      }
    }
    setOrderedIds(deduped);
    setSearchQuery("");
    setError(null);
  }, [isOpen, currentIds, defaultFallbackIds, memberMap]);

  // Lock background scroll & handle ESC
  React.useEffect(() => {
    if (!isOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, saving, onClose]);

  const selectedMembers = React.useMemo(() => {
    return orderedIds
      .map((id) => memberMap.get(id))
      .filter((m): m is Member => Boolean(m));
  }, [orderedIds, memberMap]);

  const selectedIndexMap = React.useMemo(() => {
    const idxMap = new Map<string, number>();
    orderedIds.forEach((id, idx) => idxMap.set(id, idx));
    return idxMap;
  }, [orderedIds]);

  const filteredPool = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...(alumniPool || [])].sort((a, b) =>
      (a.fullName || "").localeCompare(b.fullName || "")
    );
    if (!q) return sorted;
    return sorted.filter((m) => {
      const haystack = [
        m.fullName,
        m.rank,
        m.session,
        m.department,
        m.currentProfession,
        m.currentOrganization,
        m.id,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [alumniPool, searchQuery]);

  const handleAdd = (id: string) => {
    setOrderedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const handleRemove = (id: string) => {
    setOrderedIds((prev) => prev.filter((item) => item !== id));
  };

  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    setOrderedIds((prev) => {
      const next = [...prev];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleMoveDown = (index: number) => {
    setOrderedIds((prev) => {
      if (index >= prev.length - 1) return prev;
      const next = [...prev];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleClearAll = () => {
    setOrderedIds([]);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await setSingleDocument("homepage", "main", {
        alumniSpotlightIds: orderedIds,
      });
      if (currentUser?.id && currentUser?.email) {
        logActivity(
          currentUser.id,
          currentUser.email,
          "UPDATE_ALUMNI_SPOTLIGHT",
          "homepage",
          "main",
          `Updated Home Alumni Spotlight (${orderedIds.length} selected in custom order)`
        ).catch(() => {});
      }
      onSaved?.(orderedIds);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to save Alumni Spotlight selection.");
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="alumni-spotlight-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-amber-500/30 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-900 dark:text-slate-100"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-500 shrink-0">
              <Star className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="alumni-spotlight-modal-title"
                className="font-display font-black text-sm sm:text-base uppercase tracking-wider text-slate-900 dark:text-white truncate"
              >
                Manage Alumni Spotlight Order
              </h3>
              <p className="text-[11px] font-sans text-slate-500 dark:text-slate-400 truncate">
                Only the alumni selected below will appear on the Home Spotlight, in this exact order.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body - Two Columns */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {/* Left: Selected Ordered List */}
          <div className="flex flex-col min-h-[220px] max-h-[42vh] md:max-h-none overflow-hidden bg-white dark:bg-slate-900">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-950/40">
              <div className="flex items-center space-x-2">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400">
                  Selected Spotlight Order
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  {selectedMembers.length}
                </span>
              </div>
              {selectedMembers.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="text-[10px] font-mono font-bold uppercase text-rose-600 dark:text-rose-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Clear All
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {selectedMembers.length === 0 ? (
                <div className="h-full min-h-[150px] flex flex-col items-center justify-center text-center p-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  <Users className="h-7 w-7 text-slate-300 dark:text-slate-600 mb-2" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    No Alumni Selected
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 max-w-xs">
                    Add alumni from the directory list on the right to display them on the Home Spotlight.
                  </p>
                </div>
              ) : (
                selectedMembers.map((alum, idx) => (
                  <div
                    key={alum.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 hover:border-amber-500/40 transition-colors"
                  >
                    <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                      <span className="w-7 h-7 rounded-lg bg-amber-500 text-army-950 font-mono font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                        #{idx + 1}
                      </span>
                      {alum.photoUrl ? (
                        <img
                          src={alum.photoUrl}
                          alt={alum.fullName}
                          className="w-9 h-9 rounded-full object-cover border border-amber-500/50 shrink-0"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-army-800 text-amber-400 font-bold text-xs flex items-center justify-center shrink-0">
                          {alum.fullName.charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {alum.fullName}
                        </p>
                        <p className="text-[10px] font-mono text-amber-600 dark:text-amber-400 truncate">
                          {alum.rank} • {alum.session || alum.joiningYear}
                        </p>
                        {(alum.currentProfession || alum.currentOrganization) && (
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {[alum.currentProfession, alum.currentOrganization]
                              .filter(Boolean)
                              .join(" @ ")}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center space-x-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMoveUp(idx)}
                        disabled={idx === 0}
                        title="Move up"
                        aria-label={`Move ${alum.fullName} up`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-400 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveDown(idx)}
                        disabled={idx === selectedMembers.length - 1}
                        title="Move down"
                        aria-label={`Move ${alum.fullName} down`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-400 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(alum.id)}
                        title="Remove from Spotlight"
                        aria-label={`Remove ${alum.fullName} from Spotlight`}
                        className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white cursor-pointer transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Available Alumni Pool */}
          <div className="flex flex-col min-h-[220px] max-h-[42vh] md:max-h-none overflow-hidden bg-slate-50/40 dark:bg-slate-950/30">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Available Alumni & Former PUOs
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {filteredPool.length} found
                </span>
              </div>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, rank, session, or profession..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {filteredPool.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400 font-mono">
                  No matching alumni profiles found.
                </div>
              ) : (
                filteredPool.map((alum) => {
                  const selectedIdx = selectedIndexMap.get(alum.id);
                  const isSelected = selectedIdx !== undefined;
                  return (
                    <div
                      key={alum.id}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-colors ${
                        isSelected
                          ? "border-amber-500/40 bg-amber-50/60 dark:bg-amber-950/20"
                          : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                        {alum.photoUrl ? (
                          <img
                            src={alum.photoUrl}
                            alt={alum.fullName}
                            className="w-9 h-9 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center shrink-0">
                            {alum.fullName.charAt(0)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center space-x-1.5">
                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {alum.fullName}
                            </p>
                            {alum.status === MemberStatus.FORMER_PUO && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold uppercase bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                Former PUO
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {alum.rank} • {alum.session || alum.joiningYear}
                          </p>
                          {(alum.currentProfession || alum.currentOrganization) && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {[alum.currentProfession, alum.currentOrganization]
                                .filter(Boolean)
                                .join(" @ ")}
                            </p>
                          )}
                        </div>
                      </div>

                      {isSelected ? (
                        <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-bold uppercase whitespace-nowrap shrink-0">
                          <Check className="h-3 w-3" />
                          <span>#{selectedIdx + 1}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAdd(alum.id)}
                          className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-army-950 text-[10px] font-mono font-black uppercase cursor-pointer transition-colors whitespace-nowrap shrink-0 shadow-xs"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Add</span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            {error ? (
              <div className="flex items-center space-x-2 text-rose-600 dark:text-rose-400 text-xs font-mono">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span className="truncate">{error}</span>
              </div>
            ) : (
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {selectedMembers.length === 0
                  ? "Saving 0 selected profiles will hide the Alumni Spotlight cards on Home."
                  : `${selectedMembers.length} alumni profile${
                      selectedMembers.length === 1 ? "" : "s"
                    } will display in exact #1–#${selectedMembers.length} order.`}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end space-x-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono font-bold text-[11px] uppercase cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-army-950 font-mono font-black text-[11px] uppercase inline-flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Save Spotlight Order</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return modalContent;
  return createPortal(modalContent, document.body);
}
