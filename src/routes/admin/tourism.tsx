import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { TopHorizontalScrollbar } from "@/components/TopHorizontalScrollbar";
import {
  Compass,
  MapPin,
  Calendar,
  Clock,
  Search,
  Download,
  Phone,
  Mail,
  Users,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Edit2,
  Trash2,
  X,
  ExternalLink,
  Sparkles,
  ChevronRight,
  TrendingUp,
  Plus,
} from "lucide-react";
import {
  getBookings,
  getPacks,
  getCollaborators,
  addBooking,
  updateBookingStatus,
  updateBooking,
  deleteBooking,
  ticketUrl,
  isTourismBooking,
  commissionLabel,
  isConfirmedBooking,
  type Booking,
  type BookingStatus,
  type Collaborator,
  type Pack,
} from "@/lib/admin-store";
import { sendFormNotification, ticketConfirmationEmail } from "@/lib/form-notify";
import { translateDynamicText, type Language } from "@/lib/translations";
import { buildExcursionSpreadsheet } from "@/lib/admin-export-data";
import { downloadXlsx } from "@/lib/spreadsheet-export";

export const Route = createFileRoute("/admin/tourism")({
  component: AdminTourismPage,
});

interface TourDefinition {
  id: string;
  name: string;
  shortName: string;
  date: string;
  time: string;
  location: string;
  pickup: string;
  pricePerPerson: number;
  currency: string;
  color: string;
}

const TOURS: TourDefinition[] = [
  {
    id: "tour-tangier",
    name: "Circuit découverte de Tanger",
    shortName: "Tanger",
    date: "Samedi · 9 janv. 2027",
    time: "15:00 – 19:00",
    location: "Tanger (Kasbah, cap Spartel, grottes d’Hercule)",
    pickup: "Hall de l’hôtel Kenzi Solazur",
    pricePerPerson: 15,
    currency: "€",
    color: "blue",
  },
  {
    id: "tour-asilah",
    name: "Circuit côtier d’Asilah",
    shortName: "Asilah",
    date: "Samedi · 9 janv. 2027",
    time: "12:00 – 19:00",
    location: "Asilah (médina blanche, remparts, front de mer)",
    pickup: "Hall de l’hôtel Kenzi Solazur",
    pricePerPerson: 25,
    currency: "€",
    color: "cyan",
  },
  {
    id: "tour-chefchaouen",
    name: "Circuit Perle bleue de Chefchaouen",
    shortName: "Chefchaouen",
    date: "Dimanche · 10 janv. 2027",
    time: "11:00 – 19:00",
    location: "Chefchaouen et montagnes du Rif",
    pickup: "Hall de l’hôtel Kenzi Solazur",
    pricePerPerson: 30,
    currency: "€",
    color: "indigo",
  },
];

function getTourId(b: Booking): string {
  if (b.packId?.startsWith("tour-")) return b.packId;
  const lower = (b.packName || "").toLowerCase();
  if (lower.includes("chefchaouen") || lower.includes("chawan") || lower.includes("chaouen")) {
    return "tour-chefchaouen";
  }
  if (lower.includes("asilah") || lower.includes("asella")) {
    return "tour-asilah";
  }
  return "tour-tangier";
}

function parseGuests(b: Booking): string[] {
  if (b.guestDetails) {
    try {
      const parsed = JSON.parse(b.guestDetails);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((g) => `${g.firstName || ""} ${g.lastName || ""}`.trim()).filter(Boolean);
      }
    } catch {
      // fallback
    }
  }
  if (b.customerName) {
    return b.customerName
      .split(/\s*&\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function AdminTourismPage() {
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New Tour Modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newForm, setNewForm] = useState({
    customerName: "",
    additionalGuests: "",
    tourId: "tour-tangier",
    numPeople: 1,
    email: "",
    phone: "",
    country: "Maroc",
    roomNumber: "",
    collaboratorId: "",
    notes: "",
  });

  // Edit Modal
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [editForm, setEditForm] = useState({
    customerName: "",
    tourId: "tour-tangier",
    numPeople: 1,
    email: "",
    phone: "",
    country: "",
    roomNumber: "",
    collaboratorId: "",
    notes: "",
    status: "pending" as BookingStatus,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Modal
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    const [b, p, c] = await Promise.all([getBookings(), getPacks(), getCollaborators()]);
    setBookings(b);
    setPacks(p);
    setCollaborators(c);
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const copy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  // Create new tour booking
  const handleCreateTourBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.customerName.trim() || !newForm.email.trim() || !newForm.phone.trim()) {
      alert("Veuillez renseigner le nom, l’e-mail et le téléphone du client.");
      return;
    }
    const tourDef = TOURS.find((t) => t.id === newForm.tourId) || TOURS[0];
    const extraNames = newForm.additionalGuests
      .split(/\s*&\s*|\s*,\s*|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const fullCustomerName =
      extraNames.length > 0
        ? [newForm.customerName.trim(), ...extraNames].join(" & ")
        : newForm.customerName.trim();

    try {
      await addBooking({
        packId: tourDef.id,
        packName: `Tourism: ${tourDef.name} (${tourDef.date})`,
        customerName: fullCustomerName,
        email: newForm.email.trim(),
        phone: newForm.phone.trim(),
        country: newForm.country.trim() || "Maroc",
        numPeople: Math.max(1, newForm.numPeople || 1),
        danceLevel: "",
        notes: newForm.notes.trim(),
        arrivalDate: "2027-01-09",
        departureDate: "2027-01-11",
        roomNumber: newForm.roomNumber.trim() || null,
        guestDetails: JSON.stringify(
          [newForm.customerName.trim(), ...extraNames].map((name) => {
            const parts = name.split(/\s+/);
            return {
              firstName: parts[0] || "",
              lastName: parts.slice(1).join(" ") || "",
            };
          }),
        ),
        status: "confirmed",
        collaboratorId: newForm.collaboratorId.trim() || null,
        source: newForm.collaboratorId.trim() ? "referral" : "manual",
      });
      setShowNewModal(false);
      setNewForm({
        customerName: "",
        additionalGuests: "",
        tourId: "tour-tangier",
        numPeople: 1,
        email: "",
        phone: "",
        country: "Maroc",
        roomNumber: "",
        collaboratorId: "",
        notes: "",
      });
      await reload();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  };

  // Filter only tourism bookings
  const tourismBookings = useMemo(() => {
    return bookings.filter(isTourismBooking);
  }, [bookings]);

  // Master non-tourism festival bookings for cross-linking display
  const festivalBookings = useMemo(() => {
    return bookings.filter((b) => !isTourismBooking(b));
  }, [bookings]);

  // KPIs (only confirmed bookings count towards revenue and participants)
  const stats = useMemo(() => {
    const active = tourismBookings.filter((b) => isConfirmedBooking(b));
    const totalGuests = active.reduce((sum, b) => sum + (b.numPeople || 1), 0);

    const tangierGuests = active
      .filter((b) => getTourId(b) === "tour-tangier")
      .reduce((sum, b) => sum + (b.numPeople || 1), 0);

    const asilahGuests = active
      .filter((b) => getTourId(b) === "tour-asilah")
      .reduce((sum, b) => sum + (b.numPeople || 1), 0);

    const chefchaouenGuests = active
      .filter((b) => getTourId(b) === "tour-chefchaouen")
      .reduce((sum, b) => sum + (b.numPeople || 1), 0);

    const totalRevenue = tangierGuests * 15 + asilahGuests * 25 + chefchaouenGuests * 30;
    const partnerCommissions = active
      .filter((b) => !!b.collaboratorId)
      .reduce((sum, b) => sum + (b.numPeople || 1) * 5, 0);
    const netRevenue = totalRevenue - partnerCommissions;

    return {
      totalGuests,
      tangierGuests,
      asilahGuests,
      chefchaouenGuests,
      totalRevenue,
      partnerCommissions,
      netRevenue,
    };
  }, [tourismBookings]);

  // Filtered rows for current tab & filters
  const filteredBookings = useMemo(() => {
    return tourismBookings.filter((b) => {
      const tourId = getTourId(b);
      if (activeTab !== "all" && tourId !== activeTab) return false;
      if (statusFilter !== "all" && b.status !== statusFilter) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        const guests = parseGuests(b).join(" ").toLowerCase();
        const collab = collaborators.find((c) => c.id === b.collaboratorId);
        const match =
          b.ticketCode?.toLowerCase().includes(q) ||
          b.customerName?.toLowerCase().includes(q) ||
          guests.includes(q) ||
          b.email?.toLowerCase().includes(q) ||
          b.phone?.toLowerCase().includes(q) ||
          b.roomNumber?.toLowerCase().includes(q) ||
          b.notes?.toLowerCase().includes(q) ||
          b.country?.toLowerCase().includes(q) ||
          collab?.name?.toLowerCase().includes(q) ||
          collab?.code?.toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [tourismBookings, activeTab, statusFilter, search, collaborators]);

  // Handle status update
  const handleStatusChange = async (id: string, newStatus: BookingStatus) => {
    try {
      await updateBookingStatus(id, newStatus);
      await reload();
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  };

  // Open Edit Modal
  const openEdit = (b: Booking) => {
    setEditingBooking(b);
    setEditForm({
      customerName: b.customerName || "",
      tourId: getTourId(b),
      numPeople: b.numPeople || 1,
      email: b.email || "",
      phone: b.phone || "",
      country: b.country || "",
      roomNumber: b.roomNumber || "",
      collaboratorId: b.collaboratorId || "",
      notes: b.notes || "",
      status: b.status,
    });
  };

  // Save Edit
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBooking) return;
    setSavingEdit(true);

    try {
      const tourDef = TOURS.find((t) => t.id === editForm.tourId) || TOURS[0];
      await updateBooking(editingBooking.id, {
        customerName: editForm.customerName,
        packId: tourDef.id,
        packName: `Tourism: ${tourDef.name} (${tourDef.date})`,
        numPeople: editForm.numPeople,
        email: editForm.email,
        phone: editForm.phone,
        country: editForm.country,
        roomNumber: editForm.roomNumber || null,
        collaboratorId: editForm.collaboratorId.trim() || null,
        source: editForm.collaboratorId.trim() ? "referral" : editingBooking.source || "manual",
        notes: editForm.notes,
        status: editForm.status,
      });

      setEditingBooking(null);
      await reload();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
    setSavingEdit(false);
  };

  // Delete
  const handleDelete = async (id: string) => {
    try {
      await deleteBooking(id);
      setDeletingId(null);
      await reload();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  };

  // Detailed Excel export for the current view or one excursion manifest.
  const exportXlsx = (tourId?: string) => {
    const list = tourId ? tourismBookings.filter((b) => getTourId(b) === tourId) : filteredBookings;

    const tourDef = tourId ? TOURS.find((t) => t.id === tourId) : null;
    const filename = tourDef
      ? `tableau-excursions-${tourDef.shortName}.xlsx`
      : `tableau-excursions-${new Date().toISOString().slice(0, 10)}.xlsx`;
    downloadXlsx(
      filename,
      buildExcursionSpreadsheet(list, packs, collaborators),
      tourDef ? tourDef.shortName : "Réservations d’excursions",
    );
  };

  // WhatsApp Tour Manifest Coordinator Dispatch
  const openWhatsAppCoordinator = (tour: TourDefinition) => {
    const list = tourismBookings.filter((b) => getTourId(b) === tour.id && isConfirmedBooking(b));
    const totalCount = list.reduce((s, b) => s + (b.numPeople || 1), 0);

    let message = `*Tangier Latin Festival 2027 — Liste de l’excursion*\n`;
    message += `📍 *Excursion :* ${tour.name}\n`;
    message += `📅 *Date et heure :* ${tour.date} (${tour.time})\n`;
    message += `🏨 *Départ :* ${tour.pickup}\n`;
    message += `👥 *Total des participants confirmés :* ${totalCount} pers.\n\n`;
    message += `*Liste des participants :*\n`;

    list.forEach((b, idx) => {
      const guests = parseGuests(b);
      const guestStr = guests.length > 0 ? guests.join(", ") : b.customerName;
      message += `${idx + 1}. *${guestStr}* (${b.numPeople || 1} pers.) — Chambre : ${b.roomNumber || "N/D"} — Tél. : ${b.phone || "N/D"}\n`;
    });

    const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(waUrl, "_blank");
  };

  const statusBadges: Record<string, string> = {
    pending: "bg-amber-50 text-amber-700 border-amber-200",
    confirmed: "bg-emerald-50 text-emerald-700 border-emerald-200",
    "checked-in": "bg-cyan-50 text-cyan-700 border-cyan-200",
    declined: "bg-red-50 text-red-700 border-red-200",
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Tourisme et excursions
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Gérez les réservations des excursions à Tanger, Asilah et Chefchaouen, exportez les
            listes des guides et suivez les présences.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition shadow-xs cursor-pointer border border-amber-400"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nouvelle réservation</span>
          </button>

          <button
            onClick={() => exportXlsx()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition cursor-pointer shadow-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export XLSX</span>
          </button>

          <button
            onClick={() => copy("public-link", `${window.location.origin}/book-tourism`)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer border shadow-xs ${copiedId === "public-link"
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200"
              }`}
          >
            {copiedId === "public-link" ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedId === "public-link" ? "Lien copié" : "Copier /book-tourism"}</span>
          </button>

          <Link
            to="/book-tourism"
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition shadow-xs cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Ouvrir la page</span>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-indigo-600 bg-white p-4 shadow-xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium text-slate-500">
              Total participants
            </span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
            {stats.totalGuests}
          </p>
          <span className="text-[11px] text-slate-400">Passagers confirmés</span>
        </div>

        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-sky-500 bg-white p-4 shadow-xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium text-slate-500">Excursion Tanger</span>
            <MapPin className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
            {stats.tangierGuests}
          </p>
          <span className="text-[11px] text-slate-500">Sam. 9 janv. (15 €)</span>
        </div>

        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-amber-500 bg-white p-4 shadow-xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium text-slate-500">Excursion Asilah</span>
            <MapPin className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
            {stats.asilahGuests}
          </p>
          <span className="text-[11px] text-slate-500">
            Sam. 9 janv. (25 €)
          </span>
        </div>

        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-indigo-500 bg-white p-4 shadow-xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium text-slate-500">Chefchaouen</span>
            <MapPin className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-indigo-950">
            {stats.chefchaouenGuests}
          </p>
          <span className="text-[11px] text-slate-500">Dim. 10 janv. (30 €)</span>
        </div>

        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-rose-500 bg-white p-4 shadow-xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium text-slate-500">
              Commissions
            </span>
            <Users className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
            {stats.partnerCommissions} €
          </p>
          <span className="text-[11px] text-slate-500">5 € / participant</span>
        </div>

        <div className="rounded-xl border border-slate-200/80 border-l-4 border-l-emerald-600 bg-white p-4 shadow-xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium text-slate-500">Revenu total net</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-emerald-700">
            {stats.netRevenue} €
          </p>
          <span className="text-[11px] text-slate-500">
            {stats.totalRevenue} € brut − {stats.partnerCommissions} € comm.
          </span>
        </div>
      </div>

      {/* Destination Tour Overview Cards with Manifest Actions */}
      <div className="grid md:grid-cols-3 gap-3">
        {TOURS.map((t) => {
          const count = tourismBookings
            .filter((b) => getTourId(b) === t.id && isConfirmedBooking(b))
            .reduce((s, b) => s + (b.numPeople || 1), 0);

          return (
            <div
              key={t.id}
              className={`rounded-xl border bg-white p-4 shadow-xs flex flex-col justify-between ${activeTab === t.id ? "border-slate-700 ring-1 ring-slate-700" : "border-slate-200/80"
                }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/60 font-medium text-[11px]">
                    {t.shortName}
                  </span>
                  <span className="text-lg font-semibold tabular-nums text-slate-900">
                    {count} <span className="text-xs text-slate-500 font-normal">pax</span>
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-slate-900 mt-2">{t.name}</h3>

                <div className="mt-2 space-y-1 text-xs text-slate-600">
                  <p className="flex items-center gap-1.5 font-medium">
                    <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span>{t.date}</span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span>{t.time}</span>
                  </p>
                  <p className="flex items-center gap-1.5 text-slate-500">
                    <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{t.pickup}</span>
                  </p>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => exportXlsx(t.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition cursor-pointer shadow-xs"
                  title="Exporter la liste Excel pour le chauffeur et le guide"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Manifeste XLSX</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWhatsAppCoordinator(t)}
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-medium transition cursor-pointer shadow-xs"
                  title="Envoyer la liste des passagers au coordinateur via WhatsApp"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>WhatsApp</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Table Area */}
      <div className="rounded-xl border border-slate-200/80 bg-white shadow-xs">
        {/* Filter Bar & Tabs */}
        <div className="p-3.5 border-b border-slate-100 bg-slate-50/50 rounded-t-xl flex flex-col md:flex-row items-center justify-between gap-3">
          {/* Destination Tabs */}
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg w-full md:w-auto overflow-x-auto">
            <button
              onClick={() => setActiveTab("all")}
              className={`px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer shrink-0 ${activeTab === "all"
                  ? "bg-white text-slate-900 shadow-xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
                }`}
            >
              Toutes les excursions ({tourismBookings.length})
            </button>
            {TOURS.map((t) => {
              const tabCount = tourismBookings.filter((b) => getTourId(b) === t.id).length;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer shrink-0 ${activeTab === t.id
                      ? "bg-white text-slate-900 shadow-xs font-semibold"
                      : "text-slate-600 hover:text-slate-900"
                    }`}
                >
                  {t.shortName} ({tabCount})
                </button>
              );
            })}
          </div>

          {/* Search and Status Filters */}
          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher nom, téléphone, billet…"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-slate-400 focus:ring-1 focus:ring-slate-400"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-slate-400 focus:ring-1 focus:ring-slate-400 font-medium text-slate-700 cursor-pointer"
            >
              <option value="all">Tous les statuts</option>
              <option value="pending">En attente</option>
              <option value="confirmed">Confirmé</option>
              <option value="checked-in">Arrivé</option>
              <option value="declined">Refusé</option>
            </select>
          </div>
        </div>

        {/* Table Content */}
        {loading ? (
          <div className="py-20 text-center text-xs text-slate-400 font-medium">
            Chargement des réservations d’excursions…
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="py-16 text-center text-slate-400 space-y-2">
            <Compass className="h-8 w-8 mx-auto text-slate-300" />
            <p className="text-sm font-semibold text-slate-600">Aucune réservation d’excursion</p>
            <p className="text-xs text-slate-400">
              Les réservations d’excursion effectuées via{" "}
              <code className="font-mono text-slate-600">/book-tourism</code> apparaîtront ici.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5 p-3.5 pt-2">
            <TopHorizontalScrollbar targetRef={tableContainerRef} label="Défilement excursions" />
            <div ref={tableContainerRef} className="overflow-x-auto rounded-b-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/75 text-slate-500">
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500">Billet / client principal</th>
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500">Excursion / date</th>
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500 text-center">Pax</th>
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500">Tous les participants</th>
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500">Contact et chambre</th>
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500">Source / partenaire</th>
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500 text-center">Total</th>
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500 text-center">Statut</th>
                    <th className="px-4 py-2.5 text-xs font-medium text-slate-500 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-normal">
                  {filteredBookings.map((b) => {
                    const tour = TOURS.find((t) => t.id === getTourId(b)) || TOURS[0];
                    const guests = parseGuests(b);
                    const collab = collaborators.find((c) => c.id === b.collaboratorId);
                    const cost = (b.numPeople || 1) * tour.pricePerPerson;

                    // Find linked festival booking
                    const linkedFest = festivalBookings.find((fb) => {
                      if (b.notes?.includes(fb.ticketCode)) return true;
                      const fbPhone = (fb.phone || "").replace(/\D/g, "");
                      const bPhone = (b.phone || "").replace(/\D/g, "");
                      if (
                        fbPhone.length >= 6 &&
                        bPhone.length >= 6 &&
                        (fbPhone.endsWith(bPhone.slice(-8)) || bPhone.endsWith(fbPhone.slice(-8)))
                      )
                        return true;
                      if (fb.email && b.email && fb.email.toLowerCase() === b.email.toLowerCase())
                        return true;
                      return false;
                    });

                    return (
                      <tr key={b.id} className="hover:bg-blue-50/30 transition">
                        {/* Ticket Code & Lead */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <a
                              href={ticketUrl(b.ticketCode)}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono text-blue-700 font-bold hover:underline"
                            >
                              {b.ticketCode}
                            </a>
                          </div>
                          <p className="font-bold text-gray-900 mt-0.5">{b.customerName}</p>
                          <span className="text-[10px] text-gray-400">
                            {new Date(b.createdAt).toLocaleDateString("fr-FR")}
                          </span>
                          {linkedFest && (
                            <div className="mt-1">
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold"
                                title={`Lié à la réservation du festival : ${linkedFest.customerName} (${linkedFest.packName})`}
                              >
                                <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                                <span>Pass #{linkedFest.ticketCode}</span>
                              </span>
                            </div>
                          )}
                        </td>

                        {/* Excursion & Date */}
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-blue-100 text-blue-900">
                            {tour.name}
                          </span>
                          <p className="text-[11px] text-gray-600 font-medium mt-1">{tour.date}</p>
                          <p className="text-[10px] text-gray-400">{tour.time}</p>
                        </td>

                        {/* Pax */}
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-slate-100 font-display font-bold text-slate-800 text-xs">
                            {b.numPeople || 1}
                          </span>
                        </td>

                        {/* Tous les participants */}
                        <td className="px-4 py-3 max-w-[200px]">
                          {guests.length > 0 ? (
                            <div className="space-y-0.5">
                              {guests.map((gName, idx) => (
                                <p key={idx} className="text-gray-800 font-medium truncate">
                                  • {gName}
                                </p>
                              ))}
                            </div>
                          ) : (
                            <span className="text-gray-400 italic">Aucun nom renseigné</span>
                          )}
                          {b.notes && (
                            <p className="mt-1 text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200/60 line-clamp-2">
                              {b.notes}
                            </p>
                          )}
                        </td>

                        {/* Contact & Room */}
                        <td className="px-4 py-3">
                          <p className="text-gray-700 truncate">{b.email}</p>
                          <div className="flex items-center gap-1 mt-0.5 text-gray-600">
                            <Phone className="h-3 w-3 text-gray-400" />
                            <span>{b.phone}</span>
                          </div>
                          {b.roomNumber && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                              Chambre : {b.roomNumber}
                            </span>
                          )}
                        </td>

                        {/* Source / partenaire */}
                        <td className="px-4 py-3">
                          {collab ? (
                            <div>
                              <span className="font-bold text-gray-800">{collab.name}</span>
                              <span className="block text-[10px] font-mono text-blue-600">
                                {collab.code}
                              </span>
                            </div>
                          ) : (
                            <span className="text-gray-400">Site web direct</span>
                          )}
                        </td>

                        {/* Price Total */}
                        <td className="px-4 py-3 text-center">
                          <span className="font-display font-extrabold text-blue-700 text-sm">
                            {cost} €
                          </span>
                        </td>

                        {/* Status */}
                        <td className="px-4 py-3 text-center">
                          <select
                            value={b.status}
                            onChange={(e) =>
                              handleStatusChange(b.id, e.target.value as BookingStatus)
                            }
                            className={`appearance-none rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border cursor-pointer focus:outline-none ${statusBadges[b.status] || statusBadges.pending
                              }`}
                          >
                            <option value="pending">En attente</option>
                            <option value="confirmed">Confirmé</option>
                            <option value="checked-in">Arrivé</option>
                            <option value="declined">Refusé</option>
                          </select>
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => openEdit(b)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                              title="Modifier la réservation d’excursion"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => setDeletingId(b.id)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                              title="Supprimer la réservation"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Nouvelle réservation d’excursion Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-amber-600">
                  Réservation directe d’excursion
                </span>
                <h3 className="font-display text-lg font-bold text-gray-900">
                  Nouvelle réservation d’excursion
                </h3>
              </div>
              <button
                onClick={() => setShowNewModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTourBooking} className="space-y-4 text-xs">
              {/* Tour Selection */}
              <div>
                <label className="block text-gray-700 font-bold mb-1">
                  Excursion choisie <span className="text-red-500">*</span>
                </label>
                <select
                  value={newForm.tourId}
                  onChange={(e) => setNewForm({ ...newForm, tourId: e.target.value })}
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-xs focus:outline-none focus:border-amber-500 font-medium"
                >
                  {TOURS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} — {t.date} ({t.pricePerPerson} {t.currency}/personne)
                    </option>
                  ))}
                </select>

                {(() => {
                  const selTour = TOURS.find((t) => t.id === newForm.tourId) || TOURS[0];
                  const total = selTour.pricePerPerson * (newForm.numPeople || 1);
                  return (
                    <div className="mt-2 p-2.5 rounded-xl bg-blue-50/80 border border-blue-200 flex items-center justify-between text-blue-900">
                      <div>
                        <span className="font-bold">{selTour.name}</span>
                        <p className="text-[11px] text-blue-700 mt-0.5">
                          {selTour.location} · {selTour.time}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-bold text-blue-950">
                          {total} {selTour.currency}
                        </span>
                        <p className="text-[10px] text-blue-600">
                          ({selTour.pricePerPerson} {selTour.currency} × {newForm.numPeople || 1}{" "}
                          pax)
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Attribuer à un partenaire / collaborateur */}
              <div>
                <label className="block text-gray-700 font-bold mb-1">
                  Attribuer à un partenaire / collaborateur
                </label>
                <select
                  value={newForm.collaboratorId}
                  onChange={(e) => setNewForm({ ...newForm, collaboratorId: e.target.value })}
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs focus:outline-none focus:border-amber-500 font-medium"
                >
                  <option value="">Direct / site officiel (sans partenaire)</option>
                  {collaborators.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code}) — {commissionLabel(c)}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-gray-500">
                  L’attribution à un partenaire ajoute une commission de 5 € par participant dans
                  son espace partenaire.
                </p>
              </div>

              {/* Lead Guest Name */}
              <div>
                <label className="block text-gray-700 font-bold mb-1">
                  Nom du participant principal <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Prénom et nom"
                  value={newForm.customerName}
                  onChange={(e) => setNewForm({ ...newForm, customerName: e.target.value })}
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs focus:outline-none focus:border-amber-500"
                />
              </div>

              {/* Additional guests if numPeople >= 2 */}
              {newForm.numPeople >= 2 && (
                <div>
                  <label className="block text-gray-700 font-bold mb-1">
                    Participants supplémentaires (2, 3…)
                  </label>
                  <input
                    type="text"
                    value={newForm.additionalGuests}
                    onChange={(e) => setNewForm({ ...newForm, additionalGuests: e.target.value })}
                    placeholder="e.g. Maria Gonzalez, Carlos Gomez"
                    className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs focus:outline-none focus:border-amber-500"
                  />
                  <p className="mt-1 text-[11px] text-gray-500">
                    Separate names with commas or &amp; for the guide manifest.
                  </p>
                </div>
              )}

              {/* Nombre de participants et chambre d’hôtel */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">
                    Nombre de participants <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    required
                    value={newForm.numPeople}
                    onChange={(e) =>
                      setNewForm({ ...newForm, numPeople: parseInt(e.target.value, 10) || 1 })
                    }
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-amber-500 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-gray-700 font-bold mb-1">
                    Nº de chambre d’hôtel (facultatif)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 214"
                    value={newForm.roomNumber}
                    onChange={(e) => setNewForm({ ...newForm, roomNumber: e.target.value })}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {/* Email & Phone */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">
                    E-mail <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={newForm.email}
                    onChange={(e) => setNewForm({ ...newForm, email: e.target.value })}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-gray-700 font-bold mb-1">
                    Téléphone / WhatsApp <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newForm.phone}
                    onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {/* Country & automatic status */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Pays</label>
                  <input
                    type="text"
                    value={newForm.country}
                    onChange={(e) => setNewForm({ ...newForm, country: e.target.value })}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Statut initial</label>
                  <div className="w-full rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                    Confirmé automatiquement
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-gray-700 font-bold mb-1">
                  Demandes particulières / notes
                </label>
                <textarea
                  rows={2}
                  value={newForm.notes}
                  onChange={(e) => setNewForm({ ...newForm, notes: e.target.value })}
                  placeholder="Régime alimentaire, accessibilité, etc."
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 font-bold hover:bg-gray-50 transition cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-500 text-zinc-950 font-bold hover:bg-amber-400 transition cursor-pointer"
                >
                  Créer la réservation d’excursion
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Booking Modal */}
      {editingBooking && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-blue-600">
                  Modifier l’inscription
                </span>
                <h3 className="font-display text-lg font-bold text-gray-900">
                  {editingBooking.ticketCode}
                </h3>
              </div>
              <button
                onClick={() => setEditingBooking(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              <div>
                <label className="block text-gray-700 font-bold mb-1">
                  Nom du client principal
                </label>
                <input
                  type="text"
                  required
                  value={editForm.customerName}
                  onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })}
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Excursion choisie</label>
                  <select
                    value={editForm.tourId}
                    onChange={(e) => setEditForm({ ...editForm, tourId: e.target.value })}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-blue-500 font-medium"
                  >
                    {TOURS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-gray-700 font-bold mb-1">
                    Nombre de participants
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    required
                    value={editForm.numPeople}
                    onChange={(e) =>
                      setEditForm({ ...editForm, numPeople: parseInt(e.target.value, 10) || 1 })
                    }
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-blue-500 font-bold"
                  />
                </div>
              </div>

              {/* Attribuer à un partenaire / collaborateur */}
              <div>
                <label className="block text-gray-700 font-bold mb-1">
                  Attribuer à un partenaire / collaborateur
                </label>
                <select
                  value={editForm.collaboratorId}
                  onChange={(e) => setEditForm({ ...editForm, collaboratorId: e.target.value })}
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs focus:outline-none focus:border-blue-500 font-medium"
                >
                  <option value="">Direct / site officiel (sans partenaire)</option>
                  {collaborators.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code}) — {commissionLabel(c)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">E-mail</label>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Téléphone / WhatsApp</label>
                  <input
                    type="text"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-bold mb-1">
                    N° de chambre d’hôtel
                  </label>
                  <input
                    type="text"
                    value={editForm.roomNumber}
                    onChange={(e) => setEditForm({ ...editForm, roomNumber: e.target.value })}
                    placeholder="Chambre 314 (facultatif)"
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Statut</label>
                  <select
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({ ...editForm, status: e.target.value as BookingStatus })
                    }
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:border-blue-500 font-medium"
                  >
                    <option value="pending">En attente</option>
                    <option value="confirmed">Confirmé</option>
                    <option value="checked-in">Arrivé</option>
                    <option value="declined">Refusé</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-gray-700 font-bold mb-1">Notes / demandes</label>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingBooking(null)}
                  className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 font-bold hover:bg-gray-50 transition cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-700 transition cursor-pointer disabled:opacity-50"
                >
                  {savingEdit ? "Enregistrement…" : "Enregistrer les modifications"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 grid place-items-center mx-auto">
              <Trash2 className="h-6 w-6" />
            </div>
            <h3 className="font-display text-base font-bold text-gray-900">
              Supprimer la réservation d’excursion ?
            </h3>
            <p className="text-xs text-gray-500">
              Voulez-vous vraiment supprimer définitivement cette inscription à une excursion ?
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                onClick={() => setDeletingId(null)}
                className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer"
              >
                Annuler
              </button>
              <button
                onClick={() => handleDelete(deletingId)}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition cursor-pointer"
              >
                Oui, supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
