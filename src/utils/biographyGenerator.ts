/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auto-Generated Platoon Biography Engine
 * Dynamically constructs a strictly factual, zero-hallucination third-person
 * institutional biography from a member's current verified database records.
 */

import { BNCCRank, Member, MemberStatus } from "../types";

export const NO_BIOGRAPHY_FALLBACK =
  "No biography available yet. Add verified camp, event, activity, achievement, or service records to generate this profile biography.";

export interface BiographyRecordInput {
  member: Partial<Member> | null | undefined;
  camps?: Array<{
    id?: string;
    campId?: string;
    campName?: string;
    role?: string;
    location?: string;
    startDate?: string;
    endDate?: string;
    awards?: string;
  }> | null;
  events?: Array<{
    eventId?: string;
    eventName?: string;
    eventType?: string;
    date?: string;
    role?: string;
  }> | null;
  activities?: Array<{
    id?: string;
    activityName?: string;
    description?: string;
    date?: string;
  }> | null;
  achievements?: Array<{
    id?: string;
    title?: string;
    description?: string;
    category?: string;
    date?: string;
    issuedBy?: string;
    isCampAward?: boolean;
    campName?: string;
  }> | null;
  leadership?: Array<{
    id?: string;
    position?: string;
    title?: string;
    status?: string;
    current?: boolean;
    appointmentDate?: string;
    startDate?: string;
    endDate?: string | null;
  }> | null;
  promotions?: Array<{
    id?: string;
    oldRank?: string;
    newRank?: string;
    date?: string;
    promotedBy?: string;
  }> | null;
  certificates?: Array<{
    id?: string;
    title?: string;
    type?: string;
    issuedDate?: string;
  }> | null;
}

const PLACEHOLDER_STRINGS = new Set([
  "",
  "n/a",
  "na",
  "none",
  "null",
  "undefined",
  "unknown",
  "not applicable",
  "not provided",
  "no biography provided",
  "no biography provided.",
  "system imported cadet record",
  "system imported cadet record.",
  "battalion camp",
  "unknown event",
  "-",
  "--",
  "---",
  "tbd",
  "nil",
]);

function cleanString(value: unknown): string {
  if (typeof value !== "string") return "";
  const normalized = value.trim().replace(/\s+/g, " ");
  if (PLACEHOLDER_STRINGS.has(normalized.toLowerCase())) return "";
  return normalized;
}

function cleanYear(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : parseInt(String(value).trim(), 10);
  if (isNaN(parsed) || parsed < 1970 || parsed > 2100) return null;
  return parsed;
}

function parseDateTimestamp(dateStr?: string | null): number {
  if (!dateStr || typeof dateStr !== "string") return 0;
  const ts = new Date(dateStr).getTime();
  return isNaN(ts) ? 0 : ts;
}

export function formatNaturalList(items: string[]): string {
  const valid = items.map((item) => item.trim()).filter(Boolean);
  if (valid.length === 0) return "";
  if (valid.length === 1) return valid[0];
  if (valid.length === 2) return `${valid[0]} and ${valid[1]}`;
  return `${valid.slice(0, -1).join(", ")}, and ${valid[valid.length - 1]}`;
}

export type CurrentRoleClassification = "student" | "employment" | "other";

const STUDENT_EXACT_OR_PATTERNS = [
  /^student$/i,
  /^undergraduate(\s+student)?$/i,
  /^undergrad(\s+student)?$/i,
  /^graduate\s+student$/i,
  /^postgraduate(\s+student)?$/i,
  /^hsc\s+student$/i,
  /^college\s+student$/i,
  /^university\s+student$/i,
  /^honours\s+student$/i,
  /^honors\s+student$/i,
  /^b\.?\s*sc\.?(\s+student|\s+engineering\s+student)?$/i,
  /^m\.?\s*sc\.?(\s+student)?$/i,
  /^b\.?\s*b\.?\s*a\.?(\s+student)?$/i,
  /^m\.?\s*b\.?\s*a\.?(\s+student)?$/i,
  /^b\.?\s*a\.?(\s+student)?$/i,
  /^m\.?\s*a\.?(\s+student)?$/i,
  /^b\.?\s*s\.?\s*s\.?(\s+student)?$/i,
  /^m\.?\s*s\.?\s*s\.?(\s+student)?$/i,
  /^b\.?\s*com\.?(\s+student)?$/i,
  /^ll\.?\s*b\.?(\s+student)?$/i,
  /^ll\.?\s*m\.?(\s+student)?$/i,
  /^m\.?\s*b\.?\s*b\.?\s*s\.?(\s+student)?$/i,
  /^ph\.?\s*d\.?\s+(student|candidate|scholar)$/i,
  /^doctoral\s+(student|candidate)$/i,
  /^studying\b/i,
  /^pupil$/i,
  /^learner$/i,
];

const STUDENT_EMPLOYMENT_EXCEPTIONS =
  /\b(advisor|adviser|counselor|counsellor|coordinator|officer|director|dean|affairs|welfare|supervisor|manager|representative|mentor)\b/i;

const EMPLOYMENT_KEYWORDS =
  /\b(lecturer|teacher|professor|instructor|educator|faculty|principal|dean|engineer|developer|programmer|architect|technologist|technician|officer|lieutenant|captain|major|colonel|brigadier|general|admiral|commander|commodore|marshal|soldier|sailor|airman|constable|inspector|commissioner|magistrate|manager|director|executive|chief|ceo|cto|cfo|coo|founder|co-founder|proprietor|partner|president|chairman|secretary|administrator|coordinator|supervisor|superintendent|in-charge|lead|head|doctor|physician|surgeon|dentist|veterinarian|nurse|pharmacist|therapist|paramedic|lawyer|advocate|barrister|attorney|judge|accountant|auditor|banker|actuary|economist|analyst|consultant|specialist|advisor|adviser|counselor|counsellor|researcher|scientist|chemist|physicist|biologist|microbiologist|geologist|agronomist|statistician|designer|journalist|reporter|editor|writer|pilot|navigator|mariner|seafarer|surveyor|entrepreneur|businessperson|businessman|businesswoman|merchant|freelancer|associate|assistant|intern|trainee|fellow|operator|clerk|cashier|chef)\b/i;

const EDUCATIONAL_INSTITUTION_KEYWORDS =
  /\b(university|college|school|institute|academy|polytechnic|madrasa|madrasha|varsity|aust|buet|du|nsu|brac|ewu|iub|aiub|diu|sust|ruet|kuet|cuet|jnu|ju|ru|cu|bup|bmab|bma|nda)\b/i;

/**
 * Classifies a person's current designation/role into:
 * 1. "student" (Student / education)
 * 2. "employment" (Employment / professional service)
 * 3. "other" (Other / unknown)
 */
export function classifyCurrentRole(profession?: string | null): CurrentRoleClassification {
  const cleanProf = cleanString(profession);
  if (!cleanProf) return "other";

  for (const pattern of STUDENT_EXACT_OR_PATTERNS) {
    if (pattern.test(cleanProf)) {
      return "student";
    }
  }

  if (/\bstudent\b/i.test(cleanProf) && !STUDENT_EMPLOYMENT_EXCEPTIONS.test(cleanProf)) {
    return "student";
  }

  if (EMPLOYMENT_KEYWORDS.test(cleanProf)) {
    return "employment";
  }

  return "other";
}

export function isEducationalInstitution(organization?: string | null): boolean {
  const cleanOrg = cleanString(organization);
  if (!cleanOrg) return false;
  return EDUCATIONAL_INSTITUTION_KEYWORDS.test(cleanOrg);
}

/**
 * Builds the sentence describing current service / academic / role status,
 * strictly respecting the Service Status Rule (never treating Student as employment
 * or assuming an organization is an employer).
 */
export function buildCurrentServiceSentence(
  professionRaw?: string | null,
  organizationRaw?: string | null,
  cityRaw?: string | null,
  options?: { omitPlainStudentWithoutOrgOrCity?: boolean }
): string {
  const profession = cleanString(professionRaw);
  const organization = cleanString(organizationRaw);
  const city = cleanString(cityRaw);

  if (!profession && !organization && !city) {
    return "";
  }

  const roleType = classifyCurrentRole(profession);

  if (roleType === "student") {
    const isPlainStudent = profession.toLowerCase() === "student";
    if (options?.omitPlainStudentWithoutOrgOrCity && isPlainStudent && !organization && !city) {
      return "";
    }

    const roleLabel = isPlainStudent ? "a student" : `${/^[aeiou]/i.test(profession) ? "an" : "a"} ${profession}`;

    if (organization && city) {
      return `They are currently ${roleLabel} at ${organization} in ${city}.`;
    }
    if (organization) {
      return `They are currently ${roleLabel} at ${organization}.`;
    }
    if (city) {
      return `They are currently ${roleLabel} in ${city}.`;
    }
    return `They are currently ${roleLabel}.`;
  }

  if (roleType === "employment") {
    if (organization && city) {
      return `They are currently serving as ${profession} at ${organization} in ${city}.`;
    }
    if (organization) {
      return `They are currently serving as ${profession} at ${organization}.`;
    }
    if (city) {
      return `They are currently serving as ${profession} in ${city}.`;
    }
    return `They are currently serving as ${profession}.`;
  }

  // roleType === "other"
  if (profession) {
    if (organization && city) {
      return `Their current recorded designation is ${profession} at ${organization} in ${city}.`;
    }
    if (organization) {
      return `Their current recorded designation is ${profession} at ${organization}.`;
    }
    if (city) {
      return `Their current recorded designation is ${profession} in ${city}.`;
    }
    return `Their current recorded designation is ${profession}.`;
  }

  // No profession provided, only organization and/or city
  if (organization) {
    if (isEducationalInstitution(organization)) {
      if (city) {
        return `They are currently associated with ${organization} in ${city}.`;
      }
      return `They are currently associated with ${organization}.`;
    }
    if (city) {
      return `They are currently associated with ${organization} in ${city}.`;
    }
    return `They are currently associated with ${organization}.`;
  }

  if (city) {
    return `They are currently based in ${city}.`;
  }

  return "";
}

function formatAcademicGroupPhrase(departmentRaw?: string | null): string {
  const dept = cleanString(departmentRaw);
  if (!dept) return "";
  if (/\b(group|department|faculty|division)\b$/i.test(dept)) {
    return `from the ${dept}`;
  }
  return `from the ${dept} group`;
}

function formatAlumniAcademicBackground(departmentRaw?: string | null): string {
  const dept = cleanString(departmentRaw);
  if (!dept) return "";
  const stripped = dept.replace(/\s+group$/i, "").trim();
  return stripped ? `with a background in ${stripped}` : "";
}

/**
 * Deduplicates and sorts verified camps, events, activities, achievements, and leadership records.
 */
function prepareVerifiedRecords(input: BiographyRecordInput) {
  // 1. Camps
  const seenCamps = new Set<string>();
  const validCamps = [...(input.camps || [])]
    .filter((c) => c && cleanString(c.campName) !== "")
    .sort((a, b) => parseDateTimestamp(b.startDate || b.endDate) - parseDateTimestamp(a.startDate || a.endDate))
    .filter((c) => {
      const key = cleanString(c.campName).toLowerCase();
      if (seenCamps.has(key)) return false;
      seenCamps.add(key);
      return true;
    })
    .map((c) => {
      const name = cleanString(c.campName);
      const role = cleanString(c.role);
      const isGenericRole =
        !role ||
        ["participant", "cadet", "member", "attendee", "regular"].includes(role.toLowerCase());
      return isGenericRole ? name : `${name} (${role})`;
    });

  // 2. Events
  const seenEvents = new Set<string>();
  const rawValidEvents = [...(input.events || [])]
    .filter((e) => e && cleanString(e.eventName) !== "")
    .sort((a, b) => parseDateTimestamp(b.date) - parseDateTimestamp(a.date))
    .filter((e) => {
      const key = cleanString(e.eventName).toLowerCase();
      if (seenEvents.has(key) || seenCamps.has(key)) return false;
      seenEvents.add(key);
      return true;
    });

  // 3. Activities
  const seenActivities = new Set<string>();
  const rawValidActivities = [...(input.activities || [])]
    .filter((a) => a && cleanString(a.activityName) !== "")
    .sort((a, b) => parseDateTimestamp(b.date) - parseDateTimestamp(a.date))
    .filter((a) => {
      const key = cleanString(a.activityName).toLowerCase();
      if (seenActivities.has(key) || seenCamps.has(key) || seenEvents.has(key)) return false;
      seenActivities.add(key);
      return true;
    });

  // Categorize training/drill/parade/sports/cultural/events/activities strictly from explicit record fields
  const trainingItems: string[] = [];
  const drillParadeItems: string[] = [];
  const sportsItems: string[] = [];
  const culturalItems: string[] = [];
  const eventItems: string[] = [];
  const otherActivityItems: string[] = [];

  rawValidEvents.forEach((e) => {
    const name = cleanString(e.eventName);
    const type = cleanString(e.eventType).toLowerCase();
    const role = cleanString(e.role);
    const label =
      role && !["participant", "cadet", "member", "attendee"].includes(role.toLowerCase())
        ? `${name} (${role})`
        : name;

    if (type === "training" || /\b(training|exercise|workshop|course)\b/i.test(name)) {
      trainingItems.push(label);
    } else if (type === "parade" || /\b(drill|parade|march|guard of honour|guard of honor)\b/i.test(name)) {
      drillParadeItems.push(label);
    } else if (/\b(sport|football|cricket|athletic|tournament|games|badminton|volleyball)\b/i.test(name)) {
      sportsItems.push(label);
    } else if (/\b(cultural|debate|quiz|essay|recitation|ceremony|celebration)\b/i.test(name)) {
      culturalItems.push(label);
    } else {
      eventItems.push(label);
    }
  });

  rawValidActivities.forEach((a) => {
    const name = cleanString(a.activityName);
    if (/\b(training|exercise|workshop|course|instruction)\b/i.test(name)) {
      trainingItems.push(name);
    } else if (/\b(drill|parade|march|guard of honour|guard of honor)\b/i.test(name)) {
      drillParadeItems.push(name);
    } else if (/\b(sport|football|cricket|athletic|tournament|games|badminton|volleyball)\b/i.test(name)) {
      sportsItems.push(name);
    } else if (/\b(cultural|debate|quiz|essay|recitation)\b/i.test(name)) {
      culturalItems.push(name);
    } else {
      otherActivityItems.push(name);
    }
  });

  // 4. Achievements
  const seenAchievements = new Set<string>();
  const validAchievements = [...(input.achievements || [])]
    .filter((ach) => ach && cleanString(ach.title) !== "")
    .sort((a, b) => parseDateTimestamp(b.date) - parseDateTimestamp(a.date))
    .filter((ach) => {
      const key = cleanString(ach.title).toLowerCase();
      if (seenAchievements.has(key)) return false;
      seenAchievements.add(key);
      return true;
    })
    .map((ach) => cleanString(ach.title));

  // 5. Leadership
  const seenLeadership = new Set<string>();
  const validLeadership = [...(input.leadership || [])]
    .filter((l) => l && cleanString(l.position || l.title) !== "")
    .sort((a, b) => {
      const aActive = a.status === "Active" || a.current ? 1 : 0;
      const bActive = b.status === "Active" || b.current ? 1 : 0;
      if (bActive !== aActive) return bActive - aActive;
      return parseDateTimestamp(b.appointmentDate || b.startDate) - parseDateTimestamp(a.appointmentDate || a.startDate);
    })
    .filter((l) => {
      const key = cleanString(l.position || l.title).toLowerCase();
      if (seenLeadership.has(key)) return false;
      seenLeadership.add(key);
      return true;
    });

  const activeLeadershipTitles = validLeadership
    .filter((l) => l.status === "Active" || l.current)
    .map((l) => cleanString(l.position || l.title));

  const allLeadershipTitles = validLeadership.map((l) => cleanString(l.position || l.title));

  return {
    validCamps,
    trainingItems,
    drillParadeItems,
    sportsItems,
    culturalItems,
    eventItems,
    otherActivityItems,
    validAchievements,
    activeLeadershipTitles,
    allLeadershipTitles,
    hasAnyInvolvement:
      validCamps.length > 0 ||
      trainingItems.length > 0 ||
      drillParadeItems.length > 0 ||
      sportsItems.length > 0 ||
      culturalItems.length > 0 ||
      eventItems.length > 0 ||
      otherActivityItems.length > 0,
  };
}

function buildInvolvementClause(records: ReturnType<typeof prepareVerifiedRecords>): string {
  const parts: string[] = [];

  if (records.validCamps.length > 0) {
    parts.push(`camp attendance at ${formatNaturalList(records.validCamps)}`);
  }
  if (records.trainingItems.length > 0) {
    parts.push(`training in ${formatNaturalList(records.trainingItems)}`);
  }
  if (records.drillParadeItems.length > 0) {
    parts.push(`drill and parade participation in ${formatNaturalList(records.drillParadeItems)}`);
  }
  if (records.eventItems.length > 0) {
    parts.push(`event participation in ${formatNaturalList(records.eventItems)}`);
  }
  if (records.sportsItems.length > 0) {
    parts.push(`sports participation in ${formatNaturalList(records.sportsItems)}`);
  }
  if (records.culturalItems.length > 0) {
    parts.push(`cultural participation in ${formatNaturalList(records.culturalItems)}`);
  }
  if (records.otherActivityItems.length > 0) {
    parts.push(`platoon activities including ${formatNaturalList(records.otherActivityItems)}`);
  }

  return formatNaturalList(parts);
}

/**
 * Generates a strictly factual, dynamic Platoon Biography from verified database records.
 */
export function generatePlatoonBiography(input: BiographyRecordInput): string {
  const member = input?.member;
  if (!member) return NO_BIOGRAPHY_FALLBACK;

  const fullName = cleanString(member.fullName);
  if (!fullName) return NO_BIOGRAPHY_FALLBACK;

  const department = cleanString(member.department);
  const session = cleanString(member.session);
  const joiningYear = cleanYear(member.joiningYear);
  const graduationYear = cleanYear(member.graduationYear);
  const servicePeriod = cleanString(member.servicePeriod);
  const rank = cleanString(member.rank);
  const status = cleanString(member.status);
  const currentProfession = cleanString(member.currentProfession);
  const currentOrganization = cleanString(member.currentOrganization);
  const currentCity = cleanString(member.currentCity);
  const isArmyStaff = Boolean(member.isArmyStaff);

  const records = prepareVerifiedRecords(input);

  const hasBasicAcademicOrTenure =
    Boolean(department) ||
    Boolean(session) ||
    joiningYear !== null ||
    graduationYear !== null ||
    Boolean(servicePeriod);

  const hasCurrentService =
    Boolean(currentProfession) || Boolean(currentOrganization) || Boolean(currentCity);

  const hasVerifiedRecords =
    records.hasAnyInvolvement ||
    records.validAchievements.length > 0 ||
    records.allLeadershipTitles.length > 0;

  if (!hasBasicAcademicOrTenure && !hasCurrentService && !hasVerifiedRecords) {
    return NO_BIOGRAPHY_FALLBACK;
  }

  const isPUO =
    rank === BNCCRank.PLATOON_UNDER_OFFICER ||
    status === MemberStatus.PLATOON_OFFICER ||
    status === MemberStatus.FORMER_PUO;

  const isAlumni = status === MemberStatus.ALUMNI;

  // ---------------------------------------------------------------------------
  // 1. PLATOON UNDER OFFICER (PUO) / FORMER PUO / ARMY STAFF
  // ---------------------------------------------------------------------------
  if (isArmyStaff || isPUO) {
    const sentences: string[] = [];

    if (isArmyStaff) {
      const yearPart = joiningYear ? `, posted in ${joiningYear}` : "";
      const deptPart = department ? ` (${department})` : "";
      sentences.push(
        `${fullName} is an assigned military staff member${rank ? ` holding the rank of ${rank}` : ""}${deptPart} with the Uttara Government College BNCC Platoon${yearPart}.`
      );
    } else if (status === MemberStatus.FORMER_PUO) {
      const tenurePart = servicePeriod
        ? ` during the ${servicePeriod} tenure`
        : joiningYear && graduationYear
        ? ` from ${joiningYear} to ${graduationYear}`
        : joiningYear
        ? `, appointed in ${joiningYear}`
        : "";
      const deptPart = department ? ` with the faculty designation of ${department}` : "";
      sentences.push(
        `${fullName} served as Platoon Under Officer (PUO) and Platoon Commander of the Uttara Government College BNCC Platoon${tenurePart}${deptPart}.`
      );
    } else {
      const tenurePart = servicePeriod
        ? ` (${servicePeriod})`
        : joiningYear
        ? `, appointed in ${joiningYear}`
        : "";
      const deptPart = department ? ` and holds the faculty designation of ${department}` : "";
      sentences.push(
        `${fullName} serves as ${rank || "Platoon Under Officer (PUO)"} and Platoon Commander of the Uttara Government College BNCC Platoon${tenurePart}${deptPart}.`
      );
    }

    const involvementClause = buildInvolvementClause(records);
    if (involvementClause) {
      sentences.push(`Recorded platoon involvement includes ${involvementClause}.`);
    }

    if (records.validAchievements.length > 0) {
      sentences.push(
        `Verified honors and commendations include ${formatNaturalList(records.validAchievements)}.`
      );
    }

    const serviceSentence = buildCurrentServiceSentence(
      currentProfession,
      currentOrganization,
      currentCity
    );
    if (serviceSentence) {
      sentences.push(serviceSentence);
    }

    return sentences.join(" ");
  }

  // ---------------------------------------------------------------------------
  // 2. ALUMNI BIOGRAPHY
  // ---------------------------------------------------------------------------
  if (isAlumni) {
    const sentences: string[] = [];

    // Determine service period phrase
    let tenurePhrase = "";
    if (joiningYear && graduationYear) {
      tenurePhrase =
        joiningYear === graduationYear
          ? ` in ${joiningYear}`
          : ` from ${joiningYear} to ${graduationYear}`;
    } else if (servicePeriod) {
      const rangeMatch = servicePeriod.match(/^(\d{4})\s*[-–—to]+\s*(\d{4}|Present)$/i);
      if (rangeMatch) {
        tenurePhrase = ` from ${rangeMatch[1]} to ${rangeMatch[2]}`;
      } else {
        tenurePhrase = ` (${servicePeriod})`;
      }
    } else if (joiningYear) {
      tenurePhrase = `, enlisted in ${joiningYear}`;
    } else if (graduationYear) {
      tenurePhrase = `, completing service in ${graduationYear}`;
    } else if (session) {
      tenurePhrase = ` during the ${session} session`;
    }

    const academicPhrase = formatAlumniAcademicBackground(department);
    const hasSpecificRank =
      rank && !["cadet", "recruit"].includes(rank.toLowerCase());

    let introSentence = `${fullName} is a BNCC alumnus who served as a cadet${tenurePhrase}`;
    if (academicPhrase) {
      introSentence += ` ${academicPhrase}`;
    }
    if (hasSpecificRank) {
      introSentence += `, attaining the designation of ${rank}`;
    }
    introSentence += ".";
    sentences.push(introSentence);

    // Recorded participation during cadet tenure
    const involvementClause = buildInvolvementClause(records);
    if (involvementClause) {
      sentences.push(
        `During their cadet tenure, their recorded participation included ${involvementClause}.`
      );
    }

    // Verified leadership positions
    if (records.allLeadershipTitles.length > 0) {
      sentences.push(
        `Their recorded platoon leadership appointments include ${formatNaturalList(records.allLeadershipTitles)}.`
      );
    }

    // Verified achievements / awards
    if (records.validAchievements.length > 0) {
      sentences.push(
        `Their verified achievements and awards include ${formatNaturalList(records.validAchievements)}.`
      );
    }

    // Current designation, organization / educational institution, and city
    const serviceSentence = buildCurrentServiceSentence(
      currentProfession,
      currentOrganization,
      currentCity
    );
    if (serviceSentence) {
      sentences.push(serviceSentence);
    }

    return sentences.join(" ");
  }

  // ---------------------------------------------------------------------------
  // 3. ACTIVE CADET BIOGRAPHY
  // ---------------------------------------------------------------------------
  const sentences: string[] = [];

  const groupPhrase = formatAcademicGroupPhrase(department);
  const sessionPhrase = session ? ` (Session ${session})` : "";
  const enlistedPhrase = joiningYear ? `, enlisted in ${joiningYear}` : "";

  const hasDetailedRecords =
    records.hasAnyInvolvement ||
    records.validAchievements.length > 0 ||
    records.allLeadershipTitles.length > 0 ||
    hasCurrentService;

  if (!hasDetailedRecords) {
    // Concise factual biography when only basic information exists
    let basicSentence = `${fullName} is a currently enrolled BNCC cadet`;
    if (groupPhrase) {
      basicSentence += ` ${groupPhrase}`;
    }
    basicSentence += `${sessionPhrase}${enlistedPhrase}`;
    basicSentence += `, and is currently associated with the Uttara Government College BNCC Platoon`;
    if (rank) {
      basicSentence += ` holding the designation of ${rank}`;
    }
    basicSentence += ".";
    return basicSentence;
  }

  // Sentence 1: Enrollment, Academic Group, Session, Enlisted Year
  let firstSentence = `${fullName} is a currently enrolled BNCC cadet`;
  if (groupPhrase) {
    firstSentence += ` ${groupPhrase}`;
  }
  firstSentence += `${sessionPhrase}${enlistedPhrase}.`;
  sentences.push(firstSentence);

  // Sentence 2: Verified Camps, Training, Drills/Parades, Events, Sports, Cultural, and Platoon Activities
  const involvementClause = buildInvolvementClause(records);
  if (involvementClause) {
    sentences.push(`Their recorded BNCC involvement includes ${involvementClause}.`);
  }

  // Sentence 3: Verified Leadership & Achievements
  if (records.allLeadershipTitles.length > 0) {
    sentences.push(
      `Their recorded leadership responsibilities include ${formatNaturalList(records.allLeadershipTitles)}.`
    );
  }

  if (records.validAchievements.length > 0) {
    sentences.push(
      `Their verified achievements and awards include ${formatNaturalList(records.validAchievements)}.`
    );
  }

  // Sentence 4: Platoon association & current rank/designation
  const designationParts: string[] = [];
  if (rank) {
    designationParts.push(rank);
  }
  records.activeLeadershipTitles.forEach((title) => {
    if (!designationParts.some((d) => d.toLowerCase() === title.toLowerCase())) {
      designationParts.push(title);
    }
  });

  if (designationParts.length > 0) {
    sentences.push(
      `They are currently associated with the Uttara Government College BNCC Platoon and hold the designation of ${formatNaturalList(designationParts)}.`
    );
  } else {
    sentences.push(
      `They are currently associated with the Uttara Government College BNCC Platoon.`
    );
  }

  // Optional Sentence 5: Current professional/educational designation if explicitly recorded on the profile
  const serviceSentence = buildCurrentServiceSentence(
    currentProfession,
    currentOrganization,
    currentCity,
    { omitPlainStudentWithoutOrgOrCity: true }
  );
  if (serviceSentence) {
    sentences.push(serviceSentence);
  }

  return sentences.join(" ");
}
