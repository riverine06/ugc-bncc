import React from "react";
import { Plus, Edit, Trash2, Calendar, ClipboardList, CheckCircle, Clock, Loader2, History, Users, Shield, Sparkles, Image as ImageIcon } from "lucide-react";
import { Member, PlatoonEvent, EventType, AttendanceStatus } from "../../types";
import { subscribeToCollection, createDocument } from "../../firebaseService";
import { useAdminFeedback } from "./AdminUIFeedback";
import { InstitutionalEmptyState } from "./AdminStateFeedback";
import ImageField from "../ImageField";

interface OperationsSchedulerProps {
  events: PlatoonEvent[];
  members: Member[];
  onRefresh: () => void;
  onDeleteEvent: (id: string, name: string) => void;
  onStartEdit: (evt: PlatoonEvent) => void;
  form: any;
  setForm: (form: any) => void;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export default function OperationsScheduler({
  events,
  members,
  onRefresh,
  onDeleteEvent,
  onStartEdit,
  form,
  setForm,
  editingId,
  setEditingId,
  onSubmit,
}: OperationsSchedulerProps) {
  const { showToast, isBusy } = useAdminFeedback();
  const [activeAttendanceEvent, setActiveAttendanceEvent] = React.useState<PlatoonEvent | null>(null);
  const [attendanceList, setAttendanceList] = React.useState<any[]>([]);
  const [savingAttendance, setSavingAttendance] = React.useState<string | null>(null);
  const [filterMode, setFilterMode] = React.useState<"all" | "upcoming" | "past">("all");

  React.useEffect(() => {
    if (!activeAttendanceEvent) {
      setAttendanceList([]);
      return;
    }

    const unsub = subscribeToCollection<any>("eventAttendance", (data) => {
      const filtered = data.filter((item) => item.eventId === activeAttendanceEvent.id);
      setAttendanceList(filtered);
    });

    return () => unsub();
  }, [activeAttendanceEvent]);

  const handleMarkAttendance = async (memberId: string, status: AttendanceStatus) => {
    if (!activeAttendanceEvent || savingAttendance || isBusy) return;
    setSavingAttendance(memberId);
    try {
      const id = `att_${activeAttendanceEvent.id}_${memberId}`;
      await createDocument("eventAttendance", {
        id,
        eventId: activeAttendanceEvent.id,
        memberId,
        status,
        markedAt: new Date().toISOString(),
      }, id);
      showToast(`Roster attendance recorded as ${status}.`, "success", "ROSTER UPDATED");
    } catch (err: any) {
      showToast(err.message || "Failed to record attendance.", "error", "ROSTER FAILED");
    } finally {
      setSavingAttendance(null);
    }
  };

  const getAttendanceStatus = (memberId: string) => {
    const record = attendanceList.find((a) => a.memberId === memberId);
    return record ? record.status : "Unmarked";
  };

  const filteredEvents = React.useMemo(() => {
    const now = new Date();
    return events.filter((evt) => {
      const isPast = Boolean(evt.isPastEvent) || (Boolean(evt.date) && new Date(evt.date) < now);
      if (filterMode === "upcoming") return !isPast;
      if (filterMode === "past") return isPast;
      return true;
    }).sort((a, b) => {
      return (b.date || "").localeCompare(a.date || "");
    });
  }, [events, filterMode]);

  const pastCount = React.useMemo(() => {
    const now = new Date();
    return events.filter((e) => Boolean(e.isPastEvent) || (Boolean(e.date) && new Date(e.date) < now)).length;
  }, [events]);

  const upcomingCount = events.length - pastCount;

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-black text-slate-900 dark:text-white text-xs uppercase tracking-wider flex items-center space-x-1.5">
            <span>TACTICAL OPERATIONS & ROSTERS</span>
            <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-500 font-bold border border-amber-500/30">
              EST. 2018
            </span>
          </h3>
          <p className="text-slate-400 text-[10px] mt-0.5">
            Schedule future operations or record historical platoon milestones dating back to 2018.
          </p>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-850 p-1 rounded-lg border border-slate-200 dark:border-slate-800 text-[10px] font-mono font-bold">
          <button
            type="button"
            onClick={() => setFilterMode("all")}
            className={`px-2.5 py-1 rounded transition-all cursor-pointer ${
              filterMode === "all"
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            ALL ({events.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode("upcoming")}
            className={`px-2.5 py-1 rounded transition-all cursor-pointer ${
              filterMode === "upcoming"
                ? "bg-amber-500 text-slate-950 shadow-sm font-black"
                : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            UPCOMING ({upcomingCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode("past")}
            className={`px-2.5 py-1 rounded transition-all cursor-pointer flex items-center space-x-1 ${
              filterMode === "past"
                ? "bg-emerald-600 text-white shadow-sm font-black"
                : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <History className="h-3 w-3" />
            <span>2018+ ARCHIVES ({pastCount})</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Events lists and attendance toggles */}
        <div className="lg:col-span-2 space-y-6">
          {/* Active events card list */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <h4 className="font-display font-bold text-slate-900 dark:text-white text-xs uppercase flex items-center space-x-1.5">
                <span>PLATOON OPERATIONS LEDGER</span>
                <span className="text-[9px] text-slate-400 font-mono font-normal">
                  ({filteredEvents.length} displayed)
                </span>
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {filteredEvents.map((evt) => {
                const isPast = Boolean(evt.isPastEvent) || (Boolean(evt.date) && new Date(evt.date) < new Date());
                const isUnlim = evt.isUnlimited || !evt.maxParticipants || evt.maxParticipants <= 0;

                return (
                  <div
                    key={evt.id}
                    className={`p-4 rounded-xl border flex flex-col justify-between transition-all ${
                      isPast
                        ? "bg-slate-50/80 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800"
                        : "bg-slate-50 dark:bg-slate-850 border-slate-200/80 dark:border-slate-800 shadow-sm"
                    }`}
                  >
                    <div className="space-y-2.5">
                      {evt.imageUrl && (
                        <div className="h-28 w-full rounded-lg overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <img
                            src={evt.imageUrl}
                            alt={evt.name}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLElement).parentElement!.style.display = 'none';
                            }}
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-1 flex-wrap">
                        <div className="flex items-center space-x-1.5">
                          <span className="inline-block bg-amber-500/10 text-amber-500 font-mono text-[9px] px-1.5 py-0.5 rounded uppercase font-bold">
                            {evt.eventType}
                          </span>
                          {evt.requiresRegistration ? (
                            <span className="inline-block bg-amber-500/15 text-amber-600 dark:text-amber-400 font-mono text-[8.5px] px-1.5 py-0.5 rounded uppercase font-bold border border-amber-500/30">
                              RSVP REQUIRED {evt.registrationFee ? `• ${evt.registrationFee}৳` : "• FREE"}
                            </span>
                          ) : (
                            <span className="inline-block bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[8.5px] px-1.5 py-0.5 rounded uppercase font-bold border border-emerald-500/20">
                              NOTICE STYLE
                            </span>
                          )}
                        </div>

                        {isPast ? (
                          <span className="inline-flex items-center space-x-1 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 font-mono text-[8px] font-bold px-1.5 py-0.5 rounded uppercase">
                            <History className="h-2.5 w-2.5" />
                            <span>HISTORICAL (2018+)</span>
                          </span>
                        ) : (
                          <span className="inline-block bg-sky-500/10 text-sky-400 font-mono text-[8px] font-bold px-1.5 py-0.5 rounded uppercase">
                            UPCOMING
                          </span>
                        )}
                      </div>

                      <h5 className="font-display font-bold text-slate-900 dark:text-white text-xs leading-tight">
                        {evt.name}
                      </h5>

                      <div className="space-y-1 text-[10px] text-slate-400 font-mono">
                        <p className="flex items-center space-x-1">
                          <Clock className="h-3 w-3 text-slate-400" />
                          <span>{evt.date} {evt.time ? `| ${evt.time}` : ""}</span>
                        </p>
                        <p className="truncate">
                          Venue: {evt.venue || "Platoon Grounds"}
                        </p>
                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800/50 text-[9px]">
                          <span className="text-slate-500 dark:text-slate-400">
                            {evt.requiresRegistration
                              ? (isUnlim ? "Capacity: Unlimited" : `Max: ${evt.maxParticipants} Cadets`)
                              : "Attendance: Open to all"}
                          </span>
                          <span className={evt.registrationDeadline ? "text-amber-500" : "text-slate-400"}>
                            {isPast
                              ? "Status: Archived"
                              : evt.requiresRegistration
                              ? (evt.registrationDeadline ? `Deadline: ${evt.registrationDeadline}` : "Deadline: Open")
                              : "Notice Style"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 sm:gap-2 pt-4 border-t border-slate-100 dark:border-slate-800/60 mt-3 text-[10px]">
                      <button
                        onClick={() => onStartEdit(evt)}
                        className="bg-white dark:bg-slate-800 hover:bg-slate-100 p-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded flex-1 min-w-[65px] flex items-center justify-center space-x-1 cursor-pointer font-bold"
                      >
                        <Edit className="h-3.5 w-3.5" />
                        <span>EDIT</span>
                      </button>

                      <button
                        onClick={() => setActiveAttendanceEvent(evt)}
                        className="bg-amber-500 hover:bg-amber-600 p-1.5 text-slate-950 font-bold rounded flex-1 min-w-[75px] flex items-center justify-center space-x-1 cursor-pointer font-mono text-[9px] tracking-wide"
                      >
                        <ClipboardList className="h-3.5 w-3.5" />
                        <span>ROSTER</span>
                      </button>

                      <button
                        onClick={() => onDeleteEvent(evt.id, evt.name)}
                        className="text-slate-400 hover:text-red-500 p-1.5 border border-slate-200 dark:border-slate-700 rounded cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {filteredEvents.length === 0 && (
                <div className="col-span-full">
                  <InstitutionalEmptyState
                    title={filterMode === "past" ? "NO HISTORICAL ARCHIVES RECORDED" : "NO OPERATIONS SCHEDULED"}
                    message={
                      filterMode === "past"
                        ? "No past operations from 2018 have been logged yet. Use the form on the right and check 'Historical Event' to record past events."
                        : "There are currently no operations matching the selected filter."
                    }
                  />
                </div>
              )}
            </div>
          </div>

          {/* Attendance roster sheet */}
          {activeAttendanceEvent && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4">
              <div className="flex justify-between items-center border-b border-slate-100 dark:border-slate-800 pb-2">
                <div>
                  <h4 className="font-display font-black text-slate-900 dark:text-white text-xs uppercase">
                    LOG ATTENDANCE: {activeAttendanceEvent.name}
                  </h4>
                  <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                    Operations Date: {activeAttendanceEvent.date}
                  </p>
                </div>
                <button
                  onClick={() => setActiveAttendanceEvent(null)}
                  className="text-xs text-slate-400 hover:text-slate-600 underline cursor-pointer"
                >
                  Close
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto pr-1">
                {members.filter(m => m.status === "Active Cadet").map((m) => (
                  <div key={m.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-slate-100 text-xs truncate">{m.fullName}</div>
                      <div className="text-[9px] text-slate-400 font-mono">ID: {m.id} | {m.rank}</div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-mono font-bold">
                      <button
                        onClick={() => handleMarkAttendance(m.id, AttendanceStatus.PRESENT)}
                        className={`px-2 py-1 rounded cursor-pointer border ${
                          getAttendanceStatus(m.id) === "Present"
                            ? "bg-emerald-500 border-emerald-500 text-white"
                            : "bg-slate-50 border-slate-200 dark:bg-slate-800 dark:border-slate-700 text-slate-400"
                        }`}
                      >
                        PRESENT
                      </button>
                      <button
                        onClick={() => handleMarkAttendance(m.id, AttendanceStatus.ABSENT)}
                        className={`px-2 py-1 rounded cursor-pointer border ${
                          getAttendanceStatus(m.id) === "Absent"
                            ? "bg-red-500 border-red-500 text-white"
                            : "bg-slate-50 border-slate-200 dark:bg-slate-800 dark:border-slate-700 text-slate-400"
                        }`}
                      >
                        ABSENT
                      </button>
                      <button
                        onClick={() => handleMarkAttendance(m.id, AttendanceStatus.EXCUSED)}
                        className={`px-2 py-1 rounded cursor-pointer border ${
                          getAttendanceStatus(m.id) === "Excused"
                            ? "bg-amber-500 border-amber-500 text-slate-950"
                            : "bg-slate-50 border-slate-200 dark:bg-slate-800 dark:border-slate-700 text-slate-400"
                        }`}
                      >
                        EXCUSED
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Schedule/Edit Form */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4 h-fit">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-2">
            <h4 className="font-display font-black text-slate-900 dark:text-white text-xs uppercase tracking-wider">
              {editingId ? "EDIT OPERATION DETAILS" : "SCHEDULE / ARCHIVE OPERATION"}
            </h4>
            <p className="text-[10px] text-slate-400 mt-0.5">
              Record upcoming schedules or historical events since 2018.
            </p>
          </div>

          <form onSubmit={onSubmit} className="space-y-4 text-xs">
            {/* Historical Past Event Toggle */}
            <div className={`p-3 rounded-lg border transition-all ${
              form.isPastEvent
                ? "bg-amber-500/10 dark:bg-amber-950/30 border-amber-500/40"
                : "bg-slate-50 dark:bg-slate-850 border-slate-200 dark:border-slate-800"
            }`}>
              <label className="flex items-start justify-between cursor-pointer select-none gap-2">
                <div className="space-y-0.5">
                  <span className="font-mono font-bold text-[10px] uppercase flex items-center space-x-1.5 text-amber-700 dark:text-amber-400">
                    <History className="h-3.5 w-3.5 shrink-0" />
                    <span>Past Event Archive (2018–Present)</span>
                  </span>
                  <p className="text-[9px] text-slate-500 dark:text-slate-400 leading-snug">
                    Enable to record historical drills, reunions, camps, or celebrations conducted since platoon founding in 2018.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.isPastEvent)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setForm({
                      ...form,
                      isPastEvent: checked,
                      registrationDeadline: checked ? "" : form.registrationDeadline,
                    });
                  }}
                  className="h-4 w-4 mt-0.5 rounded text-amber-500 focus:ring-amber-500 cursor-pointer accent-amber-500 shrink-0"
                />
              </label>
            </div>

            {/* Registration vs Notice Mode Selector */}
            {!form.isPastEvent && (
              <div className="space-y-1.5">
                <label className="font-mono text-slate-500 uppercase text-[9px] block">
                  Operation Format & Attendance Policy *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, requiresRegistration: false })}
                    className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer flex flex-col justify-between ${
                      !form.requiresRegistration
                        ? "bg-emerald-500/10 border-emerald-500 text-emerald-900 dark:text-emerald-300 ring-1 ring-emerald-500/40"
                        : "bg-slate-50 dark:bg-slate-850 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center space-x-1.5 font-mono text-[10px] font-bold uppercase">
                      <CheckCircle className={`h-3.5 w-3.5 ${!form.requiresRegistration ? "text-emerald-500" : "text-slate-400"}`} />
                      <span>Notice Style (Default)</span>
                    </div>
                    <p className="text-[8.5px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                      Open attendance. Direct muster at venue. No registration form or fee.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setForm({ ...form, requiresRegistration: true })}
                    className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer flex flex-col justify-between ${
                      form.requiresRegistration
                        ? "bg-amber-500/10 border-amber-500 text-amber-900 dark:text-amber-300 ring-1 ring-amber-500/40"
                        : "bg-slate-50 dark:bg-slate-850 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center space-x-1.5 font-mono text-[10px] font-bold uppercase">
                      <ClipboardList className={`h-3.5 w-3.5 ${form.requiresRegistration ? "text-amber-500" : "text-slate-400"}`} />
                      <span>Requires Registration</span>
                    </div>
                    <p className="text-[8.5px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                      Online registration form, optional entry fee, and capacity quota.
                    </p>
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="font-mono text-slate-500 uppercase text-[9px]">Event Name *</label>
              <input
                type="text"
                required
                placeholder={form.isPastEvent ? "e.g., Annual Parade Ceremony 2019" : "e.g., Weekly Parade Drill #10"}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-mono text-slate-500 uppercase text-[9px]">Event Type</label>
              <select
                value={form.eventType}
                onChange={(e) => setForm({ ...form, eventType: e.target.value })}
                className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-2 w-full text-slate-700 dark:text-slate-300 focus:outline-none"
              >
                <option value="Parade">Weekly Parade Drill</option>
                <option value="Training">Tactical Training</option>
                <option value="Camp">Regiment Camp</option>
                <option value="Blood Donation">Blood Donation Campaign</option>
                <option value="Iftar Mahfil">Iftar Mahfil & Reunion</option>
                <option value="Community Service">Civil assistance / Relief</option>
                <option value="National Day">National Day Celebration</option>
                <option value="Workshop">Workshop / Seminar</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-mono text-slate-500 uppercase text-[9px]">
                  Date * {form.isPastEvent ? "(2018+)" : ""}
                </label>
                <input
                  type="date"
                  required
                  min="2018-01-01"
                  value={form.date}
                  onChange={(e) => {
                    const newDate = e.target.value;
                    const isDatePast = Boolean(newDate) && new Date(newDate) < new Date();
                    setForm({
                      ...form,
                      date: newDate,
                      isPastEvent: form.isPastEvent || isDatePast,
                    });
                  }}
                  className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="font-mono text-slate-500 uppercase text-[9px]">
                  Time {form.isPastEvent ? "(Optional)" : ""}
                </label>
                <input
                  type="text"
                  placeholder={form.isPastEvent ? "e.g., Day-long or 08:00 AM" : "e.g., 07:00 AM"}
                  value={form.time}
                  onChange={(e) => setForm({ ...form, time: e.target.value })}
                  className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-mono text-slate-500 uppercase text-[9px]">Venue Location *</label>
              <input
                type="text"
                required
                placeholder="e.g., College Parade Grounds"
                value={form.venue}
                onChange={(e) => setForm({ ...form, venue: e.target.value })}
                className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
              />
            </div>

            {/* If Registration is enabled, show Fee, Deadline, and Max Cadets */}
            {form.requiresRegistration && !form.isPastEvent ? (
              <div className="space-y-3 p-3 rounded-lg bg-amber-500/5 dark:bg-amber-950/20 border border-amber-500/30">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-mono text-slate-500 uppercase text-[9px]">Reg. Fee (BDT)</label>
                    <input
                      type="number"
                      min="0"
                      placeholder="0 for FREE"
                      value={form.registrationFee ?? "0"}
                      onChange={(e) => setForm({ ...form, registrationFee: e.target.value })}
                      className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="font-mono text-slate-500 uppercase text-[9px]">Reg. Deadline</label>
                      <span className="text-[8px] font-mono text-slate-400">OPTIONAL</span>
                    </div>
                    <input
                      type="date"
                      value={form.registrationDeadline || ""}
                      onChange={(e) => setForm({ ...form, registrationDeadline: e.target.value })}
                      className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Max Cadets / Unlimited Toggle */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="font-mono text-slate-500 uppercase text-[9px]">Capacity / Max Cadets</label>
                    <label className="flex items-center space-x-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(form.isUnlimited)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm({
                            ...form,
                            isUnlimited: checked,
                            maxParticipants: checked ? "" : (form.maxParticipants || "50"),
                          });
                        }}
                        className="h-3 w-3 rounded text-amber-500 focus:ring-amber-500 accent-amber-500 cursor-pointer"
                      />
                      <span className="text-[8.5px] font-mono font-bold text-amber-600 dark:text-amber-400 uppercase">
                        No Limit
                      </span>
                    </label>
                  </div>

                  {form.isUnlimited ? (
                    <div className="bg-amber-500/10 dark:bg-amber-950/20 border border-amber-500/30 rounded py-1.5 px-2.5 text-[10px] font-mono font-bold text-amber-700 dark:text-amber-400 flex items-center justify-between">
                      <span>UNLIMITED CAPACITY</span>
                      <span className="text-[8px] font-normal text-slate-400">Open to all</span>
                    </div>
                  ) : (
                    <input
                      type="number"
                      min="1"
                      placeholder="e.g., 50 (or check No Limit)"
                      value={form.maxParticipants || ""}
                      onChange={(e) => setForm({ ...form, maxParticipants: e.target.value })}
                      className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[10px] text-emerald-600 dark:text-emerald-400 font-mono flex items-center space-x-2">
                <CheckCircle className="h-4 w-4 shrink-0 text-emerald-500" />
                <span>
                  {form.isPastEvent
                    ? "Archived record: Historical milestone preserved in archives."
                    : "Notice-Style Event: Open direct attendance with no registration form or fee required."}
                </span>
              </div>
            )}

            {/* Display Image Upload */}
            <div className="space-y-1">
              <ImageField
                id="event-image-upload"
                label="Event Display Image / Banner (Optional)"
                placeholder="Paste image URL or upload event banner photograph..."
                value={form.imageUrl || ""}
                onChange={(val) => setForm({ ...form, imageUrl: val })}
                folder="events"
              />
            </div>

            <div className="space-y-1">
              <label className="font-mono text-slate-500 uppercase text-[9px]">
                {form.isPastEvent ? "Archive Summary / Operations Briefing" : "Operational Briefing"}
              </label>
              <textarea
                required
                placeholder={
                  form.isPastEvent
                    ? "Summary of historical operations, chief guests, highlights, or results..."
                    : "Explain instructions, guidelines, uniform checklist, or drill objectives..."
                }
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded py-1.5 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none h-16 resize-none"
              />
            </div>

            <div className="flex space-x-2 pt-2">
              <button
                type="submit"
                className="flex-1 bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-600 text-white dark:text-slate-950 font-mono font-black uppercase py-2 rounded text-[10px] tracking-wider transition-all cursor-pointer flex items-center justify-center space-x-1.5"
              >
                {form.isPastEvent && <History className="h-3 w-3" />}
                <span>
                  {editingId
                    ? "SAVE UPDATES"
                    : form.isPastEvent
                    ? "RECORD IN 2018+ ARCHIVE"
                    : "SCHEDULE OPERATION"}
                </span>
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setForm({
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
                      imageUrl: "",
                      registrationFee: "0",
                      eligibilityRequirements: "Active Cadets Only",
                    });
                  }}
                  className="px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-350 border border-slate-200 dark:border-slate-700 rounded text-[10px] uppercase font-mono cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
