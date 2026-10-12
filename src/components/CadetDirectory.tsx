/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { motion } from "motion/react";
import { Search, UserCheck, Briefcase, MapPin, Award, Compass, RefreshCw, Star, ShieldCheck, Building2, ArrowUpDown, ZoomIn, X, ExternalLink } from "lucide-react";
import { Member, BNCCRank, MemberStatus } from "../types";
import { subscribeToCollection } from "../firebaseService";
import { useDebounce } from "../utils/useDebounce";
import SEO from "./SEO";

interface CadetDirectoryProps {
  members: Member[];
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSelectMember: (id: string) => void;
  onReload: () => void;
}

export default function CadetDirectory({
  members,
  searchQuery,
  onSearchChange,
  onSelectMember,
  onReload,
}: CadetDirectoryProps) {
  const [activeTab, setActiveTab] = React.useState<"active" | "officers" | "alumni">("active");
  const [filterBatch, setFilterBatch] = React.useState<string>("");
  const [filterRank, setFilterRank] = React.useState<string>("");
  const [filterGroup, setFilterGroup] = React.useState<string>("");
  const [sortBy, setSortBy] = React.useState<string>("rank-id");
  const [currentPage, setCurrentPage] = React.useState<number>(1);
  const [photoLightbox, setPhotoLightbox] = React.useState<{
    url: string;
    name: string;
    rank?: string;
    id?: string;
    department?: string;
    status?: string;
  } | null>(null);
  const PAGE_SIZE = 18;

  // Keyboard accessibility for photo lightbox
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPhotoLightbox(null);
      }
    };
    if (photoLightbox) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [photoLightbox]);

  const debouncedSearch = useDebounce(searchQuery, 200);

  const [campParticipants, setCampParticipants] = React.useState<any[]>([]);
  const [achievements, setAchievements] = React.useState<any[]>([]);

  React.useEffect(() => {
    const unsubCP = subscribeToCollection<any>("campParticipants", (data) => setCampParticipants(data));
    const unsubAch = subscribeToCollection<any>("achievements", (data) => setAchievements(data));
    return () => {
      unsubCP();
      unsubAch();
    };
  }, []);

  // Reset page when tab or filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, filterBatch, filterRank, filterGroup, sortBy, debouncedSearch]);

  // High-performance O(N) pre-indexed lookup map for camps and awards
  const statsByMemberId = React.useMemo(() => {
    const map = new Map<string, { campsCount: number; awardsCount: number }>();

    // Pre-index camp participants by memberId
    const campsByMember = new Map<string, Set<string>>();
    for (let i = 0; i < campParticipants.length; i++) {
      const cp = campParticipants[i];
      if (!cp.memberId) continue;
      let set = campsByMember.get(cp.memberId);
      if (!set) {
        set = new Set<string>();
        campsByMember.set(cp.memberId, set);
      }
      const campName = cp.campName || "Camp";
      set.add(`${cp.campId || ""}_${campName.toLowerCase().trim()}`);
    }

    // Pre-index achievements by memberId
    const awardsByMember = new Map<string, Set<string>>();
    for (let i = 0; i < achievements.length; i++) {
      const a = achievements[i];
      const id = a.memberId || a.recipientId || a.cadetId;
      if (!id) continue;
      let set = awardsByMember.get(id);
      if (!set) {
        set = new Set<string>();
        awardsByMember.set(id, set);
      }
      const title = (a.title || "").toLowerCase().trim();
      if (title) set.add(title);
    }

    // Also include camp awards
    for (let i = 0; i < campParticipants.length; i++) {
      const cp = campParticipants[i];
      if (!cp.memberId || !cp.awards || !cp.awards.trim()) continue;
      let set = awardsByMember.get(cp.memberId);
      if (!set) {
        set = new Set<string>();
        awardsByMember.set(cp.memberId, set);
      }
      set.add(cp.awards.trim().toLowerCase());
    }

    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      const campsCount = campsByMember.get(m.id)?.size || 0;
      const awardsCount = awardsByMember.get(m.id)?.size || 0;
      map.set(m.id, { campsCount, awardsCount });
    }

    return map;
  }, [campParticipants, achievements, members]);

  // Derive filter option sets excluding officers and PUO ranks/designations
  const cadetMembersOnly = members.filter(
    (m) =>
      m.status !== MemberStatus.PLATOON_OFFICER &&
      m.rank !== BNCCRank.PLATOON_UNDER_OFFICER &&
      !m.isArmyStaff &&
      !m.rank?.toLowerCase().includes("puo") &&
      !m.rank?.toLowerCase().includes("platoon under officer")
  );

  const currentYear = new Date().getFullYear();
  const defaultBatchYears = Array.from({ length: Math.max(1, currentYear - 2018 + 1) }, (_, i) => (currentYear - i).toString());
  const memberBatches = cadetMembersOnly
    .map((m) => m.joiningYear ? m.joiningYear.toString() : "")
    .filter((b) => b && !isNaN(Number(b)));
  const batches = Array.from(new Set([...defaultBatchYears, ...memberBatches])).sort((a, b) => Number(b) - Number(a));

  const ranks = Array.from(
    new Set(
      cadetMembersOnly
        .map((m) => m.rank)
        .filter((r) => r && !r.toLowerCase().includes("puo") && !r.toLowerCase().includes("platoon under officer"))
    )
  );

  const isOfficerTitle = (str: string) => {
    const s = str.toLowerCase();
    return (
      s.includes("professor") ||
      s.includes("lecturer") ||
      s.includes("associate") ||
      s.includes("assistant") ||
      s.includes("officer") ||
      s.includes("puo") ||
      s.includes("teacher") ||
      s.includes("head")
    );
  };

  const groups = Array.from(
    new Set(
      cadetMembersOnly
        .map((m) => m.department)
        .filter((g) => g && !isOfficerTitle(g))
    )
  );

  // Filter local state based on active tabs & custom dropdown filters
  const filtered = members.filter((member) => {
    // 1. Tab separation
    let matchesTab = false;
    if (activeTab === "active") {
      matchesTab = member.status === MemberStatus.ACTIVE_CADET && member.rank !== BNCCRank.PLATOON_UNDER_OFFICER;
    } else if (activeTab === "officers") {
      matchesTab = member.status === MemberStatus.PLATOON_OFFICER || member.status === MemberStatus.FORMER_PUO || member.rank === BNCCRank.PLATOON_UNDER_OFFICER || member.isArmyStaff === true;
    } else if (activeTab === "alumni") {
      matchesTab = member.status === MemberStatus.ALUMNI;
    }

    if (!matchesTab) return false;

    // 2. Dropdowns
    if (activeTab === "alumni" && filterBatch) {
      const mYear = member.joiningYear?.toString() || "";
      const mSession = member.session || "";
      if (mYear !== filterBatch && !mSession.includes(filterBatch)) return false;
    }
    if (filterRank && member.rank !== filterRank) return false;
    if (filterGroup && member.department !== filterGroup) return false;

    // 3. Main search query
    if (debouncedSearch) {
      const term = debouncedSearch.toLowerCase();
      const matchesSearch =
        member.fullName.toLowerCase().includes(term) ||
        member.id.toLowerCase().includes(term) ||
        member.department.toLowerCase().includes(term) ||
        (member.joiningYear && member.joiningYear.toString().includes(term)) ||
        (member.session && member.session.toLowerCase().includes(term)) ||
        (member.currentProfession && member.currentProfession.toLowerCase().includes(term)) ||
        (member.currentCity && member.currentCity.toLowerCase().includes(term));
      if (!matchesSearch) return false;
    }

    return true;
  });

  // Rank priority mapping (lower number = higher rank in BNCC military hierarchy)
  const getRankWeight = (rank: string, status?: string): number => {
    const r = (rank || "").toLowerCase();
    const s = (status || "").toLowerCase();
    if (r.includes("platoon under officer") || r.includes("puo") || s.includes("platoon_officer")) return 1;
    if (r.includes("cadet under officer") || r.includes("cuo")) return 2;
    if (r.includes("sergeant") || r.includes("sgt")) return 3;
    if (r.includes("lance corporal") || r.includes("l/cpl") || r.includes("lcpl")) return 5;
    if (r.includes("corporal") || r.includes("cpl")) return 4;
    if (r.includes("recruit")) return 7;
    if (r.includes("cadet")) return 6;
    return 8;
  };

  // Natural numeric comparison for cadet numbers (handles UGC-2018-001 vs UGC-2022-004 etc.)
  const compareCadetNumbers = (idAStr?: string, idBStr?: string): number => {
    const idA = (idAStr || "").trim();
    const idB = (idBStr || "").trim();
    if (!idA && !idB) return 0;
    if (!idA) return 1;
    if (!idB) return -1;
    return idA.localeCompare(idB, undefined, { numeric: true, sensitivity: "base" });
  };

  // Sort cadets: 1. Rank (Highest first), 2. Cadet number
  const sortedFiltered = React.useMemo(() => {
    return [...filtered].sort((a, b) => {
      if (sortBy === "rank-id") {
        // 1. Primary: Rank hierarchy (PUO -> CUO -> Sgt -> Cpl -> LCpl -> Cadet -> Recruit)
        const rankA = getRankWeight(a.rank, a.status);
        const rankB = getRankWeight(b.rank, b.status);
        if (rankA !== rankB) {
          return rankA - rankB;
        }

        // 2. Secondary: Cadet number (ascending)
        const cadetNumA = (a as any).cadetId || a.id;
        const cadetNumB = (b as any).cadetId || b.id;
        const numCompare = compareCadetNumbers(cadetNumA, cadetNumB);
        if (numCompare !== 0) {
          return numCompare;
        }

        // 3. Fallback: Full name alphabetical
        return a.fullName.localeCompare(b.fullName);
      } else if (sortBy === "id-asc") {
        const cadetNumA = (a as any).cadetId || a.id;
        const cadetNumB = (b as any).cadetId || b.id;
        const numCompare = compareCadetNumbers(cadetNumA, cadetNumB);
        if (numCompare !== 0) return numCompare;
        return a.fullName.localeCompare(b.fullName);
      } else if (sortBy === "id-desc") {
        const cadetNumA = (a as any).cadetId || a.id;
        const cadetNumB = (b as any).cadetId || b.id;
        const numCompare = compareCadetNumbers(cadetNumB, cadetNumA);
        if (numCompare !== 0) return numCompare;
        return a.fullName.localeCompare(b.fullName);
      } else if (sortBy === "batch-desc") {
        const batchA = a.joiningYear || (a.session ? parseInt(a.session, 10) || 0 : 0);
        const batchB = b.joiningYear || (b.session ? parseInt(b.session, 10) || 0 : 0);
        if (batchB !== batchA) return batchB - batchA;
        const rankA = getRankWeight(a.rank, a.status);
        const rankB = getRankWeight(b.rank, b.status);
        if (rankA !== rankB) return rankA - rankB;
        return compareCadetNumbers(a.id, b.id);
      } else if (sortBy === "name-asc") {
        return a.fullName.localeCompare(b.fullName);
      }

      // Default fallback: Rank, then cadet number
      const rankA = getRankWeight(a.rank, a.status);
      const rankB = getRankWeight(b.rank, b.status);
      if (rankA !== rankB) return rankA - rankB;
      const numCompare = compareCadetNumbers(a.id, b.id);
      if (numCompare !== 0) return numCompare;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [filtered, sortBy]);

  const totalPages = Math.ceil(sortedFiltered.length / PAGE_SIZE) || 1;
  const paginatedMembers = React.useMemo(() => {
    const startIndex = (currentPage - 1) * PAGE_SIZE;
    return sortedFiltered.slice(startIndex, startIndex + PAGE_SIZE);
  }, [sortedFiltered, currentPage, PAGE_SIZE]);

  const resetFilters = () => {
    setFilterBatch("");
    setFilterRank("");
    setFilterGroup("");
    setSortBy("rank-id");
    onSearchChange("");
  };

  return (
    <div className="w-full mx-auto py-10 space-y-8">
      <SEO
        title="Cadet Ledger & Roster Directory | UGC BNCC"
        description="Search, filter, and inspect verified military service records and alumni networking histories of Uttara Government College BNCC Platoon."
        canonicalPath="/directory"
        breadcrumbs={[
          { name: "Home", url: "/" },
          { name: "Cadet Directory", url: "/directory" }
        ]}
      />

      {/* 1. Directory Header with Toggle Tabs */}
      <div className="flex flex-col md:flex-row md:justify-between md:items-center border-b border-slate-200 dark:border-slate-800 pb-5 gap-4">
        <div>
          <h1 className="text-2xl font-display font-extrabold text-army-950 dark:text-amber-400 uppercase tracking-tight">
            CADET LEDGER DIRECTORY
          </h1>
          <p className="text-slate-500 dark:text-slate-400 text-xs mt-1">
            Search, filter, and review military service records and alumni networking histories.
          </p>
        </div>

        {/* Directory Separation Tabs */}
        <div className="bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row w-full sm:w-auto self-start gap-1 sm:gap-0">
          <button
            onClick={() => {
              setActiveTab("active");
              resetFilters();
            }}
            className={`flex items-center justify-center space-x-1 px-3.5 py-2 rounded-md font-display font-bold text-xs uppercase transition-all w-full sm:w-auto cursor-pointer ${
              activeTab === "active" 
                ? "bg-white dark:bg-slate-800 text-army-900 dark:text-amber-400 shadow-sm" 
                : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>Active Cadets ({members.filter((m) => m.status === MemberStatus.ACTIVE_CADET && m.rank !== BNCCRank.PLATOON_UNDER_OFFICER).length})</span>
          </button>
          <button
            onClick={() => {
              setActiveTab("officers");
              resetFilters();
            }}
            className={`flex items-center justify-center space-x-1 px-3.5 py-2 rounded-md font-display font-bold text-xs uppercase transition-all w-full sm:w-auto cursor-pointer ${
              activeTab === "officers" 
                ? "bg-white dark:bg-slate-800 text-army-900 dark:text-amber-400 shadow-sm" 
                : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-amber-500" />
            <span>Platoon Officers ({members.filter((m) => m.status === MemberStatus.PLATOON_OFFICER || m.status === MemberStatus.FORMER_PUO || m.rank === BNCCRank.PLATOON_UNDER_OFFICER || m.isArmyStaff).length})</span>
          </button>
          <button
            onClick={() => {
              setActiveTab("alumni");
              resetFilters();
            }}
            className={`flex items-center justify-center space-x-1 px-3.5 py-2 rounded-md font-display font-bold text-xs uppercase transition-all w-full sm:w-auto cursor-pointer ${
              activeTab === "alumni" 
                ? "bg-white dark:bg-slate-800 text-army-900 dark:text-amber-400 shadow-sm" 
                : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <Star className="h-3.5 w-3.5" />
            <span>Alumni Archive ({members.filter((m) => m.status === MemberStatus.ALUMNI).length})</span>
          </button>
        </div>
      </div>

      {/* 2. Filters Bento Panel (Hidden for Platoon Officers) */}
      {activeTab !== "officers" && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono tracking-widest text-slate-400 dark:text-slate-500 uppercase">
              SEARCH FILTERS
            </span>
            <button
              onClick={resetFilters}
              className="text-[10px] font-mono font-bold text-army-700 hover:text-amber-600 dark:text-amber-500 dark:hover:text-amber-400 flex items-center space-x-1 uppercase cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Reset Filters</span>
            </button>
          </div>

          <div className={`grid grid-cols-1 ${activeTab === "alumni" ? "sm:grid-cols-2 lg:grid-cols-5" : "sm:grid-cols-2 lg:grid-cols-4"} gap-4`}>
            {/* Main search bar */}
            <div className="relative">
              <input
                type="text"
                placeholder="Search by Name, Group, City..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 pl-8 pr-3 text-xs w-full text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
              />
              <Search className="absolute left-2.5 top-3 h-3.5 w-3.5 text-slate-400" />
            </div>

            {/* Batch filter - only shown for Alumni Archive */}
            {activeTab === "alumni" && (
              <select
                value={filterBatch}
                onChange={(e) => setFilterBatch(e.target.value)}
                className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
              >
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="">Filter by Batch (All)</option>
                {batches.map((b) => (
                  <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" key={b} value={b}>
                    Batch {b}
                  </option>
                ))}
              </select>
            )}

            {/* Rank filter */}
            <select
              value={filterRank}
              onChange={(e) => setFilterRank(e.target.value)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
            >
              <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="">Filter by Rank (All)</option>
              {ranks.map((r) => (
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {/* HSC Group filter */}
            <select
              value={filterGroup}
              onChange={(e) => setFilterGroup(e.target.value)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-army-500 dark:focus:border-amber-500"
            >
              <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="">Filter by HSC Group (All)</option>
              {groups.map((g) => (
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            {/* Sort Order filter */}
            <div className="relative">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 pl-7 pr-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-army-500 dark:focus:border-amber-500 w-full font-mono"
                title="Select sorting order for cadets"
              >
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="rank-id">
                  Sort: Rank, then Cadet No.
                </option>
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="id-asc">
                  Sort: Cadet No. (Ascending)
                </option>
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="id-desc">
                  Sort: Cadet No. (Descending)
                </option>
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="batch-desc">
                  Sort: Newest Batch First
                </option>
                <option className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" value="name-asc">
                  Sort: Cadet Name (A-Z)
                </option>
              </select>
              <ArrowUpDown className="absolute left-2.5 top-3 h-3 w-3 text-amber-500 pointer-events-none" />
            </div>
          </div>
        </div>
      )}

      {/* 3. Members Directory List View */}
      {sortedFiltered.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <p className="text-slate-500 dark:text-slate-400 italic text-sm">No cadet files found matching filters.</p>
          <button
            onClick={resetFilters}
            className="mt-4 bg-army-900 hover:bg-army-800 text-white font-mono text-[10px] font-bold uppercase tracking-wider px-4 py-2.5 rounded shadow-sm cursor-pointer"
          >
            Show All Profiles
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
            <span>
              Showing {sortedFiltered.length} {activeTab === "officers" ? "officers" : activeTab === "alumni" ? "alumni" : "cadets"}
            </span>
            <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded inline-flex items-center space-x-1.5 self-start sm:self-auto">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse"></span>
              <span>
                {sortBy === "rank-id"
                  ? "Sorted: Rank (High to Low) → Cadet Number"
                  : sortBy === "id-asc"
                  ? "Sorted: Cadet Number (Ascending)"
                  : sortBy === "id-desc"
                  ? "Sorted: Cadet Number (Descending)"
                  : sortBy === "batch-desc"
                  ? "Sorted: Newest Batch First"
                  : "Sorted: Name (A to Z)"}
              </span>
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedMembers.map((member) => (
              <motion.div
                layout
                key={member.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500/40 dark:hover:border-amber-500/40 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
              >
                {/* Card top banner/color strip */}
                <div className="h-2.5 bg-army-900 dark:bg-[#124632]"></div>

                {/* Card Content */}
                <div className="p-5 flex flex-col justify-between flex-grow">
                  <div>
                    <div className="flex items-start space-x-4 mb-4">
                      <div
                        className="relative group cursor-pointer shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPhotoLightbox({
                            url: member.photoUrl,
                            name: member.fullName,
                            rank: member.rank,
                            id: member.id,
                            department: member.department,
                            status: member.status,
                          });
                        }}
                        title="Click to view enlarged uniform portrait"
                      >
                        <img
                          src={member.photoUrl}
                          alt={`Cadet ${member.rank} ${member.fullName} Official Uniform Portrait`}
                          className="w-16 h-16 rounded-full border-2 border-army-600 object-cover shadow-sm group-hover:border-amber-500 group-hover:scale-105 transition-all"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-black/45 rounded-full opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white">
                          <ZoomIn className="h-4 w-4 text-amber-400" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center space-x-1 flex-wrap gap-1">
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded font-mono uppercase ${
                            member.status === MemberStatus.FORMER_PUO
                              ? "bg-slate-800 text-amber-300 border border-amber-500/40"
                              : member.rank === BNCCRank.PLATOON_UNDER_OFFICER || member.status === MemberStatus.PLATOON_OFFICER
                              ? "bg-amber-500 text-slate-950 font-black"
                              : "bg-amber-100 text-amber-950 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/70 dark:border-amber-500/40"
                          }`}>
                            {member.status === MemberStatus.FORMER_PUO ? "Former PUO" : member.rank}
                          </span>
                          {member.status === MemberStatus.FORMER_PUO && (
                            <span className="text-[8px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold px-1 py-0.5 rounded font-mono">
                              ROLL OF HONOR
                            </span>
                          )}
                          {member.verified && (
                            <span className="text-[8px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400 font-bold px-1 py-0.5 rounded font-mono">
                              VERIFIED
                            </span>
                          )}
                        </div>
                        <h3 className="font-display font-bold text-slate-900 dark:text-white mt-1 hover:text-army-700 dark:hover:text-amber-400 cursor-pointer text-sm" onClick={() => onSelectMember(member.id)}>
                          {member.fullName}
                        </h3>
                        {!(member.rank === BNCCRank.PLATOON_UNDER_OFFICER || member.status === MemberStatus.PLATOON_OFFICER || member.status === MemberStatus.FORMER_PUO) && (
                          <p className="text-[10px] text-slate-400 font-mono mt-0.5">ID: {member.id}</p>
                        )}
                      </div>
                    </div>

                    {/* Core academic / platoon details */}
                    <div className="bg-slate-50 dark:bg-slate-950/60 p-3 rounded space-y-1 text-[11px] text-slate-600 dark:text-slate-400 font-mono border border-slate-100 dark:border-slate-800">
                      <div className="flex justify-between gap-2">
                        <span>
                          {member.rank === BNCCRank.PLATOON_UNDER_OFFICER || member.status === MemberStatus.PLATOON_OFFICER || member.status === MemberStatus.FORMER_PUO
                            ? "DESIGNATION / DEPT:"
                            : "HSC GROUP:"}
                        </span>
                        <strong className="text-slate-900 dark:text-slate-200 truncate max-w-[140px]" title={member.department}>{member.department}</strong>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>
                          {member.rank === BNCCRank.PLATOON_UNDER_OFFICER || member.status === MemberStatus.PLATOON_OFFICER || member.status === MemberStatus.FORMER_PUO
                            ? "SERVICE SESSION:"
                            : "SESSION:"}
                        </span>
                        <strong className="text-slate-900 dark:text-slate-200">{member.session}</strong>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>
                          {member.rank === BNCCRank.PLATOON_UNDER_OFFICER || member.status === MemberStatus.PLATOON_OFFICER || member.status === MemberStatus.FORMER_PUO
                            ? "APPOINTED YEAR:"
                            : "JOIN YEAR:"}
                        </span>
                        <strong className="text-slate-900 dark:text-slate-200">{member.joiningYear}</strong>
                      </div>
                      {(member.servicePeriod || member.status === MemberStatus.FORMER_PUO || member.status === MemberStatus.PLATOON_OFFICER) && (
                        <div className="flex justify-between gap-2 text-amber-700 dark:text-amber-400 font-bold">
                          <span>TENURE:</span>
                          <strong className="truncate max-w-[140px]">{member.servicePeriod || `${member.joiningYear} - Present`}</strong>
                        </div>
                      )}
                      {member.status === MemberStatus.ALUMNI && member.graduationYear && (
                        <div className="flex justify-between gap-2 text-amber-700 dark:text-amber-500">
                          <span>GRAD YEAR:</span>
                          <strong>{member.graduationYear}</strong>
                        </div>
                      )}
                    </div>

                    {/* Show current profession and company if alumni */}
                    {(member.status === MemberStatus.ALUMNI || member.currentProfession || member.currentOrganization) && (member.currentProfession || member.currentOrganization) && (
                      <div className="mt-3.5 space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                        <span className="text-[9px] font-mono text-slate-400 uppercase font-bold tracking-wider block">
                          Current Service:
                        </span>
                        {member.currentProfession && (
                          <div className="flex items-start space-x-1.5 text-xs text-slate-800 dark:text-slate-200">
                            <Briefcase className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <span className="text-[9px] font-mono text-slate-400 uppercase block leading-none">Designation:</span>
                              <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">{member.currentProfession}</span>
                            </div>
                          </div>
                        )}
                        {member.currentOrganization && (
                          <div className="flex items-start space-x-1.5 text-xs text-amber-600 dark:text-amber-400">
                            <Building2 className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <span className="text-[9px] font-mono text-slate-400 uppercase block leading-none">Company:</span>
                              <span className="font-sans font-semibold">{member.currentOrganization}</span>
                            </div>
                          </div>
                        )}
                        {member.currentCity && (
                          <div className="flex items-center space-x-1 text-[10px] text-slate-400 ml-5">
                            <MapPin className="h-3 w-3 text-slate-400" />
                            <span>{member.currentCity}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Show quick stats (active cadets & alumni) */}
                    {(member.status === MemberStatus.ACTIVE_CADET || member.status === MemberStatus.ALUMNI) && (
                      <div className="mt-3.5 flex items-center space-x-3 text-[10px] text-slate-400 font-mono border-t border-slate-100 dark:border-slate-800 pt-3">
                        {(() => {
                          const stats = statsByMemberId.get(member.id) || { campsCount: 0, awardsCount: 0 };
                          return (
                            <>
                              <div className="flex items-center space-x-1">
                                <Compass className="h-3.5 w-3.5 text-slate-300" />
                                <span>Camps: {stats.campsCount}</span>
                              </div>
                              <div className="flex items-center space-x-1">
                                <Award className="h-3.5 w-3.5 text-slate-300" />
                                <span>Awards: {stats.awardsCount}</span>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>

                  {/* Profile CTA */}
                  <button
                    onClick={() => onSelectMember(member.id)}
                    className="mt-5 w-full bg-slate-100 hover:bg-army-900 hover:text-white dark:bg-slate-800 dark:hover:bg-amber-500 dark:hover:text-slate-950 border border-slate-200 hover:border-army-900 dark:border-slate-700 dark:hover:border-amber-500 text-slate-700 dark:text-slate-300 font-display font-bold py-2.5 rounded text-xs transition-colors tracking-wide uppercase shadow-sm cursor-pointer"
                  >
                    VIEW CADET PROFILE
                  </button>
                </div>
              </motion.div>
            ))}
          </div>

          {/* Pagination controls */}
          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-6 px-2 gap-4 font-mono text-xs">
              <div className="text-slate-500 dark:text-slate-400">
                Showing <span className="font-bold text-slate-800 dark:text-slate-200">{(currentPage - 1) * PAGE_SIZE + 1}</span> to{" "}
                <span className="font-bold text-slate-800 dark:text-slate-200">{Math.min(currentPage * PAGE_SIZE, sortedFiltered.length)}</span> of{" "}
                <span className="font-bold text-slate-800 dark:text-slate-200">{sortedFiltered.length}</span> cadets
              </div>
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => {
                    setCurrentPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 300, behavior: "smooth" });
                  }}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer font-bold transition-colors"
                >
                  Previous
                </button>
                <span className="px-2 text-slate-600 dark:text-slate-400 font-bold">
                  {currentPage} / {totalPages}
                </span>
                <button
                  onClick={() => {
                    setCurrentPage((p) => Math.min(totalPages, p + 1));
                    window.scrollTo({ top: 300, behavior: "smooth" });
                  }}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer font-bold transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {/* Enlarge Profile Photo Lightbox Modal */}
      {photoLightbox && (
        <div 
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          onClick={() => setPhotoLightbox(null)}
        >
          <div 
            className="relative max-w-lg w-full flex flex-col items-center bg-slate-900 border border-amber-500/40 rounded-xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="w-full bg-slate-950 px-4 py-3 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center space-x-2 truncate">
                <span className="text-xs font-mono text-amber-400 font-bold uppercase tracking-wider truncate">
                  {photoLightbox.rank} • {photoLightbox.name}
                </span>
                {photoLightbox.id && (
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    (ID: {photoLightbox.id})
                  </span>
                )}
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                <a
                  href={photoLightbox.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-slate-400 hover:text-amber-400 p-1.5 rounded hover:bg-slate-800 transition-colors"
                  title="Open Image in New Tab"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setPhotoLightbox(null)}
                  className="text-slate-400 hover:text-white p-1.5 rounded hover:bg-slate-800 transition-colors cursor-pointer"
                  title="Close (Esc)"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Modal Image Body */}
            <div className="w-full flex-1 overflow-auto flex items-center justify-center p-4 bg-slate-950/60">
              <img
                src={photoLightbox.url}
                alt={`Official Uniform Portrait - ${photoLightbox.name}`}
                className="max-h-[65vh] w-auto max-w-full rounded-lg object-contain border border-slate-800 shadow-2xl"
              />
            </div>

            {/* Modal Footer */}
            <div className="w-full bg-slate-950 px-4 py-3 border-t border-slate-800 flex items-center justify-between gap-3 flex-wrap">
              <span className="text-xs font-mono text-slate-400">
                {photoLightbox.department || "Uttara Government College BNCC"}
              </span>
              {photoLightbox.id && (
                <button
                  type="button"
                  onClick={() => {
                    const id = photoLightbox.id!;
                    setPhotoLightbox(null);
                    onSelectMember(id);
                  }}
                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-display font-bold text-xs px-3.5 py-1.5 rounded uppercase tracking-wider transition-colors cursor-pointer"
                >
                  View Full Profile
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
