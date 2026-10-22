import React, { useState, useEffect, useMemo } from "react";
import { 
  Inbox, Search, Filter, Mail, Clock, CheckCircle2, AlertCircle, 
  Trash2, Download, Paperclip, ExternalLink, RefreshCw, Eye, 
  X, Check, CornerUpLeft, FileText, ChevronDown, ChevronUp,
  FileSpreadsheet
} from "lucide-react";
import { CorrespondenceMessage } from "../../types";
import { subscribeToCollection, updateDocument, deleteDocument, softDeleteRecord, getFromLocalCache, saveToLocalCache, updateLocalCacheItem } from "../../firebaseService";
import { auth, db } from "../../firebase";
import { collection, getDocs, query, orderBy } from "firebase/firestore";

interface SecureInboxProps {
  onRefresh?: () => void;
}

export default function SecureInbox({ onRefresh }: SecureInboxProps) {
  const [messages, setMessages] = useState<CorrespondenceMessage[]>(() => {
    try {
      const cached = getFromLocalCache<CorrespondenceMessage>("correspondence");
      if (cached && Array.isArray(cached) && cached.length > 0) {
        return [...cached].sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
      }
    } catch {}
    return [];
  });
  const [loading, setLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "Unread" | "Read" | "Responded" | "HAS_FILE">("ALL");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<{ url: string; title: string; type?: string } | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "info" } | null>(null);

  const showToast = (message: string, type: "success" | "error" | "info" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const fetchMessagesDirect = async () => {
    setIsRefreshing(true);
    try {
      const q = query(collection(db, "correspondence"));
      const snap = await getDocs(q);
      const parsed: CorrespondenceMessage[] = snap.docs.map((d) => ({
        ...d.data(),
        id: d.id,
      } as any)).sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

      if (parsed.length > 0) {
        setMessages(parsed);
        saveToLocalCache("correspondence", parsed);
      }
    } catch (err: any) {
      console.warn("[SecureInbox] Direct fetch warning:", err?.message || err);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    // 1. Subscribe in real time
    const unsub = subscribeToCollection<any>("correspondence", (items) => {
      const parsed: CorrespondenceMessage[] = (items || []).map((m: any) => ({
        id: m.id || "",
        senderName: m.senderName || "Anonymous Sender",
        returnEmail: m.returnEmail || "",
        subject: m.subject || "No Subject Specified",
        message: m.message || "",
        attachment: m.attachment || null,
        status: (m.status as any) || "Unread",
        submittedAt: m.submittedAt || new Date().toISOString(),
      })).sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

      if (parsed.length > 0 || messages.length === 0) {
        setMessages(parsed);
      }
      setLoading(false);
    });

    // 2. Also run direct getDocs fetch to ensure fresh server sync on reload
    fetchMessagesDirect();

    return () => unsub();
  }, []);

  const handleUpdateStatus = async (msgId: string, newStatus: "Unread" | "Read" | "Responded") => {
    setUpdatingId(msgId);
    // Optimistically update memory and localStorage cache immediately
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, status: newStatus } : m)));
    updateLocalCacheItem("correspondence", msgId, { status: newStatus });
    try {
      await updateDocument("correspondence", msgId, { status: newStatus });
      const label = newStatus === "Responded" ? "Solved" : newStatus === "Read" ? "Read" : "Unread";
      showToast(`Marked as ${label}`, "success");
    } catch (err: any) {
      console.warn("[SecureInbox] Cloud status sync note:", err?.message || err);
      // Even if cloud write encountered a transient network hiccup, local cache retains the update
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteMessage = async (msg: CorrespondenceMessage) => {
    if (!window.confirm(`Are you sure you want to delete correspondence from "${msg.senderName}"?`)) {
      return;
    }
    setDeletingId(msg.id);
    try {
      // Soft-delete to Recycle Bin if supported, or delete document directly
      const currentUser = auth.currentUser;
      if (softDeleteRecord) {
        await softDeleteRecord(
          "correspondence",
          msg.id,
          `Query: ${msg.subject} (${msg.senderName})`,
          msg,
          currentUser?.email || "admin@ugcbncc.org",
          currentUser?.uid || "admin"
        );
      } else {
        await deleteDocument("correspondence", msg.id);
      }
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      showToast("Correspondence moved to Recycle Bin", "info");
      if (onRefresh) onRefresh();
    } catch (err: any) {
      showToast(err?.message || "Failed to delete message", "error");
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportCSV = () => {
    if (messages.length === 0) {
      showToast("No correspondence records to export.", "info");
      return;
    }

    const headers = ["ID", "Sender Name", "Return Email", "Subject", "Status", "Submitted At", "Has Attachment", "Attachment Name", "Message"];
    const rows = messages.map(m => [
      `"${m.id}"`,
      `"${m.senderName.replace(/"/g, '""')}"`,
      `"${m.returnEmail}"`,
      `"${m.subject.replace(/"/g, '""')}"`,
      `"${m.status}"`,
      `"${new Date(m.submittedAt).toLocaleString()}"`,
      m.attachment ? "YES" : "NO",
      `"${(m.attachment?.fileName || "").replace(/"/g, '""')}"`,
      `"${m.message.replace(/"/g, '""')}"`
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `ugc_bncc_secure_inbox_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast("Inbox export downloaded successfully", "success");
  };

  const filteredMessages = useMemo(() => {
    return messages.filter((m) => {
      if (statusFilter === "Unread" && m.status !== "Unread") return false;
      if (statusFilter === "Read" && m.status !== "Read") return false;
      if (statusFilter === "Responded" && m.status !== "Responded") return false;
      if (statusFilter === "HAS_FILE" && !m.attachment?.fileUrl) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        m.senderName.toLowerCase().includes(q) ||
        m.returnEmail.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        m.message.toLowerCase().includes(q) ||
        (m.attachment?.fileName || "").toLowerCase().includes(q)
      );
    });
  }, [messages, statusFilter, searchQuery]);

  const unreadCount = useMemo(() => messages.filter((m) => m.status === "Unread").length, [messages]);
  const hasFilesCount = useMemo(() => messages.filter((m) => !!m.attachment?.fileUrl).length, [messages]);

  return (
    <div className="space-y-4">
      {/* Toast Alert */}
      {toast && (
        <div className="fixed top-4 right-4 z-50 animate-bounce">
          <div className={`px-4 py-2.5 rounded-lg text-xs font-mono font-bold shadow-xl border ${
            toast.type === "success" 
              ? "bg-emerald-900 border-emerald-500 text-emerald-100" 
              : toast.type === "error" 
                ? "bg-red-900 border-red-500 text-red-100" 
                : "bg-amber-900 border-amber-500 text-amber-100"
          }`}>
            {toast.message}
          </div>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-amber-500/10 border border-amber-500/30 rounded-lg">
              <Inbox className="h-5 w-5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-display font-black uppercase tracking-wider text-white flex items-center space-x-2">
                <span>SECURE ROUTING INBOX</span>
                {unreadCount > 0 && (
                  <span className="bg-red-500 text-white text-[10px] font-mono font-black px-2 py-0.5 rounded-full animate-pulse">
                    {unreadCount} NEW
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                Official queries, cadet inquiries, and correspondence submitted via the public Contact Dispatch Desk.
              </p>
            </div>
          </div>
        </div>

        {/* Quick Stats, Refresh & Export */}
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={fetchMessagesDirect}
            disabled={isRefreshing}
            className="flex items-center space-x-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3 py-1.5 rounded-lg font-mono text-xs font-semibold cursor-pointer transition-all"
            title="Refresh messages from server"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-amber-400 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>{isRefreshing ? "SYNCING..." : "REFRESH"}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center space-x-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3 py-1.5 rounded-lg font-mono text-xs font-semibold cursor-pointer transition-all"
            title="Export messages as CSV"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
            <span>EXPORT CSV</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Controls */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3 flex flex-col md:flex-row gap-3 items-center justify-between">
        {/* Search */}
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            placeholder="Search sender, email, query subject..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 font-sans"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center space-x-1.5 overflow-x-auto w-full md:w-auto pb-1 md:pb-0">
          <button
            type="button"
            onClick={() => setStatusFilter("ALL")}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === "ALL"
                ? "bg-amber-500 text-slate-950"
                : "bg-slate-800/80 text-slate-400 hover:text-white"
            }`}
          >
            All ({messages.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("Unread")}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1 ${
              statusFilter === "Unread"
                ? "bg-red-500 text-white"
                : "bg-slate-800/80 text-slate-400 hover:text-white"
            }`}
          >
            <span>Unread</span>
            <span className="text-[10px] bg-black/20 px-1.5 py-0.2 rounded-full">{unreadCount}</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("Read")}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === "Read"
                ? "bg-amber-500 text-slate-950"
                : "bg-slate-800/80 text-slate-400 hover:text-white"
            }`}
          >
            Read ({messages.filter((m) => m.status === "Read").length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("Responded")}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === "Responded"
                ? "bg-emerald-600 text-white"
                : "bg-slate-800/80 text-slate-400 hover:text-white"
            }`}
          >
            Responded ({messages.filter((m) => m.status === "Responded").length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("HAS_FILE")}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1 ${
              statusFilter === "HAS_FILE"
                ? "bg-sky-600 text-white"
                : "bg-slate-800/80 text-slate-400 hover:text-white"
            }`}
          >
            <Paperclip className="h-3 w-3" />
            <span>Files ({hasFilesCount})</span>
          </button>
        </div>
      </div>

      {/* Messages Feed */}
      {loading ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center text-slate-400 font-mono text-xs flex flex-col items-center justify-center space-y-2">
          <RefreshCw className="h-5 w-5 animate-spin text-amber-500" />
          <span>Synchronizing correspondence transmissions...</span>
        </div>
      ) : filteredMessages.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center text-slate-400 font-mono text-xs space-y-2">
          <Inbox className="h-8 w-8 text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-300">No correspondence found</p>
          <p className="text-slate-500 text-[11px]">
            {searchQuery 
              ? `No messages matched your search query "${searchQuery}".` 
              : `No correspondence records present in the "${statusFilter}" filter.`}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMessages.map((msg) => {
            const isExpanded = expandedId === msg.id;
            const isUnread = msg.status === "Unread";
            const isResponded = msg.status === "Responded";

            return (
              <div
                key={msg.id}
                className={`border rounded-xl transition-all duration-150 overflow-hidden ${
                  isUnread
                    ? "bg-slate-900 border-amber-500/40 shadow-sm shadow-amber-500/5 ring-1 ring-amber-500/20"
                    : isResponded
                      ? "bg-slate-900/60 border-emerald-500/30"
                      : "bg-slate-900/50 border-slate-800"
                }`}
              >
                {/* Header row */}
                <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                      {isUnread && (
                        <span className="bg-red-500 text-white font-mono text-[9px] font-black px-1.5 py-0.2 rounded-sm uppercase tracking-wider animate-pulse">
                          NEW
                        </span>
                      )}
                      <span className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                        msg.status === "Unread" 
                          ? "bg-red-950 text-red-300 border border-red-800" 
                          : msg.status === "Responded" 
                            ? "bg-emerald-950 text-emerald-300 border border-emerald-800" 
                            : "bg-slate-800 text-slate-300"
                      }`}>
                        {msg.status}
                      </span>

                      <span className="text-white font-bold text-sm tracking-wide">
                        {msg.subject}
                      </span>
                    </div>

                    {/* Sender meta */}
                    <div className="flex items-center space-x-3 mt-1.5 text-xs text-slate-400 font-mono flex-wrap gap-y-1">
                      <span className="text-slate-200 font-semibold flex items-center space-x-1">
                        <span>{msg.senderName}</span>
                      </span>
                      <span>&bull;</span>
                      <a
                        href={`mailto:${msg.returnEmail}?subject=Re: ${encodeURIComponent(msg.subject)} - UGC BNCC Command`}
                        className="text-amber-400 hover:underline flex items-center space-x-1"
                        title="Click to write email response"
                      >
                        <Mail className="h-3 w-3 shrink-0" />
                        <span>{msg.returnEmail}</span>
                      </a>
                      <span>&bull;</span>
                      <span className="text-slate-500 flex items-center space-x-1">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>{new Date(msg.submittedAt).toLocaleString()}</span>
                      </span>

                      {msg.attachment?.fileUrl && (
                        <>
                          <span>&bull;</span>
                          <span className="text-sky-400 flex items-center space-x-1 bg-sky-950/80 px-2 py-0.5 rounded border border-sky-800 text-[10px]">
                            <Paperclip className="h-3 w-3 shrink-0" />
                            <span className="truncate max-w-[150px]">{msg.attachment.fileName}</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="flex items-center space-x-1.5 shrink-0">
                    {/* Mailto Reply */}
                    <a
                      href={`mailto:${msg.returnEmail}?subject=Re: ${encodeURIComponent(msg.subject)} - UGC BNCC Command`}
                      className="bg-amber-500 hover:bg-amber-400 text-slate-950 px-2.5 py-1.5 rounded text-[11px] font-mono font-bold flex items-center space-x-1 cursor-pointer transition-all"
                      title="Open Email Client to Reply"
                    >
                      <CornerUpLeft className="h-3.5 w-3.5" />
                      <span>REPLY</span>
                    </a>

                    {/* Mark as Read / Unread */}
                    {msg.status === "Unread" ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(msg.id, "Read")}
                        disabled={updatingId === msg.id}
                        className="bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 px-2 py-1.5 rounded text-[11px] font-mono font-semibold cursor-pointer transition-all"
                        title="Mark message as read"
                      >
                        READ
                      </button>
                    ) : msg.status === "Read" ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(msg.id, "Unread")}
                        disabled={updatingId === msg.id}
                        className="bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700 px-2 py-1.5 rounded text-[11px] font-mono font-semibold cursor-pointer transition-all"
                        title="Mark message as unread"
                      >
                        UNREAD
                      </button>
                    ) : null}

                    {/* Toggle Solved / Re-Open */}
                    {msg.status !== "Responded" ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(msg.id, "Responded")}
                        disabled={updatingId === msg.id}
                        className="bg-emerald-950 hover:bg-emerald-900 border border-emerald-800 text-emerald-300 px-2.5 py-1.5 rounded text-[11px] font-mono font-semibold cursor-pointer transition-all flex items-center space-x-1"
                        title="Mark inquiry as solved"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">SOLVED</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(msg.id, "Unread")}
                        disabled={updatingId === msg.id}
                        className="bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 px-2 py-1.5 rounded text-[11px] font-mono font-semibold cursor-pointer transition-all"
                        title="Re-open inquiry"
                      >
                        RE-OPEN
                      </button>
                    )}

                    {/* Expand/Collapse */}
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : msg.id)}
                      className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded cursor-pointer"
                      title={isExpanded ? "Collapse message" : "Expand message"}
                    >
                      {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>

                    {/* Delete */}
                    <button
                      type="button"
                      onClick={() => handleDeleteMessage(msg)}
                      disabled={deletingId === msg.id}
                      className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-950/40 rounded transition-all cursor-pointer"
                      title="Delete / move to Recycle Bin"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Message Body (Always visible snippet or full if expanded) */}
                <div className="px-4 pb-4 pt-1">
                  <div className={`p-3 bg-slate-950/80 rounded-lg border border-slate-800/80 text-xs text-slate-300 leading-relaxed font-sans whitespace-pre-wrap ${
                    !isExpanded ? "line-clamp-3" : ""
                  }`}>
                    {msg.message || <em className="text-slate-600">No message text provided.</em>}
                  </div>

                  {/* Attachment Preview Box */}
                  {msg.attachment?.fileUrl && (
                    <div className="mt-2.5 p-2.5 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between">
                      <div className="flex items-center space-x-2.5 min-w-0">
                        <div className="p-2 bg-sky-950/80 border border-sky-800 rounded text-sky-400 shrink-0">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-mono font-semibold text-white truncate">
                            {msg.attachment.fileName}
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono">
                            {msg.attachment.fileSize ? `${(msg.attachment.fileSize / 1024).toFixed(1)} KB` : "Attachment"} &bull; {msg.attachment.fileType || "File"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        {/* If image, preview in modal */}
                        {msg.attachment.fileType?.startsWith("image/") && (
                          <button
                            type="button"
                            onClick={() => setPreviewAttachment({ url: msg.attachment!.fileUrl, title: msg.attachment!.fileName, type: msg.attachment!.fileType })}
                            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded cursor-pointer text-xs flex items-center space-x-1"
                            title="Preview Image"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Preview</span>
                          </button>
                        )}

                        <a
                          href={msg.attachment.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          download={msg.attachment.fileName}
                          className="bg-sky-600 hover:bg-sky-500 text-white px-2.5 py-1.5 rounded text-xs font-mono font-bold flex items-center space-x-1 cursor-pointer transition-all"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download</span>
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Attachment Image Preview Modal */}
      {previewAttachment && (
        <div 
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setPreviewAttachment(null)}
        >
          <div 
            className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full overflow-hidden shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-white truncate max-w-md">
                {previewAttachment.title}
              </span>
              <button
                onClick={() => setPreviewAttachment(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center bg-black/50 max-h-[75vh] overflow-auto">
              <img
                src={previewAttachment.url}
                alt={previewAttachment.title}
                className="max-h-[70vh] object-contain rounded"
              />
            </div>
            <div className="p-3 bg-slate-950 border-t border-slate-800 flex justify-end space-x-2">
              <a
                href={previewAttachment.url}
                target="_blank"
                rel="noopener noreferrer"
                download={previewAttachment.title}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 px-3 py-1.5 rounded text-xs font-mono font-bold flex items-center space-x-1"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Attachment</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
