import React from "react";
import {
  Users,
  UserCheck,
  Calendar,
  ClipboardList,
  ShieldCheck,
  Inbox,
  Image as ImageIcon,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

interface DashboardOverviewProps {
  stats: {
    totalMembers: number;
    activeCadets: number;
    alumni: number;
    events: number;
    camps: number;
    pendingApprovals: number;
    totalAwards: number;
  };
  pendingGalleryCount?: number;
  unreadInboxCount?: number;
  onNavigate: (tab: any) => void;
}

export default function DashboardOverview({
  stats,
  pendingGalleryCount = 0,
  unreadInboxCount = 0,
  onNavigate,
}: DashboardOverviewProps) {
  const totalActionItems =
    (pendingGalleryCount || 0) +
    (stats.pendingApprovals || 0) +
    (unreadInboxCount || 0);

  return (
    <div className="space-y-6">
      {/* Live Action Required Triage Strip */}
      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center space-x-2">
            {totalActionItems > 0 ? (
              <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
            )}
            <h3 className="font-display font-black text-xs uppercase tracking-wider text-slate-900 dark:text-white">
              Action Required Queue
            </h3>
          </div>
          <span
            className={`inline-flex items-center self-start sm:self-auto px-2.5 py-0.5 rounded-full font-mono text-[10px] font-bold uppercase tabular-nums border ${
              totalActionItems > 0
                ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
            }`}
          >
            {totalActionItems > 0
              ? `${totalActionItems} Pending Item${totalActionItems === 1 ? "" : "s"}`
              : "All Queues Clear"}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Pending Gallery Photos */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center space-x-3 min-w-0">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  pendingGalleryCount > 0
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    : "bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                }`}
              >
                <ImageIcon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 truncate">
                  Photo Submissions
                </div>
                <div className="font-display font-black text-lg text-slate-900 dark:text-white tabular-nums leading-tight">
                  {pendingGalleryCount}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("gallery")}
              className={`px-3 py-1.5 rounded-lg font-mono font-bold text-[10px] uppercase tracking-wider flex items-center space-x-1 transition cursor-pointer whitespace-nowrap shrink-0 ${
                pendingGalleryCount > 0
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-xs"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-500/50"
              }`}
            >
              <span>Review Photos</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {/* Pending Applications */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center space-x-3 min-w-0">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  stats.pendingApprovals > 0
                    ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                    : "bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                }`}
              >
                <ClipboardList className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 truncate">
                  Pending Admissions
                </div>
                <div className="font-display font-black text-lg text-slate-900 dark:text-white tabular-nums leading-tight">
                  {stats.pendingApprovals}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("admissions")}
              className={`px-3 py-1.5 rounded-lg font-mono font-bold text-[10px] uppercase tracking-wider flex items-center space-x-1 transition cursor-pointer whitespace-nowrap shrink-0 ${
                stats.pendingApprovals > 0
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-xs"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-500/50"
              }`}
            >
              <span>Admissions</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {/* Unread Correspondence */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center space-x-3 min-w-0">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  unreadInboxCount > 0
                    ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                    : "bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                }`}
              >
                <Inbox className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 truncate">
                  Unread Messages
                </div>
                <div className="font-display font-black text-lg text-slate-900 dark:text-white tabular-nums leading-tight">
                  {unreadInboxCount}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("inbox")}
              className={`px-3 py-1.5 rounded-lg font-mono font-bold text-[10px] uppercase tracking-wider flex items-center space-x-1 transition cursor-pointer whitespace-nowrap shrink-0 ${
                unreadInboxCount > 0
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-xs"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-500/50"
              }`}
            >
              <span>Open Inbox</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </section>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center space-x-3 sm:space-x-4">
          <div className="bg-emerald-50 dark:bg-emerald-950/45 p-2.5 sm:p-3 rounded-lg text-emerald-700 dark:text-emerald-400 shrink-0">
            <Users className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider block truncate">
              Total Profiles
            </span>
            <strong className="text-xl font-display font-black text-slate-900 dark:text-white block mt-0.5 tabular-nums">
              {stats.totalMembers}
            </strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center space-x-3 sm:space-x-4">
          <div className="bg-amber-50 dark:bg-amber-950/45 p-2.5 sm:p-3 rounded-lg text-amber-600 dark:text-amber-400 shrink-0">
            <UserCheck className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider block truncate">
              Active Platoon
            </span>
            <strong className="text-xl font-display font-black text-slate-900 dark:text-white block mt-0.5 tabular-nums">
              {stats.activeCadets}
            </strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center space-x-3 sm:space-x-4">
          <div className="bg-blue-50 dark:bg-blue-950/45 p-2.5 sm:p-3 rounded-lg text-blue-600 dark:text-blue-400 shrink-0">
            <Calendar className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider block truncate">
              Scheduled Drills
            </span>
            <strong className="text-xl font-display font-black text-slate-900 dark:text-white block mt-0.5 tabular-nums">
              {stats.events}
            </strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center space-x-3 sm:space-x-4">
          <div className="bg-rose-50 dark:bg-rose-950/45 p-2.5 sm:p-3 rounded-lg text-rose-600 dark:text-rose-400 shrink-0">
            <ClipboardList className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider block truncate">
              Pending Review
            </span>
            <strong className="text-xl font-display font-black text-slate-900 dark:text-white block mt-0.5 tabular-nums">
              {stats.pendingApprovals}
            </strong>
          </div>
        </div>
      </div>

      {/* Main Command Logistics notices */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h3 className="font-display font-bold text-xs text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2.5 uppercase tracking-widest flex items-center space-x-2">
            <ShieldCheck className="h-4 w-4 text-amber-500 shrink-0" />
            <span>Command Logistics Notices</span>
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-sans">
            Welcome to the official UGC BNCC digital control room. Review photo submissions, cadet admissions, and unit schedules directly. Keep dossiers updated to maintain accurate platoon timelines.
          </p>
          <div className="bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 rounded-lg text-[10px] text-slate-700 dark:text-slate-300 font-mono flex flex-wrap gap-x-5 gap-y-2">
            <span>
              Unit Regiment: <strong className="text-amber-600 dark:text-amber-400">3-RAMNA-UGC</strong>
            </span>
            <span>
              Alumni Indexed: <strong className="text-slate-900 dark:text-white tabular-nums">{stats.alumni}</strong>
            </span>
            <span>
              Awards Logged: <strong className="text-slate-900 dark:text-white tabular-nums">{stats.totalAwards}</strong>
            </span>
          </div>
        </div>

        <div className="bg-[#081e13] text-white p-5 sm:p-6 rounded-xl border border-amber-500/25 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="font-display font-bold text-amber-400 text-xs uppercase tracking-widest mb-2.5">
              Quick Command Links
            </h3>
            <p className="text-xs text-slate-200 font-sans leading-relaxed">
              Review visitor correspondence in the Secure Inbox, update platoon rosters, or moderate community photo uploads.
            </p>
          </div>
          <div className="mt-5 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => onNavigate("inbox")}
              className="flex-1 bg-[#124632] hover:bg-[#0c3123] border border-amber-500/40 text-amber-300 font-mono font-bold text-[10px] py-2.5 px-3 rounded-lg uppercase shadow-xs transition-all duration-200 cursor-pointer text-center flex items-center justify-center space-x-1.5 whitespace-nowrap"
            >
              <Inbox className="h-3.5 w-3.5 shrink-0" />
              <span>Secure Inbox</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate("members")}
              className="flex-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-mono font-black text-[10px] py-2.5 px-3 rounded-lg uppercase shadow-xs transition-all duration-200 cursor-pointer text-center whitespace-nowrap"
            >
              Manage Roster
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
