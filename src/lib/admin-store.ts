// ─── Admin Data Store ───────────────────────────────────────────────
// Supabase-backed CRUD for packs, bookings, invites and collaborators.
// All functions are async. When Supabase is not configured (no .env keys)
// or a request fails, the store falls back to localStorage so the site
// keeps working offline / in local dev.
//
// DB setup lives in supabase/schema.sql — run it once in the Supabase
// SQL Editor to create the collaborators table + attribution columns.

import { supabase } from "./supabase";
import { recordAdminAction } from "./admin-audit";

// ─── Types ──────────────────────────────────────────────────────────

export interface Pack {
  id: string;
  name: string;
  sub: string;
  price: string;
  currency: string;
  category?: string;
  features: string[];
  popular: boolean;
  active: boolean;
  numGuests?: number;
  isPrivate?: boolean;
  /** Display position on the website (lower = earlier); null = unordered */
  sortOrder?: number | null;
  /** Per-person price for bookings through a euro partner's link/invite (EUR). Null = public price. */
  partnerPriceEur?: number | null;
  /** Per-person price for bookings through a Moroccan (dirham) partner's link/invite (MAD). Null = public price. */
  partnerPriceMad?: number | null;
  createdAt: string;
}

export type BookingStatus = "pending" | "confirmed" | "checked-in" | "declined";
export type BookingSource = "manual" | "website" | "invite" | "referral";

/**
 * A booking is confirmed only when accepted and issued tickets ('confirmed' or 'checked-in').
 * Pending or declined/rejected bookings do NOT have confirmed tickets and do not count
 * towards revenue, sales, tickets sold, room counts or commissions (counted as 0).
 */
export function isConfirmedBooking(
  bookingOrStatus: Booking | BookingStatus | string | null | undefined,
): boolean {
  if (!bookingOrStatus) return false;
  const status = typeof bookingOrStatus === "object" ? bookingOrStatus.status : bookingOrStatus;
  return status === "confirmed" || status === "checked-in";
}


export type TransferType = "port" | "airport";
export type TransferOption = "one_way_arrival" | "one_way_departure" | "round_trip";

export const SHUTTLE_PRICES = {
  port: {
    one_way_arrival: 5,
    one_way_departure: 5,
    round_trip: 10,
  },
  airport_tangier: {
    one_way_arrival: 10,
    one_way_departure: 10,
    round_trip: 20,
  },
  airport_tetouan: {
    one_way_arrival: 15,
    one_way_departure: 15,
    round_trip: 30,
  },
} as const;

export function calculateTransferCost(
  type: TransferType | null | undefined,
  option: TransferOption | null | undefined,
  numGuests: number = 1,
  location?: string | null | undefined,
): number {
  if (!type || !option) return 0;
  const locLower = (location || "").toLowerCase();

  let roundTripPrice = 10;
  if (type === "airport") {
    if (locLower.includes("tetouan") || locLower.includes("tétouan") || locLower.includes("ttu")) {
      roundTripPrice = 30;
    } else {
      roundTripPrice = 20;
    }
  } else {
    // Port of Tangier
    roundTripPrice = 10;
  }

  const unitPrice = option === "round_trip" ? roundTripPrice : roundTripPrice / 2;
  return unitPrice * Math.max(1, numGuests);
}

export function formatTransferOptionLabel(
  option: TransferOption | null | undefined,
  lang: string = "en",
): string {
  if (!option) return "";
  if (option === "one_way_arrival") {
    return lang === "fr"
      ? "Aller simple (Arrivée)"
      : lang === "es"
        ? "Solo ida (Llegada)"
        : "One-Way (Arrival)";
  }
  if (option === "one_way_departure") {
    return lang === "fr"
      ? "Retour simple (Départ)"
      : lang === "es"
        ? "Solo vuelta (Salida)"
        : "One-Way (Return / Departure)";
  }
  return lang === "fr"
    ? "Aller-Retour"
    : lang === "es"
      ? "Ida y vuelta"
      : "Round Trip (Arrival & Return)";
}

export interface Booking {
  id: string;
  ticketCode: string;
  packId: string;
  packName: string;
  customerName: string;
  email: string;
  phone: string;
  country: string;
  numPeople: number;
  danceLevel: string;
  notes: string;
  /** ISO dates (YYYY-MM-DD) from the booking form; hotel planning */
  arrivalDate?: string | null;
  /** Arrival time (HH:MM) e.g. flight/ferry landing time */
  arrivalTime?: string | null;
  departureDate?: string | null;
  /** Departure time (HH:MM) e.g. flight/ferry departure time */
  departureTime?: string | null;
  /** Company / Organisation name (dance school, agency, etc.) */
  company?: string | null;
  /** Bracelet override — a single category or a JSON array with one
   *  category per guest (e.g. '["artist","hotel"]'); null = automatic */
  bracelet?: string | null;
  /** JSON array of booleans — has each guest received their bracelet? */
  braceletGiven?: string | null;
  /** Real hotel room number assigned at check-in (e.g. "214") */
  roomNumber?: string | null;
  /** Room type (e.g. "Vue sur mer", "Duplexe junior") */
  roomType?: string | null;
  /** JSON array of per-guest overrides [{firstName, lastName, email, phone, origin, notes}] */
  guestDetails?: string | null;
  /** Language the guest booked in ('en' | 'fr' | 'es') */
  lang?: string | null;
  /** Amount a Moroccan guest must pay in dirhams; null = computed from the pack price */
  amountDueMad?: number | null;
  /** Per-person price locked when the booking was made (pack price at that time).
   *  Null on legacy rows → falls back to the pack's current price. */
  unitPrice?: number | null;
  priceCurrency?: CommissionCurrency | null;
  status: BookingStatus;
  source?: BookingSource;
  collaboratorId?: string | null;
  inviteId?: string;
  inviteCode?: string;
  discountCode?: string | null;
  discountAmount?: number | null;
  discountCodeId?: string | null;
  /** Shuttle transfer option */
  needsTransfer?: boolean;
  /** Transfer location type: 'port' | 'airport' */
  transferType?: TransferType | null;
  /** Transfer option: 'one_way_arrival' | 'one_way_departure' | 'round_trip' */
  transferOption?: TransferOption | null;
  /** Transfer specific location name, e.g. 'Tanger Ville Port', 'Tangier Airport (TNG)' */
  transferLocation?: string | null;
  /** Departure Airport / Port of origin e.g. 'Paris Orly', 'Madrid' */
  departureAirport?: string | null;
  /** Flight or boat number / timing info if provided by client */
  transferDetails?: string | null;
  /** Total cost for the transfer in EUR */
  transferCost?: number | null;
  createdAt: string;
}

export type DiscountType = "fixed" | "percent";
export type DiscountApplyScope = "per_booking" | "per_person" | "fixed_price";

export interface DiscountCode {
  id: string;
  code: string;
  discountAmount: number;
  discountType: DiscountType;
  /** Apply scope: per booking (total), per person (€ off each guest), or fixed price override */
  applyScope?: DiscountApplyScope;
  /** Custom override price when applyScope === 'fixed_price' */
  overridePrice?: number | null;
  /** Specific pack IDs this discount applies to; null or empty array = all packs */
  applicablePackIds?: string[] | null;
  /** Maximum number of guests in a booking that receive the per-person discount (null/0 = all guests) */
  maxGuestsDiscounted?: number | null;
  /** Optional custom collaborator commission (e.g., €10) when used on referral links */
  commissionOverride?: number | null;

  commissionType?: CommissionType;
  maxUses?: number | null;
  usedCount: number;
  active: boolean;
  notes?: string;
  createdAt: string;
}

export interface Invite {
  id: string;
  code: string;
  packId: string;
  packName: string;
  used: boolean;
  redeemedBy?: string;
  redeemedAt?: string;
  bookingId?: string;
  assignee?: string;
  collaboratorId?: string | null;
  createdAt: string;
}

export type CommissionType = "percent" | "per_person" | "fixed";
export type CommissionCurrency = "EUR" | "MAD";
export type PartnerLanguage = "en" | "fr" | "es";

export interface Collaborator {
  id: string;
  name: string;
  code: string;
  email?: string;
  phone?: string;
  /** % of sales (percent) or fixed amount per person (per_person) */
  commission?: number;
  commissionType?: CommissionType;
  /** Currency of per-person amounts; % commissions are always in € (sales are in €) */
  commissionCurrency?: CommissionCurrency;
  /** Per-person rates split by what was sold (per_person deals only);
   *  null falls back to `commission` */
  commissionDouble?: number | null;
  commissionSingle?: number | null;
  commissionFullpass?: number | null;
  /** Portal UI language; the partner's guest links open the site in it too */
  language?: PartnerLanguage;
  /** Bonus mission: bring missionGoal people → win missionReward (null/0 goal = none) */
  missionGoal?: number | null;
  missionReward?: number;
  missionCurrency?: CommissionCurrency;
  active: boolean;
  notes?: string;
  /** Partner Portal login */
  username?: string;
  accessCode?: string;
  passwordHash?: string;
  resetToken?: string;
  resetTokenExpires?: string;
  /** Max invites they may generate in the portal; null/undefined = unlimited */
  inviteQuota?: number | null;
  lastSeenAt?: string | null;
  createdAt: string;
}

export async function hashPassword(password: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(password.trim());
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── Partner account creation ──────────────────────────────────────────────
/** Create a new partner (collaborator) with email, name (full brand name) and password.
 *  The account is created with `active: false` and must be activated by an admin.
 */
export async function createPartnerAccount({
  email,
  name,
  password,
}: {
  email: string;
  name: string;
  password: string;
}): Promise<{ success: boolean; collaborator?: Collaborator; error?: string }> {
  try {
    // Hash password
    const passwordHash = await hashPassword(password);
    // Generate a unique partner code
    const code = `P${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    const newCollab: Omit<Collaborator, "createdAt"> = {
      id: generateId(),
      name,
      code,
      email: email.trim().toLowerCase(),
      active: false,
      passwordHash,
      // optional fields left undefined
    } as any;
    // Insert into Supabase
    if (useDb() && supabase) {
      const { data, error } = await supabase.from("collaborators").insert(newCollab).single();
      if (!error && data) {
        return { success: true, collaborator: data as Collaborator };
      }
    }
    // fallback to localStorage
    const collabs = JSON.parse(localStorage.getItem(COLLABS_KEY) ?? "[]");
    const fallbackCollab = { ...newCollab, createdAt: new Date().toISOString() } as Collaborator;
    collabs.push(fallbackCollab);
    localStorage.setItem(COLLABS_KEY, JSON.stringify(collabs));
    return { success: true, collaborator: fallbackCollab };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ─── Keys (localStorage fallback) ───────────────────────────────────

const PACKS_KEY = "tlf_admin_packs";
const BOOKINGS_KEY = "tlf_admin_bookings";
const INVITES_KEY = "tlf_admin_invites";
const COLLABS_KEY = "tlf_admin_collaborators";
const DISCOUNTS_KEY = "tlf_admin_discounts";
const SEEDED_KEY = "tlf_admin_seeded_v4";

// ─── Helpers ────────────────────────────────────────────────────────

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Full display label for a pack — name + distinguishing details
 *  (e.g. "Chambre double (SOLAZUR HOTEL TANGIER (3 NIGHTS))"), so
 *  bookings/invites always say exactly which pack was chosen. */
export function packLabel(
  pack: { name: string; sub?: string } | null | undefined,
  fallback = "Unknown",
): string {
  if (!pack) return fallback;
  return pack.sub ? `${pack.name} — ${pack.sub}` : pack.name;
}

/** Number of hotel nights included in a pack, derived from its title,
 * subtitle, category, or features. Non-hotel passes return null. */
export function packNightCount(
  pack: { name?: string; sub?: string; category?: string; features?: string[] } | null | undefined,
): number | null {
  if (!pack) return null;
  const text = [pack.name, pack.sub, pack.category, ...(pack.features ?? [])]
    .filter(Boolean)
    .join(" ");
  // Accept the historical "NUIGHT" spelling used by some saved packs too.
  const match = text.match(/(\d+)\s*(?:n(?:u?ight)|nuit|noche)s?/i);
  if (!match) return null;
  const nights = Number(match[1]);
  return Number.isInteger(nights) && nights > 0 ? nights : null;
}

function dateAfterDays(dateValue: string, days: number): string | null {
  const parts = dateValue.split("-").map(Number);
  if (!days || parts.length !== 3 || parts.some((part) => !Number.isInteger(part))) return null;
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Latest checkout date allowed by a hotel pack. */
export function packDepartureDate(
  arrivalDate: string,
  pack: { name?: string; sub?: string; category?: string; features?: string[] } | null | undefined,
): string | null {
  const nights = packNightCount(pack);
  return nights ? dateAfterDays(arrivalDate, nights) : null;
}

/** The checkout date required by a hotel pack. A two-night or three-night
 * pack must use its full included stay on every booking form. */
export function packDepartureDateLimits(
  arrivalDate: string,
  pack: { name?: string; sub?: string; category?: string; features?: string[] } | null | undefined,
): { min: string; max: string } | null {
  if (!arrivalDate || !arrivalDate.trim()) return null;
  const departure = packDepartureDate(arrivalDate, pack);
  return departure ? { min: departure, max: departure } : null;
}

/** Keep a submitted checkout inside the hotel pack's selectable range. */
export function constrainPackDepartureDate(
  arrivalDate: string,
  departureDate: string,
  pack: { name?: string; sub?: string; category?: string; features?: string[] } | null | undefined,
): string {
  if (!arrivalDate || !arrivalDate.trim() || !departureDate || !departureDate.trim()) {
    return departureDate;
  }
  const limits = packDepartureDateLimits(arrivalDate, pack);
  if (!limits) return departureDate;
  if (!departureDate) return limits.max;
  if (departureDate < limits.min) return limits.min;
  if (departureDate > limits.max) return limits.max;
  return departureDate;
}

/** Public verification page for a ticket — this is what ticket QRs encode,
 *  so any phone camera opens it and shows valid / pending / already used. */
export function ticketUrl(code: string): string {
  const base = typeof window !== "undefined" ? window.location.origin : "";
  return `${base}/ticket?code=${code}`;
}

/** The partner's shareable booking link. On the live site it's the short
 *  subdomain form (tickets.tangierlatinfestival.com/CODE → /book?ref=CODE
 *  via a host redirect); locally it falls back to the direct path. The
 *  /book page applies the partner's language automatically. */
export function partnerShareLink(code: string, lang?: string): string {
  const host = typeof window !== "undefined" ? window.location.host : "";
  if (host.endsWith("tangierlatinfestival.com")) {
    return `https://tickets.tangierlatinfestival.com/${code}`;
  }
  const base = typeof window !== "undefined" ? window.location.origin : "";
  return `${base}/book?ref=${code}${lang ? `&lang=${lang}` : ""}`;
}

/** The partner's shareable Tourism booking link (/book-tourism?ref=CODE). */
export function partnerTourismShareLink(code: string, lang?: string): string {
  const host = typeof window !== "undefined" ? window.location.host : "";
  if (host.endsWith("tangierlatinfestival.com")) {
    return `https://www.tangierlatinfestival.com/book-tourism?ref=${code}${lang ? `&lang=${lang}` : ""}`;
  }
  const base = typeof window !== "undefined" ? window.location.origin : "";
  return `${base}/book-tourism?ref=${code}${lang ? `&lang=${lang}` : ""}`;
}

/** A partner-attributed standalone transfer form. Transfer reservations remain
 * excluded from partner sales and commissions; the referral is for admin
 * filtering and partner-specific manifests only. */
export function partnerTransferShareLink(code: string, lang?: string): string {
  const query = `ref=${encodeURIComponent(code)}${lang ? `&lang=${encodeURIComponent(lang)}` : ""}`;
  const host = typeof window !== "undefined" ? window.location.host : "";
  if (host.endsWith("tangierlatinfestival.com")) {
    return `https://www.tangierlatinfestival.com/book-transfer?${query}`;
  }
  const base = typeof window !== "undefined" ? window.location.origin : "";
  return `${base}/book-transfer?${query}`;
}

export function generateTicketCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "TLF-";
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function readStore<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeStore<T>(key: string, data: T[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(key, JSON.stringify(data));
}

// When the database rejects writes (RLS policies not set up yet — see
// supabase/schema.sql), flip to localStorage for the whole browser session
// so reads and writes stay consistent instead of writing locally while
// listing from an empty database. Kept in sessionStorage so it survives
// page reloads but re-checks on the next visit (e.g. after fixing RLS).
const DB_BLOCKED_KEY = "tlf_db_write_blocked";

function isDbBlocked(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(DB_BLOCKED_KEY) === "true";
  } catch {
    return false;
  }
}

function setDbBlocked(): void {
  try {
    sessionStorage.setItem(DB_BLOCKED_KEY, "true");
  } catch {
    /* ignore */
  }
}

const hasConfiguredDb = () => supabase !== null && typeof window !== "undefined";
const useDb = () => hasConfiguredDb() && !isDbBlocked();

/* eslint-disable @typescript-eslint/no-explicit-any */
function warn(op: string, error: unknown) {
  const msg = String((error as any)?.message ?? error ?? "");
  const code = String((error as any)?.code ?? "");
  if (code === "42501" || /row-level security|permission denied/i.test(msg)) {
    setDbBlocked();
    console.warn(
      `[admin-store] Database writes are blocked by row-level security — ` +
      `run supabase/schema.sql in the Supabase SQL Editor to fix. ` +
      `Falling back to localStorage for this session.`,
    );
  }
  console.warn(`[admin-store] ${op} failed, using local fallback:`, error);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** True when database writes were rejected this session (RLS not set up). */
export function isDbWriteBlocked(): boolean {
  return isDbBlocked();
}

// ─── Row mappers (DB uses snake_case) ───────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any */
const packFromRow = (r: any): Pack => ({
  id: r.id,
  name: r.name,
  sub: r.sub ?? "",
  price: String(r.price ?? ""),
  currency: r.currency ?? "€",
  category: r.category ?? undefined,
  features: Array.isArray(r.features) ? r.features : [],
  popular: !!r.popular,
  active: !!r.active,
  numGuests:
    typeof r.num_guests === "number" && r.num_guests > 1
      ? r.num_guests
      : /double|doble|couple/i.test(`${r.name} ${r.sub} ${r.category}`)
        ? 2
        : (r.num_guests ?? 1),
  isPrivate: !!r.is_private,
  sortOrder: r.sort_order ?? null,
  partnerPriceEur: r.partner_price_eur != null ? Number(r.partner_price_eur) : null,
  partnerPriceMad: r.partner_price_mad != null ? Number(r.partner_price_mad) : null,
  createdAt: r.created_at,
});

// Sort by explicit admin order first, then by creation date.
const sortPacks = (packs: Pack[]): Pack[] =>
  [...packs].sort((a, b) => {
    const ao = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
    const bo = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });

const packToRow = (p: Partial<Omit<Pack, "id" | "createdAt">>) => {
  const row: Record<string, unknown> = {};
  if (p.name !== undefined) row.name = p.name;
  if (p.sub !== undefined) row.sub = p.sub;
  if (p.price !== undefined) row.price = p.price;
  if (p.currency !== undefined) row.currency = p.currency;
  if (p.category !== undefined) row.category = p.category;
  if (p.features !== undefined) row.features = p.features;
  if (p.popular !== undefined) row.popular = p.popular;
  if (p.active !== undefined) row.active = p.active;
  if (p.numGuests !== undefined) row.num_guests = p.numGuests;
  if (p.isPrivate !== undefined) row.is_private = p.isPrivate;
  if (p.sortOrder !== undefined) row.sort_order = p.sortOrder;
  if (p.partnerPriceEur !== undefined) row.partner_price_eur = p.partnerPriceEur;
  if (p.partnerPriceMad !== undefined) row.partner_price_mad = p.partnerPriceMad;
  return row;
};

/** Columns added by supabase/pack-partner-prices.sql; tolerated when missing. */
const PACK_OPTIONAL_COLS = ["partner_price_eur", "partner_price_mad"];

export function getTourIdFromName(packName?: string | null): string | null {
  if (!packName) return null;
  const s = packName.toLowerCase();
  if (s.includes("chefchaouen") || s.includes("chawan") || s.includes("chaouen"))
    return "tour-chefchaouen";
  if (s.includes("asilah") || s.includes("asella")) return "tour-asilah";
  if (
    s.includes("tangier") &&
    !s.includes("solazur") &&
    !s.includes("hotel") &&
    !s.includes("room")
  )
    return "tour-tangier";
  if (s.includes("tourism") || s.includes("excursion")) return "tour-tangier";
  return null;
}

export const isValidUuid = (val: unknown): boolean =>
  typeof val === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

const bookingFromRow = (r: any): Booking => ({
  id: r.id,
  ticketCode: r.ticket_code,
  packId: r.pack_id ?? getTourIdFromName(r.pack_name) ?? "",
  packName: r.pack_name ?? "",
  customerName: r.customer_name ?? "",
  email: r.email ?? "",
  phone: r.phone ?? "",
  country: r.country ?? "",
  numPeople: r.num_people ?? 1,
  danceLevel: r.dance_level ?? "",
  notes: r.notes ?? "",
  arrivalDate: r.arrival_date ?? null,
  departureDate: r.departure_date ?? null,
  bracelet: r.bracelet ?? null,
  braceletGiven: r.bracelet_given ?? null,
  roomNumber: r.room_number ?? null,
  roomType: r.room_type ?? null,
  amountDueMad: r.amount_due_mad != null ? Number(r.amount_due_mad) : null,
  unitPrice: r.unit_price != null ? Number(r.unit_price) : null,
  priceCurrency: r.price_currency === "MAD" ? "MAD" : r.price_currency === "EUR" ? "EUR" : null,
  guestDetails:
    typeof r.guest_details === "string"
      ? r.guest_details
      : r.guest_details
        ? JSON.stringify(r.guest_details)
        : null,
  lang: r.lang ?? null,
  status: (r.status as BookingStatus) ?? "pending",
  source: (r.source as BookingSource) ?? undefined,
  collaboratorId: r.collaborator_id ?? null,
  inviteId: r.invite_id ?? undefined,
  inviteCode: r.invite_code ?? undefined,
  discountCode: r.discount_code ?? null,
  discountAmount: r.discount_amount != null ? Number(r.discount_amount) : 0,
  discountCodeId: r.discount_code_id ?? null,
  needsTransfer: !!r.needs_transfer,
  transferType: (r.transfer_type as TransferType) ?? null,
  transferOption: (r.transfer_option as TransferOption) ?? null,
  transferLocation: r.transfer_location ?? null,
  transferDetails: r.transfer_details ?? null,
  transferCost: r.transfer_cost != null ? Number(r.transfer_cost) : 0,
  createdAt: r.created_at,
});

const discountFromRow = (r: any): DiscountCode => ({
  id: r.id,
  code: r.code,
  discountAmount: Number(r.discount_amount) || 0,
  discountType: (r.discount_type as DiscountType) || "fixed",
  applyScope: (r.apply_scope as DiscountApplyScope) || "per_booking",
  overridePrice: r.override_price != null ? Number(r.override_price) : null,
  applicablePackIds: Array.isArray(r.applicable_pack_ids)
    ? r.applicable_pack_ids
    : r.applicable_pack_ids
      ? JSON.parse(r.applicable_pack_ids)
      : null,
  maxGuestsDiscounted: r.max_guests_discounted != null ? Number(r.max_guests_discounted) : null,
  commissionOverride: r.commission_override != null ? Number(r.commission_override) : null,
  commissionType: (r.commission_type as CommissionType) || "fixed",
  maxUses: r.max_uses != null ? Number(r.max_uses) : null,
  usedCount: Number(r.used_count) || 0,
  active: !!r.active,
  notes: r.notes ?? "",
  createdAt: r.created_at || new Date().toISOString(),
});

const discountToRow = (d: Partial<DiscountCode>): Record<string, any> => {
  const row: Record<string, any> = {};
  if (d.code !== undefined) row.code = d.code.trim().toUpperCase();
  if (d.discountAmount !== undefined) row.discount_amount = d.discountAmount;
  if (d.discountType !== undefined) row.discount_type = d.discountType;
  if (d.applyScope !== undefined) row.apply_scope = d.applyScope;
  if (d.overridePrice !== undefined) row.override_price = d.overridePrice;
  if (d.applicablePackIds !== undefined) row.applicable_pack_ids = d.applicablePackIds;
  if (d.maxGuestsDiscounted !== undefined) row.max_guests_discounted = d.maxGuestsDiscounted;
  if (d.commissionOverride !== undefined) row.commission_override = d.commissionOverride;
  if (d.commissionType !== undefined) row.commission_type = d.commissionType;
  if (d.maxUses !== undefined) row.max_uses = d.maxUses;
  if (d.usedCount !== undefined) row.used_count = d.usedCount;
  if (d.active !== undefined) row.active = d.active;
  if (d.notes !== undefined) row.notes = d.notes;
  return row;
};

const inviteFromRow = (r: any): Invite => ({
  id: r.id,
  code: r.code,
  packId: r.pack_id ?? "",
  packName: r.pack_name ?? "",
  used: !!r.used,
  redeemedBy: r.redeemed_by ?? undefined,
  redeemedAt: r.redeemed_at ?? undefined,
  bookingId: r.booking_id ?? undefined,
  assignee: r.assignee ?? undefined,
  collaboratorId: r.collaborator_id ?? null,
  createdAt: r.created_at,
});

const collabFromRow = (r: any): Collaborator => ({
  id: r.id,
  name: r.name,
  code: r.code,
  email: r.email ?? undefined,
  phone: r.phone ?? undefined,
  commission: r.commission != null ? Number(r.commission) : 0,
  commissionType: (r.commission_type as CommissionType) ?? "percent",
  commissionCurrency: (r.commission_currency as CommissionCurrency) ?? "EUR",
  commissionDouble: r.commission_double != null ? Number(r.commission_double) : null,
  commissionSingle: r.commission_single != null ? Number(r.commission_single) : null,
  commissionFullpass: r.commission_fullpass != null ? Number(r.commission_fullpass) : null,
  language: (r.language as PartnerLanguage) ?? "en",
  missionGoal: r.mission_goal ?? null,
  missionReward: r.mission_reward != null ? Number(r.mission_reward) : 0,
  missionCurrency: (r.mission_currency as CommissionCurrency) ?? "EUR",
  active: !!r.active,
  notes: r.notes ?? undefined,
  username: r.username ?? undefined,
  accessCode: r.access_code ?? undefined,
  passwordHash: r.password_hash ?? undefined,
  resetToken: r.reset_token ?? undefined,
  resetTokenExpires: r.reset_token_expires ?? undefined,
  inviteQuota: r.invite_quota ?? null,
  lastSeenAt: r.last_seen_at ?? null,
  createdAt: r.created_at,
});
/* eslint-enable @typescript-eslint/no-explicit-any */

const STORE_CACHE_TTL_MS = 25_000;
const SCHEMA_CACHE_TTL_MS = 300_000;
const ADMIN_REFRESH_EVENT = "tlf-admin-refresh";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const readCache = new Map<string, CacheEntry<unknown>>();
const inFlightReads = new Map<string, Promise<unknown>>();
const cacheGen = new Map<string, number>();

/** Clear in-memory table/schema caches so subsequent reads fetch fresh DB state. */
export function invalidateAdminCache(keys?: string[]): void {
  if (!keys || keys.length === 0) {
    for (const k of readCache.keys()) cacheGen.set(k, (cacheGen.get(k) ?? 0) + 1);
    for (const k of inFlightReads.keys()) cacheGen.set(k, (cacheGen.get(k) ?? 0) + 1);
    readCache.clear();
    inFlightReads.clear();
    return;
  }
  for (const key of keys) {
    cacheGen.set(key, (cacheGen.get(key) ?? 0) + 1);
    readCache.delete(key);
    inFlightReads.delete(key);
  }
}

export function triggerAdminRefresh(): void {
  invalidateAdminCache();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ADMIN_REFRESH_EVENT));
  }
}

export function onAdminRefresh(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(ADMIN_REFRESH_EVENT, handler);
  return () => window.removeEventListener(ADMIN_REFRESH_EVENT, handler);
}

async function cachedDbRead<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  fallback: T,
): Promise<T> {
  const now = Date.now();
  const cached = readCache.get(key);
  if (cached && now < cached.expiresAt) {
    return cached.value as T;
  }
  const existingFlight = inFlightReads.get(key) as Promise<T> | undefined;
  if (existingFlight) return existingFlight;

  const startGen = cacheGen.get(key) ?? 0;
  const flight = loader()
    .then((result) => {
      if ((cacheGen.get(key) ?? 0) === startGen) {
        readCache.set(key, { value: result, expiresAt: Date.now() + ttlMs });
      }
      return result;
    })
    .catch((e) => {
      warn(key, e);
      return fallback;
    })
    .finally(() => {
      inFlightReads.delete(key);
    });

  inFlightReads.set(key, flight);
  return flight;
}

async function cachedSchemaProbe(key: string, loader: () => Promise<boolean>): Promise<boolean> {
  if (!useDb()) return true;
  const cacheKey = `schema:${key}`;
  const now = Date.now();
  const cached = readCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.value as boolean;
  }
  const existingFlight = inFlightReads.get(cacheKey) as Promise<boolean> | undefined;
  if (existingFlight) return existingFlight;

  const flight = loader()
    .then((ready) => {
      readCache.set(cacheKey, { value: ready, expiresAt: Date.now() + SCHEMA_CACHE_TTL_MS });
      return ready;
    })
    .finally(() => {
      inFlightReads.delete(cacheKey);
    });

  inFlightReads.set(cacheKey, flight);
  return flight;
}

// Insert that tolerates a DB that hasn't run the latest supabase/*.sql:
// when the error complains about an unknown column, retry without the
// column(s) it actually names — never strip the others, they may be fine.
async function insertRow(
  table: string,
  row: Record<string, unknown>,
  optionalCols: string[] = [],
): Promise<Record<string, unknown>> {
  const attempt = { ...row };
  let { data, error } = await supabase!.from(table).insert(attempt).select().single();
  while (
    error &&
    optionalCols.some((c) => attempt[c] !== undefined && error!.message?.includes(c))
  ) {
    for (const c of optionalCols) {
      if (error.message?.includes(c)) delete attempt[c];
    }
    ({ data, error } = await supabase!.from(table).insert(attempt).select().single());
  }
  if (error) throw error;
  invalidateAdminCache([table]);
  return data as Record<string, unknown>;
}

// ─── Default Seed Data ──────────────────────────────────────────────

const DEFAULT_PACKS: Omit<Pack, "id" | "createdAt">[] = [
  {
    name: "Double Room",
    sub: "SOLAZUR TANGIER (2 NIGHTS)",
    price: "335",
    currency: "€",
    features: ["2 NIGHTS", "BREAKFAST", "DINNER", "FULL PASS"],
    popular: false,
    active: true,
    category: "Double Room",
  },
  {
    name: "Double Room",
    sub: "SOLAZUR TANGIER (3 NIGHTS)",
    price: "385",
    currency: "€",
    features: ["3 NIGHTS", "BREAKFAST", "DINNER", "FULL PASS"],
    popular: true,
    active: true,
    category: "Double Room",
  },
  {
    name: "Double Room",
    sub: "SOLAZUR TANGIER (4 NIGHTS)",
    price: "435",
    currency: "€",
    features: ["4 NIGHTS", "BREAKFAST", "DINNER", "FULL PASS"],
    popular: false,
    active: true,
    category: "Double Room",
  },
  {
    name: "Single Room",
    sub: "SOLAZUR TANGIER (2 NIGHTS)",
    price: "435",
    currency: "€",
    features: ["2 NIGHTS", "BREAKFAST", "DINNER", "FULL PASS"],
    popular: false,
    active: true,
    category: "Single Room",
  },
  {
    name: "Single Room",
    sub: "SOLAZUR TANGIER (3 NIGHTS)",
    price: "535",
    currency: "€",
    features: ["3 NIGHTS", "BREAKFAST", "DINNER", "FULL PASS"],
    popular: false,
    active: true,
    category: "Single Room",
  },
  {
    name: "Single Room",
    sub: "SOLAZUR TANGIER (4 NIGHTS)",
    price: "635",
    currency: "€",
    features: ["4 NIGHTS", "BREAKFAST", "DINNER", "FULL PASS"],
    popular: false,
    active: true,
    category: "Single Room",
  },
  {
    name: "Full Pass",
    sub: "WITHOUT ACCOMMODATION",
    price: "130",
    currency: "€",
    features: ["ALL WORKSHOPS", "SHOWS", "SOCIAL PARTIES", "POOL PARTIES"],
    popular: false,
    active: true,
    category: "Full Pass",
  },
  {
    name: "Couple Pass",
    sub: "WITHOUT ACCOMMODATION",
    price: "200",
    currency: "€",
    features: ["1 LEADER + 1 FOLLOWER", "ALL WORKSHOPS", "SHOWS & PARTIES", "POOL PARTIES"],
    popular: false,
    active: true,
    category: "Full Pass",
  },
  {
    name: "Party Pass",
    sub: "WITHOUT ACCOMMODATION",
    price: "90",
    currency: "€",
    features: ["SHOWS", "SOCIAL PARTIES", "POOL PARTIES", "(NO WORKSHOPS)"],
    popular: false,
    active: true,
    category: "Full Pass",
  },
  {
    name: "Day Pass",
    sub: "WITHOUT ACCOMMODATION",
    price: "50",
    currency: "€",
    features: ["ALL WORKSHOPS", "SHOWS", "SOCIAL PARTIES", "POOL PARTIES (1 DAY ONLY)"],
    popular: false,
    active: true,
    category: "Full Pass",
  },
];

export function seedIfNeeded(): void {
  if (typeof window === "undefined") return;
  if (localStorage.getItem(SEEDED_KEY)) return;

  const packs: Pack[] = DEFAULT_PACKS.map((p) => ({
    ...p,
    id: generateId(),
    createdAt: new Date().toISOString(),
  }));

  writeStore(PACKS_KEY, packs);
  localStorage.setItem(SEEDED_KEY, "true");
}

// ─── Packs CRUD ─────────────────────────────────────────────────────

function getLocalPacks(): Pack[] {
  seedIfNeeded();
  return readStore<Pack>(PACKS_KEY);
}

export async function getPacks(): Promise<Pack[]> {
  if (hasConfiguredDb()) {
    if (!useDb()) return [];
    return cachedDbRead(
      "packs",
      STORE_CACHE_TTL_MS,
      async () => {
        const { data, error } = await supabase!
          .from("packs")
          .select("*")
          .order("created_at", { ascending: true });
        if (error) throw error;
        return sortPacks((data ?? []).map(packFromRow));
      },
      [],
    );
  }
  return sortPacks(getLocalPacks());
}

/** True when the packs table has the sort_order column
 *  (created by supabase/pack-order.sql). */
export async function hasPackOrderColumn(): Promise<boolean> {
  return cachedSchemaProbe("packs:sort_order", async () => {
    const { error } = await supabase!.from("packs").select("sort_order").limit(1);
    return !error;
  });
}

/** Persist a full display order following the given id list.
 *
 *  Preferred key is the sort_order column (supabase/pack-order.sql).
 *  When that column doesn't exist, the order is stored by rewriting
 *  created_at timestamps instead — getPacks() sorts by sort_order and
 *  falls back to created_at, so both paths give the same result and
 *  no database migration is required. */
export async function reorderPacks(orderedIds: string[]): Promise<boolean> {
  if (!useDb()) {
    for (let i = 0; i < orderedIds.length; i++) {
      await updatePack(orderedIds[i], { sortOrder: i + 1 });
    }
    await recordAdminAction({
      action: "reorder",
      section: "Packs",
      summary: `Reordered ${orderedIds.length} packs`,
      changes: { orderedIds },
    });
    return true;
  }

  const packs = await getPacks();
  const useColumn = await hasPackOrderColumn();

  if (useColumn) {
    for (let i = 0; i < orderedIds.length; i++) {
      const pack = packs.find((p) => p.id === orderedIds[i]);
      if (!pack || pack.sortOrder === i + 1) continue;
      const { error } = await supabase!
        .from("packs")
        .update({ sort_order: i + 1 })
        .eq("id", orderedIds[i]);
      if (error) {
        warn("reorderPacks", error);
        return false;
      }
    }
    invalidateAdminCache(["packs"]);
    await recordAdminAction({
      action: "reorder",
      section: "Packs",
      summary: `Reordered ${orderedIds.length} packs`,
      changes: { orderedIds },
    });
    return true;
  }

  // Fallback: encode the order in created_at (spaced 1 hour apart from a
  // fixed base so the sequence is stable and unambiguous).
  const base = Date.UTC(2024, 0, 1);
  for (let i = 0; i < orderedIds.length; i++) {
    const wanted = new Date(base + i * 3600_000).toISOString();
    const pack = packs.find((p) => p.id === orderedIds[i]);
    if (!pack || pack.createdAt === wanted) continue;
    const { error } = await supabase!
      .from("packs")
      .update({ created_at: wanted })
      .eq("id", orderedIds[i]);
    if (error) {
      warn("reorderPacks(created_at)", error);
      return false;
    }
  }
  invalidateAdminCache(["packs"]);
  await recordAdminAction({
    action: "reorder",
    section: "Packs",
    summary: `Reordered ${orderedIds.length} packs`,
    changes: { orderedIds },
  });
  return true;
}

export async function getActivePacks(): Promise<Pack[]> {
  return (await getPacks()).filter((p) => p.active && !p.isPrivate && !isModifierPack(p));
}

export async function getPackById(id: string): Promise<Pack | undefined> {
  return (await getPacks()).find((p) => p.id === id);
}

export async function addPack(pack: Omit<Pack, "id" | "createdAt">): Promise<Pack> {
  if (useDb()) {
    try {
      const data = await insertRow("packs", packToRow(pack), PACK_OPTIONAL_COLS);
      const created = packFromRow(data);
      await recordAdminAction({
        action: "create",
        section: "Packs",
        entityId: created.id,
        entityLabel: packLabel(created),
        summary: `Created pack ${packLabel(created)}`,
        after: created,
      });
      return created;
    } catch (e) {
      warn("addPack", e);
    }
  }
  const packs = getLocalPacks();
  const newPack: Pack = { ...pack, id: generateId(), createdAt: new Date().toISOString() };
  packs.push(newPack);
  writeStore(PACKS_KEY, packs);
  await recordAdminAction({
    action: "create",
    section: "Packs",
    entityId: newPack.id,
    entityLabel: packLabel(newPack),
    summary: `Created pack ${packLabel(newPack)}`,
    after: newPack,
  });
  return newPack;
}

export async function updatePack(
  id: string,
  updates: Partial<Omit<Pack, "id" | "createdAt">>,
): Promise<Pack | null> {
  const before = await getPackById(id);
  if (useDb()) {
    try {
      const row = packToRow(updates);
      let { data, error } = await supabase!
        .from("packs")
        .update(row)
        .eq("id", id)
        .select()
        .single();
      // Tolerate a database that has not run supabase/pack-partner-prices.sql yet.
      if (error && PACK_OPTIONAL_COLS.some((c) => error!.message?.includes(c))) {
        for (const c of PACK_OPTIONAL_COLS) delete row[c];
        ({ data, error } = await supabase!
          .from("packs")
          .update(row)
          .eq("id", id)
          .select()
          .single());
      }
      if (error) throw error;
      invalidateAdminCache(["packs"]);
      const updated = packFromRow(data);
      await recordAdminAction({
        action: "update",
        section: "Packs",
        entityId: id,
        entityLabel: packLabel(updated),
        summary: `Updated pack ${packLabel(updated)}`,
        before,
        after: updated,
        changes: updates,
      });
      return updated;
    } catch (e) {
      warn("updatePack", e);
    }
  }
  const packs = getLocalPacks();
  const idx = packs.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  packs[idx] = { ...packs[idx], ...updates };
  writeStore(PACKS_KEY, packs);
  await recordAdminAction({
    action: "update",
    section: "Packs",
    entityId: id,
    entityLabel: packLabel(packs[idx]),
    summary: `Updated pack ${packLabel(packs[idx])}`,
    before,
    after: packs[idx],
    changes: updates,
  });
  return packs[idx];
}

export async function deletePack(id: string): Promise<boolean> {
  const before = await getPackById(id);
  if (useDb()) {
    try {
      const { error } = await supabase!.from("packs").delete().eq("id", id);
      if (error) throw error;
      invalidateAdminCache(["packs"]);
      await recordAdminAction({
        action: "delete",
        section: "Packs",
        entityId: id,
        entityLabel: before ? packLabel(before) : id,
        summary: `Deleted pack ${before ? packLabel(before) : id}`,
        before,
      });
      return true;
    } catch (e) {
      warn("deletePack", e);
    }
  }
  const packs = getLocalPacks();
  const filtered = packs.filter((p) => p.id !== id);
  if (filtered.length === packs.length) return false;
  writeStore(PACKS_KEY, filtered);
  await recordAdminAction({
    action: "delete",
    section: "Packs",
    entityId: id,
    entityLabel: before ? packLabel(before) : id,
    summary: `Deleted pack ${before ? packLabel(before) : id}`,
    before,
  });
  return true;
}

/** Push the hardcoded default packs into the database (admin action).
 *  Throws when the database refuses the writes (e.g. RLS not set up). */
export async function seedPacksToDb(): Promise<number> {
  if (!useDb()) return 0;
  const { data } = await supabase!.from("packs").select("name, sub");
  const existing = new Set((data ?? []).map((r) => `${r.name}::${r.sub}`));
  let inserted = 0;
  let firstError: unknown = null;
  for (const p of DEFAULT_PACKS) {
    if (existing.has(`${p.name}::${p.sub}`)) continue;
    const { error } = await supabase!.from("packs").insert(packToRow(p));
    if (error) {
      firstError = firstError ?? error;
    } else {
      inserted++;
    }
  }
  if (inserted === 0 && firstError) {
    warn("seedPacksToDb", firstError);
    throw firstError;
  }
  if (inserted > 0) {
    invalidateAdminCache(["packs"]);
    await recordAdminAction({
      action: "create",
      section: "Packs",
      summary: `Restored ${inserted} default packs`,
      changes: { inserted },
    });
  }
  return inserted;
}

// ─── Bookings CRUD ──────────────────────────────────────────────────

function bookingAuditSection(
  booking: Pick<Booking, "packId" | "packName" | "needsTransfer" | "transferType">,
): string {
  if (typeof window !== "undefined") {
    if (window.location.pathname.startsWith("/admin/clients")) return "Clients";
    if (window.location.pathname.startsWith("/admin/hotel")) return "Hotel";
    if (window.location.pathname.startsWith("/admin/bracelets")) return "Bracelets";
  }
  if (isTransferBooking(booking)) return "Transfers";
  if (isTourismBooking(booking)) return "Tourism";
  return "Bookings";
}

function bookingAuditLabel(booking: Pick<Booking, "customerName" | "ticketCode">): string {
  return `${booking.customerName || "Unnamed client"}${booking.ticketCode ? ` (${booking.ticketCode})` : ""}`;
}

export async function getBookings(): Promise<Booking[]> {
  if (hasConfiguredDb()) {
    if (!useDb()) return [];
    return cachedDbRead(
      "bookings",
      STORE_CACHE_TTL_MS,
      async () => {
        const { data, error } = await supabase!
          .from("bookings")
          .select("*")
          .order("created_at", { ascending: false });
        if (error) throw error;
        return (data ?? []).map(bookingFromRow);
      },
      [],
    );
  }
  return readStore<Booking>(BOOKINGS_KEY);
}

export async function getBookingById(id: string): Promise<Booking | undefined> {
  return (await getBookings()).find((b) => b.id === id);
}

/** Look up a booking by its ticket code (used by the public /ticket page). */
export async function getBookingByTicketCode(code: string): Promise<Booking | undefined> {
  const wanted = code.trim().toUpperCase();
  if (hasConfiguredDb()) {
    if (!useDb()) return undefined;
    try {
      const { data, error } = await supabase!
        .from("bookings")
        .select("*")
        .eq("ticket_code", wanted)
        .maybeSingle();
      if (error) throw error;
      if (data) return bookingFromRow(data);
      return undefined;
    } catch (e) {
      warn("getBookingByTicketCode", e);
      return undefined;
    }
  }
  return readStore<Booking>(BOOKINGS_KEY).find((b) => b.ticketCode.toUpperCase() === wanted);
}

export const DUPLICATE_BOOKING_EMAIL_MESSAGE =
  "This email address is already used for another festival booking. Please use a different email address.";

export class DuplicateBookingEmailError extends Error {
  readonly code = "DUPLICATE_BOOKING_EMAIL";

  constructor() {
    super(DUPLICATE_BOOKING_EMAIL_MESSAGE);
    this.name = "DuplicateBookingEmailError";
  }
}

export function isDuplicateBookingEmailError(error: unknown): boolean {
  return (
    error instanceof DuplicateBookingEmailError ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "DUPLICATE_BOOKING_EMAIL")
  );
}

const normalizeBookingEmail = (email: string | null | undefined): string =>
  (email || "").trim().toLowerCase();

/** Festival pack tickets require one unique email per booking. Standalone
 * transfers and excursions deliberately remain excluded so an existing guest
 * can use the same email to link those services to their festival ticket. */
export async function assertFestivalBookingEmailAvailable(email: string): Promise<void> {
  const normalizedEmail = normalizeBookingEmail(email);
  if (!normalizedEmail) return;

  if (hasConfiguredDb()) {
    if (!useDb()) throw new Error("The booking database is temporarily unavailable.");
    const { data, error } = await supabase!
      .from("bookings")
      .select("id, pack_id, pack_name, needs_transfer, transfer_type")
      .ilike("email", normalizedEmail);
    if (error) throw new Error(`Could not verify the booking email: ${error.message}`);
    const duplicate = (data || []).some((row) => {
      const candidate = {
        packId: row.pack_id,
        packName: row.pack_name,
        needsTransfer: row.needs_transfer,
        transferType: row.transfer_type,
      } as Pick<Booking, "packId" | "packName" | "needsTransfer" | "transferType">;
      return !isTourismBooking(candidate) && !isTransferBooking(candidate);
    });
    if (duplicate) throw new DuplicateBookingEmailError();
    return;
  }

  const duplicate = readStore<Booking>(BOOKINGS_KEY).some(
    (existing) =>
      normalizeBookingEmail(existing.email) === normalizedEmail &&
      !isTourismBooking(existing) &&
      !isTransferBooking(existing),
  );
  if (duplicate) throw new DuplicateBookingEmailError();
}

export async function addBooking(
  booking: Omit<Booking, "id" | "ticketCode" | "createdAt"> & { ticketCode?: string },
  options: { allowLocalFallback?: boolean } = {},
): Promise<Booking> {
  const ticketCode = (booking.ticketCode?.trim() || generateTicketCode()).toUpperCase();
  const autoConfirmService = isTourismBooking(booking) || isTransferBooking(booking);
  const status: BookingStatus = autoConfirmService ? "confirmed" : booking.status;
  const email = normalizeBookingEmail(booking.email);
  if (!autoConfirmService) await assertFestivalBookingEmailAvailable(email);
  if (booking.discountCode) {
    incrementDiscountUsage(booking.discountCode).catch(() => { });
  }

  // Resolve collaboratorId to valid UUID if a partner code or ID was passed
  let resolvedCollabId = booking.collaboratorId;
  if (resolvedCollabId && !isValidUuid(resolvedCollabId)) {
    try {
      const allCollabs = await getCollaborators();
      const found = allCollabs.find(
        (c) =>
          c.id === resolvedCollabId ||
          c.code?.toUpperCase() === resolvedCollabId?.toUpperCase() ||
          c.name?.toUpperCase() === resolvedCollabId?.toUpperCase(),
      );
      if (found && isValidUuid(found.id)) {
        resolvedCollabId = found.id;
      } else {
        resolvedCollabId = null;
      }
    } catch {
      resolvedCollabId = null;
    }
  }

  // Lock the price the guest is buying at. Pack prices rise over time, and
  // earlier bookings must keep the price they were sold for.
  let unitPrice = booking.unitPrice ?? null;
  let priceCurrency: CommissionCurrency | null = booking.priceCurrency ?? null;
  if (unitPrice == null && !autoConfirmService) {
    try {
      const pack = (await getPacks()).find((p) => p.id === booking.packId);
      if (pack) {
        // Through a partner link/invite the partner's price tier applies
        const partner = resolvedCollabId
          ? ((await getCollaborators()).find((c) => c.id === resolvedCollabId) ?? null)
          : null;
        const pp = packPriceFor(pack, partner);
        unitPrice = pp.amount;
        priceCurrency = pp.currency;
      }
    } catch {
      /* no pack list available: the row falls back to the live price */
    }
  }

  if (useDb()) {
    try {
      const data = await insertRow(
        "bookings",
        {
          ticket_code: ticketCode,
          pack_id: isValidUuid(booking.packId) ? booking.packId : null,
          pack_name: booking.packName,
          customer_name: booking.customerName,
          email,
          phone: booking.phone,
          country: booking.country,
          num_people: booking.numPeople,
          dance_level: booking.danceLevel,
          notes: booking.notes,
          arrival_date: booking.arrivalDate || null,
          departure_date: booking.departureDate || null,
          lang: booking.lang || null,
          status,
          source: booking.source ?? "manual",
          collaborator_id: isValidUuid(resolvedCollabId) ? resolvedCollabId : null,
          room_number: booking.roomNumber ?? null,
          room_type: booking.roomType ?? null,
          guest_details: booking.guestDetails ?? null,
          invite_id: isValidUuid(booking.inviteId) ? booking.inviteId : null,
          invite_code: booking.inviteCode ?? null,
          discount_code: booking.discountCode ?? null,
          discount_amount: booking.discountAmount ?? 0,
          discount_code_id: isValidUuid(booking.discountCodeId) ? booking.discountCodeId : null,
          needs_transfer: !!booking.needsTransfer,
          transfer_type: booking.transferType ?? null,
          transfer_option: booking.transferOption ?? null,
          transfer_location: booking.transferLocation ?? null,
          transfer_details: booking.transferDetails ?? null,
          transfer_cost: booking.transferCost ?? 0,
          unit_price: unitPrice,
          price_currency: priceCurrency,
        },
        [
          "unit_price",
          "price_currency",
          "source",
          "collaborator_id",
          "room_number",
          "room_type",
          "guest_details",
          "arrival_date",
          "departure_date",
          "lang",
          "discount_code",
          "discount_amount",
          "discount_code_id",
          "needs_transfer",
          "transfer_type",
          "transfer_option",
          "transfer_location",
          "transfer_details",
          "transfer_cost",
        ],
      );
      const created = bookingFromRow(data);
      // Some existing databases still apply a legacy default/trigger that
      // changes new service requests back to pending. Correct the returned row
      // immediately so transfers and excursions are reliably auto-confirmed.
      if (autoConfirmService && created.status !== "confirmed") {
        const confirmed = await updateBookingStatus(created.id, "confirmed");
        if (!confirmed) throw new Error("Could not automatically confirm the service booking.");
        await recordAdminAction({
          action: "create",
          section: bookingAuditSection(confirmed),
          entityId: confirmed.id,
          entityLabel: bookingAuditLabel(confirmed),
          summary: `Created ${bookingAuditSection(confirmed).toLowerCase()} record for ${confirmed.customerName}`,
          after: confirmed,
        });
        return confirmed;
      }
      await recordAdminAction({
        action: "create",
        section: bookingAuditSection(created),
        entityId: created.id,
        entityLabel: bookingAuditLabel(created),
        summary: `Created ${bookingAuditSection(created).toLowerCase()} record for ${created.customerName}`,
        after: created,
      });
      return created;
    } catch (e) {
      warn("addBooking", e);
      if (hasConfiguredDb() || options.allowLocalFallback === false) throw e;
    }
  }
  if (hasConfiguredDb() || options.allowLocalFallback === false) {
    throw new Error("The booking database is temporarily unavailable. Please try again.");
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const newBooking: Booking = {
    ...booking,
    email,
    status,
    unitPrice,
    priceCurrency,
    id: generateId(),
    ticketCode,
    createdAt: new Date().toISOString(),
  };
  bookings.push(newBooking);
  writeStore(BOOKINGS_KEY, bookings);
  await recordAdminAction({
    action: "create",
    section: bookingAuditSection(newBooking),
    entityId: newBooking.id,
    entityLabel: bookingAuditLabel(newBooking),
    summary: `Created ${bookingAuditSection(newBooking).toLowerCase()} record for ${newBooking.customerName}`,
    after: newBooking,
  });
  return newBooking;
}

export async function updateBookingTransfer(
  id: string,
  transfer: {
    needsTransfer?: boolean;
    transferType?: TransferType | null;
    transferOption?: TransferOption | null;
    transferLocation?: string | null;
    transferDetails?: string | null;
    transferCost?: number | null;
  },
): Promise<Booking | null> {
  const before = await getBookingById(id);
  if (useDb() && !isLocalId(id)) {
    try {
      const updates: Record<string, any> = {};
      if (transfer.needsTransfer !== undefined) updates.needs_transfer = transfer.needsTransfer;
      if (transfer.transferType !== undefined) updates.transfer_type = transfer.transferType;
      if (transfer.transferOption !== undefined) updates.transfer_option = transfer.transferOption;
      if (transfer.transferLocation !== undefined)
        updates.transfer_location = transfer.transferLocation;
      if (transfer.transferDetails !== undefined)
        updates.transfer_details = transfer.transferDetails;
      if (transfer.transferCost !== undefined) updates.transfer_cost = transfer.transferCost;

      const { data, error } = await supabase!
        .from("bookings")
        .update(updates)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      invalidateAdminCache(["bookings"]);
      const updated = bookingFromRow(data);
      await recordAdminAction({
        action: "update",
        section: "Transfers",
        entityId: id,
        entityLabel: bookingAuditLabel(updated),
        summary: `Updated transfer for ${updated.customerName}`,
        before,
        after: updated,
        changes: transfer,
      });
      return updated;
    } catch (e) {
      warn("updateBookingTransfer", e);
      if (!isLocalId(id)) {
        throw e instanceof Error ? e : new Error("Could not update the transfer.");
      }
    }
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const idx = bookings.findIndex((b) => b.id === id);
  if (idx === -1) return null;
  bookings[idx] = { ...bookings[idx], ...transfer };
  writeStore(BOOKINGS_KEY, bookings);
  await recordAdminAction({
    action: "update",
    section: "Transfers",
    entityId: id,
    entityLabel: bookingAuditLabel(bookings[idx]),
    summary: `Updated transfer for ${bookings[idx].customerName}`,
    before,
    after: bookings[idx],
    changes: transfer,
  });
  return bookings[idx];
}

export async function updateBooking(
  id: string,
  updates: Partial<Booking>,
): Promise<Booking | null> {
  const before = await getBookingById(id);
  if (useDb() && !isLocalId(id)) {
    try {
      const rowUpdates: Record<string, any> = {};
      if (updates.customerName !== undefined) rowUpdates.customer_name = updates.customerName;
      if (updates.packId !== undefined)
        rowUpdates.pack_id = isValidUuid(updates.packId) ? updates.packId : null;
      if (updates.packName !== undefined) rowUpdates.pack_name = updates.packName;
      if (updates.numPeople !== undefined) rowUpdates.num_people = updates.numPeople;
      if (updates.email !== undefined) rowUpdates.email = updates.email;
      if (updates.phone !== undefined) rowUpdates.phone = updates.phone;
      if (updates.country !== undefined) rowUpdates.country = updates.country;
      if (updates.roomNumber !== undefined) rowUpdates.room_number = updates.roomNumber;
      if (updates.roomType !== undefined) rowUpdates.room_type = updates.roomType;
      if (updates.amountDueMad !== undefined) rowUpdates.amount_due_mad = updates.amountDueMad;
      if (updates.unitPrice !== undefined) rowUpdates.unit_price = updates.unitPrice;
      if (updates.priceCurrency !== undefined) rowUpdates.price_currency = updates.priceCurrency;
      if (updates.discountCode !== undefined)
        rowUpdates.discount_code = updates.discountCode ? updates.discountCode.trim() : null;
      if (updates.discountAmount !== undefined)
        rowUpdates.discount_amount = updates.discountAmount != null ? Number(updates.discountAmount) : 0;
      if (updates.discountCodeId !== undefined)
        rowUpdates.discount_code_id =
          updates.discountCodeId && isValidUuid(updates.discountCodeId) ? updates.discountCodeId : null;
      if (updates.notes !== undefined) rowUpdates.notes = updates.notes;
      if (updates.status !== undefined) rowUpdates.status = updates.status;
      if (updates.arrivalDate !== undefined) rowUpdates.arrival_date = updates.arrivalDate;
      if (updates.departureDate !== undefined) rowUpdates.departure_date = updates.departureDate;
      if (updates.guestDetails !== undefined) rowUpdates.guest_details = updates.guestDetails;
      if (updates.collaboratorId !== undefined)
        rowUpdates.collaborator_id = isValidUuid(updates.collaboratorId)
          ? updates.collaboratorId
          : null;
      if (updates.source !== undefined) rowUpdates.source = updates.source;

      const { data, error } = await supabase!
        .from("bookings")
        .update(rowUpdates)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      invalidateAdminCache(["bookings"]);
      const updated = bookingFromRow(data);
      await recordAdminAction({
        action: "update",
        section: bookingAuditSection(updated),
        entityId: id,
        entityLabel: bookingAuditLabel(updated),
        summary: `Updated ${bookingAuditSection(updated).toLowerCase()} record for ${updated.customerName}`,
        before,
        after: updated,
        changes: updates,
      });
      return updated;
    } catch (e) {
      warn("updateBooking", e);
      if (!isLocalId(id)) {
        throw e instanceof Error ? e : new Error("Could not update the booking.");
      }
    }
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const idx = bookings.findIndex((b) => b.id === id);
  if (idx === -1) return null;
  bookings[idx] = { ...bookings[idx], ...updates };
  writeStore(BOOKINGS_KEY, bookings);
  await recordAdminAction({
    action: "update",
    section: bookingAuditSection(bookings[idx]),
    entityId: id,
    entityLabel: bookingAuditLabel(bookings[idx]),
    summary: `Updated ${bookingAuditSection(bookings[idx]).toLowerCase()} record for ${bookings[idx].customerName}`,
    before,
    after: bookings[idx],
    changes: updates,
  });
  return bookings[idx];
}

export async function updateBookingStatus(
  id: string,
  status: BookingStatus,
): Promise<Booking | null> {
  const before = await getBookingById(id);
  if (useDb() && !isLocalId(id)) {
    const { data, error } = await supabase!
      .from("bookings")
      .update({ status })
      .eq("id", id)
      .select()
      .single();
    if (error) {
      warn("updateBookingStatus", error);
      // A database row can't be patched locally — surface the real reason
      // instead of silently reverting (e.g. an old CHECK constraint that
      // doesn't allow "declined" — fixed by supabase/booking-status.sql).
      if (/check constraint|bookings_status/i.test(error.message ?? "")) {
        throw new Error(
          `The database still rejects the "${status}" status. ` +
          `Run supabase/booking-status.sql in the Supabase SQL Editor to fix it.`,
        );
      }
      throw new Error(error.message || "Could not update the booking status.");
    }
    invalidateAdminCache(["bookings"]);
    const updated = bookingFromRow(data);
    await recordAdminAction({
      action: "status",
      section: bookingAuditSection(updated),
      entityId: id,
      entityLabel: bookingAuditLabel(updated),
      summary: `Changed ${updated.customerName}'s status to ${status}`,
      before,
      after: updated,
      changes: { status },
    });
    return updated;
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const idx = bookings.findIndex((b) => b.id === id);
  if (idx === -1) return null;
  bookings[idx] = { ...bookings[idx], status };
  writeStore(BOOKINGS_KEY, bookings);
  await recordAdminAction({
    action: "status",
    section: bookingAuditSection(bookings[idx]),
    entityId: id,
    entityLabel: bookingAuditLabel(bookings[idx]),
    summary: `Changed ${bookings[idx].customerName}'s status to ${status}`,
    before,
    after: bookings[idx],
    changes: { status },
  });
  return bookings[idx];
}

export async function deleteBooking(id: string): Promise<boolean> {
  const before = await getBookingById(id);
  if (useDb() && !isLocalId(id)) {
    try {
      const { error } = await supabase!.from("bookings").delete().eq("id", id);
      if (error) throw error;
      invalidateAdminCache(["bookings"]);
      await recordAdminAction({
        action: "delete",
        section: before ? bookingAuditSection(before) : "Bookings",
        entityId: id,
        entityLabel: before ? bookingAuditLabel(before) : id,
        summary: `Deleted ${before ? bookingAuditSection(before).toLowerCase() : "booking"} record${before ? ` for ${before.customerName}` : ""}`,
        before,
      });
      return true;
    } catch (e) {
      warn("deleteBooking", e);
      throw e instanceof Error ? e : new Error("Could not delete the booking.");
    }
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const filtered = bookings.filter((b) => b.id !== id);
  if (filtered.length === bookings.length) return false;
  writeStore(BOOKINGS_KEY, filtered);
  await recordAdminAction({
    action: "delete",
    section: before ? bookingAuditSection(before) : "Bookings",
    entityId: id,
    entityLabel: before ? bookingAuditLabel(before) : id,
    summary: `Deleted ${before ? bookingAuditSection(before).toLowerCase() : "booking"} record${before ? ` for ${before.customerName}` : ""}`,
    before,
  });
  return true;
}

// ─── Discount Codes CRUD ─────────────────────────────────────────────

export async function getDiscountCodes(): Promise<DiscountCode[]> {
  if (hasConfiguredDb()) {
    if (!useDb()) return [];
    return cachedDbRead(
      "discount_codes",
      STORE_CACHE_TTL_MS,
      async () => {
        const { data, error } = await supabase!
          .from("discount_codes")
          .select("*")
          .order("created_at", { ascending: false });
        if (error) throw error;
        return (data ?? []).map(discountFromRow);
      },
      [],
    );
  }
  return readStore<DiscountCode>(DISCOUNTS_KEY);
}

export async function getDiscountCodeByCode(code: string): Promise<DiscountCode | undefined> {
  const wanted = code.trim().toUpperCase();
  if (hasConfiguredDb()) {
    if (!useDb()) return undefined;
    try {
      const { data, error } = await supabase!
        .from("discount_codes")
        .select("*")
        .eq("code", wanted)
        .maybeSingle();
      if (error) throw error;
      if (data) return discountFromRow(data);
      return undefined;
    } catch (e) {
      warn("getDiscountCodeByCode", e);
      return undefined;
    }
  }
  return readStore<DiscountCode>(DISCOUNTS_KEY).find((d) => d.code.toUpperCase() === wanted);
}

export async function addDiscountCode(
  discount: Omit<DiscountCode, "id" | "createdAt" | "usedCount">,
): Promise<DiscountCode> {
  const cleanCode = discount.code.trim().toUpperCase();
  if (useDb()) {
    try {
      const data = await insertRow("discount_codes", {
        code: cleanCode,
        discount_amount: discount.discountAmount,
        discount_type: discount.discountType || "fixed",
        apply_scope: discount.applyScope || "per_booking",
        override_price: discount.overridePrice ?? null,
        applicable_pack_ids: discount.applicablePackIds ?? null,
        max_guests_discounted: discount.maxGuestsDiscounted ?? null,
        commission_override: discount.commissionOverride ?? null,
        commission_type: discount.commissionType || "fixed",
        max_uses: discount.maxUses ?? null,
        used_count: 0,
        active: discount.active ?? true,
        notes: discount.notes ?? null,
      });

      const created = discountFromRow(data);
      await recordAdminAction({
        action: "create",
        section: "Discounts",
        entityId: created.id,
        entityLabel: created.code,
        summary: `Created discount code ${created.code}`,
        after: created,
      });
      return created;
    } catch (e) {
      warn("addDiscountCode", e);
      throw e instanceof Error ? e : new Error("Could not create the discount code.");
    }
  }
  const discounts = readStore<DiscountCode>(DISCOUNTS_KEY);
  const newDiscount: DiscountCode = {
    ...discount,
    code: cleanCode,
    id: generateId(),
    usedCount: 0,
    createdAt: new Date().toISOString(),
  };
  discounts.push(newDiscount);
  writeStore(DISCOUNTS_KEY, discounts);
  await recordAdminAction({
    action: "create",
    section: "Discounts",
    entityId: newDiscount.id,
    entityLabel: newDiscount.code,
    summary: `Created discount code ${newDiscount.code}`,
    after: newDiscount,
  });
  return newDiscount;
}

export async function updateDiscountCode(
  id: string,
  updates: Partial<Omit<DiscountCode, "id" | "createdAt">>,
): Promise<DiscountCode | null> {
  const before = (await getDiscountCodes()).find((discount) => discount.id === id);
  if (useDb() && !isLocalId(id)) {
    try {
      const { data, error } = await supabase!
        .from("discount_codes")
        .update(discountToRow(updates))
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      invalidateAdminCache(["discount_codes"]);
      const updated = discountFromRow(data);
      await recordAdminAction({
        action: "update",
        section: "Discounts",
        entityId: id,
        entityLabel: updated.code,
        summary: `Updated discount code ${updated.code}`,
        before,
        after: updated,
        changes: updates,
      });
      return updated;
    } catch (e) {
      warn("updateDiscountCode", e);
      throw e instanceof Error ? e : new Error("Could not update the discount code.");
    }
  }
  const discounts = readStore<DiscountCode>(DISCOUNTS_KEY);
  const idx = discounts.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  discounts[idx] = { ...discounts[idx], ...updates };
  if (updates.code) discounts[idx].code = updates.code.trim().toUpperCase();
  writeStore(DISCOUNTS_KEY, discounts);
  await recordAdminAction({
    action: "update",
    section: "Discounts",
    entityId: id,
    entityLabel: discounts[idx].code,
    summary: `Updated discount code ${discounts[idx].code}`,
    before,
    after: discounts[idx],
    changes: updates,
  });
  return discounts[idx];
}

export async function deleteDiscountCode(id: string): Promise<boolean> {
  const before = (await getDiscountCodes()).find((discount) => discount.id === id);
  if (useDb() && !isLocalId(id)) {
    try {
      const { error } = await supabase!.from("discount_codes").delete().eq("id", id);
      if (error) throw error;
      invalidateAdminCache(["discount_codes"]);
      await recordAdminAction({
        action: "delete",
        section: "Discounts",
        entityId: id,
        entityLabel: before?.code || id,
        summary: `Deleted discount code ${before?.code || id}`,
        before,
      });
      return true;
    } catch (e) {
      warn("deleteDiscountCode", e);
      throw e instanceof Error ? e : new Error("Could not delete the discount code.");
    }
  }
  const discounts = readStore<DiscountCode>(DISCOUNTS_KEY);
  const filtered = discounts.filter((d) => d.id !== id);
  if (filtered.length === discounts.length) return false;
  writeStore(DISCOUNTS_KEY, filtered);
  await recordAdminAction({
    action: "delete",
    section: "Discounts",
    entityId: id,
    entityLabel: before?.code || id,
    summary: `Deleted discount code ${before?.code || id}`,
    before,
  });
  return true;
}

export async function incrementDiscountUsage(code: string): Promise<void> {
  const d = await getDiscountCodeByCode(code);
  if (!d) return;
  const newCount = (d.usedCount || 0) + 1;
  await updateDiscountCode(d.id, { usedCount: newCount });
}

export function isDiscountApplicableToPack(
  discount: DiscountCode | null | undefined,
  packId?: string | null,
): boolean {
  if (!discount || !discount.active) return false;
  if (!discount.applicablePackIds || discount.applicablePackIds.length === 0) {
    return true; // applies to all packs
  }
  if (!packId) return false;
  return discount.applicablePackIds.includes(packId);
}

export function calculateDiscountAmount(
  discount: DiscountCode,
  basePrice: number,
  numGuests: number = 1,
  singlePrice: number = 0,
  currency: string = "EUR",
  packId?: string,
): number {
  if (!discount || !discount.active) return 0;

  // Check pack eligibility if restricted
  if (discount.applicablePackIds && discount.applicablePackIds.length > 0) {
    if (!packId || !discount.applicablePackIds.includes(packId)) {
      return 0;
    }
  }

  const isMad = /mad|dh/i.test(currency);
  const rateMultiplier = isMad ? EUR_TO_MAD : 1;

  const scope = discount.applyScope || "per_booking";

  if (scope === "fixed_price") {
    if (discount.overridePrice != null && discount.overridePrice >= 0) {
      const targetPriceInPackCurrency = discount.overridePrice * rateMultiplier;
      const customTotal =
        discount.discountType === "fixed" && numGuests > 1 && singlePrice > 0
          ? targetPriceInPackCurrency * numGuests
          : targetPriceInPackCurrency;
      return Math.max(0, basePrice - customTotal);
    }
  }

  if (scope === "per_person") {
    const maxAllowed =
      discount.maxGuestsDiscounted && discount.maxGuestsDiscounted > 0
        ? discount.maxGuestsDiscounted
        : numGuests;
    const applicableGuests = Math.min(numGuests, maxAllowed);

    if (discount.discountType === "percent") {
      const singleGuestBase = singlePrice > 0 ? singlePrice : basePrice / Math.max(1, numGuests);
      const discountPerGuest = singleGuestBase * (discount.discountAmount / 100);
      return Math.round(discountPerGuest * applicableGuests * 100) / 100;
    }
    const discountInPackCurrency = discount.discountAmount * rateMultiplier;
    const totalDiscount = discountInPackCurrency * applicableGuests;
    return Math.min(basePrice, totalDiscount);
  }

  // per_booking (default)
  if (discount.discountType === "percent") {
    return Math.round(basePrice * (discount.discountAmount / 100) * 100) / 100;
  }
  const discountInPackCurrency = discount.discountAmount * rateMultiplier;
  return Math.min(basePrice, discountInPackCurrency);
}

export async function validateDiscountCode(
  code: string,
  basePrice: number = 0,
  packId?: string,
  numGuests: number = 1,
  singlePrice: number = 0,
  currency: string = "EUR",
): Promise<{ valid: boolean; error?: string; discount?: DiscountCode; discountAmount?: number }> {
  if (!code || !code.trim()) {
    return { valid: false, error: "Empty code" };
  }
  const d = await getDiscountCodeByCode(code);
  if (!d) {
    return { valid: false, error: "Invalid discount code" };
  }
  if (!d.active) {
    return { valid: false, error: "This discount code is no longer active" };
  }
  if (d.maxUses != null && d.maxUses > 0 && d.usedCount >= d.maxUses) {
    return { valid: false, error: "This discount code has reached its maximum uses" };
  }

  // Pack restriction check
  if (packId && d.applicablePackIds && d.applicablePackIds.length > 0) {
    if (!d.applicablePackIds.includes(packId)) {
      return { valid: false, error: "This discount code is not applicable to the selected pack" };
    }
  }

  const discountAmount = calculateDiscountAmount(
    d,
    basePrice,
    numGuests,
    singlePrice,
    currency,
    packId,
  );
  return { valid: true, discount: d, discountAmount };
}

// ─── Invites CRUD ───────────────────────────────────────────────────

export async function getInvites(): Promise<Invite[]> {
  if (hasConfiguredDb()) {
    if (!useDb()) return [];
    return cachedDbRead(
      "invites",
      STORE_CACHE_TTL_MS,
      async () => {
        const { data, error } = await supabase!
          .from("invites")
          .select("*")
          .order("created_at", { ascending: false });
        if (error) throw error;
        return (data ?? []).map(inviteFromRow);
      },
      [],
    );
  }
  return readStore<Invite>(INVITES_KEY);
}

export async function generateInvite(
  packId: string,
  packName: string,
  assignee?: string,
  collaboratorId?: string,
): Promise<Invite> {
  const code = generateTicketCode();
  if (useDb()) {
    try {
      const data = await insertRow(
        "invites",
        {
          code,
          pack_id: packId || null,
          pack_name: packName,
          used: false,
          assignee: assignee || null,
          collaborator_id: collaboratorId || null,
        },
        ["collaborator_id"],
      );
      const created = inviteFromRow(data);
      await recordAdminAction({
        action: "create",
        section: "QR Invites",
        entityId: created.id,
        entityLabel: created.code,
        summary: `Created QR invite ${created.code} for ${created.packName}`,
        after: created,
      });
      return created;
    } catch (e) {
      warn("generateInvite", e);
    }
  }
  const invites = readStore<Invite>(INVITES_KEY);
  const invite: Invite = {
    id: generateId(),
    code,
    packId,
    packName,
    used: false,
    assignee: assignee || undefined,
    collaboratorId: collaboratorId || null,
    createdAt: new Date().toISOString(),
  };
  invites.push(invite);
  writeStore(INVITES_KEY, invites);
  await recordAdminAction({
    action: "create",
    section: "QR Invites",
    entityId: invite.id,
    entityLabel: invite.code,
    summary: `Created QR invite ${invite.code} for ${invite.packName}`,
    after: invite,
  });
  return invite;
}

export async function generateBulkInvites(
  packId: string,
  packName: string,
  count: number,
  assignee?: string,
  collaboratorId?: string,
): Promise<Invite[]> {
  const out: Invite[] = [];
  for (let i = 0; i < count; i++) {
    out.push(await generateInvite(packId, packName, assignee, collaboratorId));
  }
  return out;
}

export async function markInviteUsed(id: string): Promise<Invite | null> {
  const before = (await getInvites()).find((invite) => invite.id === id);
  if (useDb()) {
    try {
      const { data, error } = await supabase!
        .from("invites")
        .update({ used: true })
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      invalidateAdminCache(["invites"]);
      const updated = inviteFromRow(data);
      await recordAdminAction({
        action: "status",
        section: "QR Invites",
        entityId: id,
        entityLabel: updated.code,
        summary: `Marked QR invite ${updated.code} as used`,
        before,
        after: updated,
        changes: { used: true },
      });
      return updated;
    } catch (e) {
      warn("markInviteUsed", e);
    }
  }
  const invites = readStore<Invite>(INVITES_KEY);
  const idx = invites.findIndex((i) => i.id === id);
  if (idx === -1) return null;
  invites[idx] = { ...invites[idx], used: true };
  writeStore(INVITES_KEY, invites);
  await recordAdminAction({
    action: "status",
    section: "QR Invites",
    entityId: id,
    entityLabel: invites[idx].code,
    summary: `Marked QR invite ${invites[idx].code} as used`,
    before,
    after: invites[idx],
    changes: { used: true },
  });
  return invites[idx];
}

export async function deleteInvite(id: string): Promise<boolean> {
  const before = (await getInvites()).find((invite) => invite.id === id);
  if (useDb()) {
    try {
      const { error } = await supabase!.from("invites").delete().eq("id", id);
      if (error) throw error;
      invalidateAdminCache(["invites"]);
      await recordAdminAction({
        action: "delete",
        section: "QR Invites",
        entityId: id,
        entityLabel: before?.code || id,
        summary: `Deleted QR invite ${before?.code || id}`,
        before,
      });
      return true;
    } catch (e) {
      warn("deleteInvite", e);
    }
  }
  const invites = readStore<Invite>(INVITES_KEY);
  const filtered = invites.filter((i) => i.id !== id);
  if (filtered.length === invites.length) return false;
  writeStore(INVITES_KEY, filtered);
  await recordAdminAction({
    action: "delete",
    section: "QR Invites",
    entityId: id,
    entityLabel: before?.code || id,
    summary: `Deleted QR invite ${before?.code || id}`,
    before,
  });
  return true;
}

// ─── Invite Lookup & Redeem ─────────────────────────────────────────

export async function getInviteByCode(code: string): Promise<Invite | undefined> {
  if (hasConfiguredDb()) {
    if (!useDb()) return undefined;
    try {
      const { data, error } = await supabase!
        .from("invites")
        .select("*")
        .eq("code", code)
        .maybeSingle();
      if (error) throw error;
      if (data) return inviteFromRow(data);
      return undefined;
    } catch (e) {
      warn("getInviteByCode", e);
      return undefined;
    }
  }
  return readStore<Invite>(INVITES_KEY).find((i) => i.code === code);
}

// Local (fallback) records use timestamp-based ids; database rows use uuids.
const isLocalId = (id: string) => !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id);

export interface RedeemData {
  customerName: string;
  email: string;
  phone: string;
  country: string;
  numPeople: number;
  danceLevel: string;
  notes: string;
  arrivalDate?: string | null;
  departureDate?: string | null;
}

export async function redeemInvite(
  inviteCode: string,
  data: RedeemData,
): Promise<{ success: true; booking: Booking } | { success: false; error: string }> {
  const invite = await getInviteByCode(inviteCode);
  if (!invite) return { success: false, error: "Invite code not found." };
  if (invite.used) return { success: false, error: "This invite has already been used." };

  try {
    await assertFestivalBookingEmailAvailable(data.email);
  } catch (error) {
    return {
      success: false,
      error: isDuplicateBookingEmailError(error)
        ? DUPLICATE_BOOKING_EMAIL_MESSAGE
        : error instanceof Error
          ? error.message
          : "Could not verify this email address.",
    };
  }

  const pack = await getPackById(invite.packId);

  if (useDb() && !isLocalId(invite.id)) {
    try {
      // Claim the invite first (guards against double redemption):
      // the update only matches if the invite is still unused.
      const { data: claimed, error: claimErr } = await supabase!
        .from("invites")
        .update({
          used: true,
          redeemed_by: data.customerName,
          redeemed_at: new Date().toISOString(),
        })
        .eq("id", invite.id)
        .eq("used", false)
        .select();
      if (claimErr) throw claimErr;
      if (!claimed || claimed.length === 0) {
        return { success: false, error: "This invite has already been used." };
      }

      // Redemptions arrive as PENDING — the ticket is only issued when the
      // festival team (or the partner) confirms, which auto-sends the QR.
      const booking = await addBooking({
        ...data,
        packId: invite.packId,
        packName: invite.packName,
        status: "pending",
        source: "invite",
        collaboratorId: invite.collaboratorId ?? null,
        inviteId: invite.id,
        inviteCode: invite.code,
      });

      await supabase!.from("invites").update({ booking_id: booking.id }).eq("id", invite.id);
      invalidateAdminCache(["invites"]);
      return { success: true, booking };
    } catch (e) {
      warn("redeemInvite", e);
      return { success: false, error: "Something went wrong. Please try again." };
    }
  }

  // Local fallback
  if (!pack) return { success: false, error: "Pack no longer available." };
  const booking = await addBooking({
    ...data,
    packId: invite.packId,
    packName: invite.packName,
    status: "pending",
    source: "invite",
    collaboratorId: invite.collaboratorId ?? null,
    inviteId: invite.id,
    inviteCode: invite.code,
  });
  const invites = readStore<Invite>(INVITES_KEY);
  const idx = invites.findIndex((i) => i.id === invite.id);
  if (idx !== -1) {
    invites[idx] = {
      ...invites[idx],
      used: true,
      redeemedBy: data.customerName,
      redeemedAt: new Date().toISOString(),
      bookingId: booking.id,
    };
    writeStore(INVITES_KEY, invites);
  }
  return { success: true, booking };
}

// ─── Collaborators ──────────────────────────────────────────────────

/** True when the collaborators table exists in the database. */
export async function collaboratorsReady(): Promise<boolean> {
  return cachedSchemaProbe("collaborators:table", async () => {
    const { error } = await supabase!.from("collaborators").select("id").limit(1);
    return !error;
  });
}

/** True when the commission_type/commission_currency columns exist
 *  (created by supabase/commission.sql). While they're missing, the
 *  per-person / MAD choices can't be saved. */
export async function commissionColumnsReady(): Promise<boolean> {
  return cachedSchemaProbe("collaborators:commission_type", async () => {
    const { error } = await supabase!.from("collaborators").select("commission_type").limit(1);
    return !error;
  });
}

/** True when the language column exists (supabase/partner-language.sql). */
export async function languageColumnReady(): Promise<boolean> {
  return cachedSchemaProbe("collaborators:language", async () => {
    const { error } = await supabase!.from("collaborators").select("language").limit(1);
    return !error;
  });
}

/** True when the mission columns exist (supabase/partner-missions.sql). */
export async function missionColumnsReady(): Promise<boolean> {
  return cachedSchemaProbe("collaborators:mission_goal", async () => {
    const { error } = await supabase!.from("collaborators").select("mission_goal").limit(1);
    return !error;
  });
}

/** True when the split-rate columns exist (supabase/commission-rates.sql). */
export async function commissionRatesReady(): Promise<boolean> {
  return cachedSchemaProbe("collaborators:commission_double", async () => {
    const { error } = await supabase!.from("collaborators").select("commission_double").limit(1);
    return !error;
  });
}

export async function getCollaborators(): Promise<Collaborator[]> {
  if (hasConfiguredDb()) {
    if (!useDb()) return [];
    return cachedDbRead(
      "collaborators",
      STORE_CACHE_TTL_MS,
      async () => {
        const { data, error } = await supabase!
          .from("collaborators")
          .select("*")
          .order("created_at", { ascending: true });
        if (error) throw error;
        return (data ?? []).map(collabFromRow);
      },
      [],
    );
  }
  return readStore<Collaborator>(COLLABS_KEY);
}

export async function getCollaboratorByCode(code: string): Promise<Collaborator | undefined> {
  if (!code) return undefined;
  const raw = code.trim().toUpperCase();
  let decoded = raw;
  try {
    decoded = decodeURIComponent(code).trim().toUpperCase();
  } catch { }
  const all = await getCollaborators();
  return all.find((c) => {
    const cCode = c.code?.trim().toUpperCase();
    const cName = c.name?.trim().toUpperCase();
    const cId = c.id?.trim().toUpperCase();
    if (cCode && (cCode === raw || cCode === decoded)) return true;
    if (cName && (cName === raw || cName === decoded)) return true;
    if (cId && (cId === raw || cId === decoded || c.id === code)) return true;
    if (cCode && (raw.startsWith(cCode) || decoded.startsWith(cCode))) return true;
    if (cName && (raw.startsWith(cName) || decoded.startsWith(cName))) return true;
    return false;
  });
}

export async function getCollaboratorById(id: string): Promise<Collaborator | undefined> {
  return (await getCollaborators()).find((c) => c.id === id);
}

export async function countInvitesByCollaborator(collaboratorId: string): Promise<number> {
  return (await getInvites()).filter((i) => i.collaboratorId === collaboratorId).length;
}

/** Partner Portal login: email (or username) + password against collaborators. */
export async function partnerLogin(
  identifier: string,
  password: string,
): Promise<{ success: true; collaborator: Collaborator } | { success: false; error: string }> {
  const cleanId = identifier.trim().toLowerCase();
  const cleanPass = password.trim();
  const all = await getCollaborators();
  const found = all.find(
    (c) =>
      (c.email ?? "").toLowerCase() === cleanId || (c.username ?? "").toLowerCase() === cleanId,
  );
  if (!found) {
    return { success: false, error: "No account found with this email." };
  }

  // Account activation check: Account must be activated by admin before login
  if (!found.active) {
    return {
      success: false,
      error:
        "Your account is not activated yet. Please wait for an administrator to activate your account.",
    };
  }

  let passMatches = false;
  if (found.passwordHash) {
    const hashed = await hashPassword(cleanPass);
    passMatches = hashed === found.passwordHash;
  } else if (found.accessCode) {
    // Legacy fallback to access code
    passMatches = found.accessCode === cleanPass;
  }

  if (!passMatches) {
    if (!found.passwordHash && !found.accessCode) {
      return {
        success: false,
        error:
          "Password has not been set yet. Please click 'Forgot / Set Password' to create your password.",
      };
    }
    return { success: false, error: "Incorrect password." };
  }

  // Best-effort "last active" stamp — ignore failures.
  updateCollaborator(found.id, { lastSeenAt: new Date().toISOString() }).catch(() => { });
  return { success: true, collaborator: found };
}

/** Request password reset / setup link via email. */
export async function requestPasswordReset(
  email: string,
  userLang?: string,
): Promise<{ success: boolean; error?: string; resetUrl?: string; emailSent?: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  const all = await getCollaborators();
  const found = all.find((c) => (c.email ?? "").toLowerCase() === cleanEmail);
  if (!found) {
    return { success: false, error: "No partner account found with that email address." };
  }

  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  const resetToken = Array.from(array, (b) => b.toString(16).padStart(2, "0")).join("");
  const resetTokenExpires = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

  // Save token directly to Supabase (bypass updateCollaborator to avoid silent failures)
  let tokenSaved = false;
  if (useDb()) {
    try {
      const { error } = await supabase!
        .from("collaborators")
        .update({ reset_token: resetToken, reset_token_expires: resetTokenExpires })
        .eq("id", found.id);
      if (!error) tokenSaved = true;
      else warn("requestPasswordReset: direct update failed", error);
    } catch (e) {
      warn("requestPasswordReset: direct update exception", e);
    }
  }
  // Fallback: also try updateCollaborator (handles localStorage fallback)
  if (!tokenSaved) {
    await updateCollaborator(found.id, { resetToken, resetTokenExpires });
  }

  const reqLang = (userLang || found.language || "en").toLowerCase();
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const resetUrl = `${origin}/partner?resetToken=${resetToken}&lang=${reqLang}`;

  // Dynamically import sendFormNotification to avoid circular dependencies if any
  const { sendFormNotification } = await import("./form-notify");

  const emailSubjects = {
    en: "Set / Reset Your Partner Portal Password — Tangier Latin Festival",
    fr: "Créer / Réinitialiser votre mot de passe Partenaire — Tangier Latin Festival",
    es: "Establecer / Restablecer tu contraseña de Colaborador — Tangier Latin Festival",
  };
  const subject = emailSubjects[reqLang as "en" | "fr" | "es"] || emailSubjects.en;

  const trilingualBody =
    `Hello / Bonjour / Hola ${found.name},\n\n` +
    `--------------------------------------------------\n` +
    `🇬🇧 ENGLISH:\n` +
    `You requested to set or reset your password for the Tangier International Latin Festival Partner Portal.\n` +
    `Click the link below to create your password:\n${resetUrl}\n\n` +
    `--------------------------------------------------\n` +
    `🇫🇷 FRANÇAIS:\n` +
    `Vous avez demandé à créer ou réinitialiser votre mot de passe pour l'Espace Partenaire.\n` +
    `Cliquez sur le lien ci-dessous pour créer votre mot de passe :\n${resetUrl}\n\n` +
    `--------------------------------------------------\n` +
    `🇪🇸 ESPAÑOL:\n` +
    `Has solicitado crear o restablecer tu contraseña para el Área de Colaboradores.\n` +
    `Haz clic en el siguiente enlace para crear tu contraseña:\n${resetUrl}\n\n` +
    `--------------------------------------------------\n` +
    `This link is valid for 24 hours / Ce lien est valable 24h / Válido por 24 horas.\n\n` +
    `— Tangier International Latin Festival Team\n` +
    `contact@tangierlatinfestival.com · +212 6 64 01 02 79 / +212 6 64 63 06 32`;

  // Wait for the delivery service so the admin can see whether the e-mail
  // really went out (before, a failed send still showed as "sent").
  const emailSent = await sendFormNotification({
    subject,
    fields: {
      email: found.email!,
      name: found.name,
      resetUrl,
    },
    autoresponse: trilingualBody,
    guestSubject: subject,
    lang: reqLang,
  }).catch(() => false);

  return { success: true, resetUrl, emailSent };
}

/** Reset or set partner password using reset token. */
export async function resetPartnerPassword(
  token: string,
  newPassword: string,
): Promise<{ success: boolean; error?: string }> {
  const cleanPass = newPassword.trim();
  if (!cleanPass || cleanPass.length < 6) {
    return { success: false, error: "Password must be at least 6 characters long." };
  }
  const cleanToken = token.trim();

  // Try direct Supabase lookup by reset_token first (most reliable)
  let found: Collaborator | undefined;
  if (useDb()) {
    try {
      const { data, error } = await supabase!
        .from("collaborators")
        .select("*")
        .eq("reset_token", cleanToken)
        .single();
      if (!error && data) {
        found = collabFromRow(data);
      }
    } catch (_) {
      /* fall through to getCollaborators */
    }
  }

  // Fallback: search all collaborators (covers localStorage path)
  if (!found) {
    const all = await getCollaborators();
    found = all.find((c) => c.resetToken === cleanToken);
  }

  if (!found) {
    return { success: false, error: "Invalid or expired password reset link." };
  }
  if (found.resetTokenExpires && new Date(found.resetTokenExpires).getTime() < Date.now()) {
    return { success: false, error: "Password reset link has expired. Please request a new one." };
  }

  const pHash = await hashPassword(cleanPass);

  // Save password directly to Supabase (bypass updateCollaborator)
  let saved = false;
  if (useDb()) {
    try {
      const { error } = await supabase!
        .from("collaborators")
        .update({ password_hash: pHash, reset_token: null, reset_token_expires: null })
        .eq("id", found.id);
      if (!error) saved = true;
      else warn("resetPartnerPassword: direct update failed", error);
    } catch (e) {
      warn("resetPartnerPassword: direct update exception", e);
    }
  }
  if (!saved) {
    await updateCollaborator(found.id, {
      passwordHash: pHash,
      resetToken: null as any,
      resetTokenExpires: null as any,
    });
  }

  return { success: true };
}

export async function addCollaborator(
  c: Omit<Collaborator, "id" | "createdAt">,
): Promise<Collaborator> {
  if (useDb()) {
    try {
      const data = await insertRow(
        "collaborators",
        {
          name: c.name,
          code: c.code.trim().toUpperCase(),
          email: c.email || null,
          phone: c.phone || null,
          commission: c.commission ?? 0,
          commission_type: c.commissionType ?? "percent",
          commission_currency: c.commissionCurrency ?? "EUR",
          commission_double: c.commissionDouble ?? null,
          commission_single: c.commissionSingle ?? null,
          commission_fullpass: c.commissionFullpass ?? null,
          language: c.language ?? "en",
          mission_goal: c.missionGoal ?? null,
          mission_reward: c.missionReward ?? 0,
          mission_currency: c.missionCurrency ?? "EUR",
          active: c.active ?? false,
          notes: c.notes || null,
          username: c.username?.trim().toLowerCase() || null,
          access_code: c.accessCode || null,
          password_hash: c.passwordHash || null,
          reset_token: c.resetToken || null,
          reset_token_expires: c.resetTokenExpires || null,
          invite_quota: c.inviteQuota ?? null,
        },
        [
          "username",
          "access_code",
          "password_hash",
          "reset_token",
          "reset_token_expires",
          "invite_quota",
          "commission_type",
          "commission_currency",
          "commission_double",
          "commission_single",
          "commission_fullpass",
          "language",
          "mission_goal",
          "mission_reward",
          "mission_currency",
        ],
      );
      const created = collabFromRow(data);
      await recordAdminAction({
        action: "create",
        section: "Collaborators",
        entityId: created.id,
        entityLabel: `${created.name} (${created.code})`,
        summary: `Created collaborator ${created.name}`,
        after: created,
      });
      return created;
    } catch (e) {
      warn("addCollaborator", e);
      throw e;
    }
  }
  const all = readStore<Collaborator>(COLLABS_KEY);
  const created: Collaborator = {
    ...c,
    code: c.code.trim().toUpperCase(),
    id: generateId(),
    createdAt: new Date().toISOString(),
  };
  all.push(created);
  writeStore(COLLABS_KEY, all);
  await recordAdminAction({
    action: "create",
    section: "Collaborators",
    entityId: created.id,
    entityLabel: `${created.name} (${created.code})`,
    summary: `Created collaborator ${created.name}`,
    after: created,
  });
  return created;
}

export async function updateCollaborator(
  id: string,
  updates: Partial<Omit<Collaborator, "id" | "createdAt">>,
): Promise<Collaborator | null> {
  const before = await getCollaboratorById(id);
  if (useDb()) {
    try {
      const row: Record<string, unknown> = {};
      if (updates.name !== undefined) row.name = updates.name;
      if (updates.code !== undefined) row.code = updates.code.trim().toUpperCase();
      if (updates.email !== undefined) row.email = updates.email || null;
      if (updates.phone !== undefined) row.phone = updates.phone || null;
      if (updates.commission !== undefined) row.commission = updates.commission;
      if (updates.commissionType !== undefined) row.commission_type = updates.commissionType;
      if (updates.commissionCurrency !== undefined)
        row.commission_currency = updates.commissionCurrency;
      if (updates.commissionDouble !== undefined) row.commission_double = updates.commissionDouble;
      if (updates.commissionSingle !== undefined) row.commission_single = updates.commissionSingle;
      if (updates.commissionFullpass !== undefined)
        row.commission_fullpass = updates.commissionFullpass;
      if (updates.language !== undefined) row.language = updates.language;
      if (updates.missionGoal !== undefined) row.mission_goal = updates.missionGoal;
      if (updates.missionReward !== undefined) row.mission_reward = updates.missionReward;
      if (updates.missionCurrency !== undefined) row.mission_currency = updates.missionCurrency;
      if (updates.active !== undefined) row.active = updates.active;
      if (updates.notes !== undefined) row.notes = updates.notes || null;
      if (updates.username !== undefined)
        row.username = updates.username?.trim().toLowerCase() || null;
      if (updates.accessCode !== undefined) row.access_code = updates.accessCode || null;
      if (updates.passwordHash !== undefined) row.password_hash = updates.passwordHash || null;
      if (updates.resetToken !== undefined) row.reset_token = updates.resetToken || null;
      if (updates.resetTokenExpires !== undefined)
        row.reset_token_expires = updates.resetTokenExpires || null;
      if (updates.inviteQuota !== undefined) row.invite_quota = updates.inviteQuota;
      if (updates.lastSeenAt !== undefined) row.last_seen_at = updates.lastSeenAt;
      const optionalCols = [
        "commission_type",
        "commission_currency",
        "commission_double",
        "commission_single",
        "commission_fullpass",
        "language",
        "mission_goal",
        "mission_reward",
        "mission_currency",
      ];
      let { data, error } = await supabase!
        .from("collaborators")
        .update(row)
        .eq("id", id)
        .select()
        .single();
      // Tolerate a DB that hasn't run supabase/commission.sql yet.
      if (error && optionalCols.some((c) => error!.message?.includes(c))) {
        for (const c of optionalCols) delete row[c];
        ({ data, error } = await supabase!
          .from("collaborators")
          .update(row)
          .eq("id", id)
          .select()
          .single());
      }
      if (error) throw error;
      invalidateAdminCache(["collaborators"]);
      const updated = collabFromRow(data);
      await recordAdminAction({
        action: updates.active !== undefined ? "status" : "update",
        section: "Collaborators",
        entityId: id,
        entityLabel: `${updated.name} (${updated.code})`,
        summary:
          updates.active !== undefined
            ? `${updates.active ? "Activated" : "Deactivated"} collaborator ${updated.name}`
            : `Updated collaborator ${updated.name}`,
        before,
        after: updated,
        changes: updates,
      });
      return updated;
    } catch (e) {
      warn("updateCollaborator", e);
    }
  }
  const all = readStore<Collaborator>(COLLABS_KEY);
  const idx = all.findIndex((x) => x.id === id);
  if (idx === -1) return null;
  all[idx] = { ...all[idx], ...updates };
  writeStore(COLLABS_KEY, all);
  await recordAdminAction({
    action: updates.active !== undefined ? "status" : "update",
    section: "Collaborators",
    entityId: id,
    entityLabel: `${all[idx].name} (${all[idx].code})`,
    summary:
      updates.active !== undefined
        ? `${updates.active ? "Activated" : "Deactivated"} collaborator ${all[idx].name}`
        : `Updated collaborator ${all[idx].name}`,
    before,
    after: all[idx],
    changes: updates,
  });
  return all[idx];
}

export async function deleteCollaborator(id: string): Promise<boolean> {
  const before = await getCollaboratorById(id);
  if (useDb()) {
    try {
      const { error } = await supabase!.from("collaborators").delete().eq("id", id);
      if (error) throw error;
      invalidateAdminCache(["collaborators"]);
      await recordAdminAction({
        action: "delete",
        section: "Collaborators",
        entityId: id,
        entityLabel: before ? `${before.name} (${before.code})` : id,
        summary: `Deleted collaborator ${before?.name || id}`,
        before,
      });
      return true;
    } catch (e) {
      warn("deleteCollaborator", e);
    }
  }
  const all = readStore<Collaborator>(COLLABS_KEY);
  const filtered = all.filter((x) => x.id !== id);
  if (filtered.length === all.length) return false;
  writeStore(COLLABS_KEY, filtered);
  await recordAdminAction({
    action: "delete",
    section: "Collaborators",
    entityId: id,
    entityLabel: before ? `${before.name} (${before.code})` : id,
    summary: `Deleted collaborator ${before?.name || id}`,
    before,
  });
  return true;
}

export interface PassDetailItem {
  packName: string;
  packId?: string;
  confirmedCount: number;
  pendingCount: number;
  totalCount: number;
  revenueEur: number;
  revenueMad: number;
}

export interface CollaboratorStats {
  collaborator: Collaborator;
  invitesIssued: number;
  invitesRedeemed: number;
  bookings: number;
  ticketsSold: number; // sum of numPeople over attributed bookings
  /** Non-declined bookings split by pack type */
  singleRooms: number;
  doubleRooms: number;
  fullPass: number;
  excursions: number;
  excursionsDetail?: {
    tourName: string;
    confirmedCount: number;
    pendingCount: number;
    totalCount: number;
  }[];
  /** Detailed breakdown of all passes sold (confirmed & pending) */
  passesDetail: PassDetailItem[];
  allPassesCount: number;
  pendingPassesCount: number;
  /** Pending booking counts and values */
  pendingBookings: number;
  pendingTicketsSold: number;
  pendingSingleRooms: number;
  pendingDoubleRooms: number;
  pendingFullPass: number;
  pendingExcursions: number;
  /** Sales in the currency each pack is priced in — never converted */
  revenue: Money;
  pendingRevenue: Money;
  /** Commission earned (% of sales, or fixed amount × people) */
  commission: Money;
  pendingCommission: Money;
}

export type GuestOrigin = "morocco" | "international" | "unknown";

/** Where a booking's guests come from. Country names are typed by hand
 *  (Morocco / Maroc / Marruecos / typos…), so we also fall back to the
 *  phone number: +212 or a local Moroccan mobile (06/07/6x/7x).
 *  When no country or phone is specified, defaults to "morocco". */
export function guestOrigin(booking: Booking): GuestOrigin {
  const c = (booking.country ?? "").trim().toLowerCase();
  if (c) {
    if (/^(ma|mar)$|maroc|marroc|morocc|morroc|marruecos|المغرب/.test(c)) return "morocco";
    return "international";
  }
  const digits = (booking.phone ?? "").replace(/[^\d+]/g, "");
  if (digits) {
    if (/^(\+?212)/.test(digits)) return "morocco";
    if (/^\+/.test(digits)) return "international"; // any other country code
    const local = digits.replace(/^0+/, "");
    if (/^[67]\d{8}$/.test(local)) return "morocco"; // 06…/07… mobile
  }
  // When country is unassigned, default to "morocco"
  return "morocco";
}

export type PackRoomCategory = "single" | "double" | "special" | "fullpass" | "excursion";

/** Check if a pack is a modifiable custom pack ("Modifier Pack") */
export function isModifierPack(
  pack?: { name?: string; category?: string; sub?: string } | null,
): boolean {
  if (!pack) return false;
  const c = `${pack.name || ""} ${pack.category || ""} ${pack.sub || ""}`.toLowerCase();
  return (
    c.includes("modifier pack") ||
    c.includes("pack modifiable") ||
    (pack.category || "").toLowerCase() === "modifier pack"
  );
}

/** Calculate the expected number of guests for a pack (1, 2, 3, 4, etc.) */
export function packGuestCount(p?: Pack | null): number {
  if (!p) return 1;
  if (typeof p.numGuests === "number" && p.numGuests > 0) return p.numGuests;
  const combined = `${p.name} ${p.sub} ${p.category || ""}`.toLowerCase();
  if (/triple|3\s*pers|3\s*guests|3\s*personnes|3\s*people/.test(combined)) return 3;
  if (/quad|4\s*pers|4\s*guests|4\s*personnes|4\s*people/.test(combined)) return 4;
  if (
    /double|doble|couple|pareja|chambre\s*double|2\s*pers|2\s*guests|2\s*personnes|2\s*people/.test(
      combined,
    )
  )
    return 2;
  return 1;
}

/** Classify a pack by its name, category, subtitle, or guest count:
 *  - Excursion / Tourism (Asilah, Chefchaouen, etc.) -> "excursion"
 *  - 2 people / "Double Room" / "Chambre Double" / "Couple" -> "double"
 *  - 1 person with hotel/room / "Single Room" / "Chambre Single" -> "single"
 *  - 3+ people / "Special Pack" / "Triple" / "Quad" -> "special"
 *  - Full Pass / Party Pass without hotel room -> "fullpass"
 */
export function packRoomCategory(
  packOrName?: string | Pack | null,
  numGuests?: number,
): PackRoomCategory {
  if (!packOrName) {
    if (numGuests === 2) return "double";
    if (numGuests && numGuests >= 3) return "double"; // All 3+ guests assigned to double room
    if (numGuests === 1) return "single";
    return "fullpass";
  }

  let name = "";
  let sub = "";
  let category = "";
  let guests = numGuests;

  if (typeof packOrName === "object") {
    name = packOrName.name || "";
    sub = packOrName.sub || "";
    category = packOrName.category || "";
    if (guests == null && packOrName.numGuests != null) {
      guests = packOrName.numGuests;
    }
  } else {
    name = packOrName;
  }

  const combined = `${name} ${sub} ${category}`.toLowerCase();

  // 0. Excursions / tourism (Asilah, Chefchaouen, Tangier tour)
  if (
    /asilah|asella|chefchaouen|chaouen|chawan|excursion|tourisme|tourism|tangier\s*tour|tour\s*tangier|tanger\s*tour|visite/i.test(
      combined,
    ) ||
    isTourismBooking({
      packId: typeof packOrName === "object" && packOrName ? packOrName.id : "",
      packName: combined,
    })
  ) {
    return "excursion";
  }

  // 0b. Standalone festival passes without accommodation (Full Pass, Couple Pass, Party Pass, Day Pass)
  const sanitizedForHotel = combined
    .replace(/without\s*accommodation|sans\s*h[eé]bergement|sin\s*alojamiento/gi, "")
    .trim();
  const hasHotelOrRoomWords =
    /hotel|room|chambre|nuit|night|h[eé]bergement|alojamiento|single|double|triple|quad/i.test(
      sanitizedForHotel,
    );
  const looksLikePassOnly =
    /full\s*pass|party\s*pass|day\s*pass|couple\s*pass|pass\s*complet|without\s*accommodation|sans\s*h[eé]bergement|sin\s*alojamiento/i.test(
      combined,
    ) || /\bpass\b/i.test(category);
  if (!hasHotelOrRoomWords && looksLikePassOnly) {
    return "fullpass";
  }

  // 1. 3+ guests or triple/quad/special -> assign to double room
  if (
    (guests && guests >= 3) ||
    /triple|quadruple|quad|special|spécial|3\s*pers|4\s*pers|5\s*pers|6\s*pers/i.test(combined) ||
    /special\s*pack|pack\s*spécial/i.test(category)
  ) {
    return "double";
  }

  // 2. 2 guests or double room / couple / chambre double
  if (
    guests === 2 ||
    /double|doble|couple|pareja|chambre\s*double|2\s*pers|2\s*guests|2\s*personnes|2\s*people/i.test(
      combined,
    ) ||
    /double\s*room|chambre\s*double/i.test(category)
  ) {
    return "double";
  }

  // 3. 1 guest or single room
  if (
    /single|simple|individual|chambre\s*single|1\s*pers|1\s*person/i.test(combined) ||
    /single\s*room|chambre\s*single/i.test(category)
  ) {
    return "single";
  }

  // 4. If name/sub/category mentions hotel or room
  if (/hotel|room|chambre|nuit|night|hébergement|alojamiento/i.test(combined)) {
    return guests === 1 ? "single" : "double";
  }

  return "fullpass";
}

/** Calculate total people for a booking based on numPeople, customerName splits (&), and room category (double room = 2 people min). */
export function bookingPeopleCount(booking: Booking, packs?: Pack[]): number {
  const pack = packs?.find((p) => p.id === booking.packId);
  const cat = packRoomCategory(pack || booking.packName, booking.numPeople);
  const guestCount = booking.customerName.split(/\s*&\s*/).filter(Boolean).length;
  const expectedPackGuests = packGuestCount(pack);
  let count = Math.max(booking.numPeople || 1, expectedPackGuests, guestCount);
  if (cat === "double") {
    count = Math.max(2, count);
  }
  return count;
}

// ─── Bracelets ──────────────────────────────────────────────────────

export type BraceletCategory = "artist" | "hotel" | "fullpass" | "none";

/** Check if an invite, booking, or pack represents an artist entitled to an artist bracelet */
export function isArtistInviteOrBooking(
  item:
    | {
      packName?: string;
      notes?: string | null;
      customerName?: string;
      assignee?: string;
      packId?: string;
    }
    | null
    | undefined,
  packs?: Pack[],
): boolean {
  if (!item) return false;
  const pack = packs?.find((p) => p.id === item.packId || p.name === item.packName);
  const text = [
    item.packName || "",
    item.notes || "",
    item.customerName || "",
    item.assignee || "",
    pack?.name || "",
    pack?.category || "",
  ].join(" ");
  return /artist|artiste/i.test(text);
}

/** One bracelet per guest of a booking. Manual overrides (single value
 *  or JSON array per guest) win; otherwise automatic:
 *  - If it's an invite: only artists receive artist bracelets; other invites default to none unless assigned.
 *  - Regular room packs -> hotel bracelet
 *  - Regular pass packs -> full pass */
export function guestBracelets(booking: Booking, packs: Pack[]): BraceletCategory[] {
  const count = Math.max(bookingPeopleCount(booking, packs), booking.numPeople || 1);
  const pack = packs.find((p) => p.id === booking.packId);
  const isInvite =
    booking.source === "invite" || Boolean(booking.inviteId) || Boolean(booking.inviteCode);
  const isArtist = isArtistInviteOrBooking(booking, packs);

  let def: BraceletCategory = "none";
  if (isArtist) {
    def = "artist";
  } else if (
    isTourismBooking(booking) ||
    packRoomCategory(pack || booking.packName, booking.numPeople) === "excursion"
  ) {
    def = "none";
  } else {
    def =
      packRoomCategory(pack || booking.packName, booking.numPeople) === "fullpass"
        ? "fullpass"
        : "hotel";
  }

  let overrides: Array<BraceletCategory | null> = [];
  if (booking.bracelet) {
    try {
      const parsed = JSON.parse(booking.bracelet);
      overrides = Array.isArray(parsed) ? parsed : [];
    } catch {
      // legacy single value applies to every guest
      overrides = Array(count).fill(booking.bracelet as BraceletCategory);
    }
  }
  return Array.from({ length: count }, (_, i) => overrides[i] ?? def);
}

/** Set one guest's bracelet; the whole per-guest array is persisted and synchronized with guestDetails. */
export async function setGuestBracelet(
  booking: Booking,
  guestIndex: number,
  value: BraceletCategory,
  packs: Pack[],
): Promise<void> {
  const arr = guestBracelets(booking, packs);
  arr[guestIndex] = value;

  const details = parseGuestDetails(booking.guestDetails);
  while (details.length <= guestIndex) {
    details.push({});
  }
  details[guestIndex] = {
    ...details[guestIndex],
    isArtist: value === "artist",
  };

  await updateBooking(booking.id, {
    bracelet: JSON.stringify(arr),
    guestDetails: JSON.stringify(details),
  });
}

/** Has each guest of the booking received their bracelet? */
export function guestBraceletsGiven(booking: Booking): boolean[] {
  const count = Math.max(1, booking.numPeople || 1);
  let given: boolean[] = [];
  if (booking.braceletGiven) {
    try {
      const parsed = JSON.parse(booking.braceletGiven);
      if (Array.isArray(parsed)) given = parsed.map(Boolean);
    } catch {
      /* treat as none given */
    }
  }
  return Array.from({ length: count }, (_, i) => given[i] ?? false);
}

/** True when the bracelet_given column exists (supabase/bracelet-given.sql). */
export async function braceletGivenColumnReady(): Promise<boolean> {
  return cachedSchemaProbe("bookings:bracelet_given", async () => {
    const { error } = await supabase!.from("bookings").select("bracelet_given").limit(1);
    return !error;
  });
}

/** True when the room_number column exists (supabase/room-number.sql). */
export async function roomNumberColumnReady(): Promise<boolean> {
  return cachedSchemaProbe("bookings:room_number", async () => {
    const { error } = await supabase!.from("bookings").select("room_number").limit(1);
    return !error;
  });
}

/** Set (or clear) the real hotel room number of a booking. */
export async function updateBookingRoomNumber(
  id: string,
  roomNumber: string | null,
): Promise<void> {
  const value = roomNumber?.trim() || null;
  const before = await getBookingById(id);
  if (useDb() && !isLocalId(id)) {
    const { error } = await supabase!.from("bookings").update({ room_number: value }).eq("id", id);
    if (error) {
      warn("updateBookingRoomNumber", error);
      if (/room_number/i.test(error.message ?? "")) {
        throw new Error(
          "The room_number column doesn't exist yet — run supabase/room-number.sql in the Supabase SQL Editor.",
        );
      }
      throw new Error(error.message || "Could not save the room number.");
    }
    invalidateAdminCache(["bookings"]);
    await recordAdminAction({
      action: "update",
      section: "Hotel",
      entityId: id,
      entityLabel: before ? bookingAuditLabel(before) : id,
      summary: `${value ? `Assigned room ${value} to` : "Cleared the room for"} ${before?.customerName || "a client"}`,
      before,
      after: before ? { ...before, roomNumber: value } : { roomNumber: value },
      changes: { roomNumber: value },
    });
    return;
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const idx = bookings.findIndex((b) => b.id === id);
  if (idx !== -1) {
    bookings[idx] = { ...bookings[idx], roomNumber: value };
    writeStore(BOOKINGS_KEY, bookings);
    await recordAdminAction({
      action: "update",
      section: "Hotel",
      entityId: id,
      entityLabel: bookingAuditLabel(bookings[idx]),
      summary: `${value ? `Assigned room ${value} to` : "Cleared the room for"} ${bookings[idx].customerName}`,
      before,
      after: bookings[idx],
      changes: { roomNumber: value },
    });
  }
}

export interface RoomTypeOption {
  id: string;
  label: string;
  capacity?: number;
}

export const ROOM_TYPES: RoomTypeOption[] = [
  { id: "Vue sur mer", label: "Vue sur mer", capacity: 60 },
  { id: "Vue sur piscine", label: "Vue sur piscine", capacity: 60 },
  { id: "Vue normal", label: "Vue normal", capacity: 60 },
  { id: "Twin normal", label: "Twin normal", capacity: 50 },
  { id: "Twin vue sur mer", label: "Twin vue sur mer", capacity: 30 },
  { id: "Triple", label: "Triple", capacity: 14 },
  { id: "Duplexe junior", label: "Duplexe junior", capacity: 19 },
  { id: "Duplexe senior", label: "Duplexe senior", capacity: 2 },
];

/** True when the room_type column exists (supabase/room-type.sql). */
export async function roomTypeColumnReady(): Promise<boolean> {
  return cachedSchemaProbe("bookings:room_type", async () => {
    const { error } = await supabase!.from("bookings").select("room_type").limit(1);
    return !error;
  });
}

/** Set (or clear) the hotel room type of a booking. */
export async function updateBookingRoomType(id: string, roomType: string | null): Promise<void> {
  const value = roomType?.trim() || null;
  const before = await getBookingById(id);
  if (useDb() && !isLocalId(id)) {
    const { error } = await supabase!.from("bookings").update({ room_type: value }).eq("id", id);
    if (error) {
      warn("updateBookingRoomType", error);
      if (/room_type/i.test(error.message ?? "")) {
        throw new Error(
          "The room_type column doesn't exist yet — run supabase/room-type.sql in the Supabase SQL Editor.",
        );
      }
      throw new Error(error.message || "Could not save the room type.");
    }
    invalidateAdminCache(["bookings"]);
    await recordAdminAction({
      action: "update",
      section: "Hotel",
      entityId: id,
      entityLabel: before ? bookingAuditLabel(before) : id,
      summary: `Changed the room type for ${before?.customerName || "a client"}`,
      before,
      after: before ? { ...before, roomType: value } : { roomType: value },
      changes: { roomType: value },
    });
    return;
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const idx = bookings.findIndex((b) => b.id === id);
  if (idx !== -1) {
    bookings[idx] = { ...bookings[idx], roomType: value };
    writeStore(BOOKINGS_KEY, bookings);
    await recordAdminAction({
      action: "update",
      section: "Hotel",
      entityId: id,
      entityLabel: bookingAuditLabel(bookings[idx]),
      summary: `Changed the room type for ${bookings[idx].customerName}`,
      before,
      after: bookings[idx],
      changes: { roomType: value },
    });
  }
}

export interface GuestDetail {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  country?: string;
  origin?: "morocco" | "international";
  notes?: string;
  checkedIn?: boolean;
  checkedInAt?: string;
  isArtist?: boolean;
}

export interface ClientGuest {
  id: string;
  bookingId: string;
  guestIndex: number;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string;
  origin: "morocco" | "international";
  country: string;
  ticketCode: string;
  packName: string;
  roomNumber?: string | null;
  roomType?: string | null;
  status: BookingStatus;
  collaboratorName?: string;
  notes?: string;
  createdAt: string;
  checkedIn?: boolean;
  checkedInAt?: string;
  arrivalDate?: string | null;
  departureDate?: string | null;
  isArtist: boolean;
  braceletCategory?: BraceletCategory;
}

/** True when the guest_details column exists (supabase/guest-details.sql). */
export async function guestDetailsColumnReady(): Promise<boolean> {
  return cachedSchemaProbe("bookings:guest_details", async () => {
    const { error } = await supabase!.from("bookings").select("guest_details").limit(1);
    return !error;
  });
}

/** Set (or update) the per-guest details JSON of a booking. */
export async function updateBookingGuestDetails(
  id: string,
  guestDetails: string | null,
): Promise<void> {
  const value = guestDetails?.trim() || null;
  const before = await getBookingById(id);
  if (useDb() && !isLocalId(id)) {
    const { error } = await supabase!
      .from("bookings")
      .update({ guest_details: value })
      .eq("id", id);
    if (error) {
      warn("updateBookingGuestDetails", error);
      if (/guest_details/i.test(error.message ?? "")) {
        throw new Error(
          "The guest_details column doesn't exist yet — run supabase/guest-details.sql in the Supabase SQL Editor.",
        );
      }
      throw new Error(error.message || "Could not save guest details.");
    }
    invalidateAdminCache(["bookings"]);
    await recordAdminAction({
      action: "update",
      section: "Clients",
      entityId: id,
      entityLabel: before ? bookingAuditLabel(before) : id,
      summary: `Updated guest details for ${before?.customerName || "a client"}`,
      before,
      after: before ? { ...before, guestDetails: value } : { guestDetails: value },
      changes: { guestDetails: value },
    });
    return;
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const idx = bookings.findIndex((b) => b.id === id);
  if (idx !== -1) {
    bookings[idx] = { ...bookings[idx], guestDetails: value };
    writeStore(BOOKINGS_KEY, bookings);
    await recordAdminAction({
      action: "update",
      section: "Clients",
      entityId: id,
      entityLabel: bookingAuditLabel(bookings[idx]),
      summary: `Updated guest details for ${bookings[idx].customerName}`,
      before,
      after: bookings[idx],
      changes: { guestDetails: value },
    });
  }
}

/** Parse per-guest details array stored in guestDetails JSON. */
export function parseGuestDetails(raw?: string | null): GuestDetail[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Extracts every individual client guest from all bookings, merging per-guest overrides. */
export function getClients(
  bookings: Booking[],
  packs: Pack[] = [],
  collaborators: Collaborator[] = [],
): ClientGuest[] {
  const clients: ClientGuest[] = [];
  const collabById = new Map<string, Collaborator>();
  for (const c of collaborators) collabById.set(c.id, c);
  const createdMsByBooking = new Map<string, number>();

  for (const b of bookings) {
    if (b.status === "declined") continue;
    const count = bookingPeopleCount(b, packs);
    const overrides = parseGuestDetails(b.guestDetails);
    const partner = b.collaboratorId ? collabById.get(b.collaboratorId) : undefined;
    const names = b.customerName
      .split(/\s*&\s*/)
      .map((g) => g.trim())
      .filter(Boolean);

    const defaultOrigin = guestOrigin(b);
    createdMsByBooking.set(b.id, Date.parse(b.createdAt) || 0);
    const bracelets = guestBracelets(b, packs);
    const artistBooking = isArtistInviteOrBooking(b, packs);

    for (let gi = 0; gi < count; gi++) {
      const ov = overrides[gi] ?? {};
      const rawName = (names[gi] ?? names[0] ?? b.customerName).trim();
      const parts = rawName.split(/\s+/);

      const firstName = ov.firstName !== undefined ? ov.firstName : (parts[0] ?? "");
      const lastName = ov.lastName !== undefined ? ov.lastName : parts.slice(1).join(" ");
      const fullName = `${firstName} ${lastName}`.trim() || rawName;

      const email = ov.email !== undefined ? ov.email : gi === 0 ? b.email : "";
      const phone = ov.phone !== undefined ? ov.phone : gi === 0 ? b.phone : "";
      const country = ov.country !== undefined ? ov.country : b.country || "";
      const origin: "morocco" | "international" = ov.origin
        ? ov.origin
        : country
          ? /morocco|maroc|المغرب/i.test(country)
            ? "morocco"
            : "international"
          : defaultOrigin === "international"
            ? "international"
            : "morocco";
      const checkedIn = ov.checkedIn !== undefined ? Boolean(ov.checkedIn) : b.status === "checked-in";
      const checkedInAt = ov.checkedInAt || (b.status === "checked-in" ? b.createdAt : undefined);
      const notes = ov.notes !== undefined ? ov.notes : gi === 0 ? b.notes || "" : "";

      const guestBracelet = bracelets[gi] || "none";
      const isArtist =
        guestBracelet === "artist"
          ? true
          : ov.isArtist !== undefined
            ? Boolean(ov.isArtist)
            : artistBooking;

      clients.push({
        id: `${b.id}-${gi}`,
        bookingId: b.id,
        guestIndex: gi,
        firstName,
        lastName,
        fullName,
        email,
        phone,
        origin,
        country: country || (origin === "morocco" ? "Morocco" : "Étranger"),
        ticketCode: b.ticketCode,
        packName: b.packName,
        roomNumber: b.roomNumber,
        roomType: b.roomType,
        status: b.status,
        collaboratorName: partner ? `${partner.name} (${partner.code})` : "Direct",
        notes,
        createdAt: b.createdAt,
        checkedIn,
        checkedInAt,
        arrivalDate: b.arrivalDate,
        departureDate: b.departureDate,
        isArtist,
        braceletCategory: guestBracelet,
      });
    }
  }

  return clients.sort(
    (a, b) => (createdMsByBooking.get(b.bookingId) ?? 0) - (createdMsByBooking.get(a.bookingId) ?? 0),
  );
}

/** Explicitly mark or unmark a client guest as an Artist, updating guest details and bracelet */
export async function setClientArtistStatus(
  booking: Booking,
  guestIndex: number,
  isArtist: boolean,
  packs: Pack[] = [],
): Promise<Booking | null> {
  const details = parseGuestDetails(booking.guestDetails);
  while (details.length <= guestIndex) {
    details.push({});
  }
  details[guestIndex] = {
    ...details[guestIndex],
    isArtist,
  };

  const braceletArr = guestBracelets(booking, packs);
  if (isArtist) {
    braceletArr[guestIndex] = "artist";
  } else if (braceletArr[guestIndex] === "artist") {
    const pack = packs.find((p) => p.id === booking.packId);
    const cat = packRoomCategory(pack || booking.packName, booking.numPeople);
    braceletArr[guestIndex] =
      isTourismBooking(booking) || cat === "excursion"
        ? "none"
        : cat === "fullpass"
          ? "fullpass"
          : "hotel";
  }

  const saved = await updateBooking(booking.id, {
    guestDetails: JSON.stringify(details),
    bracelet: JSON.stringify(braceletArr),
  });

  return saved;
}

/** Toggle one guest's "bracelet received" flag. */
export async function setGuestBraceletGiven(
  booking: Booking,
  guestIndex: number,
  given: boolean,
): Promise<void> {
  const arr = guestBraceletsGiven(booking);
  arr[guestIndex] = given;
  const value = JSON.stringify(arr);
  if (useDb() && !isLocalId(booking.id)) {
    const { error } = await supabase!
      .from("bookings")
      .update({ bracelet_given: value })
      .eq("id", booking.id);
    if (error) {
      warn("setGuestBraceletGiven", error);
      if (/bracelet_given/i.test(error.message ?? "")) {
        throw new Error(
          "The bracelet_given column doesn't exist yet — run supabase/bracelet-given.sql in the Supabase SQL Editor.",
        );
      }
      throw new Error(error.message || "Could not save the bracelet status.");
    }
    invalidateAdminCache(["bookings"]);
    await recordAdminAction({
      action: "status",
      section: "Bracelets",
      entityId: booking.id,
      entityLabel: bookingAuditLabel(booking),
      summary: `${given ? "Marked" : "Unmarked"} bracelet as given for guest ${guestIndex + 1} of ${booking.customerName}`,
      before: booking,
      after: { ...booking, braceletGiven: value },
      changes: { guestIndex, given },
    });
    return;
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const idx = bookings.findIndex((b) => b.id === booking.id);
  if (idx !== -1) {
    bookings[idx] = { ...bookings[idx], braceletGiven: value };
    writeStore(BOOKINGS_KEY, bookings);
    await recordAdminAction({
      action: "status",
      section: "Bracelets",
      entityId: booking.id,
      entityLabel: bookingAuditLabel(booking),
      summary: `${given ? "Marked" : "Unmarked"} bracelet as given for guest ${guestIndex + 1} of ${booking.customerName}`,
      before: booking,
      after: bookings[idx],
      changes: { guestIndex, given },
    });
  }
}

/** True when the bracelet column exists (supabase/bracelets.sql). */
export async function braceletColumnReady(): Promise<boolean> {
  return cachedSchemaProbe("bookings:bracelet", async () => {
    const { error } = await supabase!.from("bookings").select("bracelet").limit(1);
    return !error;
  });
}

/** Set (or clear with null) a booking's raw bracelet value. */
export async function updateBookingBracelet(id: string, bracelet: string | null): Promise<void> {
  const before = await getBookingById(id);
  if (useDb() && !isLocalId(id)) {
    const { error } = await supabase!.from("bookings").update({ bracelet }).eq("id", id);
    if (error) {
      warn("updateBookingBracelet", error);
      if (/bracelet/i.test(error.message ?? "")) {
        throw new Error(
          "The bracelet column doesn't exist yet — run supabase/bracelets.sql in the Supabase SQL Editor.",
        );
      }
      throw new Error(error.message || "Could not save the bracelet category.");
    }
    invalidateAdminCache(["bookings"]);
    await recordAdminAction({
      action: "update",
      section: "Bracelets",
      entityId: id,
      entityLabel: before ? bookingAuditLabel(before) : id,
      summary: `Changed bracelet category for ${before?.customerName || "a client"}`,
      before,
      after: before ? { ...before, bracelet } : { bracelet },
      changes: { bracelet },
    });
    return;
  }
  const bookings = readStore<Booking>(BOOKINGS_KEY);
  const idx = bookings.findIndex((b) => b.id === id);
  if (idx !== -1) {
    bookings[idx] = { ...bookings[idx], bracelet };
    writeStore(BOOKINGS_KEY, bookings);
    await recordAdminAction({
      action: "update",
      section: "Bracelets",
      entityId: id,
      entityLabel: bookingAuditLabel(bookings[idx]),
      summary: `Changed bracelet category for ${bookings[idx].customerName}`,
      before,
      after: bookings[idx],
      changes: { bracelet },
    });
  }
}

/** Money kept per currency — never converted, so euro sales and dirham
 *  sales stay separate and honest. */
export interface Money {
  eur: number;
  mad: number;
}

export const emptyMoney = (): Money => ({ eur: 0, mad: 0 });

export const addMoney = (a: Money, b: Money): Money => ({
  eur: a.eur + b.eur,
  mad: a.mad + b.mad,
});

/** A pack's price in its own currency. */
export function packPrice(pack: Pack | undefined): {
  amount: number;
  currency: CommissionCurrency;
} {
  if (!pack) return { amount: 0, currency: "EUR" };
  const amount = parseInt(pack.price, 10) || 0;
  return {
    amount,
    currency: /mad|dh/i.test(pack.currency ?? "") ? "MAD" : "EUR",
  };
}

/** The per-person price a given seller charges for a pack:
 *  - through a Moroccan (dirham) partner → the pack's MAD partner price, if set
 *  - through a euro partner → the pack's EUR partner price, if set
 *  - otherwise (public website, or no partner price set) → the public price.
 *  The result is what gets locked on the booking at creation. */
export function packPriceFor(
  pack:
    | {
      price: string;
      currency?: string;
      partnerPriceEur?: number | null;
      partnerPriceMad?: number | null;
    }
    | null
    | undefined,
  partner?: Collaborator | null,
): { amount: number; currency: CommissionCurrency } {
  const base = packPrice((pack ?? undefined) as Pack | undefined);
  if (!pack || !partner) return base;
  if (partnerCurrency(partner) === "MAD") {
    if (pack.partnerPriceMad != null && pack.partnerPriceMad >= 0)
      return { amount: pack.partnerPriceMad, currency: "MAD" };
    return base;
  }
  if (pack.partnerPriceEur != null && pack.partnerPriceEur >= 0)
    return { amount: pack.partnerPriceEur, currency: "EUR" };
  return base;
}

/** The per-person price a booking was sold at: the price locked on the
 *  booking when it was created, or, for legacy rows without one, the
 *  pack's current price. Always use this instead of packPrice() when a
 *  booking is involved, so later price increases never touch old sales. */
export function bookingUnitPrice(
  booking: Pick<Booking, "unitPrice" | "priceCurrency">,
  pack?: Pack | null,
): { amount: number; currency: CommissionCurrency } {
  if (booking.unitPrice != null && booking.unitPrice >= 0) {
    return {
      amount: booking.unitPrice,
      currency: booking.priceCurrency ?? packPrice(pack ?? undefined).currency,
    };
  }
  return packPrice(pack ?? undefined);
}

/** "€1,234" or "1,234 MAD" */
export function formatMoney(value: number, currency: CommissionCurrency = "EUR"): string {
  const n = value.toLocaleString();
  return currency === "MAD" ? `${n} MAD` : `€${n}`;
}

/** "€1,234", "8,250 MAD", "€1,234 + 8,250 MAD" or "€0" — never converts. */
export function formatMoneyPair(m: Money): string {
  const parts: string[] = [];
  if (m.eur) parts.push(formatMoney(m.eur, "EUR"));
  if (m.mad) parts.push(formatMoney(m.mad, "MAD"));
  return parts.length ? parts.join(" + ") : "€0";
}

/** Rate used only to state a partner's figures in THEIR currency
 *  (a euro partner sees euros, a dirham partner sees dirhams).
 *  Edit this single value if the rate moves. */
export const EUR_TO_MAD = 10;

/** The one currency a partner is accounted in — the currency of their
 *  commission deal. All their amounts are shown in it. */
export function partnerCurrency(c: Collaborator): CommissionCurrency {
  return c.commissionCurrency ?? "EUR";
}

/** Express a per-currency amount as a single figure in one currency. */
export function moneyIn(m: Money, currency: CommissionCurrency): number {
  const value = currency === "MAD" ? m.mad + m.eur * EUR_TO_MAD : m.eur + m.mad / EUR_TO_MAD;
  return Math.round(value * 100) / 100;
}

/** A partner's amount, written in their own currency: "300 MAD" / "€750". */
export function formatForPartner(m: Money, c: Collaborator): string {
  const cur = partnerCurrency(c);
  return formatMoney(moneyIn(m, cur), cur);
}

/** Per-person rate for one pack category, falling back to the general amount. */
export function perPersonRate(c: Collaborator, cat: PackRoomCategory): number {
  const v =
    cat === "double"
      ? c.commissionDouble
      : cat === "single"
        ? c.commissionSingle
        : cat === "special"
          ? (c.commissionDouble ?? c.commissionSingle ?? c.commissionFullpass)
          : c.commissionFullpass;
  return v ?? c.commission ?? 0;
}

/** Human label of a collaborator's deal: "10%", "50 MAD / person" or the
 *  split rates when they differ per category. */
export function commissionLabel(c: Collaborator): string {
  if ((c.commissionType ?? "percent") === "per_person") {
    const cur = c.commissionCurrency ?? "EUR";
    const d = perPersonRate(c, "double");
    const s = perPersonRate(c, "single");
    const f = perPersonRate(c, "fullpass");
    if (d === s && s === f) return `${formatMoney(d, cur)} / person`;
    return `${formatMoney(d, cur)} double · ${formatMoney(s, cur)} single · ${formatMoney(f, cur)} full pass`;
  }
  return `${c.commission ?? 0}%`;
}

/** Commission earned by a collaborator over the given bookings.
 *  Basis: non-declined bookings that came through their link (free
 *  invite tickets don't pay commission).
 *  - percent:    % of the € sales value
 *  - per_person: fixed amount × number of people, in € or MAD
 *
 *  When the collaborator has a mission (missionGoal > 0), their FIRST
 *  sales only fill the mission — no commission on them. Commission
 *  starts on the bookings that come after the goal is reached. A
 *  booking that crosses the goal line is consumed by the mission. */
export function isTourismBooking(b: Pick<Booking, "packId" | "packName">): boolean {
  if (!b) return false;
  const pid = (b.packId || "").toLowerCase();
  if (
    pid.startsWith("tour-") ||
    pid.includes("tour") ||
    pid.includes("excursion") ||
    pid.includes("tourism")
  )
    return true;
  if (pid.includes("asilah") || pid.includes("asella")) return true;
  if (pid.includes("chefchaouen") || pid.includes("chaouen") || pid.includes("chawan")) return true;

  const name = (b.packName || "").toLowerCase();
  if (
    name.includes("tourism") ||
    name.includes("excursion") ||
    name.includes("tourisme") ||
    name.includes("visite")
  )
    return true;
  if (name.includes("asilah") || name.includes("asella")) return true;
  if (name.includes("chefchaouen") || name.includes("chawan") || name.includes("chaouen"))
    return true;
  if (name.includes("tangier") || name.includes("tanger")) {
    if (
      !name.includes("solazur") &&
      !name.includes("hotel") &&
      !name.includes("room") &&
      !name.includes("chambre") &&
      !name.includes("pack") &&
      !name.includes("pass") &&
      !name.includes("festival")
    ) {
      return true;
    }
  }
  return false;
}

/** A standalone transfer request. Pack reservations that historically included
 * a transfer are deliberately not classified here so their festival pack still
 * counts normally; only the transfer add-on is ignored by partner accounting. */
export function isTransferBooking(
  b: Pick<Booking, "packId" | "packName" | "needsTransfer" | "transferType">,
): boolean {
  if (!b) return false;
  const value = `${b.packId || ""} ${b.packName || ""}`.toLowerCase();
  return (
    /navette|shuttle\s*transfer|transfer\s*shuttle|transfert\s*(seul|standalone)/i.test(value) ||
    (!b.packId && !!(b.needsTransfer || b.transferType) && /transfer|navette|shuttle/i.test(value))
  );
}

export interface CollaboratorMissionProgress {
  goal: number;
  participants: number;
  creditedParticipants: number;
  remaining: number;
  percent: number;
  complete: boolean;
  reward: Money;
}

/** Mission progress and the reward unlocked by qualifying festival sales.
 * Invites, excursions, transfers and non-confirmed bookings never advance a mission. */
export function collaboratorMissionProgress(
  collaborator: Collaborator,
  bookings: Booking[],
): CollaboratorMissionProgress {
  const goal = Math.max(0, Number(collaborator.missionGoal) || 0);
  const participants = bookings
    .filter(
      (booking) =>
        booking.collaboratorId === collaborator.id &&
        isConfirmedBooking(booking) &&
        booking.source !== "invite" &&
        !isTourismBooking(booking) &&
        packRoomCategory(booking.packName, booking.numPeople) !== "excursion" &&
        !isTransferBooking(booking),
    )
    .reduce((sum, booking) => sum + (booking.numPeople || 1), 0);
  const creditedParticipants = Math.min(goal, participants);
  const remaining = Math.max(0, goal - participants);
  const percent = goal ? Math.min(100, Math.round((creditedParticipants / goal) * 100)) : 0;
  const complete = goal > 0 && participants >= goal;
  const rewardAmount = complete ? Math.max(0, Number(collaborator.missionReward) || 0) : 0;
  const reward: Money =
    collaborator.missionCurrency === "MAD"
      ? { eur: 0, mad: rewardAmount }
      : { eur: rewardAmount, mad: 0 };

  return {
    goal,
    participants,
    creditedParticipants,
    remaining,
    percent,
    complete,
    reward,
  };
}

export interface CollaboratorCommissionOptions {
  /** Disable only for per-reservation display rows; the reward belongs to the overall account. */
  includeMissionReward?: boolean;
  /** Filter by booking confirmation status: "confirmed" (default), "pending", or "all" */
  statusFilter?: "confirmed" | "pending" | "all";
}

export function getTourismPrice(tourIdOrName: string | null | undefined): number {
  if (!tourIdOrName) return 15;
  const s = tourIdOrName.toLowerCase();
  if (s.includes("chefchaouen") || s.includes("chawan") || s.includes("chaouen")) {
    return 30;
  }
  if (s.includes("asilah") || s.includes("asella")) {
    return 25;
  }
  if (s.includes("tangier") || s.includes("tanger")) {
    return 15;
  }
  return 15; // Tangier fallback
}

export function normalizePhone(phone: string | null | undefined): string {
  if (!phone) return "";
  return phone.replace(/\D/g, "");
}

const normalizeIdentityPart = (value: string | null | undefined): string =>
  (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

/** Strict festival-ticket lookup for public forms. All three identity fields
 * must belong to the same guest; email-only or partial-name matches are rejected. */
export async function findFestivalBookingByIdentity(query: {
  firstName: string;
  lastName: string;
  email: string;
}): Promise<Booking | undefined> {
  const firstName = normalizeIdentityPart(query.firstName);
  const lastName = normalizeIdentityPart(query.lastName);
  const email = normalizeIdentityPart(query.email);
  if (!firstName || !lastName || !email.includes("@")) return undefined;

  const bookings = await getBookings();
  const festivalBookings = bookings.filter(
    (booking) =>
      !isTourismBooking(booking) && !isTransferBooking(booking) && booking.status !== "declined",
  );

  return festivalBookings.find((booking) => {
    const names = booking.customerName
      .split(/\s*&\s*/)
      .map((name) => name.trim())
      .filter(Boolean);
    const details = parseGuestDetails(booking.guestDetails);
    const count = Math.max(1, booking.numPeople || 1, names.length, details.length);

    return Array.from({ length: count }).some((_, index) => {
      const detail = details[index] ?? {};
      const rawName = names[index] || names[0] || "";
      const parts = rawName.split(/\s+/);
      const candidateFirstName = detail.firstName ?? parts[0] ?? "";
      const candidateLastName = detail.lastName ?? parts.slice(1).join(" ");
      const candidateEmail = detail.email ?? (index === 0 ? booking.email : "");

      return (
        normalizeIdentityPart(candidateFirstName) === firstName &&
        normalizeIdentityPart(candidateLastName) === lastName &&
        normalizeIdentityPart(candidateEmail) === email
      );
    });
  });
}

export async function findMatchingFestivalBooking(query: {
  ticketCode?: string | null;
  phone?: string | null;
  email?: string | null;
  name?: string | null;
}): Promise<Booking | undefined> {
  const bookings = await getBookings();
  const festivalBookings = bookings.filter(
    (b) => !isTourismBooking(b) && !isTransferBooking(b) && b.status !== "declined",
  );

  const cleanCode = (query.ticketCode || "").trim().toUpperCase().replace(/^#/, "");
  const cleanPhone = normalizePhone(query.phone);
  const cleanEmail = (query.email || "").trim().toLowerCase();
  const cleanName = (query.name || "").trim().toLowerCase();

  // 0. Match by ticket code
  if (cleanCode.length >= 4) {
    const byCode = festivalBookings.find((b) => {
      const bCode = (b.ticketCode || "").trim().toUpperCase();
      return bCode === cleanCode || bCode.includes(cleanCode) || cleanCode.includes(bCode);
    });
    if (byCode) return byCode;
  }

  // 1. Match by phone (last 8 digits)
  if (cleanPhone.length >= 6) {
    const last8 = cleanPhone.slice(-8);
    const byPhone = festivalBookings.find((b) => {
      const bPhone = normalizePhone(b.phone);
      if (bPhone.length < 6) return false;
      return bPhone.endsWith(last8) || last8.endsWith(bPhone.slice(-8));
    });
    if (byPhone) return byPhone;
  }

  // 2. Match by email
  if (cleanEmail && cleanEmail.includes("@")) {
    const byEmail = festivalBookings.find(
      (b) => (b.email || "").trim().toLowerCase() === cleanEmail,
    );
    if (byEmail) return byEmail;
  }

  // 3. Match by name & name tokens
  if (cleanName && cleanName.length >= 3) {
    const queryTokens = cleanName.split(/[\s,&+]+/).filter((w) => w.length >= 3);
    const isStrongNameMatch = (candidate: string) => {
      const normalized = candidate.trim().toLowerCase();
      if (normalized === cleanName) return true;
      const candidateTokens = normalized.split(/[\s,&+]+/).filter((w) => w.length >= 3);
      const sharedCount = queryTokens.filter((token) => candidateTokens.includes(token)).length;
      const shorterLength = Math.min(queryTokens.length, candidateTokens.length);
      return shorterLength >= 2 && sharedCount === shorterLength;
    };
    const byName = festivalBookings.find((b) => {
      const bName = (b.customerName || "").trim().toLowerCase();
      if (isStrongNameMatch(bName)) return true;

      if (b.guestDetails) {
        try {
          const guests = JSON.parse(b.guestDetails);
          if (Array.isArray(guests)) {
            return guests.some((g) => {
              const fullName = `${g.firstName || ""} ${g.lastName || ""}`.trim().toLowerCase();
              return isStrongNameMatch(fullName);
            });
          }
        } catch { }
      }
      return false;
    });
    if (byName) return byName;
  }

  return undefined;
}

/** Commission earned by a collaborator over the given bookings.
 *  - Tourism bookings earn a fixed €5 per person/ticket.
 *  - Festival Pack bookings earn their configured rate (% or per person).
 */
export function collaboratorCommission(
  c: Collaborator,
  bookings: Booking[],
  packs: Pack[],
  discountCodes: DiscountCode[] = [],
  options: CollaboratorCommissionOptions = {},
): Money {
  const statusFilter = options.statusFilter ?? "confirmed";
  const mine = bookings
    .filter(
      (b) =>
        b.collaboratorId === c.id &&
        (statusFilter === "all"
          ? b.status !== "declined"
          : statusFilter === "pending"
            ? b.status === "pending"
            : isConfirmedBooking(b)) &&
        b.source !== "invite" &&
        !isTransferBooking(b),
    )
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const goal = c.missionGoal ?? 0;
  let missionPeopleConsumed = 0;
  const cur = c.commissionCurrency ?? "EUR";

  const baseCommission = mine.reduce((acc, b) => {
    const totalPeopleInBooking = b.numPeople || 1;

    // Special rule for Tourism Excursions: fixed €5 per person commission
    const pack = packs.find((x) => x.id === b.packId);
    if (isTourismBooking(b) || packRoomCategory(pack || b.packName, totalPeopleInBooking) === "excursion") {
      const commValue = 5 * totalPeopleInBooking;
      return { ...acc, eur: acc.eur + commValue };
    }

    // Determine how many people from this booking go to the mission vs earn commission
    let commissionablePeople = totalPeopleInBooking;
    if (goal > 0 && missionPeopleConsumed < goal) {
      const neededForMission = goal - missionPeopleConsumed;
      const consumedFromThisBooking = Math.min(totalPeopleInBooking, neededForMission);
      missionPeopleConsumed += consumedFromThisBooking;
      commissionablePeople = totalPeopleInBooking - consumedFromThisBooking;
    }

    if (commissionablePeople <= 0) {
      return acc; // All people in this booking were consumed by the mission
    }

    // Find discount code if used on this booking
    const disc = b.discountCode
      ? discountCodes.find(
        (d) =>
          d.code.toUpperCase() === b.discountCode?.toUpperCase() || d.id === b.discountCodeId,
      )
      : undefined;

    // Check if the discount code overrides collaborator commission (e.g. lowered to €10)
    if (disc && disc.commissionOverride != null) {
      const overrideVal = disc.commissionOverride;
      const type = disc.commissionType ?? "fixed";
      if (type === "percent") {
        const { amount, currency } = bookingUnitPrice(b, pack);
        const perPersonDiscount = (b.discountAmount || 0) / totalPeopleInBooking;
        const netPerPerson = Math.max(0, amount - perPersonDiscount);
        const saleValue = netPerPerson * commissionablePeople;
        const commValue = Math.round(saleValue * (overrideVal / 100) * 100) / 100;
        return currency === "MAD"
          ? { ...acc, mad: acc.mad + commValue }
          : { ...acc, eur: acc.eur + commValue };
      } else {
        // Fixed amount override (e.g., €10 per person)
        const commValue = Math.round(overrideVal * commissionablePeople * 100) / 100;
        return cur === "MAD"
          ? { ...acc, mad: acc.mad + commValue }
          : { ...acc, eur: acc.eur + commValue };
      }
    }

    // Standard collaborator commission calculation
    if ((c.commissionType ?? "percent") === "per_person") {
      const cat = packRoomCategory(pack || b.packName, totalPeopleInBooking);
      const rate = perPersonRate(c, cat);
      const amount = Math.round(rate * commissionablePeople * 100) / 100;
      return cur === "MAD" ? { ...acc, mad: acc.mad + amount } : { ...acc, eur: acc.eur + amount };
    } else {
      const pct = (c.commission ?? 0) / 100;
      const { amount, currency } = bookingUnitPrice(b, pack);
      const perPersonDiscount = (b.discountAmount || 0) / totalPeopleInBooking;
      const netPerPerson = Math.max(0, amount - perPersonDiscount);
      const value = netPerPerson * commissionablePeople;
      const commValue = Math.round(value * pct * 100) / 100;
      return currency === "MAD"
        ? { ...acc, mad: acc.mad + commValue }
        : { ...acc, eur: acc.eur + commValue };
    }
  }, emptyMoney());

  if (options.includeMissionReward === false) return baseCommission;
  return addMoney(baseCommission, collaboratorMissionProgress(c, bookings).reward);
}

/** Separate Tourism commission (€5/person in EUR) */
export function collaboratorTourismCommission(collaboratorId: string, bookings: Booking[]): number {
  return bookings
    .filter(
      (b) => b.collaboratorId === collaboratorId && isConfirmedBooking(b) && isTourismBooking(b),
    )
    .reduce((sum, b) => sum + (b.numPeople || 1) * 5, 0);
}

/** Separate Tourism revenue in EUR */
export function collaboratorTourismRevenue(collaboratorId: string, bookings: Booking[]): number {
  return bookings
    .filter(
      (b) => b.collaboratorId === collaboratorId && isConfirmedBooking(b) && isTourismBooking(b),
    )
    .reduce((sum, b) => {
      const unitPrice = getTourismPrice(b.packId || b.packName);
      return sum + unitPrice * (b.numPeople || 1);
    }, 0);
}

/** Separate Festival Pack commission */
export function collaboratorFestivalCommission(
  c: Collaborator,
  bookings: Booking[],
  packs: Pack[],
  discountCodes: DiscountCode[] = [],
  options: CollaboratorCommissionOptions = {},
): Money {
  const festivalBookings = bookings.filter((b) => !isTourismBooking(b) && !isTransferBooking(b));
  return collaboratorCommission(c, festivalBookings, packs, discountCodes, options);
}

/** Sum bookings by the currency their pack is actually priced in.
 *  Only confirmed bookings calculate price — pending/declined count as zero. */
function salesOf(bookings: Booking[], packs: Pack[]): Money {
  return bookings.reduce((acc, b) => {
    if (!isConfirmedBooking(b)) return acc;
    if (isTourismBooking(b)) {
      const unitPrice = getTourismPrice(b.packId || b.packName);
      const value = unitPrice * (b.numPeople || 1);
      return { ...acc, eur: acc.eur + value };
    }
    const { amount, currency } = bookingUnitPrice(
      b,
      packs.find((p) => p.id === b.packId),
    );
    const grossValue = amount * (b.numPeople || 1);
    const value = Math.max(0, grossValue - (b.discountAmount || 0));
    return currency === "MAD" ? { ...acc, mad: acc.mad + value } : { ...acc, eur: acc.eur + value };
  }, emptyMoney());
}

/** Sum pending bookings by the currency their pack is priced in. */
export function pendingSalesOf(bookings: Booking[], packs: Pack[]): Money {
  return bookings.reduce((acc, b) => {
    if (b.status !== "pending") return acc;
    if (isTourismBooking(b)) {
      const unitPrice = getTourismPrice(b.packId || b.packName);
      const value = unitPrice * (b.numPeople || 1);
      return { ...acc, eur: acc.eur + value };
    }
    const { amount, currency } = bookingUnitPrice(
      b,
      packs.find((p) => p.id === b.packId),
    );
    const grossValue = amount * (b.numPeople || 1);
    const value = Math.max(0, grossValue - (b.discountAmount || 0));
    return currency === "MAD" ? { ...acc, mad: acc.mad + value } : { ...acc, eur: acc.eur + value };
  }, emptyMoney());
}

/** Sales attributed to one collaborator, split by currency (never
 *  converted): confirmed, non-invite bookings × pack price. */
export function collaboratorRevenue(
  collaboratorId: string,
  bookings: Booking[],
  packs: Pack[],
): Money {
  return salesOf(
    bookings.filter(
      (b) =>
        b.collaboratorId === collaboratorId &&
        isConfirmedBooking(b) &&
        b.source !== "invite" &&
        !isTransferBooking(b),
    ),
    packs,
  );
}

export async function getCollaboratorStats(): Promise<CollaboratorStats[]> {
  const [collaborators, invites, bookings, packs, discountCodes] = await Promise.all([
    getCollaborators(),
    getInvites(),
    getBookings(),
    getPacks(),
    getDiscountCodes(),
  ]);
  return collaborators.map((c) => {
    const myInvites = invites.filter((i) => i.collaboratorId === c.id);
    const myConfirmedBookings = bookings.filter(
      (b) => b.collaboratorId === c.id && isConfirmedBooking(b) && !isTransferBooking(b),
    );
    const myPendingBookings = bookings.filter(
      (b) => b.collaboratorId === c.id && b.status === "pending" && !isTransferBooking(b),
    );
    const myNonDeclined = bookings.filter(
      (b) => b.collaboratorId === c.id && b.status !== "declined" && !isTransferBooking(b),
    );

    const revenue = salesOf(
      myConfirmedBookings.filter((b) => b.source !== "invite"),
      packs,
    );
    const pendingRevenue = pendingSalesOf(
      myPendingBookings.filter((b) => b.source !== "invite"),
      packs,
    );

    const earned = collaboratorCommission(c, bookings, packs, discountCodes);
    const pendingEarned = collaboratorCommission(c, bookings, packs, discountCodes, {
      statusFilter: "pending",
      includeMissionReward: false,
    });

    const catOf = (b: Booking) => {
      const p = packs.find((x) => x.id === b.packId);
      return packRoomCategory(p || b.packName, b.numPeople);
    };
    const isExcursion = (b: Booking) => isTourismBooking(b) || catOf(b) === "excursion";

    const myFestivalConfirmed = myConfirmedBookings.filter((b) => !isExcursion(b));
    const myFestivalPending = myPendingBookings.filter((b) => !isExcursion(b));
    const myFestivalNonDeclined = myNonDeclined.filter((b) => !isExcursion(b));

    const myExcursionConfirmed = myConfirmedBookings.filter(isExcursion);
    const myExcursionPending = myPendingBookings.filter(isExcursion);
    const myExcursionNonDeclined = myNonDeclined.filter(isExcursion);

    // Detailed passes breakdown (standalone festival passes only — never excursions or hotel rooms)
    const passDetailsMap = new Map<
      string,
      {
        packName: string;
        packId?: string;
        confirmedCount: number;
        pendingCount: number;
        totalCount: number;
        revenueEur: number;
        revenueMad: number;
      }
    >();

    for (const b of myFestivalNonDeclined) {
      const isPass = catOf(b) === "fullpass";

      if (isPass) {
        const p = packs.find((x) => x.id === b.packId);
        const rawName = p?.name || (b.packName ? b.packName.split("—")[0].split("-")[0].trim() : "") || "Pass";
        const count = b.numPeople || 1;
        const isConf = isConfirmedBooking(b);
        const isPend = b.status === "pending";

        const entry = passDetailsMap.get(rawName) || {
          packName: rawName,
          packId: p?.id,
          confirmedCount: 0,
          pendingCount: 0,
          totalCount: 0,
          revenueEur: 0,
          revenueMad: 0,
        };

        if (isConf) {
          entry.confirmedCount += count;
        } else if (isPend) {
          entry.pendingCount += count;
        }
        entry.totalCount += count;

        const { amount, currency } = bookingUnitPrice(b, p);
        const grossValue = amount * count;
        const val = Math.max(0, grossValue - (b.discountAmount || 0));
        if (currency === "MAD") {
          entry.revenueMad += val;
        } else {
          entry.revenueEur += val;
        }

        passDetailsMap.set(rawName, entry);
      }
    }

    const passesDetail = Array.from(passDetailsMap.values()).sort(
      (a, b) => b.totalCount - a.totalCount,
    );
    const allPassesCount = passesDetail.reduce((s, p) => s + p.totalCount, 0);
    const pendingPassesCount = passesDetail.reduce((s, p) => s + p.pendingCount, 0);

    // Detailed excursions breakdown (kept separate from festival tickets and passes)
    const excursionDetailsMap = new Map<
      string,
      {
        tourName: string;
        confirmedCount: number;
        pendingCount: number;
        totalCount: number;
      }
    >();

    for (const b of myExcursionNonDeclined) {
      let rawName = b.packName || "Excursion";
      if (rawName.toLowerCase().includes("asilah") || rawName.toLowerCase().includes("asella")) {
        rawName = "Asilah";
      } else if (rawName.toLowerCase().includes("chefchaouen") || rawName.toLowerCase().includes("chaouen") || rawName.toLowerCase().includes("chawan")) {
        rawName = "Chefchaouen";
      } else if (rawName.toLowerCase().includes("tangier") || rawName.toLowerCase().includes("tanger")) {
        rawName = "Tanger";
      } else {
        rawName = rawName.replace(/^tourism:\s*/i, "").split("(")[0].trim() || "Excursion";
      }

      const count = b.numPeople || 1;
      const isConf = isConfirmedBooking(b);
      const isPend = b.status === "pending";

      const entry = excursionDetailsMap.get(rawName) || {
        tourName: rawName,
        confirmedCount: 0,
        pendingCount: 0,
        totalCount: 0,
      };

      if (isConf) {
        entry.confirmedCount += count;
      } else if (isPend) {
        entry.pendingCount += count;
      }
      entry.totalCount += count;

      excursionDetailsMap.set(rawName, entry);
    }

    const excursionsDetail = Array.from(excursionDetailsMap.values()).sort(
      (a, b) => b.totalCount - a.totalCount,
    );

    return {
      collaborator: c,
      invitesIssued: myInvites.length,
      invitesRedeemed: myInvites.filter((i) => i.used).length,
      bookings: myFestivalConfirmed.length,
      ticketsSold: myFestivalConfirmed.reduce((s, b) => s + (b.numPeople || 1), 0),
      singleRooms: myFestivalConfirmed.filter((b) => catOf(b) === "single").length,
      doubleRooms: myFestivalConfirmed.filter((b) => catOf(b) === "double").length,
      fullPass: myFestivalConfirmed
        .filter((b) => catOf(b) === "fullpass")
        .reduce((s, b) => s + (b.numPeople || 1), 0),
      excursions: myExcursionConfirmed.reduce((s, b) => s + (b.numPeople || 1), 0),
      excursionsDetail,
      passesDetail,
      allPassesCount,
      pendingPassesCount,
      pendingBookings: myFestivalPending.length,
      pendingTicketsSold: myFestivalPending.reduce((s, b) => s + (b.numPeople || 1), 0),
      pendingSingleRooms: myFestivalPending.filter((b) => catOf(b) === "single").length,
      pendingDoubleRooms: myFestivalPending.filter((b) => catOf(b) === "double").length,
      pendingFullPass: myFestivalPending
        .filter((b) => catOf(b) === "fullpass")
        .reduce((s, b) => s + (b.numPeople || 1), 0),
      pendingExcursions: myExcursionPending.reduce((s, b) => s + (b.numPeople || 1), 0),
      revenue,
      pendingRevenue,
      commission: earned,
      pendingCommission: pendingEarned,
    };
  });
}

// ─── Referral tracking (public site) ────────────────────────────────

const REF_KEY = "tlf_ref_code";

/** Remember a ?ref= code so later bookings are attributed to it. */
export function rememberReferral(code: string): void {
  if (typeof window === "undefined" || !code) return;
  localStorage.setItem(REF_KEY, code.trim().toUpperCase());
}

export function getRememberedReferral(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REF_KEY);
}

// ─── Stats Helpers ──────────────────────────────────────────────────

export async function getStats() {
  const [bookings, packs] = await Promise.all([getBookings(), getPacks()]);

  const festivalBookings = bookings.filter((b) => {
    const pack = packs.find((p) => p.id === b.packId);
    return (
      !isTourismBooking(b) &&
      !isTransferBooking(b) &&
      packRoomCategory(pack || b.packName, b.numPeople) !== "excursion"
    );
  });

  const totalBookings = festivalBookings.length;
  const pendingBookings = festivalBookings.filter((b) => b.status === "pending").length;
  const confirmedBookings = festivalBookings.filter((b) => b.status === "confirmed").length;
  const checkedIn = festivalBookings.filter((b) => b.status === "checked-in").length;

  // Split by the currency each pack is priced in — only confirmed bookings count.
  const totalRevenue = salesOf(
    bookings.filter((b) => isConfirmedBooking(b)),
    packs,
  );

  const totalPacks = packs.length;
  const activePacks = packs.filter((p) => p.active).length;

  return {
    totalBookings,
    pendingBookings,
    confirmedBookings,
    checkedIn,
    totalRevenue,
    totalPacks,
    activePacks,
  };
}

// ─── QR Check-In & Scanner Helpers ──────────────────────────────────

export interface TicketValidationResult {
  type: "ticket";
  booking: Booking;
  invite?: Invite;
  matchedBy: "ticket_code" | "invite_redeemed" | "booking_id" | "invite_code" | "email" | "name";
}

export interface InviteValidationResult {
  type: "invite";
  invite: Invite;
  matchedBy: "invite_code";
}

export type ScanValidationResult = TicketValidationResult | InviteValidationResult;

/** Clean raw QR content / query string (strip URL wrapper, whitespace, uppercase) */
export function extractScanCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.includes("?")) {
      const url = new URL(
        trimmed.startsWith("http") ? trimmed : `http://dummy.com/${trimmed.replace(/^\/+/, "")}`
      );
      const codeParam = url.searchParams.get("code");
      if (codeParam) return codeParam.trim().toUpperCase();
    }
  } catch {
    // Not a valid URL, continue
  }
  const match = trimmed.match(/[?&]code=([a-zA-Z0-9_-]+)/i);
  if (match && match[1]) return match[1].trim().toUpperCase();
  return trimmed.trim().toUpperCase();
}

/** Check in a single guest of a booking, updating guest details (name, email, phone, etc.) */
export async function checkInBookingGuest(
  booking: Booking,
  guestIndex: number,
  guestUpdates?: Partial<GuestDetail>,
  packs: Pack[] = []
): Promise<Booking> {
  const currentDetails = parseGuestDetails(booking.guestDetails);
  const updatedDetails = [...currentDetails];
  while (updatedDetails.length <= guestIndex) {
    updatedDetails.push({});
  }

  const existingGuest = updatedDetails[guestIndex] || {};
  const merged: GuestDetail = {
    ...existingGuest,
    ...guestUpdates,
    checkedIn: true,
    checkedInAt: new Date().toISOString(),
  };
  updatedDetails[guestIndex] = merged;

  // Build synchronized customerName and primary fields
  const names = booking.customerName.split(/\s*&\s*/).map((s) => s.trim()).filter(Boolean);
  const totalGuests = Math.max(bookingPeopleCount(booking, packs), updatedDetails.length, names.length);

  const synchronizedNames: string[] = [];
  for (let i = 0; i < totalGuests; i++) {
    const d = updatedDetails[i];
    if (d?.firstName || d?.lastName) {
      synchronizedNames.push(`${d.firstName || ""} ${d.lastName || ""}`.trim());
    } else if (names[i]) {
      synchronizedNames.push(names[i]);
    } else {
      synchronizedNames.push(`Participant ${i + 1}`);
    }
  }

  const primary = updatedDetails[0] ?? {};
  const allGuestsCheckedIn = Array.from({ length: totalGuests }, (_, i) => {
    const d = updatedDetails[i];
    return d ? Boolean(d.checkedIn) : false;
  }).every(Boolean);

  const updates: Partial<Booking> = {
    guestDetails: JSON.stringify(updatedDetails),
    customerName: synchronizedNames.join(" & ") || booking.customerName,
    status: allGuestsCheckedIn ? "checked-in" : (booking.status === "pending" ? "confirmed" : booking.status),
  };

  if (guestIndex === 0) {
    if (primary.email) updates.email = primary.email;
    if (primary.phone) updates.phone = primary.phone;
    if (primary.country) updates.country = primary.country;
  }

  const saved = await updateBooking(booking.id, updates);
  if (!saved) throw new Error("Could not update the check-in status.");

  await recordAdminAction({
    action: "status",
    section: "Check-in",
    entityId: booking.id,
    entityLabel: bookingAuditLabel(saved),
    summary: `Checked in guest ${guestIndex + 1} (${merged.firstName || "Guest"} ${merged.lastName || ""}) for ticket ${booking.ticketCode}`,
    before: booking,
    after: saved,
    changes: { guestIndex, checkedIn: true, details: merged },
  });

  return saved;
}

/** Undo check-in for a single guest */
export async function undoCheckInBookingGuest(
  booking: Booking,
  guestIndex: number
): Promise<Booking> {
  const currentDetails = parseGuestDetails(booking.guestDetails);
  const updatedDetails = [...currentDetails];
  if (updatedDetails[guestIndex]) {
    updatedDetails[guestIndex] = {
      ...updatedDetails[guestIndex],
      checkedIn: false,
      checkedInAt: undefined,
    };
  }

  const updates: Partial<Booking> = {
    guestDetails: JSON.stringify(updatedDetails),
    status: "confirmed", // Revert overall booking status back to confirmed
  };

  const saved = await updateBooking(booking.id, updates);
  if (!saved) throw new Error("Could not undo check-in.");

  await recordAdminAction({
    action: "status",
    section: "Check-in",
    entityId: booking.id,
    entityLabel: bookingAuditLabel(saved),
    summary: `Undid check-in for guest ${guestIndex + 1} for ticket ${booking.ticketCode}`,
    before: booking,
    after: saved,
    changes: { guestIndex, checkedIn: false },
  });

  return saved;
}

/** Check in all guests for a booking in a single action */
export async function checkInEntireBooking(
  booking: Booking,
  packs: Pack[] = []
): Promise<Booking> {
  const totalGuests = Math.max(bookingPeopleCount(booking, packs), booking.numPeople || 1);
  const currentDetails = parseGuestDetails(booking.guestDetails);
  const updatedDetails = [...currentDetails];
  while (updatedDetails.length < totalGuests) {
    updatedDetails.push({});
  }

  const now = new Date().toISOString();
  for (let i = 0; i < totalGuests; i++) {
    updatedDetails[i] = {
      ...updatedDetails[i],
      checkedIn: true,
      checkedInAt: updatedDetails[i]?.checkedInAt || now,
    };
  }

  const saved = await updateBooking(booking.id, {
    guestDetails: JSON.stringify(updatedDetails),
    status: "checked-in",
  });
  if (!saved) throw new Error("Could not check in booking.");

  await recordAdminAction({
    action: "status",
    section: "Check-in",
    entityId: booking.id,
    entityLabel: bookingAuditLabel(saved),
    summary: `Checked in all guests (${totalGuests}) for ticket ${booking.ticketCode}`,
    before: booking,
    after: saved,
    changes: { status: "checked-in", allCheckedIn: true },
  });

  return saved;
}

/** Look up a ticket code, URL, invite code, email, or name across the database */
export async function resolveTicketOrInvite(
  rawQuery: string
): Promise<ScanValidationResult | null> {
  const cleanCode = extractScanCode(rawQuery);
  if (!cleanCode) return null;

  // 1. Direct Ticket Code lookup
  const bookingByTicket = await getBookingByTicketCode(cleanCode);
  if (bookingByTicket) {
    return { type: "ticket", booking: bookingByTicket, matchedBy: "ticket_code" };
  }

  // 2. Direct Invite lookup
  const invite = await getInviteByCode(cleanCode);
  if (invite) {
    if (invite.bookingId) {
      const linked = await getBookingById(invite.bookingId);
      if (linked) {
        return { type: "ticket", booking: linked, invite, matchedBy: "invite_redeemed" };
      }
    }
    // If not redeemed yet
    return { type: "invite", invite, matchedBy: "invite_code" };
  }

  // 3. Fallback: Search all bookings (by id, inviteCode, email, customerName)
  const allBookings = await getBookings();
  const lowerQuery = rawQuery.trim().toLowerCase();

  const matched = allBookings.find((b) => {
    if (b.ticketCode.toUpperCase() === cleanCode) return true;
    if (b.id === cleanCode || b.id === rawQuery.trim()) return true;
    if (b.inviteCode && b.inviteCode.toUpperCase() === cleanCode) return true;
    if (b.email && b.email.toLowerCase() === lowerQuery) return true;
    if (b.customerName && b.customerName.toLowerCase().includes(lowerQuery)) return true;
    return false;
  });

  if (matched) {
    return { type: "ticket", booking: matched, matchedBy: "booking_id" };
  }

  return null;
}

// ─── Payments (Moroccan guests, tracked in MAD) ──────────────────────

export type PaymentMethod = "virement" | "especes" | "cheque" | "autre";
export type PaymentStatus = "unpaid" | "partial" | "paid";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  virement: "Virement bancaire",
  especes: "Espèces",
  cheque: "Chèque",
  autre: "Autre",
};

export interface BookingPayment {
  id: string;
  bookingId: string;
  amountMad: number;
  method: PaymentMethod;
  /** YYYY-MM-DD */
  paidAt: string;
  note?: string | null;
  /** Object path in the 'payment-proofs' bucket (or a data: URL in local mode) */
  proofPath?: string | null;
  proofName?: string | null;
  receiptSentAt?: string | null;
  recordedBy?: string | null;
  createdAt: string;
}

const PAYMENTS_KEY = "tlf_admin_payments";
const PROOF_BUCKET = "payment-proofs";

const paymentFromRow = (r: any): BookingPayment => ({
  id: r.id,
  bookingId: r.booking_id,
  amountMad: Number(r.amount_mad) || 0,
  method: (r.method as PaymentMethod) || "virement",
  paidAt: r.paid_at ?? "",
  note: r.note ?? null,
  proofPath: r.proof_path ?? null,
  proofName: r.proof_name ?? null,
  receiptSentAt: r.receipt_sent_at ?? null,
  recordedBy: r.recorded_by ?? null,
  createdAt: r.created_at ?? new Date().toISOString(),
});

const PAYMENTS_SETUP_HINT =
  "La table des paiements n’existe pas encore. Exécutez supabase/payments.sql dans l’éditeur SQL de Supabase.";

function isMissingPaymentsSetup(e: unknown): boolean {
  const msg = String((e as any)?.message ?? "");
  const code = String((e as any)?.code ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    /booking_payments|could not find the table|Bucket not found/i.test(msg)
  );
}

export async function getPayments(): Promise<BookingPayment[]> {
  if (hasConfiguredDb()) {
    if (!useDb()) return [];
    return cachedDbRead(
      "booking_payments",
      STORE_CACHE_TTL_MS,
      async () => {
        const { data, error } = await supabase!
          .from("booking_payments")
          .select("*")
          .order("paid_at", { ascending: false })
          .order("created_at", { ascending: false });
        if (error) throw error;
        return (data ?? []).map(paymentFromRow);
      },
      [],
    );
  }
  return readStore<BookingPayment>(PAYMENTS_KEY).sort((a, b) =>
    (b.paidAt + b.createdAt).localeCompare(a.paidAt + a.createdAt),
  );
}

/** Store a proof file (photo of the transfer, signed cash note, PDF).
 *  Returns the storage path to keep on the payment. */
export async function uploadPaymentProof(
  bookingId: string,
  file: File,
): Promise<{ path: string; name: string }> {
  if (useDb() && !isLocalId(bookingId)) {
    const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${bookingId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await supabase!.storage
      .from(PROOF_BUCKET)
      .upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) {
      if (isMissingPaymentsSetup(error)) throw new Error(PAYMENTS_SETUP_HINT);
      throw new Error(error.message || "Impossible d’envoyer le justificatif.");
    }
    return { path, name: file.name };
  }
  // Local mode: keep the file inline so the proof survives a reload
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return { path: dataUrl, name: file.name };
}

/** Short-lived link to view a proof (signed URL, one hour). */
export async function getPaymentProofUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  if (path.startsWith("data:")) return path;
  if (!useDb()) return null;
  const { data, error } = await supabase!.storage.from(PROOF_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function addPayment(
  input: Omit<BookingPayment, "id" | "createdAt">,
  booking?: Pick<Booking, "customerName" | "ticketCode"> | null,
): Promise<BookingPayment> {
  const label = booking ? bookingAuditLabel(booking) : input.bookingId;
  const summary = `Recorded a payment of ${input.amountMad} MAD (${PAYMENT_METHOD_LABELS[input.method]}) for ${booking?.customerName || input.bookingId}`;
  if (useDb() && !isLocalId(input.bookingId)) {
    try {
      const data = await insertRow("booking_payments", {
        booking_id: input.bookingId,
        amount_mad: input.amountMad,
        method: input.method,
        paid_at: input.paidAt,
        note: input.note ?? null,
        proof_path: input.proofPath ?? null,
        proof_name: input.proofName ?? null,
        receipt_sent_at: input.receiptSentAt ?? null,
        recorded_by: input.recordedBy ?? null,
      });
      const created = paymentFromRow(data);
      await recordAdminAction({
        action: "create",
        section: "Payments",
        entityId: input.bookingId,
        entityLabel: label,
        summary,
        after: created,
      });
      return created;
    } catch (e) {
      warn("addPayment", e);
      if (isMissingPaymentsSetup(e)) throw new Error(PAYMENTS_SETUP_HINT);
      throw e instanceof Error ? e : new Error("Impossible d’enregistrer le paiement.");
    }
  }
  const created: BookingPayment = {
    ...input,
    id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  writeStore(PAYMENTS_KEY, [created, ...readStore<BookingPayment>(PAYMENTS_KEY)]);
  await recordAdminAction({
    action: "create",
    section: "Payments",
    entityId: input.bookingId,
    entityLabel: label,
    summary,
    after: created,
  });
  return created;
}

export async function markPaymentReceiptSent(id: string): Promise<void> {
  const at = new Date().toISOString();
  if (useDb() && !isLocalId(id)) {
    const { error } = await supabase!
      .from("booking_payments")
      .update({ receipt_sent_at: at })
      .eq("id", id);
    if (error) warn("markPaymentReceiptSent", error);
    invalidateAdminCache(["booking_payments"]);
    return;
  }
  const all = readStore<BookingPayment>(PAYMENTS_KEY);
  writeStore(
    PAYMENTS_KEY,
    all.map((p) => (p.id === id ? { ...p, receiptSentAt: at } : p)),
  );
}

export async function deletePayment(
  payment: BookingPayment,
  booking?: Pick<Booking, "customerName" | "ticketCode"> | null,
): Promise<boolean> {
  const label = booking ? bookingAuditLabel(booking) : payment.bookingId;
  const summary = `Deleted a payment of ${payment.amountMad} MAD for ${booking?.customerName || payment.bookingId}`;
  if (useDb() && !isLocalId(payment.id)) {
    try {
      const { error } = await supabase!.from("booking_payments").delete().eq("id", payment.id);
      if (error) throw error;
      invalidateAdminCache(["booking_payments"]);
      if (payment.proofPath && !payment.proofPath.startsWith("data:")) {
        await supabase!.storage.from(PROOF_BUCKET).remove([payment.proofPath]);
      }
      await recordAdminAction({
        action: "delete",
        section: "Payments",
        entityId: payment.bookingId,
        entityLabel: label,
        summary,
        before: payment,
      });
      return true;
    } catch (e) {
      warn("deletePayment", e);
      throw e instanceof Error ? e : new Error("Impossible de supprimer le paiement.");
    }
  }
  const all = readStore<BookingPayment>(PAYMENTS_KEY);
  const filtered = all.filter((p) => p.id !== payment.id);
  if (filtered.length === all.length) return false;
  writeStore(PAYMENTS_KEY, filtered);
  await recordAdminAction({
    action: "delete",
    section: "Payments",
    entityId: payment.bookingId,
    entityLabel: label,
    summary,
    before: payment,
  });
  return true;
}

/** What a Moroccan guest owes in dirhams: the admin override when set,
 *  otherwise the pack price (× guests, minus discount), converted from
 *  euros at EUR_TO_MAD when the pack is priced in euros. */
export function bookingAmountDueMad(booking: Booking, pack?: Pack | null): number {
  if (booking.amountDueMad != null && booking.amountDueMad >= 0) return booking.amountDueMad;
  const { amount, currency } = bookingUnitPrice(booking, pack);
  const count = booking.numPeople || 1;
  const total = Math.max(amount * count - (booking.discountAmount || 0), 0);
  return Math.round(currency === "MAD" ? total : total * EUR_TO_MAD);
}

export function paymentStatusFor(due: number, received: number): PaymentStatus {
  if (received <= 0) return "unpaid";
  if (due > 0 && received >= due) return "paid";
  return "partial";
}

export function formatMad(value: number): string {
  return `${Math.round(value).toLocaleString("fr-FR")} MAD`;
}

export interface ModifierPackSnapshot {
  v: 1;
  n: string;
  s: string;
  p: string;
  c: string;
  g: number;
  f: string[];
  pe?: number | null;
  pm?: number | null;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Encode a Modifier Pack's quoted details into a URL-safe token so earlier
 *  client links keep their original offer even after admin updates the pack. */
export function encodeModifierPackSnapshot(
  pack: Pick<Pack, "name" | "sub" | "price" | "currency" | "numGuests" | "features">,
): string {
  const snapshot: ModifierPackSnapshot = {
    v: 1,
    n: pack.name,
    s: pack.sub,
    p: pack.price,
    c: pack.currency || "€",
    g: pack.numGuests || 1,
    f: Array.isArray(pack.features) ? pack.features : [],
  };
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  return bytesToBase64Url(bytes);
}

/** Decode a URL offer token back into a Modifier Pack snapshot, or null. */
export function decodeModifierPackSnapshot(token: string | null | undefined): ModifierPackSnapshot | null {
  if (!token) return null;
  try {
    const bytes = base64UrlToBytes(token.trim());
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ModifierPackSnapshot>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.n !== "string" ||
      typeof parsed.p !== "string"
    ) {
      return null;
    }
    return {
      v: 1,
      n: parsed.n,
      s: typeof parsed.s === "string" ? parsed.s : "",
      p: parsed.p,
      c: typeof parsed.c === "string" && parsed.c ? parsed.c : "€",
      g: typeof parsed.g === "number" && parsed.g >= 1 ? parsed.g : 1,
      f: Array.isArray(parsed.f) ? parsed.f.filter((x): x is string => typeof x === "string") : [],
      pe: parsed.pe ?? null,
      pm: parsed.pm ?? null,
    };
  } catch {
    return null;
  }
}

/** Overlay a snapshot onto the base Modifier Pack without altering pack ID. */
export function applyModifierPackSnapshot(pack: Pack, snapshot: ModifierPackSnapshot): Pack {
  return {
    ...pack,
    name: snapshot.n,
    sub: snapshot.s,
    price: snapshot.p,
    currency: snapshot.c || pack.currency || "€",
    numGuests: snapshot.g || pack.numGuests || 1,
    features: snapshot.f,
    partnerPriceEur: snapshot.pe ?? null,
    partnerPriceMad: snapshot.pm ?? null,
  };
}

/** Build the unique private booking URL for a Modifier Pack quote. */
export function buildModifierPackUrl(
  pack: Pick<Pack, "id" | "name" | "sub" | "price" | "currency" | "numGuests" | "features">,
  origin = "",
): string {
  const offer = encodeModifierPackSnapshot(pack);
  return `${origin}/book?packId=${encodeURIComponent(pack.id)}&offer=${offer}`;
}
