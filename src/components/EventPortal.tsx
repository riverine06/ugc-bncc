/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import {
  Calendar,
  MapPin,
  Clock,
  DollarSign,
  Users,
  CheckCircle,
  AlertTriangle,
  Gift,
  Coffee,
  Truck,
  BookOpen,
  ArrowRight,
  PlusCircle,
  Award,
  X,
  FileText,
  Printer,
  Eye,
  Shield,
  Sparkles,
  Download,
  Bell,
  Search,
  Filter,
  Pin,
} from "lucide-react";
import { PlatoonEvent, EventType, User, UserRole, Announcement } from "../types";
import SEO from "./SEO";
import { generateEventsSchema } from "../utils/seoSchemas";
import { generateId, createDocument } from "../firebaseService";

interface EventPortalProps {
  events: PlatoonEvent[];
  user: User | null;
  onRefresh: () => void;
  notices?: Announcement[];
  initialTab?: "active" | "notices" | "iftar";
}

export default function EventPortal({
  events,
  user,
  onRefresh,
  notices = [],
  initialTab = "active",
}: EventPortalProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = React.useState<"active" | "notices" | "iftar">(() => {
    if (location.pathname === "/notices" || initialTab === "notices") return "notices";
    return initialTab || "active";
  });
  const [selectedEvent, setSelectedEvent] = React.useState<PlatoonEvent | null>(null);
  const [selectedNoticeEvent, setSelectedNoticeEvent] = React.useState<PlatoonEvent | null>(null);
  const [selectedNotice, setSelectedNotice] = React.useState<Announcement | null>(null);
  const [iftarYear, setIftarYear] = React.useState<string>("");

  // Notice board search & filtering
  const [noticeSearch, setNoticeSearch] = React.useState("");
  const [noticeCategory, setNoticeCategory] = React.useState("All");
  const [noticeFilterPinned, setNoticeFilterPinned] = React.useState<"all" | "pinned">("all");

  // Sync tab with route path
  React.useEffect(() => {
    if (location.pathname === "/notices") {
      setActiveTab("notices");
    } else if (location.pathname === "/events") {
      if (activeTab === "notices") {
        setActiveTab("active");
      }
    }
  }, [location.pathname]);

  // Registration Form State
  const [regForm, setRegForm] = React.useState({
    memberName: "",
    memberIdStr: "",
    phoneNumber: "",
    notes: "",
    guestCount: 0,
    dietaryRequirements: "None",
    transportationRequirements: "Self",
  });
  const [regSuccess, setRegSuccess] = React.useState<string | null>(null);
  const [regError, setRegError] = React.useState<string | null>(null);
  const [regLoading, setRegLoading] = React.useState(false);

  // Auto fill name if user logged in
  React.useEffect(() => {
    if (user && user.memberId) {
      setRegForm((prev) => ({
        ...prev,
        memberName: user.email.split("@")[0].toUpperCase(),
        memberIdStr: user.memberId || "",
      }));
    }
  }, [user]);

  // Support pressing Escape to close any active modal
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedEvent) setSelectedEvent(null);
        if (selectedNoticeEvent) setSelectedNoticeEvent(null);
        if (selectedNotice) setSelectedNotice(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedEvent, selectedNoticeEvent, selectedNotice]);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent) return;

    setRegLoading(true);
    setRegError(null);
    try {
      const regId = generateId("reg");
      const registrationData = {
        id: regId,
        eventId: selectedEvent.id,
        memberId: user ? user.id : null,
        memberName: regForm.memberName,
        memberIdStr: regForm.memberIdStr || "Guest",
        phoneNumber: regForm.phoneNumber,
        notes: regForm.notes,
        guestCount: Number(regForm.guestCount || 0),
        dietaryRequirements: regForm.dietaryRequirements,
        transportationRequirements: regForm.transportationRequirements,
        status: user && (user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN)
          ? "Approved"
          : "Pending",
        registeredAt: new Date().toISOString(),
      };

      await createDocument("eventRegistrations", registrationData, regId);

      setRegSuccess("Your registration request was sent successfully! Pending Admin Clearance.");
      setRegLoading(false);
      setTimeout(() => {
        setSelectedEvent(null);
        setRegSuccess(null);
        setRegError(null);
        onRefresh();
      }, 3000);
    } catch (err: any) {
      setRegError(err.message || "Event registration failed.");
      setRegLoading(false);
    }
  };

  // Filter events of type Iftar Mahfil dynamically
  const iftarEvents = events.filter((e) => e.eventType === EventType.IFTAR_MAHFIL);

  // Filter regular events to exclude Iftar Mahfil when browsing standard events tab
  const currentEvents = events.filter((e) => e.eventType !== EventType.IFTAR_MAHFIL);
  const now = new Date();
  const upcoming = currentEvents
    .filter((e) => !e.isPastEvent && Boolean(e.date) && new Date(e.date) >= now)
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const completed = currentEvents
    .filter((e) => Boolean(e.isPastEvent) || (Boolean(e.date) && new Date(e.date) < now))
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  // Group Iftar events by year
  const iftarYears = Array.from(new Set(iftarEvents.map(e => {
    try {
      return new Date(e.date).getFullYear().toString();
    } catch {
      return "";
    }
  }).filter(Boolean))).sort((a, b) => b.localeCompare(a));

  // Auto-select first year if current selected year is empty
  React.useEffect(() => {
    if (iftarYears.length > 0 && (!iftarYear || !iftarYears.includes(iftarYear))) {
      setIftarYear(iftarYears[0]);
    }
  }, [events, iftarYear]);

  // Find the selected dynamic Iftar event
  const selectedIftarEvent = iftarEvents.find(e => {
    try {
      return new Date(e.date).getFullYear().toString() === iftarYear;
    } catch {
      return false;
    }
  });

  // Filter notices for Notice Board tab
  const filteredNotices = React.useMemo(() => {
    return (notices || []).filter((notice) => {
      // Category filter
      if (noticeCategory !== "All" && notice.category !== noticeCategory) {
        return false;
      }
      // Pinned filter
      if (noticeFilterPinned === "pinned" && !notice.pinned) {
        return false;
      }
      // Search filter
      if (noticeSearch.trim()) {
        const query = noticeSearch.toLowerCase();
        const matchesTitle = (notice.title || "").toLowerCase().includes(query);
        const matchesContent = (notice.content || "").toLowerCase().includes(query);
        const matchesCategory = (notice.category || "").toLowerCase().includes(query);
        return matchesTitle || matchesContent || matchesCategory;
      }
      return true;
    }).sort((a, b) => {
      // Pinned notices first, then newest date
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return (b.date || "").localeCompare(a.date || "");
    });
  }, [notices, noticeCategory, noticeFilterPinned, noticeSearch]);

  return (
    <div className="max-w-6xl mx-auto px-4 py-10 space-y-12">
      <SEO
        title={
          activeTab === "notices"
            ? "Notice Board & Command Transmissions | UGC BNCC"
            : "Events, Drill Operations & Camps | UGC BNCC"
        }
        description={
          activeTab === "notices"
            ? "Official directives, circulars, training guidelines, and parade muster notices published by UGC BNCC Platoon Command."
            : "Browse upcoming tactical drills, parade training, national day observances, blood donation drives, and Annual Iftar Mahfil operations of UGC BNCC."
        }
        canonicalPath={activeTab === "notices" ? "/notices" : "/events"}
        breadcrumbs={[
          { name: "Home", url: "/" },
          { name: activeTab === "notices" ? "Notice Board" : "Events", url: activeTab === "notices" ? "/notices" : "/events" }
        ]}
        structuredData={generateEventsSchema(events.slice(0, 5))}
      />

      {/* 1. Header with custom tabs */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center border-b border-slate-200 dark:border-slate-800 pb-5 gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-army-950 dark:text-amber-400 uppercase tracking-tight">
            {activeTab === "notices" ? "COMMAND NOTICE BOARD" : "OPERATIONS & EVENTS CENTER"}
          </h1>
          <p className="text-slate-500 dark:text-slate-400 text-xs mt-1">
            {activeTab === "notices"
              ? "Official platoon directives, routine training orders, and cadet announcements."
              : "Browse upcoming tactical training, parade drills, blood donation drives, and Annual Iftar Mahfil ledgers."}
          </p>
        </div>

        {/* Portal Category Tabs */}
        <div className="bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row w-full sm:w-auto font-mono text-xs font-bold uppercase gap-1">
          <button
            onClick={() => {
              setActiveTab("active");
              if (location.pathname !== "/events") navigate("/events");
            }}
            className={`px-4 py-2 rounded-md transition-all text-center flex items-center justify-center space-x-1.5 cursor-pointer ${
              activeTab === "active" ? "bg-white dark:bg-amber-500 text-army-900 dark:text-slate-950 shadow-sm font-bold" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Events & Drills</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {upcoming.length}
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab("notices");
              if (location.pathname !== "/notices") navigate("/notices");
            }}
            className={`px-4 py-2 rounded-md transition-all text-center flex items-center justify-center space-x-1.5 cursor-pointer ${
              activeTab === "notices" ? "bg-white dark:bg-amber-500 text-army-900 dark:text-slate-950 shadow-sm font-bold" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            <span>Notice Board</span>
            {notices.length > 0 && (
              <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                activeTab === "notices" ? "bg-slate-900 text-amber-400" : "bg-amber-500/20 text-amber-500 dark:text-amber-400"
              }`}>
                {notices.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("iftar")}
            className={`px-4 py-2 rounded-md transition-all text-center flex items-center justify-center space-x-1.5 cursor-pointer ${
              activeTab === "iftar" ? "bg-white dark:bg-amber-500 text-army-900 dark:text-slate-950 shadow-sm font-bold" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <Gift className="h-3.5 w-3.5" />
            <span>Iftar Mahfil</span>
          </button>
        </div>
      </div>

      {/* 2. PLATOON EVENTS VIEW */}
      {activeTab === "active" && (
        <div className="space-y-12">
          {/* Upcoming Events Grid */}
          <div className="space-y-6">
            <h2 className="text-lg font-display font-bold text-army-900 dark:text-white uppercase border-b border-slate-200 dark:border-slate-800 pb-2">
              UPCOMING COMMAND SCHEDULING
            </h2>

            {upcoming.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-12 text-center text-slate-500 dark:text-slate-400 text-sm">
                No upcoming events or drills scheduled at this time. Check back later!
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-6">
                {upcoming.map((event) => (
                  <div
                    key={event.id}
                    className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    {/* Event Banner / Display Image */}
                    {event.imageUrl ? (
                      <div className="h-48 w-full relative overflow-hidden bg-slate-900 border-b border-slate-100 dark:border-slate-800">
                        <img
                          src={event.imageUrl}
                          alt={event.name}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover transition-transform hover:scale-105 duration-300"
                          onError={(e) => {
                            (e.target as HTMLElement).style.display = 'none';
                            const fallback = (e.target as HTMLElement).nextElementSibling;
                            if (fallback) (fallback as HTMLElement).classList.remove('hidden');
                          }}
                        />
                        <div className="hidden absolute inset-0 bg-gradient-to-br from-army-950 via-slate-900 to-slate-950 p-6 flex flex-col justify-between items-start text-white">
                          <span className="text-[10px] font-mono font-bold tracking-wider uppercase px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            {event.eventType}
                          </span>
                          <div>
                            <span className="text-[11px] font-mono text-slate-400 uppercase tracking-widest block">UGC BNCC OPERATION</span>
                            <span className="text-sm font-display font-black text-amber-400">{event.date}</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="h-36 sm:h-40 w-full bg-gradient-to-br from-army-950 via-slate-900 to-slate-950 p-5 flex flex-col justify-between items-start text-white border-b border-slate-100 dark:border-slate-800 relative overflow-hidden">
                        <div className="absolute inset-0 opacity-15 bg-[radial-gradient(#f59e0b_1px,transparent_1px)] [background-size:16px_16px]"></div>
                        <div className="relative z-10 flex items-center justify-between w-full">
                          <span className="text-[9.5px] font-mono font-bold tracking-wider uppercase px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            {event.eventType}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 tracking-wider">
                            UGC BNCC PLATOON
                          </span>
                        </div>
                        <div className="relative z-10">
                          <span className="text-[10px] font-mono text-slate-300 uppercase tracking-widest font-bold block">
                            {event.requiresRegistration ? "SPECIAL OPERATION & RSVP" : "OPERATION NOTICE & ORDER"}
                          </span>
                          <span className="text-xs font-display font-bold text-amber-400">
                            {event.date} {event.time ? `• ${event.time}` : ""}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="p-5 flex-grow flex flex-col justify-between">
                      <div className="space-y-3">
                        <div className="flex justify-between items-center">
                          <span className="text-[10px] bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-400 font-bold px-2 py-0.5 rounded font-mono uppercase">
                            {event.eventType}
                          </span>
                          {event.requiresRegistration ? (
                            <span className="text-xs text-amber-600 dark:text-amber-400 font-bold font-mono bg-amber-50 dark:bg-amber-950/40 border border-amber-500/30 px-2 py-0.5 rounded">
                              Fee: {event.registrationFee === 0 || !event.registrationFee ? "FREE RSVP" : `${event.registrationFee} BDT`}
                            </span>
                          ) : (
                            <span className="text-[9.5px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/40 px-2 py-0.5 rounded uppercase">
                              Notice Style • Open Entry
                            </span>
                          )}
                        </div>

                        <h4 className="font-display font-bold text-slate-900 dark:text-white text-base leading-tight">
                          {event.name}
                        </h4>

                        <p className="text-slate-500 dark:text-slate-400 text-xs leading-relaxed line-clamp-3">
                          {event.description}
                        </p>

                        <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded text-xs text-slate-600 dark:text-slate-300 font-mono space-y-1.5 border border-slate-100 dark:border-slate-800">
                          <div className="flex items-center space-x-2">
                            <Calendar className="h-3.5 w-3.5 text-slate-400" />
                            <span>DATE: {event.date} at {event.time}</span>
                          </div>
                          <div className="flex items-center space-x-2">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            <span className="truncate">VENUE: {event.venue}</span>
                          </div>
                          {event.requiresRegistration ? (
                            <div className="flex items-center space-x-2 text-amber-700 dark:text-amber-400 font-bold">
                              <Clock className="h-3.5 w-3.5" />
                              <span>
                                DEADLINE: {event.registrationDeadline ? event.registrationDeadline : "Open until operation starts"}
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center space-x-2 text-emerald-600 dark:text-emerald-400 font-medium">
                              <CheckCircle className="h-3.5 w-3.5" />
                              <span>ATTENDANCE: Direct muster at designated venue</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                        {event.requiresRegistration ? (
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[10px] text-slate-400 font-mono">
                              {event.isUnlimited || !event.maxParticipants || event.maxParticipants <= 0
                                ? "Capacity: Unlimited"
                                : `Limit: ${event.maxParticipants} cadets max`}
                            </span>
                            <button
                              onClick={() => setSelectedEvent(event)}
                              className="bg-army-900 hover:bg-army-800 dark:bg-amber-500 dark:hover:bg-amber-600 dark:text-slate-950 text-white font-display font-bold text-xs uppercase px-4 py-2.5 rounded shadow-sm transition-colors cursor-pointer"
                            >
                              REGISTER FOR EVENT
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-slate-400 flex items-center space-x-1.5 text-[11px] font-mono">
                              <CheckCircle className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                              <span>Open muster • No fee required</span>
                            </span>
                            <button
                              onClick={() => setSelectedNoticeEvent(event)}
                              className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-amber-400 font-display font-bold text-xs uppercase px-3.5 py-2 rounded border border-slate-300 dark:border-slate-700 shadow-sm transition-colors cursor-pointer flex items-center justify-center space-x-1.5"
                            >
                              <FileText className="h-3.5 w-3.5 text-amber-500" />
                              <span>VIEW NOTICE & ORDER</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Completed & Historical Events Ledger */}
          <div className="space-y-6">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold text-slate-800 dark:text-white uppercase flex items-center space-x-2">
                  <span>HISTORICAL OPERATIONS & ARCHIVES</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-bold">
                    SINCE 2018
                  </span>
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Permanent operational archive of parade drills, tactical camps, and ceremonies since platoon founding.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-400 self-start sm:self-auto">
                {completed.length} {completed.length === 1 ? "Record" : "Records"}
              </span>
            </div>

            {completed.length === 0 ? (
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-slate-400 text-xs font-mono">
                No past operations archived yet.
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {completed.map((event) => (
                  <div key={event.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between hover:shadow-md transition-all overflow-hidden">
                    {/* Archival / Display Image */}
                    {event.imageUrl && (
                      <div className="h-36 w-full relative overflow-hidden bg-slate-950 border-b border-slate-100 dark:border-slate-800">
                        <img
                          src={event.imageUrl}
                          alt={event.name}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover transition-transform hover:scale-105 duration-300"
                          onError={(e) => {
                            (e.target as HTMLElement).parentElement!.style.display = 'none';
                          }}
                        />
                        <div className="absolute top-2 left-2">
                          <span className="text-[8.5px] font-mono font-bold px-2 py-0.5 rounded bg-slate-950/80 backdrop-blur-sm text-emerald-400 border border-emerald-500/30">
                            HISTORICAL ARCHIVE (2018+)
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="p-4 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[9px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-350 px-1.5 py-0.5 rounded font-mono font-bold uppercase">
                            {event.eventType}
                          </span>
                          <span className="text-[8px] font-mono px-1.5 py-0.5 rounded font-bold uppercase bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/40">
                            {event.isPastEvent ? "HISTORICAL ARCHIVE" : "COMPLETED"}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono block mt-2">{event.date} {event.time ? `• ${event.time}` : ""}</span>
                        <h4 className="font-display font-bold text-slate-900 dark:text-white text-sm mt-1">{event.name}</h4>
                        <p className="text-slate-500 dark:text-slate-400 text-[11px] leading-relaxed line-clamp-3 mt-1.5 font-light">
                          {event.description}
                        </p>
                      </div>
                      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400 font-mono flex items-center justify-between">
                        <span className="truncate max-w-[140px]">Venue: {event.venue || "Platoon Grounds"}</span>
                        <button
                          onClick={() => setSelectedNoticeEvent(event)}
                          className="text-amber-600 dark:text-amber-400 hover:underline font-bold flex items-center space-x-1 cursor-pointer"
                        >
                          <Eye className="h-3 w-3" />
                          <span>View Record</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2.5 NOTICE BOARD VIEW */}
      {activeTab === "notices" && (
        <div className="space-y-8">
          {/* Header & Filter Controls */}
          <div className="bg-gradient-to-r from-slate-900 via-army-950 to-slate-900 border border-amber-500/30 p-6 md:p-8 rounded-2xl relative overflow-hidden shadow-xl text-white">
            <div className="absolute -top-12 -right-12 w-48 h-48 bg-amber-500/15 rounded-full blur-3xl pointer-events-none" />
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2 max-w-xl">
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40 flex items-center space-x-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
                    <span>OFFICIAL PLATOON TRANSMISSIONS</span>
                  </span>
                </div>
                <h2 className="text-xl md:text-2xl font-display font-extrabold uppercase text-amber-400 tracking-tight">
                  COMMAND NOTICE BOARD & CIRCULARS
                </h2>
                <p className="text-slate-300 text-xs md:text-sm leading-relaxed font-light">
                  Mandatory operational directives, weekly drill instructions, emergency circulars, and recruitment updates issued by Uttara Government College Platoon Command.
                </p>
              </div>

              {/* Notice Quick Stats */}
              <div className="flex items-center space-x-3 shrink-0">
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 text-center min-w-[90px]">
                  <span className="text-xl font-display font-black text-amber-400 block">{notices.length}</span>
                  <span className="text-[9px] font-mono text-slate-400 uppercase">Total Notices</span>
                </div>
                <div className="bg-slate-950/70 border border-amber-500/30 rounded-xl p-3.5 text-center min-w-[90px]">
                  <span className="text-xl font-display font-black text-amber-400 block">
                    {notices.filter(n => n.pinned).length}
                  </span>
                  <span className="text-[9px] font-mono text-amber-300/80 uppercase">Pinned</span>
                </div>
              </div>
            </div>

            {/* Search & Filter Toolbar */}
            <div className="mt-6 pt-5 border-t border-slate-800/80 flex flex-col lg:flex-row gap-4 items-stretch lg:items-center justify-between">
              {/* Search Bar */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search notices by keyword, title, category..."
                  value={noticeSearch}
                  onChange={(e) => setNoticeSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-slate-950/80 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 transition-colors"
                />
                {noticeSearch && (
                  <button
                    onClick={() => setNoticeSearch("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Category Pills & Pinned Filter */}
              <div className="flex flex-wrap items-center gap-2">
                {["All", "General", "Recruitment", "Training", "Emergency"].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setNoticeCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition-all cursor-pointer ${
                      noticeCategory === cat
                        ? "bg-amber-500 text-slate-950 shadow-md font-black"
                        : "bg-slate-950/60 border border-slate-800 text-slate-400 hover:text-white hover:border-slate-700"
                    }`}
                  >
                    {cat}
                  </button>
                ))}

                <button
                  onClick={() => setNoticeFilterPinned(prev => prev === "pinned" ? "all" : "pinned")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase transition-all flex items-center space-x-1 cursor-pointer border ${
                    noticeFilterPinned === "pinned"
                      ? "bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm"
                      : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  <Pin className="h-3 w-3" />
                  <span>Pinned Only</span>
                </button>
              </div>
            </div>
          </div>

          {/* Notices Grid */}
          {filteredNotices.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-12 text-center space-y-3">
              <Bell className="h-10 w-10 text-slate-400 dark:text-slate-600 mx-auto stroke-1" />
              <h3 className="font-display font-bold text-slate-700 dark:text-slate-300 uppercase text-sm">
                No Notices Found
              </h3>
              <p className="text-slate-500 text-xs max-w-sm mx-auto">
                No notices match your selected category or search filters.
              </p>
              {(noticeSearch || noticeCategory !== "All" || noticeFilterPinned === "pinned") && (
                <button
                  onClick={() => {
                    setNoticeSearch("");
                    setNoticeCategory("All");
                    setNoticeFilterPinned("all");
                  }}
                  className="px-4 py-2 bg-amber-500 text-slate-950 font-mono text-xs font-bold uppercase rounded-lg hover:bg-amber-400 transition-colors cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-6">
              {filteredNotices.map((notice) => (
                <div
                  key={notice.id}
                  className={`group relative rounded-2xl p-6 border transition-all duration-300 flex flex-col justify-between overflow-hidden shadow-sm hover:shadow-xl ${
                    notice.pinned
                      ? "bg-gradient-to-br from-amber-500/[0.12] via-white to-amber-500/[0.05] dark:from-amber-950/40 dark:via-slate-900 dark:to-slate-950 border-amber-500/50 dark:border-amber-500/50 ring-1 ring-amber-500/20"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
                >
                  {notice.pinned && (
                    <div className="absolute -top-12 -right-12 w-36 h-36 bg-amber-500/15 rounded-full blur-2xl pointer-events-none" />
                  )}

                  <div className="relative z-10 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center space-x-2 text-[10px] font-mono">
                        {notice.pinned && (
                          <span className="relative flex h-2 w-2 mr-0.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                          </span>
                        )}
                        <span className="text-slate-500 dark:text-slate-400 font-medium">{notice.date}</span>
                        <span className="text-slate-300 dark:text-slate-700">•</span>
                        <span className="text-amber-600 dark:text-amber-400 uppercase font-black tracking-wide">
                          [{notice.category}]
                        </span>
                      </div>

                      {notice.pinned && (
                        <span className="bg-gradient-to-r from-amber-500 to-amber-600 text-army-950 font-mono text-[9px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded shadow-sm flex items-center space-x-1">
                          <Pin className="h-2.5 w-2.5" />
                          <span>IMMEDIATE TASKING</span>
                        </span>
                      )}
                    </div>

                    <h3 className="font-display font-extrabold text-slate-900 dark:text-white text-base md:text-lg leading-tight group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                      {notice.title}
                    </h3>

                    <p className="text-slate-600 dark:text-slate-300 text-xs sm:text-sm leading-relaxed font-light line-clamp-4">
                      {notice.content}
                    </p>
                  </div>

                  <div className="relative z-10 mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-400 text-[10px]">
                      REF: UGC-BNCC-{notice.id.slice(-4).toUpperCase()}
                    </span>
                    <button
                      onClick={() => setSelectedNotice(notice)}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-700 dark:text-amber-300 hover:text-slate-950 font-bold transition-all cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Read Directive</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. ANNUAL IFTAR MAHFIL SYSTEM VIEW */}
      {activeTab === "iftar" && (
        <div className="space-y-8 bg-white dark:bg-slate-900 p-6 md:p-8 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm text-slate-800 dark:text-slate-100">
          {iftarYears.length === 0 ? (
            <div className="text-center py-16 space-y-4">
              <Coffee className="h-12 w-12 text-slate-300 dark:text-slate-700 mx-auto" />
              <h3 className="font-display font-bold text-slate-800 dark:text-slate-200 uppercase text-sm">No Annual Iftar Archives</h3>
              <p className="text-slate-500 text-xs max-w-md mx-auto leading-relaxed">
                The demo static Iftar archives have been removed. Platoon Administrators can schedule and record real Iftar Mahfil events via the 
                <strong className="text-slate-700 dark:text-slate-300"> Operations Scheduler </strong> in the Admin Dashboard.
              </p>
            </div>
          ) : (
            <>
              {/* Iftar Year Picker */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-5 gap-3">
                <div>
                  <h3 className="font-display font-extrabold text-army-950 dark:text-white text-lg uppercase">
                    ANNUAL IFTAR LEDGER VAULT
                  </h3>
                  <p className="text-slate-500 text-xs">Browse budgets, reports, organizers and rosters across past sessions.</p>
                </div>

                <div className="flex bg-slate-100 dark:bg-slate-950 p-1 rounded font-mono text-xs font-bold border border-slate-200 dark:border-slate-850">
                  {iftarYears.map((year) => (
                    <button
                      key={year}
                      onClick={() => setIftarYear(year)}
                      className={`px-3 py-1.5 rounded ${
                        iftarYear === year ? "bg-army-900 dark:bg-amber-500 text-white dark:text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                      }`}
                    >
                      {year}
                    </button>
                  ))}
                </div>
              </div>

              {selectedIftarEvent ? (
                /* Iftar archival reports dashboard */
                <div className="grid md:grid-cols-3 gap-8">
                  {/* Left Column: Meal counts & budgets panel */}
                  <div className="space-y-6">
                    <div className="bg-army-50 dark:bg-slate-950/60 p-5 rounded-lg border border-army-100 dark:border-slate-850 space-y-4">
                      <h4 className="font-display font-black text-xs text-army-900 dark:text-amber-500 tracking-wider uppercase border-b border-army-200 dark:border-slate-800 pb-2 flex items-center space-x-1">
                        <Coffee className="h-4 w-4" />
                        <span>Meal Count & Tracker</span>
                      </h4>
                      <div className="space-y-3.5 text-xs text-slate-700 dark:text-slate-300 font-mono">
                        <div className="flex justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
                          <span>TARGET CAPACITY:</span>
                          <strong className="text-slate-900 dark:text-white">{selectedIftarEvent.maxParticipants}</strong>
                        </div>
                        <div className="flex justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
                          <span>REGISTRATION FEE:</span>
                          <strong className="text-slate-900 dark:text-white">
                            {selectedIftarEvent.registrationFee === 0 ? "FREE" : `${selectedIftarEvent.registrationFee} BDT`}
                          </strong>
                        </div>
                        <div className="flex justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
                          <span>ELIGIBILITY:</span>
                          <strong className="text-slate-900 dark:text-white text-right truncate max-w-[120px]" title={selectedIftarEvent.eligibilityRequirements}>
                            {selectedIftarEvent.eligibilityRequirements || "Open To All"}
                          </strong>
                        </div>
                        <div className="flex justify-between pb-1.5">
                          <span>DEADLINE:</span>
                          <strong className="text-amber-600 dark:text-amber-400">{selectedIftarEvent.registrationDeadline}</strong>
                        </div>
                      </div>
                    </div>

                    {/* Roster list */}
                    <div className="bg-white dark:bg-slate-950 p-5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3 shadow-sm">
                      <h4 className="font-display font-bold text-xs text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2 flex items-center space-x-1.5">
                        <Users className="h-4 w-4 text-slate-500" />
                        <span className="uppercase">PLATOON LOGISTICS</span>
                      </h4>
                      <div className="space-y-2 text-xs">
                        <div className="pb-2">
                          <span className="text-[9px] text-slate-400 font-mono block uppercase">SUPERVISING BODY</span>
                          <strong className="text-slate-800 dark:text-slate-200 font-sans">UGC Platoon Commanded Officers</strong>
                        </div>
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                          <span className="text-[9px] text-slate-400 font-mono block uppercase">COORDINATION</span>
                          <strong className="text-slate-800 dark:text-slate-200 font-sans">Student Executive Cadets</strong>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Executive Report & Download panel */}
                  <div className="md:col-span-2 space-y-6">
                    <div className="space-y-3">
                      <span className="text-[10px] bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 px-2.5 py-0.5 rounded font-mono font-bold uppercase">
                        Annual Iftar {iftarYear} Program
                      </span>
                      <h4 className="text-xl font-display font-extrabold text-slate-900 dark:text-white uppercase leading-tight">
                        {selectedIftarEvent.name}
                      </h4>
                      <p className="text-slate-500 text-xs font-mono">Date of Assemblage: {selectedIftarEvent.date} at {selectedIftarEvent.time} | Venue: {selectedIftarEvent.venue}</p>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 p-6 rounded-lg border border-slate-200 dark:border-slate-800 relative">
                      <h5 className="font-mono text-[10px] font-bold text-slate-400 uppercase mb-3">
                        DESCRIPTION & EXECUTION PLAN
                      </h5>
                      <p className="text-slate-700 dark:text-slate-300 text-xs leading-relaxed font-sans font-light whitespace-pre-line">
                        {selectedIftarEvent.description}
                      </p>
                    </div>

                    <div className="flex items-center space-x-4 pt-4 flex-wrap gap-y-2">
                      <button
                        onClick={() => setSelectedEvent(selectedIftarEvent)}
                        className="bg-army-900 hover:bg-army-800 dark:bg-amber-500 dark:hover:bg-amber-600 text-white dark:text-slate-950 font-mono text-xs font-bold px-4 py-2.5 rounded transition-all shadow uppercase cursor-pointer"
                      >
                        Register / Join Iftar Mahfil
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-10">
                  <p className="text-xs text-slate-500 font-mono">Select a year from the tabs to view the scheduled Iftar Mahfil program.</p>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 4. EVENT REGISTRATION OVERLAY DIALOG */}
      {selectedEvent && (
        <div 
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto cursor-pointer"
          onClick={() => setSelectedEvent(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-slate-900 rounded-xl border-4 border-army-900 dark:border-amber-500 shadow-2xl overflow-hidden max-w-lg w-full cursor-default my-auto max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-army-900 text-white px-6 py-4 flex justify-between items-center border-b dark:border-army-800 shrink-0">
              <div className="min-w-0 flex-1 pr-4">
                <span className="text-[9px] font-mono text-amber-400 uppercase tracking-widest block">
                  // SECURE COMMAND PORTAL
                </span>
                <h4 className="font-display font-extrabold text-sm uppercase leading-tight truncate">
                  {selectedEvent.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="text-white hover:text-amber-400 bg-slate-800 hover:bg-slate-700 font-mono font-bold text-xs uppercase flex items-center space-x-1.5 border border-slate-600 hover:border-amber-400 px-3 py-1.5 rounded-lg transition-all shrink-0 cursor-pointer shadow-md opacity-100"
                aria-label="Close Registration Modal"
              >
                <X className="h-4 w-4 text-white shrink-0" />
                <span className="inline text-white font-bold tracking-wider">Close</span>
              </button>
            </div>

            {/* Display Image Banner if present */}
            {selectedEvent.imageUrl && (
              <div className="h-36 sm:h-40 w-full bg-slate-950 relative overflow-hidden border-b border-slate-200 dark:border-slate-800 shrink-0">
                <img
                  src={selectedEvent.imageUrl}
                  alt={selectedEvent.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent flex items-end p-3.5">
                  <span className="text-[10px] font-mono text-white/95 bg-slate-950/80 px-2.5 py-1 rounded backdrop-blur-sm border border-slate-700/60">
                    {selectedEvent.date} {selectedEvent.time ? `• ${selectedEvent.time}` : ""} | {selectedEvent.venue}
                  </span>
                </div>
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
              {regError && (
                <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 p-3 rounded-md flex items-start space-x-2 shadow-sm font-sans">
                  <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <span className="font-mono text-[9px] text-red-600 dark:text-red-400 uppercase font-bold block tracking-wider">
                      REGISTRATION FAILURE
                    </span>
                    <p className="text-[11px]">{regError}</p>
                  </div>
                </div>
              )}

              {regSuccess ? (
                <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 p-5 rounded-lg text-center space-y-2">
                  <CheckCircle className="h-10 w-10 text-emerald-600 dark:text-emerald-400 mx-auto animate-bounce" />
                  <p className="font-display font-bold uppercase">REGISTRATION PROCESSED</p>
                  <p className="text-xs">{regSuccess}</p>
                </div>
              ) : (
                <>
                  {/* Fee & Operation Summary Banner */}
                  <div className="p-3.5 rounded-lg bg-amber-500/10 dark:bg-amber-950/30 border border-amber-500/30 flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-[9px] font-mono uppercase text-amber-700 dark:text-amber-400 font-bold block">
                        OPERATION ENTRY FEE & RSVP CLEARANCE
                      </span>
                      <span className="text-sm font-display font-black text-slate-900 dark:text-white">
                        {selectedEvent.registrationFee && selectedEvent.registrationFee > 0
                          ? `${selectedEvent.registrationFee} BDT Entry Fee`
                          : "FREE OF CHARGE / COMPLIMENTARY"}
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                        {selectedEvent.registrationDeadline
                          ? `Registration Deadline: ${selectedEvent.registrationDeadline}`
                          : "Registration open until event day"}
                      </span>
                    </div>
                    <span className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-mono font-black text-xs uppercase shadow-sm shrink-0">
                      {selectedEvent.registrationFee && selectedEvent.registrationFee > 0 ? `${selectedEvent.registrationFee}৳` : "FREE"}
                    </span>
                  </div>

                  <div className="bg-amber-50 dark:bg-amber-950/20 border-l-4 border-amber-500 text-amber-900 dark:text-amber-300 p-3 rounded">
                    <div className="flex items-start space-x-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-500 flex-shrink-0 mt-0.5" />
                      <p className="text-[10px] leading-tight font-sans">
                        Provide accurate identifiers. Current active cadets must match their registered UGC Member ID code to update timelines.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="font-mono text-slate-500 dark:text-slate-400 uppercase block">Registrant Full Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g., SHEIKH SADI"
                        value={regForm.memberName}
                        onChange={(e) => setRegForm({ ...regForm, memberName: e.target.value })}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-army-500 dark:focus:border-amber-500 uppercase font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-mono text-slate-500 dark:text-slate-400 uppercase block">Member ID (Or 'Guest')</label>
                      <input
                        type="text"
                        placeholder="e.g., UGC-2022-001"
                        value={regForm.memberIdStr}
                        onChange={(e) => setRegForm({ ...regForm, memberIdStr: e.target.value })}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-army-500 dark:focus:border-amber-500 uppercase font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="font-mono text-slate-500 dark:text-slate-400 uppercase block">Contact Phone Number</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g., +8801700000000"
                        value={regForm.phoneNumber}
                        onChange={(e) => setRegForm({ ...regForm, phoneNumber: e.target.value })}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-mono text-slate-500 dark:text-slate-400 uppercase block">Additional Guests count</label>
                      <input
                        type="number"
                        min="0"
                        max="5"
                        value={regForm.guestCount}
                        onChange={(e) => setRegForm({ ...regForm, guestCount: Number(e.target.value) })}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="font-mono text-slate-500 dark:text-slate-400 uppercase block">Dietary Preferences</label>
                      <select
                        value={regForm.dietaryRequirements}
                        onChange={(e) => setRegForm({ ...regForm, dietaryRequirements: e.target.value })}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
                      >
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="None">None (Standard Meal)</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Vegetarian">Vegetarian</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Diabetic">Diabetic Friendly</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-mono text-slate-500 dark:text-slate-400 uppercase block">Transportation Needs</label>
                      <select
                        value={regForm.transportationRequirements}
                        onChange={(e) => setRegForm({ ...regForm, transportationRequirements: e.target.value })}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
                      >
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Self">Self Management</option>
                        <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="Platoon Transport">Platoon Transport (Bus)</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-mono text-slate-500 dark:text-slate-400 uppercase block">Assigned Organizer Role / Remarks</label>
                    <textarea
                      placeholder="e.g., Assisting with Iftar meal distribution logistics..."
                      value={regForm.notes}
                      onChange={(e) => setRegForm({ ...regForm, notes: e.target.value })}
                      className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full h-16 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={regLoading}
                    className="w-full bg-army-900 hover:bg-army-850 dark:bg-amber-500 dark:hover:bg-amber-600 dark:text-army-950 text-white font-display font-bold py-3 rounded uppercase tracking-wider transition-colors mt-4 shadow cursor-pointer"
                  >
                    {regLoading ? "PROCESSING COMMAND ENROLLMENT..." : "SUBMIT ENROLLMENT REQUEST"}
                  </button>
                </>
              )}
            </form>
          </motion.div>
        </div>
      )}

      {/* 5. OFFICIAL PLATOON EVENT NOTICE DIRECTIVE MODAL */}
      {selectedNoticeEvent && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto cursor-pointer"
          onClick={() => setSelectedNoticeEvent(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-slate-300 dark:border-slate-700 shadow-2xl overflow-hidden max-w-2xl w-full cursor-default my-auto max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Military Dispatch Notice Header */}
            <div className="bg-slate-950 text-white p-5 border-b border-slate-800 flex items-start justify-between gap-4 shrink-0">
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span className="text-[9.5px] font-mono text-amber-400 uppercase tracking-widest font-bold">
                    BANGLADESH NATIONAL CADET CORPS // UGC PLATOON
                  </span>
                </div>
                <h3 className="font-display font-extrabold text-base sm:text-lg uppercase text-white tracking-tight">
                  {selectedNoticeEvent.name}
                </h3>
                <div className="flex items-center space-x-3 text-[10px] font-mono text-slate-400">
                  <span>REF: UGC-BNCC/OPS/NT-{selectedNoticeEvent.id.slice(-6).toUpperCase()}</span>
                  <span>•</span>
                  <span className="text-amber-400 font-bold uppercase">{selectedNoticeEvent.eventType}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedNoticeEvent(null)}
                className="text-white hover:text-amber-400 bg-slate-800/90 hover:bg-slate-700 px-3 py-1.5 rounded-lg border border-slate-600 hover:border-amber-400 flex items-center space-x-1.5 transition-all shrink-0 cursor-pointer shadow-md opacity-100"
                title="Close Notice (Esc)"
                aria-label="Close Notice (Esc)"
              >
                <X className="h-4 w-4 text-white shrink-0" />
                <span className="text-xs font-mono font-bold text-white uppercase tracking-wider">Close</span>
              </button>
            </div>

            {/* Scrollable Notice Content */}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1 text-slate-800 dark:text-slate-200">
              {/* Display Image Banner if available */}
              {selectedNoticeEvent.imageUrl && (
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 max-h-72 w-full relative shadow-md">
                  <img
                    src={selectedNoticeEvent.imageUrl}
                    alt={selectedNoticeEvent.name}
                    className="w-full h-full object-cover max-h-72"
                  />
                  <div className="absolute bottom-2 right-2 bg-slate-950/80 backdrop-blur-sm text-[9px] font-mono text-slate-300 px-2 py-0.5 rounded border border-slate-700">
                    Official Event Poster / Display Asset
                  </div>
                </div>
              )}

              {/* Status Banner */}
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 flex items-start space-x-3">
                <CheckCircle className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-xs">
                  <span className="font-mono font-bold text-[10px] uppercase text-emerald-600 dark:text-emerald-400 block tracking-wider">
                    {selectedNoticeEvent.isPastEvent
                      ? "HISTORICAL ARCHIVE RECORD"
                      : "ROUTINE ORDER • OPEN DIRECT MUSTER"}
                  </span>
                  <p className="text-[11px] leading-relaxed">
                    {selectedNoticeEvent.isPastEvent
                      ? "This operation was conducted as part of the platoon's historical service since 2018. Preserved in archival ledgers."
                      : "All active cadets, recruits, and authorized personnel are instructed to assemble at the designated muster venue. No online registration form or participation fee is required."}
                  </p>
                </div>
              </div>

              {/* Key Operation Parameters Table/Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-[9px] text-slate-400 uppercase block font-bold">DATE & TIMING</span>
                  <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold">
                    <Calendar className="h-4 w-4 text-amber-500 shrink-0" />
                    <span>{selectedNoticeEvent.date}</span>
                  </div>
                  {selectedNoticeEvent.time && (
                    <div className="flex items-center space-x-2 text-slate-600 dark:text-slate-400 text-[11px]">
                      <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>Muster Time: {selectedNoticeEvent.time}</span>
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-[9px] text-slate-400 uppercase block font-bold">MUSTER LOCATION</span>
                  <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold">
                    <MapPin className="h-4 w-4 text-amber-500 shrink-0" />
                    <span className="truncate">{selectedNoticeEvent.venue || "Platoon Grounds"}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                    Report at official assembly line
                  </span>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-[9px] text-slate-400 uppercase block font-bold">PARTICIPATION & ACCESS</span>
                  <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold">
                    <Users className="h-4 w-4 text-amber-500 shrink-0" />
                    <span>{selectedNoticeEvent.eligibilityRequirements || "Active Cadets & Officers"}</span>
                  </div>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block font-bold">
                    Entry Fee: None (Free)
                  </span>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-[9px] text-slate-400 uppercase block font-bold">OPERATIONAL CLASSIFICATION</span>
                  <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold">
                    <Shield className="h-4 w-4 text-amber-500 shrink-0" />
                    <span>{selectedNoticeEvent.eventType} Directive</span>
                  </div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                    UGC BNCC Command Line
                  </span>
                </div>
              </div>

              {/* Operational Briefing / Text */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  OPERATIONAL DIRECTIVES & BRIEFING
                </span>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line font-sans">
                  {selectedNoticeEvent.description}
                </div>
              </div>
            </div>

            {/* Modal Footer with Print and Close */}
            <div className="bg-slate-50 dark:bg-slate-850 p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                UGC BNCC Platoon Command Notice System
              </span>
              <div className="flex items-center space-x-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 font-mono text-xs font-bold uppercase flex items-center space-x-1.5 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print Directive</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedNoticeEvent(null)}
                  className="flex-1 sm:flex-initial px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-600 text-white dark:text-slate-950 font-display text-xs font-bold uppercase transition-colors cursor-pointer"
                >
                  Close Notice
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
      {/* 5. NOTICE DIRECTIVE OVERLAY DIALOG */}
      {selectedNotice && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto cursor-pointer"
          onClick={() => setSelectedNotice(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className="bg-white dark:bg-slate-900 border-2 border-amber-500/60 rounded-2xl max-w-2xl w-full p-6 md:p-8 space-y-6 relative shadow-2xl my-8 cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex justify-between items-start border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <span className="text-[10px] font-mono font-bold tracking-widest text-amber-600 dark:text-amber-400 uppercase flex items-center space-x-1">
                  <Shield className="h-3.5 w-3.5" />
                  <span>UTTARA GOVERNMENT COLLEGE BNCC PLATOON • DIRECTIVE</span>
                </span>
                <h3 className="text-lg md:text-xl font-display font-extrabold text-slate-900 dark:text-white uppercase leading-tight">
                  {selectedNotice.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNotice(null)}
                className="text-slate-900 dark:text-white hover:text-amber-600 dark:hover:text-amber-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-750 flex items-center space-x-1.5 transition-all cursor-pointer shadow-sm opacity-100"
                aria-label="Close Notice Directive"
              >
                <X className="h-4 w-4 text-slate-800 dark:text-white shrink-0" />
                <span className="text-xs font-mono font-bold text-slate-900 dark:text-white uppercase tracking-wider">Close</span>
              </button>
            </div>

            {/* Metadata Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-mono">
              <div>
                <span className="text-[9px] text-slate-400 block uppercase">DATE ISSUED</span>
                <strong className="text-slate-900 dark:text-white">{selectedNotice.date}</strong>
              </div>
              <div>
                <span className="text-[9px] text-slate-400 block uppercase">CATEGORY</span>
                <strong className="text-amber-600 dark:text-amber-400 uppercase">{selectedNotice.category}</strong>
              </div>
              <div>
                <span className="text-[9px] text-slate-400 block uppercase">STATUS</span>
                <strong className={selectedNotice.pinned ? "text-amber-500 uppercase font-black" : "text-emerald-500 uppercase font-bold"}>
                  {selectedNotice.pinned ? "Immediate" : "Standard"}
                </strong>
              </div>
              <div>
                <span className="text-[9px] text-slate-400 block uppercase">CLEARANCE</span>
                <strong className="text-slate-700 dark:text-slate-300">PUBLIC CADET</strong>
              </div>
            </div>

            {/* Directive Content */}
            <div className="space-y-4">
              <div className="bg-amber-500/10 border-l-4 border-amber-500 p-3.5 rounded-r text-xs text-amber-800 dark:text-amber-300 font-mono">
                NOTICE DISPATCH: All active platoon members, cadet recruits, and designated personnel are instructed to comply with this order.
              </div>
              <div className="text-slate-700 dark:text-slate-200 text-sm leading-relaxed whitespace-pre-line font-sans font-light">
                {selectedNotice.content}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center space-x-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print Directive</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedNotice(null)}
                className="px-5 py-2 rounded-lg bg-slate-900 dark:bg-amber-500 hover:bg-slate-800 dark:hover:bg-amber-600 text-white dark:text-slate-950 font-bold transition-all shadow cursor-pointer font-display uppercase text-xs"
              >
                Close Directive
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
