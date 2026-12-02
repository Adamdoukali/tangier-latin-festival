import { createFileRoute } from "@tanstack/react-router";
import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useDeferredValue,
  memo,
} from "react";
import {
  BedDouble,
  Bed,
  Users,
  Download,
  Building2,
  Search,
  UserCheck,
  AlertTriangle,
  X,
  KeyRound,
  Hotel,
  Calendar,
  Pencil,
  Check,
} from "lucide-react";
import {
  getBookings,
  getPacks,
  getCollaborators,
  getClients,
  onAdminRefresh,
  packRoomCategory,
  bookingPeopleCount,
  perPersonRate,
  updateBooking,
  updateBookingStatus,
  updateBookingRoomNumber,
  updateBookingRoomType,
  setClientArtistStatus,
  roomNumberColumnReady,
  roomTypeColumnReady,
  isTourismBooking,
  isTransferBooking,
  ROOM_TYPES,
  type Booking,
  type Pack,
  type Collaborator,
  type ClientGuest,
} from "@/lib/admin-store";
import {
  formatSpreadsheetDate,
  formatSpreadsheetOrigin,
  HOTEL_EXPORT_HEADER,
} from "@/lib/admin-export-data";
import { downloadXlsx } from "@/lib/spreadsheet-export";

export const Route = createFileRoute("/admin/hotel")({
  component: AdminHotel,
});

interface Room {
  booking: Booking;
  pack: Pack | undefined;
  category: "single" | "double" | "special";
  guests: string[];
  clients: ClientGuest[];
  partner: Collaborator | undefined;
}

const ROOM_STATUS_STYLES: Record<string, string> = {
  pending: "bg-amber-100 text-amber-700 border-amber-200",
  confirmed: "bg-emerald-100 text-emerald-700 border-emerald-200",
  "checked-in": "bg-cyan-100 text-cyan-700 border-cyan-200",
};

const fmtRoomDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString("fr-FR") : "—");
const nightsOfRoom = (r: Room) =>
  r.pack?.features.find((f) => /night|nuit|noche/i.test(f)) ?? r.pack?.sub ?? "";
const roomOrigin = (room: Room): "morocco" | "international" =>
  room.clients.some((client) => client.origin === "international") ? "international" : "morocco";
const roomCountries = (room: Room): string =>
  Array.from(
    new Set(
      room.clients
        .filter((client) => client.origin === "international")
        .map((client) => client.country || "Étranger"),
    ),
  ).join(" / ") || "Étranger";

interface HotelRoomTableProps {
  list: Room[];
  resetKey: number;
  saveRoomNumber: (b: Booking, value: string) => void;
  saveRoomType: (b: Booking, value: string) => void;
  handleToggleArtist: (booking: Booking, guestIndex: number, currentIsArtist: boolean) => void;
  openEditDates: (b: Booking) => void;
  toggleArrived: (b: Booking) => void;
}

const HotelRoomTable = memo(function HotelRoomTable({
  list,
  resetKey,
  saveRoomNumber,
  saveRoomType,
  handleToggleArtist,
  openEditDates,
  toggleArrived,
}: HotelRoomTableProps) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-slate-200/80 text-slate-500 bg-slate-50/70">
            <th className="px-4 py-2.5 text-left font-medium">#</th>
            <th className="px-4 py-2.5 text-left font-medium">Nº de chambre</th>
            <th className="px-4 py-2.5 text-left font-medium">Type de chambre</th>
            <th className="px-4 py-2.5 text-left font-medium">Participant 1</th>
            <th className="px-4 py-2.5 text-left font-medium">Participant 2</th>
            <th className="px-4 py-2.5 text-left font-medium">Origine</th>
            <th className="px-4 py-2.5 text-left font-medium">Nuits</th>
            <th className="px-4 py-2.5 text-left font-medium">Arrivée → départ</th>
            <th className="px-4 py-2.5 text-left font-medium">Statut</th>
            <th className="px-4 py-2.5 text-left font-medium">Billet</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100" key={resetKey}>
          {list.map((r, i) => {
            const arrived = r.booking.status === "checked-in";
            return (
              <tr
                key={r.booking.id}
                className={`transition-colors ${arrived ? "bg-sky-50/40 hover:bg-sky-50/70" : "hover:bg-slate-50/80"}`}
              >
                <td className="px-4 py-2.5 text-slate-400 tabular-nums">{i + 1}</td>
                <td className="px-4 py-2.5">
                  <div className="relative w-24">
                    <KeyRound className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                    <input
                      type="text"
                      defaultValue={r.booking.roomNumber ?? ""}
                      placeholder="—"
                      onBlur={(e) => saveRoomNumber(r.booking, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      }}
                      className={`w-24 rounded-md border pl-7 pr-2 py-1 text-xs font-semibold focus:outline-none focus:border-slate-400 transition-colors ${r.booking.roomNumber
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-white text-slate-900"
                        }`}
                      title="Numéro de chambre d’hôtel — appuyez sur Entrée pour enregistrer"
                    />
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <select
                    value={r.booking.roomType ?? ""}
                    onChange={(e) => saveRoomType(r.booking, e.target.value)}
                    className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none focus:border-slate-400 transition-colors cursor-pointer ${r.booking.roomType
                      ? "border-slate-300 bg-slate-50 text-slate-900 font-semibold"
                      : "border-slate-200 bg-white text-slate-400 font-normal"
                      }`}
                    title="Sélectionner le type de chambre"
                  >
                    <option value="" className="text-slate-400">
                      — Type de chambre —
                    </option>
                    {ROOM_TYPES.map((rt) => (
                      <option key={rt.id} value={rt.label} className="text-slate-900 font-normal">
                        {rt.label}
                        {rt.capacity ? ` (${rt.capacity})` : ""}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2.5 font-medium text-slate-900">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span>{r.guests[0] ?? "—"}</span>
                    {r.clients[0]?.isArtist ? (
                      <button
                        type="button"
                        onClick={() => handleToggleArtist(r.booking, 0, true)}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 transition-colors cursor-pointer"
                        title="Artiste — Cliquer pour retirer le statut d'artiste"
                      >
                        <Sparkles className="h-2.5 w-2.5 text-purple-600" /> Artiste ✓
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleArtist(r.booking, 0, false)}
                        className="text-[10px] text-slate-400 hover:text-purple-700 hover:underline transition-colors cursor-pointer pl-0.5 font-medium"
                        title="Marquer comme Artiste"
                      >
                        + Artiste
                      </button>
                    )}
                  </div>
                </td>
                <td className="px-4 py-2.5 text-slate-700">
                  {r.category === "double" ? (
                    r.guests.length > 2 ? (
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>{r.guests[1]}</span>
                          {r.clients[1]?.isArtist ? (
                            <button
                              type="button"
                              onClick={() => handleToggleArtist(r.booking, 1, true)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 transition-colors cursor-pointer"
                              title="Artiste — Cliquer pour retirer le statut d'artiste"
                            >
                              <Sparkles className="h-2.5 w-2.5 text-purple-600" /> Artiste ✓
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleToggleArtist(r.booking, 1, false)}
                              className="text-[10px] text-slate-400 hover:text-purple-700 hover:underline transition-colors cursor-pointer pl-0.5 font-medium"
                              title="Marquer comme Artiste"
                            >
                              + Artiste
                            </button>
                          )}
                        </div>
                        <span
                          className="mt-1 inline-block text-[11px] bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded font-medium"
                          title={r.guests.slice(2).join(" & ")}
                        >
                          +{r.guests.length - 2} autres ({r.guests.slice(2).join(", ")})
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>{r.guests[1] ?? (r.booking.numPeople > 1 ? "Participant 2" : "—")}</span>
                        {r.clients[1]?.isArtist ? (
                          <button
                            type="button"
                            onClick={() => handleToggleArtist(r.booking, 1, true)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 transition-colors cursor-pointer"
                            title="Artiste — Cliquer pour retirer le statut d'artiste"
                          >
                            <Sparkles className="h-2.5 w-2.5 text-purple-600" /> Artiste ✓
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleArtist(r.booking, 1, false)}
                            className="text-[10px] text-slate-400 hover:text-purple-700 hover:underline transition-colors cursor-pointer pl-0.5 font-medium"
                            title="Marquer comme Artiste"
                          >
                            + Artiste
                          </button>
                        )}
                      </div>
                    )
                  ) : (
                    ""
                  )}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  {roomOrigin(r) === "morocco" ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                      Maroc
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-sky-50 text-sky-700 border border-sky-200/60">
                      {roomCountries(r)}
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-slate-600">{nightsOfRoom(r)}</td>
                <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => openEditDates(r.booking)}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 hover:bg-slate-100 px-2 py-1 rounded-md border border-transparent hover:border-slate-200 transition-colors cursor-pointer text-left tabular-nums"
                    title="Cliquer pour modifier les dates d’arrivée et de départ"
                  >
                    <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span>
                      {fmtRoomDate(r.booking.arrivalDate)} → {fmtRoomDate(r.booking.departureDate)}
                    </span>
                    <Pencil className="h-3 w-3 text-slate-400 hover:text-slate-600 transition-colors" />
                  </button>
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  {r.booking.status === "pending" ? (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${ROOM_STATUS_STYLES.pending}`}
                    >
                      En attente
                    </span>
                  ) : (
                    <button
                      onClick={() => toggleArrived(r.booking)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${arrived
                        ? "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      title={
                        arrived
                          ? "Participant arrivé — cliquer pour annuler"
                          : "Marquer les guests comme arrivés"
                      }
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {arrived ? "Arrivé ✓" : "Check in"}
                    </button>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <code className="text-xs font-mono text-slate-700 bg-slate-100 border border-slate-200/60 px-1.5 py-0.5 rounded">
                    {r.booking.ticketCode}
                  </code>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});

function AdminHotel() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [originFilter, setOriginFilter] = useState<"all" | "morocco" | "international">("all");
  const [includePending, setIncludePending] = useState(false);
  const [search, setSearch] = useState("");
  const [roomReady, setRoomReady] = useState(true);
  const [roomTypeReady, setRoomTypeReady] = useState(true);
  const [error, setError] = useState("");
  // Bumped after a failed save so uncontrolled room inputs re-mount and
  // show the real stored value instead of the unsaved typed text.
  const [resetKey, setResetKey] = useState(0);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const [b, p, c, roomOk, roomTypeOk] = await Promise.all([
      getBookings(),
      getPacks(),
      getCollaborators(),
      roomNumberColumnReady(),
      roomTypeColumnReady(),
    ]);
    setBookings(b);
    setPacks(p);
    setCollaborators(c);
    setRoomReady(roomOk);
    setRoomTypeReady(roomTypeOk);
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
    return onAdminRefresh(() => {
      reload();
    });
  }, [reload]);

  // Check-in at the door: confirmed → checked-in (and back if mistaken)
  const toggleArrived = useCallback(async (b: Booking) => {
    setError("");
    try {
      await updateBookingStatus(b.id, b.status === "checked-in" ? "confirmed" : "checked-in");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    await reload();
  }, [reload]);

  const saveRoomNumber = useCallback(async (b: Booking, value: string) => {
    if ((b.roomNumber ?? "") === value.trim()) return;
    setError("");
    try {
      await updateBookingRoomNumber(b.id, value);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setResetKey((k) => k + 1);
    }
    await reload();
  }, [reload]);

  const saveRoomType = useCallback(async (b: Booking, value: string) => {
    if ((b.roomType ?? "") === value.trim()) return;
    setError("");
    try {
      await updateBookingRoomType(b.id, value);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setResetKey((k) => k + 1);
    }
    await reload();
  }, [reload]);

  // Date editing state
  const [editingDatesBooking, setEditingDatesBooking] = useState<Booking | null>(null);
  const [datesForm, setDatesForm] = useState<{ arrival: string; departure: string }>({
    arrival: "",
    departure: "",
  });
  const [savingDates, setSavingDates] = useState(false);

  const openEditDates = useCallback((b: Booking) => {
    setEditingDatesBooking(b);
    setDatesForm({
      arrival: b.arrivalDate ?? "",
      departure: b.departureDate ?? "",
    });
  }, []);

  const saveDates = async () => {
    if (!editingDatesBooking) return;
    setSavingDates(true);
    setError("");
    try {
      await updateBooking(editingDatesBooking.id, {
        arrivalDate: datesForm.arrival || null,
        departureDate: datesForm.departure || null,
      });
      setEditingDatesBooking(null);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingDates(false);
    }
  };

  const deferredSearch = useDeferredValue(search);

  const packById = useMemo(() => new Map(packs.map((p) => [p.id, p])), [packs]);
  const collabById = useMemo(
    () => new Map(collaborators.map((c) => [c.id, c])),
    [collaborators],
  );
  const clientsByBookingId = useMemo(() => {
    const festivalBookings = bookings.filter((b) => !isTourismBooking(b) && !isTransferBooking(b));
    const clients = getClients(festivalBookings, packs, collaborators);
    const map = new Map<string, ClientGuest[]>();
    for (const c of clients) {
      let arr = map.get(c.bookingId);
      if (!arr) {
        arr = [];
        map.set(c.bookingId, arr);
      }
      arr.push(c);
    }
    return map;
  }, [bookings, packs, collaborators]);

  // Rooms only (single + double), confirmed/checked-in by default
  const rooms = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return bookings
      .filter((b) => !isTourismBooking(b) && !isTransferBooking(b))
      .filter((b) =>
        includePending
          ? b.status !== "declined"
          : b.status === "confirmed" || b.status === "checked-in",
      )
      .filter((b) => {
        if (!q) return true;
        const partner = b.collaboratorId ? collabById.get(b.collaboratorId) : undefined;
        const clients = clientsByBookingId.get(b.id) ?? [];
        return (
          b.customerName.toLowerCase().includes(q) ||
          clients.some(
            (client) =>
              client.fullName.toLowerCase().includes(q) ||
              client.country.toLowerCase().includes(q) ||
              client.email.toLowerCase().includes(q),
          ) ||
          b.ticketCode.toLowerCase().includes(q) ||
          (b.roomNumber ?? "").toLowerCase().includes(q) ||
          (b.roomType ?? "").toLowerCase().includes(q) ||
          (partner?.name.toLowerCase().includes(q) ?? false)
        );
      })
      .map((b) => {
        const pack = packById.get(b.packId);
        const category = packRoomCategory(pack || b.packName, b.numPeople);
        const clients = clientsByBookingId.get(b.id) ?? [];
        return {
          booking: b,
          pack,
          category,
          guests: clients.map((client) => client.fullName).filter(Boolean),
          clients,
          partner: b.collaboratorId ? collabById.get(b.collaboratorId) : undefined,
        };
      })
      .filter((r): r is Room => r.category !== "fullpass" && (r.category as any) !== "excursion")
      .sort((a, b) => Date.parse(a.booking.createdAt) - Date.parse(b.booking.createdAt));
  }, [bookings, includePending, deferredSearch, collabById, clientsByBookingId, packById]);

  const handleToggleArtist = useCallback(
    async (booking: Booking, guestIndex: number, currentIsArtist: boolean) => {
      try {
        await setClientArtistStatus(booking, guestIndex, !currentIsArtist, packs);
        await reload();
      } catch (e: any) {
        alert(e?.message || "Erreur lors de la mise à jour du statut d'artiste.");
      }
    },
    [packs, reload],
  );

  const {
    moroccanRooms,
    internationalRooms,
    moroccanGuests,
    internationalGuests,
    checkedInCount,
    assignedRoomTypeCount,
    roomTypeCounts,
    sortedGroups,
    doubles,
    singles,
    totalGuests,
  } = useMemo(() => {
    const mRooms: Room[] = [];
    const iRooms: Room[] = [];
    let mGuests = 0;
    let iGuests = 0;
    let checkedIn = 0;
    let assignedTypes = 0;
    const typeCounts = new Map<string, number>();

    for (const room of rooms) {
      if (roomOrigin(room) === "morocco") mRooms.push(room);
      else iRooms.push(room);
      for (const client of room.clients) {
        if (client.origin === "morocco") mGuests++;
        else iGuests++;
      }
      if (room.booking.status === "checked-in") checkedIn++;
      if (room.booking.roomType) {
        assignedTypes++;
        typeCounts.set(room.booking.roomType, (typeCounts.get(room.booking.roomType) ?? 0) + 1);
      }
    }

    const displayed =
      originFilter === "morocco"
        ? mRooms
        : originFilter === "international"
          ? iRooms
          : rooms;

    // Group by partner (direct bookings last)
    const groups = new Map<string, { title: string; rooms: Room[] }>();
    for (const r of displayed) {
      const key = r.partner?.id ?? "zzz-direct";
      const title = r.partner
        ? `${r.partner.name} (${r.partner.code})`
        : "Sans partenaire — site du festival / saisie manuelle";
      let g = groups.get(key);
      if (!g) {
        g = { title, rooms: [] };
        groups.set(key, g);
      }
      g.rooms.push(r);
    }
    const sorted = Array.from(groups.entries()).sort(([a], [b]) =>
      a === "zzz-direct" ? 1 : b === "zzz-direct" ? -1 : 0,
    );

    const dbl = displayed.filter((r) => r.category === "double");
    const sgl = displayed.filter((r) => r.category === "single");
    const guestsTotal = displayed.reduce((s, r) => s + bookingPeopleCount(r.booking, packs), 0);

    return {
      moroccanRooms: mRooms,
      internationalRooms: iRooms,
      moroccanGuests: mGuests,
      internationalGuests: iGuests,
      checkedInCount: checkedIn,
      assignedRoomTypeCount: assignedTypes,
      roomTypeCounts: typeCounts,
      sortedGroups: sorted,
      doubles: dbl,
      singles: sgl,
      totalGuests: guestsTotal,
    };
  }, [rooms, originFilter, packs]);

  // Real Excel workbook, one row per guest.
  // Rooming-list export in the festival's own sheet format:
  // one row per GUEST, rooms numbered per promoter
  // (Id chambre / Promoteur · Prénom · Nom · dates · nuits · type ·
  //  Montant · Commission · Paiement · Reste à payer · Commentaire).
  const downloadRoomingXlsx = (targetOrigin: "all" | "morocco" | "international" = "all") => {
    const nightsOfRoom = (r: Room): number | "" => {
      if (r.booking.arrivalDate && r.booking.departureDate) {
        const n = Math.round(
          (new Date(r.booking.departureDate).getTime() -
            new Date(r.booking.arrivalDate).getTime()) /
          86400000,
        );
        if (n > 0) return n;
      }
      const feat = r.pack?.features.find((f) => /(\d+)\s*(nights?|nuits?|noches?)/i.test(f));
      const m = feat?.match(/(\d+)/);
      return m ? parseInt(m[1], 10) : "";
    };
    // Per-guest amount: double rooms are priced per person, singles per room.
    const guestAmount = (r: Room): number | "" => {
      const price = parseInt(r.pack?.price ?? "", 10);
      return Number.isFinite(price) ? price : "";
    };
    const guestCommission = (r: Room): number | "" => {
      const p = r.partner;
      if (!p) return "";
      if ((p.commissionType ?? "percent") === "per_person") {
        const rate = perPersonRate(p, r.category);
        return rate || "";
      }
      if (!p.commission) return "";
      const amount = guestAmount(r);
      return amount === "" ? "" : Math.round(amount * (p.commission / 100) * 100) / 100;
    };

    // Rooms numbered within each promoter group, in the displayed order
    const spreadsheetRows: Array<Array<string | number>> = [];
    for (const [, g] of sortedGroups) {
      const promoter = g.rooms[0]?.partner?.name ?? "Sans partenaire";
      const ordered = [
        ...g.rooms.filter((r) => r.category === "double"),
        ...g.rooms.filter((r) => r.category === "single"),
      ];
      ordered.forEach((r, i) => {
        const roomId = `Chambre ${i + 1} / ${promoter}`;
        const packType = r.pack
          ? `${r.pack.name}${r.pack.sub ? ` - ${r.pack.sub}` : ""}`
          : r.booking.packName;
        const clients = r.clients;
        for (const client of clients) {
          if (targetOrigin !== "all" && client.origin !== targetOrigin) continue;
          const amount = guestAmount(r);
          const commission = guestCommission(r);
          spreadsheetRows.push([
            roomId,
            r.booking.roomNumber ?? "",
            client.firstName,
            client.lastName.toUpperCase(),
            formatSpreadsheetOrigin(client.country, client.origin === "morocco"),
            formatSpreadsheetDate(r.booking.arrivalDate),
            formatSpreadsheetDate(r.booking.departureDate),
            nightsOfRoom(r),
            packType,
            r.booking.roomType ?? "",
            amount,
            commission,
            "", // Paiement — filled in by the team
            "", // Reste à payer
            amount === "" ? "" : amount - (commission === "" ? 0 : commission),
            `${r.booking.ticketCode}${r.booking.notes ? ` — ${r.booking.notes}` : ""}`,
          ]);
        }
      });
    }

    const suffix =
      targetOrigin === "morocco" ? "maroc" : targetOrigin === "international" ? "etranger" : "all";
    downloadXlsx(
      `database-hotel-${suffix}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      [HOTEL_EXPORT_HEADER, ...spreadsheetRows],
      "Hôtel",
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            Répartition des chambres d’hôtel
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Attribution des chambres pour le Kenzi Solazur et rooming list par partenaire.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => downloadRoomingXlsx("morocco")}
            disabled={moroccanRooms.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors shadow-xs cursor-pointer disabled:opacity-40"
            title="Télécharger le fichier Excel contenant uniquement les participants marocains"
          >
            <Download className="h-3.5 w-3.5 text-slate-400" /> Export Maroc ({moroccanGuests})
          </button>
          <button
            onClick={() => downloadRoomingXlsx("international")}
            disabled={internationalRooms.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors shadow-xs cursor-pointer disabled:opacity-40"
            title="Télécharger le fichier Excel contenant uniquement les participants étrangers"
          >
            <Download className="h-3.5 w-3.5 text-slate-400" /> Export Étranger ({internationalGuests})
          </button>
          <button
            onClick={() => downloadRoomingXlsx("all")}
            disabled={rooms.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500 bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-400 transition shadow-xs cursor-pointer disabled:opacity-40"
            title="Télécharger le fichier Excel contenant toutes les chambres et tous les participants"
          >
            <Download className="h-3.5 w-3.5 text-zinc-950" /> Export Tous ({totalGuests})
          </button>
        </div>
      </div>

      {/* Room-number column missing */}
      {!roomReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 flex gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-800">
            <p className="font-semibold text-amber-700">
              Les numéros de chambre nécessitent une mise à jour de la base
            </p>
            <p className="mt-1">
              L’attribution des numéros de chambre ne peut pas encore être enregistrée. Ouvrez le
              tableau de bord Supabase → Éditeur SQL et exécutez le script{" "}
              <code className="font-mono bg-amber-100 px-1 rounded">supabase/room-number.sql</code>,
              puis actualisez cette page.
            </p>
          </div>
        </div>
      )}

      {/* Room-type column missing */}
      {!roomTypeReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 flex gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-800">
            <p className="font-semibold text-amber-700">
              Les types de chambre nécessitent une mise à jour de la base
            </p>
            <p className="mt-1">
              L’attribution des types de chambre ne peut pas encore être enregistrée. Ouvrez le
              tableau de bord Supabase → Éditeur SQL et exécutez le script{" "}
              <code className="font-mono bg-amber-100 px-1 rounded">supabase/room-type.sql</code>,
              puis actualisez cette page.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start justify-between gap-3">
          <p className="text-sm text-red-700">{error}</p>
          <button
            onClick={() => setError("")}
            className="text-red-400 hover:text-red-600 transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Stats - unslop clean metrics with Mediterranean azure accents */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-blue-500 bg-white shadow-xs p-4 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Chambres doubles</p>
            <BedDouble className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-blue-900 tabular-nums">{doubles.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-sky-500 bg-white shadow-xs p-4 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">
              Chambres individuelles
            </p>
            <Bed className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-sky-950 tabular-nums">{singles.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-indigo-500 bg-white shadow-xs p-4 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Participants</p>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{totalGuests}</p>
        </div>
        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-emerald-500 bg-white shadow-xs p-4 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Arrivés</p>
            <UserCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-emerald-700 tabular-nums">
            {checkedInCount}
            <span className="text-xs text-slate-400 font-normal"> / {rooms.length}</span>
          </p>
        </div>
      </div>

      {/* Type de chambre Inventory Allocation Overview */}
      <div className="rounded-xl border border-slate-200/80 bg-white shadow-xs p-4">
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-xs font-semibold text-slate-900 flex items-center gap-2">
            <Hotel className="h-4 w-4 text-slate-500" /> Attribution et inventaire des types de chambres
          </h4>
          <span className="text-xs text-slate-500">
            {assignedRoomTypeCount} sur {rooms.length} chambres attribuées
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 text-xs">
          {ROOM_TYPES.map((rt) => {
            const count = roomTypeCounts.get(rt.label) ?? 0;
            const isOver = rt.capacity !== undefined && count > rt.capacity;
            return (
              <div
                key={rt.id}
                className={`p-2.5 rounded-lg border flex flex-col justify-between transition-colors ${count > 0 ? "border-slate-200 bg-slate-50/70" : "border-slate-100 bg-slate-50/30"
                  }`}
              >
                <span className="font-medium text-slate-800 truncate">{rt.label}</span>
                <div className="mt-1 flex items-baseline justify-between">
                  <span
                    className={`font-semibold text-sm tabular-nums ${isOver ? "text-rose-600" : count > 0 ? "text-slate-900" : "text-slate-400"}`}
                  >
                    {count}
                  </span>
                  {rt.capacity !== undefined ? (
                    <span
                      className={`text-[11px] font-mono tabular-nums ${isOver ? "text-rose-500 font-semibold" : "text-slate-400"}`}
                    >
                      / {rt.capacity} max
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-300 font-mono">—</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Search + filter */}
      <div className="flex flex-col gap-3">
        {/* Origin Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 pb-3">
          <span className="text-xs font-medium text-slate-400 mr-1">
            Filtre :
          </span>
          <button
            onClick={() => setOriginFilter("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${originFilter === "all"
              ? "bg-slate-900 text-white shadow-xs"
              : "bg-white text-slate-600 border border-slate-200/80 hover:bg-slate-50"
              }`}
          >
            Toutes les chambres ({rooms.length})
          </button>
          <button
            onClick={() => setOriginFilter("morocco")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${originFilter === "morocco"
              ? "bg-rose-600 text-white shadow-xs"
              : "bg-rose-50/70 text-rose-700 border border-rose-200/80 hover:bg-rose-100/70"
              }`}
          >
            Maroc ({moroccanRooms.length})
          </button>
          <button
            onClick={() => setOriginFilter("international")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${originFilter === "international"
              ? "bg-slate-800 text-white shadow-xs"
              : "bg-slate-100 text-slate-700 border border-slate-200/80 hover:bg-slate-200/60"
              }`}
          >
            Étranger ({internationalRooms.length})
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un participant, une réservation, un partenaire ou une chambre…"
              className="w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-amber-500 transition"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-gray-600 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={includePending}
              onChange={(e) => setIncludePending(e.target.checked)}
              className="accent-amber-500"
            />
            Inclure les réservations en attente
          </label>
        </div>
      </div>

      {/* Groups */}
      {loading ? (
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-16 text-center text-sm text-gray-400">
          Chargement…
        </div>
      ) : rooms.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-16 text-center text-sm text-gray-400">
          <Building2 className="h-8 w-8 mx-auto mb-3 text-gray-300" />
          Aucune chambre confirmée pour le moment.
        </div>
      ) : (
        sortedGroups.map(([key, g]) => {
          const gDoubles = g.rooms.filter((r) => r.category === "double");
          const gSingles = g.rooms.filter((r) => r.category === "single");
          return (
            <div
              key={key}
              className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-gray-200 bg-[#13234d] flex items-center justify-between gap-3 flex-wrap">
                <h3 className="font-display text-sm tracking-wide text-white flex items-center gap-2">
                  <Users className="h-4 w-4 text-amber-300" />
                  {g.title}
                </h3>
                <p className="text-xs text-slate-300">
                  {gDoubles.length} doubles · {gSingles.length} individuelles ·{" "}
                  {g.rooms.reduce((s, r) => s + bookingPeopleCount(r.booking, packs), 0)}{" "}
                  participants
                </p>
              </div>
              {gDoubles.length > 0 && (
                <div className="px-5 pt-4">
                  <p className="text-xs font-semibold tracking-widest uppercase text-blue-600 flex items-center gap-1.5">
                    <BedDouble className="h-3.5 w-3.5" /> Chambres doubles ({gDoubles.length})
                  </p>
                  <HotelRoomTable
                    list={gDoubles}
                    resetKey={resetKey}
                    saveRoomNumber={saveRoomNumber}
                    saveRoomType={saveRoomType}
                    handleToggleArtist={handleToggleArtist}
                    openEditDates={openEditDates}
                    toggleArrived={toggleArrived}
                  />
                </div>
              )}
              {gSingles.length > 0 && (
                <div className="px-5 pt-4 pb-4">
                  <p className="text-xs font-semibold tracking-widest uppercase text-violet-600 flex items-center gap-1.5">
                    <Bed className="h-3.5 w-3.5" /> Chambres individuelles ({gSingles.length})
                  </p>
                  <HotelRoomTable
                    list={gSingles}
                    resetKey={resetKey}
                    saveRoomNumber={saveRoomNumber}
                    saveRoomType={saveRoomType}
                    handleToggleArtist={handleToggleArtist}
                    openEditDates={openEditDates}
                    toggleArrived={toggleArrived}
                  />
                </div>
              )}
              {gDoubles.length > 0 && gSingles.length === 0 && <div className="pb-4" />}
            </div>
          );
        })
      )}

      {/* Quick Edit Dates Modal */}
      {editingDatesBooking && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="font-display text-base font-bold text-gray-900 flex items-center gap-2">
                <Calendar className="h-5 w-5 text-amber-600" /> Modifier les dates du séjour
              </h3>
              <button
                onClick={() => setEditingDatesBooking(null)}
                className="text-gray-400 hover:text-gray-600 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="text-xs text-gray-600 bg-slate-50 p-2.5 rounded-lg space-y-1">
              <p className="font-semibold text-gray-900">{editingDatesBooking.customerName}</p>
              <p className="text-gray-500 font-mono">
                Billet : {editingDatesBooking.ticketCode} · {editingDatesBooking.packName}
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Date d’arrivée (Check-in)
                </label>
                <input
                  type="date"
                  value={datesForm.arrival}
                  onChange={(e) => setDatesForm({ ...datesForm, arrival: e.target.value })}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:border-amber-500 transition"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Date de départ (Check-out)
                </label>
                <input
                  type="date"
                  value={datesForm.departure}
                  min={datesForm.arrival || undefined}
                  onChange={(e) => setDatesForm({ ...datesForm, departure: e.target.value })}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:border-amber-500 transition"
                />
              </div>
              {datesForm.arrival && datesForm.departure && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded-lg font-medium flex items-center justify-between">
                  <span>Durée calculée :</span>
                  <span className="font-bold">
                    {Math.max(
                      0,
                      Math.round(
                        (new Date(datesForm.departure).getTime() -
                          new Date(datesForm.arrival).getTime()) /
                        (1000 * 60 * 60 * 24),
                      ),
                    )}{" "}
                    nuit(s)
                  </span>
                </div>
              )}
            </div>

            <p className="text-[11px] text-gray-500">
              La mise à jour s’applique immédiatement à la réservation et à l’hôtel.
            </p>

            <div className="flex items-center justify-end gap-3 border-t border-gray-100 pt-3">
              <button
                type="button"
                onClick={() => setEditingDatesBooking(null)}
                className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 transition cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={saveDates}
                disabled={savingDates}
                className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold transition cursor-pointer shadow-sm flex items-center gap-1.5"
              >
                <Check className="h-4 w-4" /> Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
