import React from "react";
import { 
  History, Search, RefreshCw, ArrowUpDown, ChevronLeft, ChevronRight, X, ShieldAlert,
  User as UserIcon, Clock, ShieldCheck, Plus, Trash2, Edit, AlertCircle, FileText, Filter,
  KeyRound, Eye, EyeOff, CheckCircle2, ChevronDown, IdCard, Copy, Check
} from "lucide-react";
import { User, UserRole, Member } from "../../types";
import { 
  subscribeToCollection, 
  generateId, 
  getSingleDocument, 
  setSingleDocument,
  logActivity 
} from "../../firebaseService";
import { firebaseConfig } from "../../firebase";

interface AuditLogsTrailProps {
  currentUser?: User | null;
  members?: Member[];
  onRefresh?: () => void;
}

interface ToastMessage {
  id: string;
  message: string;
  type: "success" | "error" | "info";
}

interface ModeratorRecord {
  email: string;
  cadetName?: string;
  cadetId?: string;
  password?: string;
  appointedAt: string;
  appointedBy: string;
}

const MODERATORS_SETTING_DOC = "moderators_list";

export default function AuditLogsTrail({ currentUser, members = [], onRefresh }: AuditLogsTrailProps) {
  const [logs, setLogs] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [searchTerm, setSearchTerm] = React.useState("");
  const [actionFilter, setActionFilter] = React.useState("All");

  // Sorting & Pagination
  const [sortBy, setSortBy] = React.useState<"timestamp" | "userEmail">("timestamp");
  const [sortOrder, setSortOrder] = React.useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = React.useState(1);
  const [itemsPerPage, setItemsPerPage] = React.useState(15);

  // Moderator Management (Super Admin only)
  const isSuperAdmin = currentUser?.role === UserRole.SUPER_ADMIN || currentUser?.email === "faisal.ab4303@gmail.com";
  const [moderators, setModerators] = React.useState<ModeratorRecord[]>([]);
  const [modLoading, setModLoading] = React.useState(false);
  const [savingMod, setSavingMod] = React.useState(false);

  // Assignment Form State
  const [selectedCadet, setSelectedCadet] = React.useState<Member | null>(null);
  const [cadetSearchQuery, setCadetSearchQuery] = React.useState("");
  const [isDropdownOpen, setIsDropdownOpen] = React.useState(false);
  const [capturedEmail, setCapturedEmail] = React.useState("");
  const [moderatorPassword, setModeratorPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [creationSuccessNotice, setCreationSuccessNotice] = React.useState<{ email: string; pass: string; name: string } | null>(null);

  // Revealed passwords & copy tracking state
  const [revealedPasswords, setRevealedPasswords] = React.useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  const toggleRevealPassword = (email: string) => {
    setRevealedPasswords((prev) => ({
      ...prev,
      [email]: !prev[email],
    }));
  };

  const copyToClipboard = async (text: string, key: string, label: string = "Copied to clipboard") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(`${label}!`, "info");
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2500);
    } catch {
      // Fallback for environments where navigator.clipboard might be restricted
      try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
        setCopiedKey(key);
        showToast(`${label}!`, "info");
        setTimeout(() => {
          setCopiedKey((curr) => (curr === key ? null : curr));
        }, 2500);
      } catch (err) {
        showToast("Unable to copy to clipboard", "error");
      }
    }
  };

  // Toasts
  const [toasts, setToasts] = React.useState<ToastMessage[]>([]);

  const showToast = (message: string, type: "success" | "error" | "info" = "success") => {
    const id = generateId("tst");
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  // Filter cadets matching name or cadet ID
  const filteredCadets = React.useMemo(() => {
    const q = cadetSearchQuery.toLowerCase().trim();
    if (!q) return members.slice(0, 10);
    return members.filter((m) => 
      (m.fullName || "").toLowerCase().includes(q) ||
      (m.id || "").toLowerCase().includes(q) ||
      (m.email || "").toLowerCase().includes(q)
    ).slice(0, 15);
  }, [members, cadetSearchQuery]);

  // Fetch Moderators list from settings
  const fetchModerators = async () => {
    setModLoading(true);
    try {
      const docData = await getSingleDocument("settings", MODERATORS_SETTING_DOC);
      if (docData?.data?.records && Array.isArray(docData.data.records)) {
        setModerators(docData.data.records);
      } else if (docData?.data?.emails && Array.isArray(docData.data.emails)) {
        // Migration from legacy array of strings
        const converted: ModeratorRecord[] = docData.data.emails.map((e: string) => ({
          email: e,
          cadetName: "Staff Moderator",
          cadetId: "",
          appointedAt: docData.data.updatedAt || new Date().toISOString(),
          appointedBy: docData.data.updatedBy || "Super Admin"
        }));
        setModerators(converted);
      } else {
        setModerators([]);
      }
    } catch (e) {
      console.warn("[AuditLogsTrail] Failed to load moderators:", e);
    } finally {
      setModLoading(false);
    }
  };

  // Reference for detecting clicks outside the dropdown
  const dropdownContainerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownContainerRef.current && !dropdownContainerRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleSelectCadet = (cadet: Member) => {
    setSelectedCadet(cadet);
    setCadetSearchQuery(cadet.fullName);
    setCapturedEmail((cadet.email || "").trim());
    setIsDropdownOpen(false);
  };

  const handleClearSelection = () => {
    setSelectedCadet(null);
    setCadetSearchQuery("");
    setCapturedEmail("");
    setModeratorPassword("");
    setIsDropdownOpen(false);
  };

  const handleGrantModerator = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = capturedEmail.toLowerCase().trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      showToast("Please provide or select a valid email address.", "error");
      return;
    }

    if (moderators.some((m) => m.email.toLowerCase() === cleanEmail)) {
      showToast("This email already holds Moderator clearance.", "info");
      return;
    }

    if (!moderatorPassword || moderatorPassword.length < 6) {
      showToast("Password must be at least 6 characters long.", "error");
      return;
    }

    setSavingMod(true);
    let secondaryAppInstance: any = null;

    try {
      // 1. Create the Firebase Auth account without replacing the current Super Admin session
      try {
        const { initializeApp, deleteApp } = await import("firebase/app");
        const { getAuth, createUserWithEmailAndPassword, updateProfile } = await import("firebase/auth");
        
        const tempAppName = `AppointModerator_${Date.now()}`;
        secondaryAppInstance = initializeApp(firebaseConfig, tempAppName);
        const secondaryAuth = getAuth(secondaryAppInstance);

        const newAuthUser = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, moderatorPassword);
        if (selectedCadet?.fullName) {
          await updateProfile(newAuthUser.user, { displayName: selectedCadet.fullName });
        }
      } catch (authErr: any) {
        const authCode = authErr?.code;
        if (authCode === "auth/email-already-in-use") {
          // Account already registered in Auth; we will attach Moderator role to it
          console.info("[AuditLogsTrail] Email already in Firebase Auth. Attaching Moderator role to existing account.");
        } else {
          throw new Error(authErr?.message || "Failed to initialize Firebase Auth credentials.");
        }
      }

      // 2. Persist to system settings
      const newRecord: ModeratorRecord = {
        email: cleanEmail,
        cadetName: selectedCadet?.fullName || "Staff Moderator",
        cadetId: selectedCadet?.id || "",
        password: moderatorPassword,
        appointedAt: new Date().toISOString(),
        appointedBy: currentUser?.email || "faisal.ab4303@gmail.com"
      };

      const updatedRecords = [...moderators, newRecord];
      const emailsList = updatedRecords.map((r) => r.email);

      await setSingleDocument("settings", MODERATORS_SETTING_DOC, {
        id: MODERATORS_SETTING_DOC,
        section: "moderators",
        data: {
          records: updatedRecords,
          emails: emailsList,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUser?.email || "faisal.ab4303@gmail.com",
        }
      });

      setModerators(updatedRecords);
      setCreationSuccessNotice({
        email: cleanEmail,
        pass: moderatorPassword,
        name: selectedCadet?.fullName || cleanEmail
      });

      handleClearSelection();
      showToast(`Moderator credentials established for ${cleanEmail}!`, "success");

      // 3. Log Audit Activity
      await logActivity(
        currentUser?.id || "superadmin",
        currentUser?.email || "faisal.ab4303@gmail.com",
        "GRANT_MODERATOR",
        "settings",
        MODERATORS_SETTING_DOC,
        `Appointed ${newRecord.cadetName} (${cleanEmail}) as Moderator with dedicated access credentials.`
      );
    } catch (err: any) {
      showToast(err?.message || "Failed to appoint Moderator.", "error");
    } finally {
      if (secondaryAppInstance) {
        try {
          const { deleteApp } = await import("firebase/app");
          await deleteApp(secondaryAppInstance);
        } catch (_) {}
      }
      setSavingMod(false);
    }
  };

  const handleRevokeModerator = async (targetEmail: string) => {
    if (!window.confirm(`Revoke Moderator clearance from ${targetEmail}? They will immediately lose access to the Command Panel.`)) {
      return;
    }

    setSavingMod(true);
    try {
      const updatedRecords = moderators.filter((m) => m.email.toLowerCase() !== targetEmail.toLowerCase());
      const emailsList = updatedRecords.map((r) => r.email);

      await setSingleDocument("settings", MODERATORS_SETTING_DOC, {
        id: MODERATORS_SETTING_DOC,
        section: "moderators",
        data: {
          records: updatedRecords,
          emails: emailsList,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUser?.email || "faisal.ab4303@gmail.com",
        }
      });

      setModerators(updatedRecords);
      showToast(`Moderator clearance revoked from ${targetEmail}`, "info");

      // Audit log entry
      await logActivity(
        currentUser?.id || "superadmin",
        currentUser?.email || "faisal.ab4303@gmail.com",
        "REVOKE_MODERATOR",
        "settings",
        MODERATORS_SETTING_DOC,
        `Revoked Moderator privileges from ${targetEmail}`
      );
    } catch (err: any) {
      showToast(err?.message || "Failed to revoke Moderator clearance", "error");
    } finally {
      setSavingMod(false);
    }
  };

  const fetchLogs = () => {
    setLoading(true);
    const unsub = subscribeToCollection<any>("activityLogs", (data) => {
      setLogs(data);
      setLoading(false);
      showToast("Audit operations ledger synchronized successfully", "success");
    });
    return unsub;
  };

  React.useEffect(() => {
    const unsub = fetchLogs();
    fetchModerators();
    return () => unsub();
  }, []);

  // Filtering
  const filteredLogs = logs.filter((l) => {
    const s = searchTerm.toLowerCase();
    const action = (l.action || "").toLowerCase();
    const details = (l.details || "").toLowerCase();
    const email = (l.userEmail || "").toLowerCase();
    const targetType = (l.targetType || "").toLowerCase();
    const targetId = (l.targetId || "").toLowerCase();

    const matchesSearch = 
      action.includes(s) || 
      details.includes(s) || 
      email.includes(s) || 
      targetType.includes(s) || 
      targetId.includes(s);

    if (!matchesSearch) return false;

    if (actionFilter !== "All") {
      const isMatch = action.includes(actionFilter.toLowerCase());
      if (!isMatch) return false;
    }

    return true;
  });

  // Sorting
  const sortedLogs = [...filteredLogs].sort((a, b) => {
    let comp = 0;
    if (sortBy === "userEmail") {
      comp = (a.userEmail || "").localeCompare(b.userEmail || "");
    } else {
      const dateA = a.timestamp || "";
      const dateB = b.timestamp || "";
      comp = dateA.localeCompare(dateB);
    }
    return sortOrder === "asc" ? comp : -comp;
  });

  // Pagination Math
  const totalItems = sortedLogs.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedLogs = sortedLogs.slice(startIndex, startIndex + itemsPerPage);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, actionFilter, sortBy, sortOrder]);

  return (
    <div id="audit-logs-panel" className="space-y-6 text-xs relative">
      {/* Toast Alert floating notifications */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-center space-x-2 px-4 py-3 rounded-lg shadow-lg text-white font-mono text-[11px] animate-slide-in-right bg-slate-800 border border-slate-700"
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

      {/* Control bar */}
      <div className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex-1 space-y-1">
          <h3 className="font-display font-black text-slate-900 dark:text-white text-xs uppercase tracking-wider flex items-center space-x-1.5">
            <History className="h-4.5 w-4.5 text-amber-500" />
            <span>Audit Trail Control Ledger</span>
          </h3>
          <p className="text-slate-400 text-[10px] uppercase font-mono mt-0.5">
            Track actions taken by administrators, security parameters, and credential changes.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto items-stretch sm:items-center">
          {/* Action Filter */}
          <div className="flex items-center space-x-1 font-mono text-[10px]">
            <span className="text-slate-400 uppercase text-[9px]">Action:</span>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-850 p-1.5 rounded font-bold"
            >
              <option value="All">All Operations</option>
              <option value="DELETE">DELETE/ARCHIVE</option>
              <option value="CREATE">CREATE</option>
              <option value="UPDATE">UPDATE</option>
              <option value="GRANT_MODERATOR">MODERATOR GRANTED</option>
              <option value="REVOKE_MODERATOR">MODERATOR REVOKED</option>
              <option value="RESTORE">RESTORE</option>
            </select>
          </div>

          <button
            onClick={() => {
              fetchLogs();
              fetchModerators();
            }}
            disabled={loading || modLoading}
            className="px-4 py-2 bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-600 text-white dark:text-slate-950 rounded-lg flex items-center justify-center space-x-1.5 font-mono uppercase text-[10px] font-extrabold cursor-pointer transition-all"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading || modLoading ? "animate-spin" : ""}`} />
            <span>Synchronize Ledger</span>
          </button>
        </div>
      </div>

      {/* SUPER ADMIN ONLY: MODERATOR CLEARANCE DELEGATION */}
      {isSuperAdmin && (
        <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 border border-amber-500/30 rounded-xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-amber-500/10 border border-amber-500/30 rounded-lg text-amber-400">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h4 className="font-display font-black text-white text-xs sm:text-sm uppercase tracking-wider flex items-center space-x-2">
                  <span>MODERATOR ACCESS DELEGATION</span>
                  <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[9px] font-mono px-2 py-0.5 rounded-full font-bold">
                    SUPER ADMIN EXCLUSIVE
                  </span>
                </h4>
                <p className="text-slate-400 text-[11px] font-mono mt-0.5">
                  Appointed moderators can access and manage all platoon modules (Members, Applications, Secure Inbox, Events, Camps, Announcements, Achievements, Gallery, Documents, and Trash), but cannot view or modify <strong>System Settings</strong> or <strong>Security Audit Logs</strong>.
                </p>
              </div>
            </div>
          </div>

          {/* Appointment Form */}
          <form onSubmit={handleGrantModerator} className="space-y-3 bg-slate-950/70 p-4 rounded-xl border border-slate-800">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Step 1: Search & Pick Cadet */}
              <div ref={dropdownContainerRef} className="space-y-1 relative">
                <label className="text-[10px] font-mono text-amber-400 font-bold uppercase tracking-wider flex items-center space-x-1">
                  <IdCard className="h-3 w-3" />
                  <span>1. Refer by Name or Cadet ID</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search name or ID (e.g. 1801, Faisal)..."
                    value={cadetSearchQuery}
                    autoComplete="off"
                    onChange={(e) => {
                      setCadetSearchQuery(e.target.value);
                      setIsDropdownOpen(true);
                      if (selectedCadet && e.target.value !== selectedCadet.fullName) {
                        setSelectedCadet(null);
                        setCapturedEmail("");
                      }
                    }}
                    onFocus={() => setIsDropdownOpen(true)}
                    disabled={savingMod}
                    className="w-full pl-3 pr-8 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono text-xs focus:outline-none focus:border-amber-500 placeholder:text-slate-500"
                  />
                  {cadetSearchQuery && (
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Cadet Dropdown list */}
                {isDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl max-h-60 overflow-y-auto z-50 divide-y divide-slate-800">
                    {filteredCadets.length === 0 ? (
                      <div className="p-3 text-slate-400 font-mono text-[11px] text-center">
                        No cadets found matching &quot;{cadetSearchQuery}&quot;
                      </div>
                    ) : (
                      filteredCadets.map((cadet) => (
                        <button
                          key={cadet.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectCadet(cadet);
                          }}
                          className="w-full text-left p-3 hover:bg-slate-800 transition-colors flex items-center justify-between font-mono text-xs cursor-pointer group"
                        >
                          <div className="min-w-0 pr-3">
                            <span className="text-white font-bold text-xs block group-hover:text-amber-400 transition-colors">
                              {cadet.fullName}
                            </span>
                            <span className="text-[10px] text-slate-400 block truncate mt-0.5">
                              ID: <strong className="text-slate-300">{cadet.id}</strong> {cadet.rank ? `• ${cadet.rank}` : ""} {cadet.department ? `• ${cadet.department}` : ""}
                            </span>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="text-[10px] text-amber-400 bg-amber-950/80 border border-amber-800/80 px-2 py-0.5 rounded font-mono block">
                              {cadet.email || "No email on record"}
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Step 2: Captured Email */}
              <div className="space-y-1">
                <label className="text-[10px] font-mono text-emerald-400 font-bold uppercase tracking-wider flex items-center space-x-1">
                  <UserIcon className="h-3 w-3" />
                  <span>2. Captured Email (Login Account)</span>
                </label>
                <input
                  type="email"
                  placeholder="Cadet email address automatically captured..."
                  value={capturedEmail}
                  onChange={(e) => setCapturedEmail(e.target.value)}
                  disabled={savingMod}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono text-xs focus:outline-none focus:border-amber-500 placeholder:text-slate-500"
                />
              </div>

              {/* Step 3: Admin Creates Password */}
              <div className="space-y-1">
                <label className="text-[10px] font-mono text-sky-400 font-bold uppercase tracking-wider flex items-center space-x-1">
                  <KeyRound className="h-3 w-3" />
                  <span>3. Create Access Password</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="Set temporary or permanent password..."
                    value={moderatorPassword}
                    onChange={(e) => setModeratorPassword(e.target.value)}
                    disabled={savingMod}
                    className="w-full pl-3 pr-8 py-2 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono text-xs focus:outline-none focus:border-amber-500 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-white cursor-pointer"
                    title={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Action Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t border-slate-900">
              <div className="text-[11px] font-mono text-slate-400 flex items-center space-x-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>
                  {selectedCadet 
                    ? `Selected: ${selectedCadet.fullName} (ID: ${selectedCadet.id})`
                    : "Select a cadet by name or ID, or manually type their email above."}
                </span>
              </div>

              <button
                type="submit"
                disabled={savingMod || !capturedEmail.trim() || !moderatorPassword.trim()}
                className="px-5 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-display font-black text-xs uppercase tracking-wider rounded-lg flex items-center justify-center space-x-2 transition-all cursor-pointer shrink-0 shadow-sm"
              >
                <Plus className="h-4 w-4" />
                <span>{savingMod ? "Assigning Credentials..." : "Assign Moderator Clearance"}</span>
              </button>
            </div>
          </form>

          {/* Success Credentials Banner with Instant Copy */}
          {creationSuccessNotice && (
            <div className="p-4 bg-emerald-950/70 border border-emerald-500/50 rounded-xl space-y-3 font-mono text-xs text-emerald-200 shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold flex items-center space-x-2 text-white text-xs sm:text-sm">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span>MODERATOR APPOINTED: {creationSuccessNotice.name}</span>
                  </div>
                  <div className="text-[11px] text-emerald-300">
                    Share these credentials with the moderator so they can authenticate into the Command Portal:
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCreationSuccessNotice(null)}
                  className="text-emerald-400 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Credentials Copy Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {/* Email Chip */}
                <div className="flex items-center justify-between bg-slate-900 border border-slate-700/80 px-3 py-2 rounded-lg text-slate-200">
                  <div className="truncate pr-2">
                    <span className="text-[10px] text-emerald-400 uppercase font-bold block">Email:</span>
                    <span className="font-bold text-white text-xs truncate block">{creationSuccessNotice.email}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(creationSuccessNotice.email, "success_email", "Email copied")}
                    className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded transition-colors cursor-pointer shrink-0"
                    title="Copy Email"
                  >
                    {copiedKey === "success_email" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {/* Password Chip */}
                <div className="flex items-center justify-between bg-slate-900 border border-slate-700/80 px-3 py-2 rounded-lg text-slate-200">
                  <div className="truncate pr-2">
                    <span className="text-[10px] text-sky-400 uppercase font-bold block">Password:</span>
                    <span className="font-bold text-white text-xs truncate block">{creationSuccessNotice.pass}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(creationSuccessNotice.pass, "success_pass", "Password copied")}
                    className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded transition-colors cursor-pointer shrink-0"
                    title="Copy Password"
                  >
                    {copiedKey === "success_pass" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              {/* One-Click Copy Full Credential Bundle */}
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const bundle = `UGC BNCC Portal Moderator Credentials\nName: ${creationSuccessNotice.name}\nEmail: ${creationSuccessNotice.email}\nPassword: ${creationSuccessNotice.pass}\nLogin URL: ${window.location.origin}/login`;
                    copyToClipboard(bundle, "success_bundle", "Full credentials bundle copied");
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-bold flex items-center space-x-1.5 cursor-pointer shadow-sm transition-colors"
                >
                  {copiedKey === "success_bundle" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-white" />
                      <span>Copied All Credentials</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Full Credentials Message</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Active Moderators List */}
          <div className="space-y-2 pt-1">
            <div className="text-[10px] font-mono uppercase text-slate-400 font-bold tracking-wider flex items-center justify-between">
              <span>ACTIVE MODERATORS ({moderators.length})</span>
              {modLoading && <span className="text-amber-400 animate-pulse">Syncing permissions...</span>}
            </div>

            {moderators.length === 0 ? (
              <div className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 text-slate-500 font-mono text-xs text-center">
                No active Moderators appointed. Use the form above to refer a cadet by name or ID and establish their credentials.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {moderators.map((record) => {
                  const isPasswordRevealed = Boolean(revealedPasswords[record.email]);
                  const hasStoredPassword = Boolean(record.password);

                  return (
                    <div
                      key={record.email}
                      className="p-3.5 bg-slate-950/90 border border-slate-800 rounded-xl space-y-2.5 font-mono text-xs hover:border-slate-700 transition-all shadow-sm flex flex-col justify-between"
                    >
                      {/* Top Row: Name, Status & Revoke */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start space-x-2 min-w-0">
                          <div className="h-2.5 w-2.5 rounded-full bg-emerald-400 mt-1 shrink-0"></div>
                          <div className="min-w-0">
                            <span className="text-slate-100 font-bold text-xs truncate block">
                              {record.cadetName || record.email}
                            </span>
                            <span className="text-[10px] text-slate-400 block truncate">
                              {record.cadetId ? `ID: ${record.cadetId} • ` : ""}Appointed {new Date(record.appointedAt).toLocaleDateString()}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRevokeModerator(record.email)}
                          disabled={savingMod}
                          className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-950/40 rounded transition-all cursor-pointer shrink-0"
                          title={`Revoke Moderator clearance from ${record.email}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Credentials Row: Email & Password with View Toggle & Copy */}
                      <div className="space-y-1.5 bg-slate-900/80 p-2.5 rounded-lg border border-slate-800/80">
                        {/* Email Row */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="truncate min-w-0">
                            <span className="text-[9px] text-slate-400 uppercase font-bold block">Account Email:</span>
                            <span className="text-amber-400 font-bold truncate block text-[11px]" title={record.email}>
                              {record.email}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(record.email, `mod_email_${record.email}`, "Email copied")}
                            className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer shrink-0"
                            title="Copy Email"
                          >
                            {copiedKey === `mod_email_${record.email}` ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>

                        {/* Password Row */}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/60">
                          <div className="truncate min-w-0 flex-1">
                            <span className="text-[9px] text-sky-400 uppercase font-bold block">Access Password:</span>
                            <span className="font-mono text-[11px] text-slate-200 block truncate">
                              {hasStoredPassword ? (
                                isPasswordRevealed ? (
                                  <strong className="text-white tracking-wider">{record.password}</strong>
                                ) : (
                                  <span className="tracking-widest text-slate-400">••••••••••</span>
                                )
                              ) : (
                                <span className="text-slate-500 italic text-[10px]">Pre-existing cadet account</span>
                              )}
                            </span>
                          </div>

                          {hasStoredPassword && (
                            <div className="flex items-center space-x-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleRevealPassword(record.email)}
                                className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer"
                                title={isPasswordRevealed ? "Hide Password" : "View Password"}
                              >
                                {isPasswordRevealed ? <EyeOff className="h-3.5 w-3.5 text-amber-400" /> : <Eye className="h-3.5 w-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(record.password!, `mod_pass_${record.email}`, "Password copied")}
                                className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer"
                                title="Copy Password"
                              >
                                {copiedKey === `mod_pass_${record.email}` ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Search & Sorting Area */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Filter audit trail by action, details, user email, or target ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 pr-4 py-1.5 w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-850 rounded text-xs focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="text-[10px] font-mono text-slate-400 uppercase">
            Discovered {sortedLogs.length} events of {logs.length} total
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-850 pt-3">
          {/* Sorting */}
          <div className="flex items-center space-x-2">
            <span className="font-mono text-slate-400 uppercase text-[9px]">Sort by:</span>
            <button
              onClick={() => {
                if (sortBy === "timestamp") {
                  setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                } else {
                  setSortBy("timestamp");
                  setSortOrder("desc");
                }
              }}
              className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold border flex items-center space-x-1 ${
                sortBy === "timestamp" 
                  ? "border-amber-500 text-amber-500 bg-amber-500/5" 
                  : "border-slate-200 dark:border-slate-800 text-slate-500"
              }`}
            >
              <span>Log Timestamp</span>
              <ArrowUpDown className="h-3 w-3" />
            </button>
            <button
              onClick={() => {
                if (sortBy === "userEmail") {
                  setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                } else {
                  setSortBy("userEmail");
                  setSortOrder("asc");
                }
              }}
              className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold border flex items-center space-x-1 ${
                sortBy === "userEmail" 
                  ? "border-amber-500 text-amber-500 bg-amber-500/5" 
                  : "border-slate-200 dark:border-slate-800 text-slate-500"
              }`}
            >
              <span>Authorized Admin</span>
              <ArrowUpDown className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Audit Log table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20">
          <h3 className="font-display font-black text-slate-900 dark:text-white text-xs uppercase tracking-wider flex items-center space-x-1.5">
            <History className="h-4.5 w-4.5 text-amber-500" />
            <span>REGIMENTAL CHRONOLOGICAL OPERATIONS TRAIL</span>
          </h3>
        </div>

        <div className="overflow-x-auto text-xs">
          {loading ? (
            <div className="p-4 space-y-3 animate-pulse">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-10 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"></div>
              ))}
            </div>
          ) : paginatedLogs.length === 0 ? (
            <div className="py-12 text-center text-slate-400 font-mono">
              NO OPERATIONS DETECTED WITH FILTER CRITERIA.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-850/60 border-b border-slate-200 dark:border-slate-850 text-slate-400 uppercase tracking-wider font-mono text-[9px] whitespace-nowrap">
                  <th className="py-3 px-3">Timestamp</th>
                  <th className="py-3 px-3">Authorized Administrator</th>
                  <th className="py-3 px-3">Secure Operation</th>
                  <th className="py-3 px-3">Affected Entity</th>
                  <th className="py-3 px-3">Dossier Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedLogs.map((log) => {
                  const actionUpper = (log.action || "").toUpperCase();
                  const isDelete = actionUpper.includes("DELETE") || actionUpper.includes("ARCHIVE") || actionUpper.includes("TRASH");
                  const isCreate = actionUpper.includes("CREATE") || actionUpper.includes("ADD") || actionUpper.includes("PUBLISH");
                  const isRestore = actionUpper.includes("RESTORE") || actionUpper.includes("RECOVER");
                  const isUpdate = actionUpper.includes("UPDATE") || actionUpper.includes("EDIT");

                  return (
                    <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-850/30 font-sans transition-colors">
                      <td className="py-2.5 px-3 font-mono text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <div className="flex items-center space-x-1.5">
                          <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          <span>{log.timestamp ? new Date(log.timestamp).toLocaleString() : "N/A"}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center space-x-2">
                          <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 shrink-0">
                            <UserIcon className="h-3 w-3" />
                          </div>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 text-xs truncate max-w-[150px]" title={log.userEmail}>
                            {log.userEmail || "system@ugcbncc.org"}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center space-x-1 font-mono text-[9px] px-2 py-0.5 rounded-full font-bold border uppercase tracking-wider ${
                          isDelete 
                            ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30" 
                            : isCreate 
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30" 
                            : isRestore 
                            ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                            : isUpdate
                            ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                        }`}>
                          {isDelete && <Trash2 className="h-3 w-3 shrink-0" />}
                          {isCreate && <Plus className="h-3 w-3 shrink-0" />}
                          {isRestore && <RefreshCw className="h-3 w-3 shrink-0" />}
                          {isUpdate && <Edit className="h-3 w-3 shrink-0" />}
                          <span>{log.action || "LOG_ENTRY"}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[10px] whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-semibold">
                          {log.targetType || "Platoon"}
                        </span>
                        <span className="text-slate-400 ml-1.5 text-[9px]">
                          ({log.targetId ? (log.targetId.length > 12 ? `${log.targetId.substring(0, 10)}...` : log.targetId) : "Global"})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 text-xs leading-relaxed">
                        <div className="bg-slate-50 dark:bg-slate-950 p-2 rounded border border-slate-200 dark:border-slate-850 text-[11px] font-sans">
                          {log.details || "Administrative event logged successfully."}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination controls */}
        {totalPages > 1 && (
          <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-850 flex justify-between items-center shadow-sm">
            <span className="text-[10px] font-mono text-slate-400">
              Page {currentPage} of {totalPages}
            </span>
            <div className="flex items-center space-x-1">
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => p - 1)}
                className="p-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 disabled:opacity-40 cursor-pointer text-slate-600 dark:text-slate-400"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => p + 1)}
                className="p-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 disabled:opacity-40 cursor-pointer text-slate-600 dark:text-slate-400"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
