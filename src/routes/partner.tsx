import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect, useCallback } from "react";
import QRCode from "qrcode";
import {
  Ticket,
  QrCode,
  Copy,
  CheckCircle2,
  LogOut,
  Lock,
  Users,
  Sparkles,
  Mail,
  Phone,
  Euro,
  Trophy,
  Compass,
  MapPin,
  ExternalLink,
  Calendar,
  Clock,
  ChevronDown,
  ChevronUp,
  Info,
  Bed,
  Moon,
  Eye,
  Search,
  Filter,
  Tag,
  TrendingUp,
  Building2,
  MessageSquare,
  AlertCircle,
} from "lucide-react";
import {
  partnerLogin,
  requestPasswordReset,
  resetPartnerPassword,
  getPacks,
  getBookings,
  getDiscountCodes,
  updateBookingStatus,
  collaboratorRevenue,
  collaboratorCommission,
  collaboratorTourismCommission,
  collaboratorFestivalCommission,
  collaboratorMissionProgress,
  collaboratorTourismRevenue,
  isTourismBooking,
  isTransferBooking,
  getTourismPrice,
  commissionLabel,
  formatMoney,
  formatForPartner,
  moneyIn,
  emptyMoney,
  type Money,
  packLabel,
  ticketUrl,
  partnerShareLink,
  partnerTourismShareLink,
  packRoomCategory,
  partnerCurrency,
  isConfirmedBooking,
  type Collaborator,
  type Pack,
  type Booking,
  type BookingStatus,
  type DiscountCode,
  createPartnerAccount,
  normalizePhone,
  getPayments,
  bookingAmountDueMad,
  formatMad,
  guestOrigin,
  EUR_TO_MAD,
  type BookingPayment,
} from "@/lib/admin-store";
import { savePartnerSession, clearPartnerSession, restorePartnerSession } from "@/lib/partner-auth";
import { getPartnerImpersonation } from "@/lib/auth-store";
import { bookingUnitPrice } from "@/lib/admin-store";
import { sendFormNotification, ticketConfirmationEmail } from "@/lib/form-notify";
import { translateDynamicText, type Language } from "@/lib/translations";

export const Route = createFileRoute("/partner")({
  head: () => ({
    meta: [{ title: "Partner Portal — Tangier International Latin Festival" }],
  }),
  component: PartnerPortal,
});

// Short shareable link (tickets.tangierlatinfestival.com/CODE); the /book
// page applies the partner's language automatically.
function getBookingUrl(code: string, lang?: string): string {
  return partnerShareLink(code, lang);
}

function getTourismBookingUrl(code: string, lang?: string): string {
  return partnerTourismShareLink(code, lang);
}

function PartnerPortal() {
  const [checking, setChecking] = useState(true);
  const [partner, setPartner] = useState<Collaborator | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [view, setView] = useState<"login" | "forgot" | "reset" | "signup">("login");
  const [lang, setLang] = useState<"en" | "fr" | "es">("en");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const token = urlParams.get("resetToken");
      const l = urlParams.get("lang")?.toLowerCase();
      if (l === "fr" || l === "es" || l === "en") {
        setLang(l);
      }
      if (token) {
        setResetToken(token);
        setView("reset");
      }
    }
    restorePartnerSession().then((c) => {
      setPartner(c);
      setChecking(false);
    });
  }, []);

  if (checking) {
    return (
      <div className="min-h-screen bg-slate-100 grid place-items-center">
        <p className="text-sm text-gray-400 tracking-widest uppercase">Loading…</p>
      </div>
    );
  }

  if (partner) {
    return (
      <Portal
        partner={{ ...partner, language: partner.language ?? lang }}
        onSignOut={() => setPartner(null)}
      />
    );
  }

  if (view === "reset" && resetToken) {
    return (
      <SetPasswordScreen
        token={resetToken}
        lang={lang}
        setLang={setLang}
        onSuccess={() => {
          if (typeof window !== "undefined") {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
          setView("login");
        }}
        onBackToLogin={() => setView("login")}
      />
    );
  }

  if (view === "forgot") {
    return (
      <RequestResetScreen lang={lang} setLang={setLang} onBackToLogin={() => setView("login")} />
    );
  }

  if (view === "signup") {
    return (
      <SignUpScreen
        lang={lang}
        setLang={setLang}
        onSuccess={() => setView("login")}
        onCancel={() => setView("login")}
      />
    );
  }

  return (
    <LoginScreen
      lang={lang}
      setLang={setLang}
      onLogin={(c) => setPartner(c)}
      onForgotPassword={() => setView("forgot")}
      onSignup={() => setView("signup")}
    />
  );
}

// ─── Login ────────────────────────────────────────────────────────────

function AuthLangSwitcher({
  lang,
  setLang,
}: {
  lang: "en" | "fr" | "es";
  setLang: (l: "en" | "fr" | "es") => void;
}) {
  const flags = [
    { code: "en", label: "EN", flag: "https://flagcdn.com/us.svg" },
    { code: "fr", label: "FR", flag: "https://flagcdn.com/fr.svg" },
    { code: "es", label: "ES", flag: "https://flagcdn.com/es.svg" },
  ] as const;

  return (
    <div className="flex items-center justify-center gap-2 mt-3">
      {flags.map((f) => (
        <button
          key={f.code}
          type="button"
          onClick={() => setLang(f.code)}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer border ${
            lang === f.code
              ? "bg-amber-400/20 text-amber-300 border-amber-400/50 shadow-sm"
              : "bg-white/10 text-slate-300 border-transparent hover:bg-white/20"
          }`}
        >
          <img src={f.flag} alt={f.label} className="w-3.5 h-3.5 rounded-full object-cover" />
          <span>{f.label}</span>
        </button>
      ))}
    </div>
  );
}

// ─── Login ────────────────────────────────────────────────────────────

function LoginScreen({
  lang,
  setLang,
  onLogin,
  onForgotPassword,
  onSignup,
}: {
  lang: "en" | "fr" | "es";
  setLang: (l: "en" | "fr" | "es") => void;
  onLogin: (c: Collaborator) => void;
  onForgotPassword: () => void;
  onSignup: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const tr = (en: string, fr: string, es: string) => (lang === "fr" ? fr : lang === "es" ? es : en);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const result = await partnerLogin(email, password);
    if (result.success) {
      savePartnerSession(email.trim().toLowerCase(), password.trim());
      onLogin(result.collaborator);
    } else {
      setError(result.error);
    }
    setBusy(false);
  };

  return (
    <div
      className="min-h-screen bg-slate-100 flex flex-col"
      style={{ fontFamily: "'Poppins','Segoe UI',system-ui,sans-serif" }}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap');`}</style>

      {/* Banner */}
      <div className="w-full bg-[#13234d] bg-gradient-to-r from-[#0d1a3d] via-[#13234d] to-[#1d3a7a] py-8 px-6 text-center shadow-md">
        <p className="text-amber-400 text-xs tracking-[0.4em] uppercase">Tangier International</p>
        <h1 className="mt-1 text-white text-3xl md:text-4xl font-bold tracking-wide">
          LATIN FESTIVAL
        </h1>
        <p className="mt-2 text-slate-300 text-sm">
          January 07–11, 2027 · Kenzi Solazur Hotel, Tangier —{" "}
          <span className="text-amber-300 font-semibold">
            {tr("Partner Portal", "Espace Partenaire", "Área Colaboradores")}
          </span>
        </p>

        {/* Language Switcher */}
        <AuthLangSwitcher lang={lang} setLang={setLang} />
      </div>

      <div className="flex-1 flex items-start justify-center px-4 pt-10 pb-10">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-lg shadow-lg overflow-hidden border border-gray-200">
            {/* Card header */}
            <div className="bg-[#333a45] px-6 py-4 text-center">
              <h2 className="text-white text-lg font-semibold">
                {tr("Partner Login", "Connexion Partenaire", "Inicio de Sesión Colaborador")}
              </h2>
            </div>

            <form onSubmit={handleSubmit} className="p-8 space-y-5">
              <p className="text-center text-sm font-semibold text-gray-700">
                {tr(
                  "Please enter your registered email and password",
                  "Veuillez entrer votre e-mail enregistré et votre mot de passe",
                  "Por favor, introduce tu correo electrónico registrado y contraseña",
                )}
              </p>
              {error && (
                <div className="p-3.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-sm text-center font-medium leading-relaxed">
                  {error}
                </div>
              )}
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
                placeholder={tr("Partner Email", "E-mail Partenaire", "Correo del Colaborador")}
                className="w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all"
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
                placeholder={tr("Password", "Mot de passe", "Contraseña")}
                className="w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all"
              />
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={onForgotPassword}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition cursor-pointer"
                >
                  {tr("Forgot Password?", "Mot de passe oublié ?", "¿Olvidaste la contraseña?")}
                </button>
              </div>
              <div className="pt-2 text-center">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-2 bg-[#c8102e] hover:bg-[#a60d26] text-white rounded-md px-10 py-3 font-semibold shadow transition-all cursor-pointer disabled:opacity-50 w-full"
                >
                  <Lock className="h-4 w-4" />{" "}
                  {busy
                    ? tr("Signing in…", "Connexion…", "Iniciando sesión…")
                    : tr("Partner Login", "Se connecter", "Iniciar Sesión")}
                </button>
              </div>
            </form>
          </div>
          <div className="mt-6 text-center">
            <Link
              to="/"
              search={lang && lang !== "en" ? { lang } : undefined}
              className="text-xs text-gray-400 hover:text-gray-600 transition"
            >
              ←{" "}
              {tr(
                "Back to the festival website",
                "Retour au site du festival",
                "Volver al sitio web del festival",
              )}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Request Password Reset ───────────────────────────────────────────

function RequestResetScreen({
  lang,
  setLang,
  onBackToLogin,
}: {
  lang: "en" | "fr" | "es";
  setLang: (l: "en" | "fr" | "es") => void;
  onBackToLogin: () => void;
}) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const tr = (en: string, fr: string, es: string) => (lang === "fr" ? fr : lang === "es" ? es : en);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await requestPasswordReset(email, lang);
    setBusy(false);
    if (res.success) {
      setSent(true);
    } else {
      setError(
        res.error ||
          tr(
            "Failed to send password setup email.",
            "Échec de l'envoi de l'e-mail de réinitialisation.",
            "Error al enviar el correo de restablecimiento.",
          ),
      );
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-100 flex flex-col"
      style={{ fontFamily: "'Poppins','Segoe UI',system-ui,sans-serif" }}
    >
      <div className="w-full bg-[#13234d] py-8 px-6 text-center shadow-md">
        <h1 className="text-white text-3xl font-bold tracking-wide">
          {tr(
            "Set / Reset Password",
            "Créer / Réinitialiser le mot de passe",
            "Establecer / Restablecer Contraseña",
          )}
        </h1>
        <AuthLangSwitcher lang={lang} setLang={setLang} />
      </div>

      <div className="flex-1 flex items-start justify-center px-4 pt-10 pb-10">
        <div className="w-full max-w-md bg-white rounded-lg shadow-lg border border-gray-200 overflow-hidden">
          <div className="bg-[#333a45] px-6 py-4 text-center">
            <h2 className="text-white text-lg font-semibold">
              {tr("Password Setup", "Configuration du mot de passe", "Configuración de contraseña")}
            </h2>
          </div>

          <div className="p-8">
            {sent ? (
              <div className="text-center space-y-4">
                <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
                <h3 className="text-lg font-semibold text-gray-800">
                  {tr("Email Sent!", "E-mail envoyé !", "¡Correo enviado!")}
                </h3>
                <p className="text-sm text-gray-600">
                  {tr(
                    `If an account exists for ${email}, we have emailed you a link to create or reset your password.`,
                    `Si un compte existe pour ${email}, nous vous avons envoyé par e-mail un lien pour créer ou réinitialiser votre mot de passe.`,
                    `Si existe una cuenta para ${email}, te hemos enviado un enlace para crear o restablecer tu contraseña.`,
                  )}
                </p>
                <button
                  onClick={onBackToLogin}
                  className="mt-4 bg-[#13234d] text-white px-6 py-2.5 rounded-md text-sm font-semibold hover:bg-slate-800 transition cursor-pointer"
                >
                  {tr("Return to Login", "Retour à la connexion", "Volver al inicio de sesión")}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <p className="text-sm text-gray-600 text-center">
                  {tr(
                    "Enter your registered partner email to receive a password creation or reset link.",
                    "Entrez votre adresse e-mail partenaire enregistrée pour recevoir un lien de création ou de réinitialisation de mot de passe.",
                    "Introduce tu correo electrónico registrado de colaborador para recibir un enlace de creación o restablecimiento de contraseña.",
                  )}
                </p>
                {error && (
                  <div className="p-3 rounded-md bg-red-50 border border-red-200 text-red-600 text-sm text-center">
                    {error}
                  </div>
                )}
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder={tr("Partner Email", "E-mail Partenaire", "Correo del Colaborador")}
                  className="w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full bg-[#c8102e] hover:bg-[#a60d26] text-white rounded-md py-3 font-semibold shadow transition-all cursor-pointer disabled:opacity-50"
                >
                  {busy
                    ? tr("Sending link…", "Envoi en cours…", "Enviando enlace…")
                    : tr(
                        "Send Password Setup Email",
                        "Envoyer le lien de réinitialisation",
                        "Enviar correo de restablecimiento",
                      )}
                </button>
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={onBackToLogin}
                    className="text-xs text-gray-500 hover:text-gray-700 transition cursor-pointer"
                  >
                    ← {tr("Back to Login", "Retour à la connexion", "Volver al inicio de sesión")}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Set New Password ──────────────────────────────────────────────────

function SetPasswordScreen({
  token,
  lang,
  setLang,
  onSuccess,
  onBackToLogin,
}: {
  token: string;
  lang: "en" | "fr" | "es";
  setLang: (l: "en" | "fr" | "es") => void;
  onSuccess: () => void;
  onBackToLogin: () => void;
}) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);

  const tr = (en: string, fr: string, es: string) => (lang === "fr" ? fr : lang === "es" ? es : en);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError(
        tr(
          "Passwords do not match.",
          "Les mots de passe ne correspondent pas.",
          "Las contraseñas no coinciden.",
        ),
      );
      return;
    }
    setBusy(true);
    setError("");
    const res = await resetPartnerPassword(token, newPassword);
    setBusy(false);
    if (res.success) {
      setSuccess(true);
      setTimeout(() => {
        onSuccess();
      }, 2000);
    } else {
      setError(
        res.error ||
          tr(
            "Failed to reset password.",
            "Échec de la réinitialisation du mot de passe.",
            "Error al restablecer la contraseña.",
          ),
      );
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-100 flex flex-col"
      style={{ fontFamily: "'Poppins','Segoe UI',system-ui,sans-serif" }}
    >
      <div className="w-full bg-[#13234d] py-8 px-6 text-center shadow-md">
        <h1 className="text-white text-3xl font-bold tracking-wide">
          {tr("Create Password", "Créer un mot de passe", "Crear Contraseña")}
        </h1>
        <AuthLangSwitcher lang={lang} setLang={setLang} />
      </div>

      <div className="flex-1 flex items-start justify-center px-4 pt-10 pb-10">
        <div className="w-full max-w-md bg-white rounded-lg shadow-lg border border-gray-200 overflow-hidden">
          <div className="bg-[#333a45] px-6 py-4 text-center">
            <h2 className="text-white text-lg font-semibold">
              {tr("Set Your Password", "Définissez votre mot de passe", "Establece tu contraseña")}
            </h2>
          </div>

          <div className="p-8">
            {success ? (
              <div className="text-center space-y-4">
                <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
                <h3 className="text-lg font-semibold text-gray-800">
                  {tr("Password Updated!", "Mot de passe mis à jour !", "¡Contraseña actualizada!")}
                </h3>
                <p className="text-sm text-gray-600">
                  {tr(
                    "Your password has been saved. Redirecting to login…",
                    "Votre mot de passe a été enregistré. Redirection vers la connexion…",
                    "Tu contraseña ha sido guardada. Redirigiendo al inicio de sesión…",
                  )}
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <p className="text-sm text-gray-600 text-center">
                  {tr(
                    "Please choose a password for your Partner Portal account (min 6 characters).",
                    "Veuillez choisir un mot de passe pour votre compte Partenaire (min 6 caractères).",
                    "Por favor, elige una contraseña para tu cuenta de Colaborador (mínimo 6 caracteres).",
                  )}
                </p>
                {error && (
                  <div className="p-3 rounded-md bg-red-50 border border-red-200 text-red-600 text-sm text-center">
                    {error}
                  </div>
                )}
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder={tr("New Password", "Nouveau mot de passe", "Nueva contraseña")}
                  className="w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all"
                />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder={tr(
                    "Confirm New Password",
                    "Confirmer le mot de passe",
                    "Confirmar nueva contraseña",
                  )}
                  className="w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full bg-[#c8102e] hover:bg-[#a60d26] text-white rounded-md py-3 font-semibold shadow transition-all cursor-pointer disabled:opacity-50"
                >
                  {busy
                    ? tr("Saving password…", "Enregistrement…", "Guardando contraseña…")
                    : tr("Set Password", "Enregistrer le mot de passe", "Establecer contraseña")}
                </button>
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={onBackToLogin}
                    className="text-xs text-gray-500 hover:text-gray-700 transition cursor-pointer"
                  >
                    ← {tr("Back to Login", "Retour à la connexion", "Volver al inicio de sesión")}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function SignUpScreen({
  lang,
  setLang,
  onSuccess,
  onCancel,
}: {
  lang: "en" | "fr" | "es";
  setLang: (l: "en" | "fr" | "es") => void;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const [email, setEmail] = useState("");
  const [brandName, setBrandName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  const tr = (en: string, fr: string, es: string) => (lang === "fr" ? fr : lang === "es" ? es : en);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const result = await createPartnerAccount({ email, name: brandName, password });
    setBusy(false);
    if (result.success) {
      setInfo(
        tr(
          "Account created successfully. Please wait for admin activation.",
          "Compte créé avec succès. En attente d'activation par l'administrateur.",
          "Cuenta creada con éxito. En espera de activación por el administrador.",
        ),
      );
      setTimeout(() => {
        onSuccess();
      }, 2500);
    } else {
      setError(
        result.error ||
          tr(
            "Failed to create account.",
            "Échec de la création du compte.",
            "Error al crear la cuenta.",
          ),
      );
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-100 flex flex-col"
      style={{ fontFamily: "'Poppins','Segoe UI',system-ui,sans-serif" }}
    >
      <div className="w-full bg-[#13234d] bg-gradient-to-r from-[#0d1a3d] via-[#13234d] to-[#1d3a7a] py-8 px-6 text-center shadow-md">
        <p className="text-amber-400 text-xs tracking-[0.4em] uppercase">Tangier International</p>
        <h1 className="mt-1 text-white text-3xl md:text-4xl font-bold tracking-wide">
          {tr("Partner Sign-Up", "Inscription Partenaire", "Registro de Colaborador")}
        </h1>
        <p className="mt-2 text-slate-300 text-sm">
          {tr(
            "Create your partner account – activation pending.",
            "Créez votre compte partenaire – en attente d'activation.",
            "Crea tu cuenta de colaborador – pendiente de activación.",
          )}
        </p>
        <AuthLangSwitcher lang={lang} setLang={setLang} />
      </div>
      <div className="flex-1 flex items-start justify-center px-4 pt-10 pb-10">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-lg shadow-lg overflow-hidden border border-gray-200">
            <div className="bg-[#333a45] px-6 py-4 text-center">
              <h2 className="text-white text-lg font-semibold">
                {tr(
                  "Create Partner Account",
                  "Créer un compte partenaire",
                  "Crear cuenta de colaborador",
                )}
              </h2>
            </div>
            <form onSubmit={handleSubmit} className="p-8 space-y-5">
              {error && (
                <div className="p-3.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-sm text-center font-medium">
                  {error}
                </div>
              )}
              {info && (
                <div className="p-3.5 rounded-md bg-green-50 border border-green-200 text-green-700 text-sm text-center font-medium">
                  {info}
                </div>
              )}
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder={tr("Partner Email", "E-mail Partenaire", "Correo del Colaborador")}
                className="w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all"
              />
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                required
                placeholder={tr(
                  "Full Brand Name",
                  "Nom de la marque / Nom complet",
                  "Nombre de marca / Nombre completo",
                )}
                className="w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all"
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder={tr(
                  "Password (min 6 chars)",
                  "Mot de passe (min 6 caract.)",
                  "Contraseña (mínimo 6 caract.)",
                )}
                className="w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all"
              />

              <div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-2 bg-[#c8102e] hover:bg-[#a60d26] text-white rounded-md px-10 py-3 font-semibold shadow transition-all cursor-pointer disabled:opacity-50 w-full"
                >
                  {busy
                    ? tr("Creating…", "Création…", "Creando…")
                    : tr("Create Account", "Créer un compte", "Crear Cuenta")}
                </button>
              </div>
            </form>
          </div>
          <div className="mt-6 text-center">
            <button
              onClick={onCancel}
              className="text-xs text-gray-400 hover:text-gray-600 transition cursor-pointer"
            >
              ← {tr("Back to Login", "Retour à la connexion", "Volver al inicio de sesión")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────

function extractGuests(b: Booking): { guest1: string; guest2: string | null; allGuests: string[] } {
  // Names typed on the booking ("Ikram Boughamza & Basma Ouaddou")
  const fromName = (b.customerName || "")
    .split(/\s*&\s*|\s*,\s*|\s*\+\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  // Per-guest overrides edited in the admin Clients page. They may cover only
  // the first guest, so merge them with the booking name instead of replacing it.
  let fromDetails: string[] = [];
  if (b.guestDetails) {
    try {
      const parsed = JSON.parse(b.guestDetails);
      if (Array.isArray(parsed)) {
        fromDetails = parsed.map((g: any) => `${g?.firstName || ""} ${g?.lastName || ""}`.trim());
      }
    } catch {}
  }
  const count = Math.max(fromName.length, fromDetails.length);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = fromDetails[i] || fromName[i];
    if (n) names.push(n);
  }
  const guest1 = names[0] || b.customerName || "Guest";
  const guest2 = names[1] || null;
  return { guest1, guest2, allGuests: names.length > 0 ? names : [guest1] };
}

function getNights(b: Booking, pack?: Pack): number | null {
  if (pack?.sub) {
    const match = pack.sub.match(/(\d+)\s*NIGHT/i);
    if (match) return parseInt(match[1], 10);
  }
  if (pack?.name) {
    const match = pack.name.match(/(\d+)\s*NIGHT/i);
    if (match) return parseInt(match[1], 10);
  }
  if (b.arrivalDate && b.departureDate) {
    const diff = Math.round(
      (new Date(b.departureDate).getTime() - new Date(b.arrivalDate).getTime()) /
        (1000 * 60 * 60 * 24),
    );
    if (diff > 0 && diff < 30) return diff;
  }
  return null;
}

interface UnifiedClientBooking {
  id: string;
  ticketCode: string;
  guest1: string;
  guest2: string | null;
  allGuests: string[];
  customerName: string;
  email: string;
  phone: string;
  country: string;
  roomNumber?: string | null;
  status: BookingStatus;
  createdAt: string;

  festivalBooking?: Booking | null;
  festivalPack?: Pack | null;
  festivalLabel?: string;
  festivalGrossPrice: number;
  festivalDiscount: number;
  festivalNetPrice: number;
  nights: number | null;
  arrivalDate?: string | null;
  departureDate?: string | null;
  festivalCommission: number;

  tours: {
    booking: Booking;
    tourName: string;
    city: string;
    date: string;
    numPeople: number;
    pricePerPerson: number;
    totalPrice: number;
    commission: number;
    notes?: string;
  }[];
  totalTourismPrice: number;
  totalTourismCommission: number;

  totalAmount: number;
  totalCommission: number;
  allNotes: string[];

  isMoroccanBooking?: boolean;
  dueMad?: number;
  paidMad?: number;
  remainingMad?: number;
  paymentsList?: BookingPayment[];
}

function bookingMatchNames(booking: Booking): string[] {
  const extracted = extractGuests(booking);
  return [booking.customerName, extracted.guest1, extracted.guest2, ...extracted.allGuests]
    .filter((name): name is string => !!name)
    .map((name) => name.toLowerCase().trim())
    .filter(Boolean);
}

function tourismFestivalMatchScore(festival: Booking, tourism: Booking): number {
  const festivalCode = (festival.ticketCode || "").toUpperCase().trim();
  const tourismCode = (tourism.ticketCode || "").toUpperCase().trim();
  const tourismNotes = (tourism.notes || "").toUpperCase();
  if (
    festivalCode &&
    ((tourismCode && festivalCode === tourismCode) || tourismNotes.includes(festivalCode))
  )
    return 100;

  const festivalEmail = (festival.email || "").toLowerCase().trim();
  const tourismEmail = (tourism.email || "").toLowerCase().trim();
  if (festivalEmail.includes("@") && festivalEmail === tourismEmail) return 80;

  const festivalPhone = normalizePhone(festival.phone);
  const tourismPhone = normalizePhone(tourism.phone);
  if (
    festivalPhone.length >= 8 &&
    tourismPhone.length >= 8 &&
    festivalPhone.slice(-8) === tourismPhone.slice(-8)
  )
    return 70;

  let bestNameScore = 0;
  for (const festivalName of bookingMatchNames(festival)) {
    const festivalTokens = festivalName.split(/[\s,&+]+/).filter((word) => word.length >= 3);
    for (const tourismName of bookingMatchNames(tourism)) {
      if (festivalName === tourismName) bestNameScore = Math.max(bestNameScore, 60);
      const tourismTokens = tourismName.split(/[\s,&+]+/).filter((word) => word.length >= 3);
      const shared = festivalTokens.filter((word) => tourismTokens.includes(word));
      const shorterLength = Math.min(festivalTokens.length, tourismTokens.length);
      if (shorterLength >= 2 && shared.length === shorterLength) {
        bestNameScore = Math.max(bestNameScore, 50);
      } else if (shared.length >= 2) {
        bestNameScore = Math.max(bestNameScore, 30);
      }
    }
  }
  return bestNameScore;
}

function buildUnifiedReservations(
  bookings: Booking[],
  packs: Pack[],
  partner: Collaborator,
  discounts: DiscountCode[],
  L: Language,
  payments: BookingPayment[] = [],
): UnifiedClientBooking[] {
  const displayCurrency = partnerCurrency(partner);
  const fromEur = (value: number) => moneyIn({ eur: value, mad: 0 }, displayCurrency);
  const isExcursionBooking = (b: Booking) => {
    const pack = packs.find((x) => x.id === b.packId);
    return (
      isTourismBooking(b) || packRoomCategory(pack || b.packName, b.numPeople) === "excursion"
    );
  };
  const festivalBookings = bookings.filter((b) => !isExcursionBooking(b) && !isTransferBooking(b));
  const tourismBookings = bookings.filter(isExcursionBooking);

  const attachedTourIds = new Set<string>();
  const tourismOwner = new Map<string, string>();
  for (const tourism of tourismBookings) {
    let bestFestivalId = "";
    let bestScore = 0;
    for (const festival of festivalBookings) {
      const score = tourismFestivalMatchScore(festival, tourism);
      if (score > bestScore) {
        bestScore = score;
        bestFestivalId = festival.id;
      }
    }
    if (bestFestivalId) tourismOwner.set(tourism.id, bestFestivalId);
  }

  // 1. Build a UnifiedClientBooking for EACH festival booking
  const festivalReservations: UnifiedClientBooking[] = festivalBookings.map((fb) => {
    const { guest1, guest2, allGuests } = extractGuests(fb);
    const pack = packs.find(
      (p) =>
        p.id === fb.packId || p.name === fb.packName || (fb.packName && fb.packName.includes(p.name)),
    );
    const label = translateDynamicText(pack ? packLabel(pack) : fb.packName, L);

    let { amount: rawFestUnitPrice, currency: rawFestCurrency } = bookingUnitPrice(fb, pack);
    if (!pack && fb.packName) {
      const match = fb.packName.match(/(\d+(?:[.,]\d+)?)\s*(€|eur|mad|dh)\b/i);
      if (match) rawFestUnitPrice = Number(match[1].replace(",", "."));
      if (/mad|dh/i.test(fb.packName)) rawFestCurrency = "MAD";
    }

    const festUnitPrice = moneyIn(
      rawFestCurrency === "MAD"
        ? { eur: 0, mad: rawFestUnitPrice }
        : { eur: rawFestUnitPrice, mad: 0 },
      displayCurrency,
    );
    const festGuests = fb.numPeople || 1;
    const festGross = festUnitPrice * festGuests;
    const festDiscount = fromEur(fb.discountAmount || 0);
    const festNet = Math.max(0, festGross - festDiscount);

    let festCommission = 0;
    if (fb.status !== "declined") {
      const commMoney = collaboratorFestivalCommission(partner, [fb], packs, discounts, {
        includeMissionReward: false,
      });
      festCommission = moneyIn(commMoney, displayCurrency);
    }

    // Each tourism booking can belong to only one best-matching festival booking.
    const matchingTours = tourismBookings.filter((tb) => tourismOwner.get(tb.id) === fb.id);

    matchingTours.forEach((t) => attachedTourIds.add(t.id));

    const tours = matchingTours.map((tb) => {
      const numPeople = tb.numPeople || 1;
      const unitPrice = fromEur(getTourismPrice(tb.packId || tb.packName));
      const gross = unitPrice * numPeople;
      const comm = tb.status !== "declined" ? fromEur(numPeople * 5) : 0;
      return {
        booking: tb,
        tourName: tb.packName,
        city: tb.packName
          .replace(/tourism:\s*/i, "")
          .split("(")[0]
          .trim(),
        date: tb.arrivalDate || "2027-01-09",
        numPeople,
        pricePerPerson: unitPrice,
        totalPrice: gross,
        commission: comm,
        notes: tb.notes,
      };
    });

    const totalTourismPrice = tours.reduce((sum, t) => sum + t.totalPrice, 0);
    const totalTourismCommission = tours.reduce((sum, t) => sum + t.commission, 0);

    const totalAmount = festNet + totalTourismPrice;
    const totalCommission = festCommission + totalTourismCommission;

    const allNotes = [fb.notes, ...matchingTours.map((t) => t.notes)].filter(
      (n): n is string => !!n && n.trim().length > 0,
    );

    const roomNumber = fb.roomNumber || matchingTours.find((b) => b.roomNumber)?.roomNumber || null;

    // Moroccan Payment Calculation
    const isMadAccount = partnerCurrency(partner) === "MAD" || partner.commissionCurrency === "MAD";
    const isMoroccan = isMadAccount || guestOrigin(fb) === "morocco" || /mad|dh/i.test(fb.packName || "");
    const festDueMad = bookingAmountDueMad(fb, pack);
    const toursDueMad = matchingTours.reduce((sum, tb) => {
      const numPeople = tb.numPeople || 1;
      const unitPrice = getTourismPrice(tb.packId || tb.packName);
      const grossEur = unitPrice * numPeople;
      return sum + Math.round(grossEur * EUR_TO_MAD);
    }, 0);
    const dueMad = festDueMad + toursDueMad;
    const bookingIds = [fb.id, ...matchingTours.map((t) => t.id)];
    const paymentsList = payments.filter((p) => bookingIds.includes(p.bookingId));
    const paidMad = paymentsList.reduce((sum, p) => sum + p.amountMad, 0);
    const remainingMad = Math.max(0, dueMad - paidMad);

    return {
      id: fb.id,
      ticketCode: fb.ticketCode,
      customerName: fb.customerName,
      guest1,
      guest2,
      allGuests,
      email: fb.email,
      phone: fb.phone,
      country: fb.country || "Morocco",
      roomNumber,
      status: fb.status,
      createdAt: fb.createdAt,
      festivalBooking: fb,
      festivalPack: pack,
      festivalLabel: label,
      festivalGrossPrice: festGross,
      festivalDiscount: festDiscount,
      festivalNetPrice: festNet,
      nights: getNights(fb, pack || undefined),
      arrivalDate: fb.arrivalDate || null,
      departureDate: fb.departureDate || null,
      festivalCommission: festCommission,
      tours,
      totalTourismPrice,
      totalTourismCommission,
      totalAmount,
      totalCommission,
      allNotes,
      isMoroccanBooking: isMoroccan,
      dueMad,
      paidMad,
      remainingMad,
      paymentsList,
    };
  });

  // 2. Standalone tourism bookings that weren't attached to any festival reservation
  const standaloneTours: UnifiedClientBooking[] = tourismBookings
    .filter((tb) => !attachedTourIds.has(tb.id))
    .map((tb) => {
      const { guest1, guest2, allGuests } = extractGuests(tb);
      const numPeople = tb.numPeople || 1;
      const unitPrice = fromEur(getTourismPrice(tb.packId || tb.packName));
      const gross = unitPrice * numPeople;
      const comm = tb.status !== "declined" ? fromEur(numPeople * 5) : 0;

      const tours = [
        {
          booking: tb,
          tourName: tb.packName,
          city: tb.packName
            .replace(/tourism:\s*/i, "")
            .split("(")[0]
            .trim(),
          date: tb.arrivalDate || "2027-01-09",
          numPeople,
          pricePerPerson: unitPrice,
          totalPrice: gross,
          commission: comm,
          notes: tb.notes,
        },
      ];

      const allNotes = tb.notes ? [tb.notes] : [];

      const isMadAccount = partnerCurrency(partner) === "MAD" || partner.commissionCurrency === "MAD";
      const isMoroccan = isMadAccount || guestOrigin(tb) === "morocco" || /mad|dh/i.test(tb.packName || "");
      const tourUnitPriceEur = getTourismPrice(tb.packId || tb.packName);
      const grossEur = tourUnitPriceEur * numPeople;
      const dueMad = Math.round(grossEur * EUR_TO_MAD);
      const paymentsList = payments.filter((p) => p.bookingId === tb.id);
      const paidMad = paymentsList.reduce((sum, p) => sum + p.amountMad, 0);
      const remainingMad = Math.max(0, dueMad - paidMad);

      return {
        id: tb.id,
        ticketCode: tb.ticketCode,
        customerName: tb.customerName,
        guest1,
        guest2,
        allGuests,
        email: tb.email,
        phone: tb.phone,
        country: tb.country || "Morocco",
        roomNumber: tb.roomNumber || null,
        status: tb.status,
        createdAt: tb.createdAt,
        festivalBooking: null,
        festivalPack: null,
        festivalLabel: "",
        festivalGrossPrice: 0,
        festivalDiscount: 0,
        festivalNetPrice: 0,
        nights: null,
        arrivalDate: tb.arrivalDate || null,
        departureDate: tb.departureDate || null,
        festivalCommission: 0,
        tours,
        totalTourismPrice: gross,
        totalTourismCommission: comm,
        totalAmount: gross,
        totalCommission: comm,
        allNotes,
        isMoroccanBooking: isMoroccan,
        dueMad,
        paidMad,
        remainingMad,
        paymentsList,
      };
    });

  // Combine all reservations and sort by creation date descending
  return [...festivalReservations, ...standaloneTours].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

function Portal({ partner, onSignOut }: { partner: Collaborator; onSignOut: () => void }) {
  const L = partner.language ?? "en";
  const tr = (en: string, fr: string, es: string) => (L === "fr" ? fr : L === "es" ? es : en);
  // Set when the festival owner opened this portal from the admin ("view as")
  const viewAs = getPartnerImpersonation();

  const isMadPartner = partnerCurrency(partner) === "MAD" || partner.commissionCurrency === "MAD";
  const accountCurrency = partnerCurrency(partner);
  const accountCurrencyLabel = accountCurrency === "MAD" ? "MAD" : "€";

  const [expandedBookings, setExpandedBookings] = useState<Record<string, boolean>>({});
  const toggleExpand = (id: string) =>
    setExpandedBookings((prev) => ({ ...prev, [id]: !prev[id] }));

  const [allPacks, setAllPacks] = useState<Pack[]>([]);
  const [allDiscounts, setAllDiscounts] = useState<DiscountCode[]>([]);
  const [allPayments, setAllPayments] = useState<BookingPayment[]>([]);
  const [myBookings, setMyBookings] = useState<Booking[]>([]);
  const [allFestivalBookings, setAllFestivalBookings] = useState<Booking[]>([]);
  const [ticketsSold, setTicketsSold] = useState(0);
  const [statusError, setStatusError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refQr, setRefQr] = useState("");
  const [tourismQr, setTourismQr] = useState("");
  const [showMobileStats, setShowMobileStats] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [filterTab, setFilterTab] = useState<"all" | "hotel" | "tours">("all");

  const reload = useCallback(async () => {
    const [packs, allBookings, discounts, payments] = await Promise.all([
      getPacks(),
      getBookings(),
      getDiscountCodes(),
      getPayments(),
    ]);
    setAllPacks(packs);
    setAllDiscounts(discounts);
    setAllPayments(payments);
    const festBookings = allBookings.filter((b) => !isTourismBooking(b) && !isTransferBooking(b));
    setAllFestivalBookings(festBookings);

    const isAssigned = (b: Booking) => {
      if (!b) return false;
      const cId = (b.collaboratorId || "").trim();
      const pId = (partner.id || "").trim();
      const pCode = (partner.code || "").trim().toUpperCase();
      const pName = (partner.name || "").trim().toUpperCase();

      if (cId) {
        if (cId === pId || cId.toLowerCase() === pId.toLowerCase()) return true;
        if (pCode && (cId.toUpperCase() === pCode || cId.toUpperCase().includes(pCode)))
          return true;
        if (pName && (cId.toUpperCase() === pName || cId.toUpperCase().includes(pName)))
          return true;
      }
      if (b.inviteCode && pCode && b.inviteCode.toUpperCase() === pCode) return true;
      if (b.notes) {
        const n = b.notes.toUpperCase();
        if (
          pCode &&
          (n.includes(`REFERRAL: ${pCode}`) || n.includes(`REF: ${pCode}`) || n.includes(pCode))
        )
          return true;
        if (pName && n.includes(pName)) return true;
      }
      return false;
    };

    const mine = allBookings
      .filter((b) => {
        if (isTransferBooking(b)) return false;
        if (isAssigned(b)) return true;
        if (isTourismBooking(b)) {
          const matchedFestival = festBookings.find((fb) => {
            if (!isAssigned(fb)) return false;
            const fbCode = (fb.ticketCode || "").toUpperCase().trim();
            const tbCode = (b.ticketCode || "").toUpperCase().trim();
            const tbNotes = (b.notes || "").toUpperCase();
            if (fbCode && tbCode && fbCode === tbCode) return true;
            if (fbCode && tbNotes.includes(fbCode)) return true;
            const fbPhone = normalizePhone(fb.phone);
            const bPhone = normalizePhone(b.phone);
            if (
              fbPhone.length >= 6 &&
              bPhone.length >= 6 &&
              (fbPhone.endsWith(bPhone.slice(-8)) || bPhone.endsWith(fbPhone.slice(-8)))
            )
              return true;
            if (
              fb.email &&
              b.email &&
              fb.email.toLowerCase().trim() === b.email.toLowerCase().trim()
            )
              return true;
            if (fb.customerName && b.customerName) {
              const fbName = fb.customerName.toLowerCase().trim();
              const bName = b.customerName.toLowerCase().trim();
              if (fbName === bName) return true;
              const fbWords = fbName.split(/[\s,&+]+/).filter((w) => w.length >= 3);
              const bWords = bName.split(/[\s,&+]+/).filter((w) => w.length >= 3);
              const sharedCount = fbWords.filter((word) => bWords.includes(word)).length;
              const shorterLength = Math.min(fbWords.length, bWords.length);
              if (shorterLength >= 2 && sharedCount === shorterLength) return true;
            }
            return false;
          });
          if (matchedFestival) return true;
        }
        return false;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    setMyBookings(mine);

    const festivalOnly = mine.filter((b) => {
      const p = packs.find((x) => x.id === b.packId);
      return (
        !isTourismBooking(b) &&
        !isTransferBooking(b) &&
        packRoomCategory(p || b.packName, b.numPeople) !== "excursion"
      );
    });
    setTicketsSold(
      festivalOnly
        .filter((b) => isConfirmedBooking(b))
        .reduce((s, b) => s + (b.numPeople || 1), 0),
    );
  }, [partner]);

  const changeUnifiedStatus = async (res: UnifiedClientBooking, status: BookingStatus) => {
    setStatusError("");
    if (isMadPartner) {
      setStatusError(
        tr(
          "Status for MAD partner reservations is managed exclusively by the festival administrator.",
          "Le statut des réservations en Dirhams est géré exclusivement par l'administrateur du festival.",
          "El estado de las reservas en Dirhams se gestiona exclusivamente por el administrador.",
        ),
      );
      return;
    }
    const allIds = [
      ...(res.festivalBooking ? [res.festivalBooking.id] : []),
      ...res.tours.map((t) => t.booking.id),
      ...(res.id ? [res.id] : []),
    ];
    const uniqueIds = Array.from(new Set(allIds));
    try {
      await Promise.all(uniqueIds.map((id) => updateBookingStatus(id, status)));
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : String(e));
    }
    await reload();

    if (status === "confirmed" && res.email) {
      const bLang = (res.festivalBooking?.lang || partner.language || "en") as "en" | "fr" | "es";
      const tUrl = ticketUrl(res.ticketCode) + (bLang !== "en" ? `&lang=${bLang}` : "");
      const mail = ticketConfirmationEmail({
        customerName: res.customerName,
        packName: res.festivalLabel || "Tangier Latin Festival Pass",
        ticketCode: res.ticketCode,
        numPeople: res.festivalBooking?.numPeople || 1,
        ticketUrl: tUrl,
        lang: bLang,
        guests: res.allGuests,
        arrivalDate: res.arrivalDate || undefined,
        departureDate: res.departureDate || undefined,
      });
      sendFormNotification({
        subject: `Ticket confirmed: ${res.customerName} (${res.ticketCode})`,
        guestSubject: mail.subject,
        lang: bLang,
        ticket: { code: res.ticketCode, url: tUrl },
        fields: {
          name: res.customerName,
          email: res.email,
          Ticket: tUrl,
          Code: res.ticketCode,
          Pack: res.festivalLabel || "Festival Reservation",
          "Confirmed by partner": partner.name,
        },
        autoresponse: mail.body,
      }).catch(() => {});
    }
  };

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    QRCode.toDataURL(getBookingUrl(partner.code, L), {
      width: 240,
      margin: 1,
      color: { dark: "#18181b", light: "#fafafa" },
    })
      .then(setRefQr)
      .catch(() => setRefQr(""));

    QRCode.toDataURL(getTourismBookingUrl(partner.code, L), {
      width: 240,
      margin: 1,
      color: { dark: "#1e3a8a", light: "#eff6ff" },
    })
      .then(setTourismQr)
      .catch(() => setTourismQr(""));
  }, [partner.code, L]);

  const copy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const statusStyles: Record<string, string> = {
    pending: "bg-amber-100 text-amber-700 border-amber-300",
    confirmed: "bg-emerald-100 text-emerald-700 border-emerald-300",
    "checked-in": "bg-cyan-100 text-cyan-800 border-cyan-300",
    declined: "bg-red-100 text-red-700 border-red-300",
  };

  const unifiedReservations = buildUnifiedReservations(
    myBookings,
    allPacks,
    partner,
    allDiscounts,
    L as Language,
    allPayments,
  );

  // Festival metrics — only confirmed tickets count towards sold rooms, passes and sales
  const liveFestival = myBookings.filter((b) => {
    const p = allPacks.find((x) => x.id === b.packId);
    return (
      !isTourismBooking(b) &&
      !isTransferBooking(b) &&
      packRoomCategory(p || b.packName, b.numPeople) !== "excursion" &&
      isConfirmedBooking(b)
    );
  });
  const mission = collaboratorMissionProgress(partner, myBookings);
  const missionGoal = mission.goal;
  const missionParticipants = mission.participants;
  const missionCreditedParticipants = mission.creditedParticipants;
  const missionRemaining = mission.remaining;
  const missionPercent = mission.percent;
  const missionComplete = mission.complete;
  const missionReward = formatMoney(
    partner.missionReward ?? 0,
    partner.missionCurrency ?? accountCurrency,
  );
  const doubleRoomCount = liveFestival.filter(
    (b) =>
      packRoomCategory(allPacks.find((x) => x.id === b.packId) || b.packName, b.numPeople) ===
      "double",
  ).length;
  const singleRoomCount = liveFestival.filter(
    (b) =>
      packRoomCategory(allPacks.find((x) => x.id === b.packId) || b.packName, b.numPeople) ===
      "single",
  ).length;
  const fullPassCount = liveFestival.filter(
    (b) =>
      packRoomCategory(allPacks.find((x) => x.id === b.packId) || b.packName, b.numPeople) ===
      "fullpass",
  ).length;
  const festSales = liveFestival.reduce((acc, b) => {
    const pack = allPacks.find(
      (p) =>
        p.id === b.packId || p.name === b.packName || (b.packName && b.packName.includes(p.name)),
    );
    let { amount, currency } = bookingUnitPrice(b, pack);
    // Only recover an explicitly written historical price when the pack no
    // longer exists. A real zero-priced pack must remain zero: its title may
    // contain unrelated numbers such as "3 nights".
    if (!pack && b.packName) {
      const match = b.packName.match(/(\d+(?:[.,]\d+)?)\s*(€|eur|mad|dh)\b/i);
      if (match) amount = Number(match[1].replace(",", "."));
      if (/mad|dh/i.test(b.packName)) currency = "MAD";
    }
    const grossValue = amount * (b.numPeople || 1);
    const value = Math.max(0, grossValue - (b.discountAmount || 0));
    return currency === "MAD" ? { ...acc, mad: acc.mad + value } : { ...acc, eur: acc.eur + value };
  }, emptyMoney());
  const festEarned = collaboratorFestivalCommission(partner, myBookings, allPacks, allDiscounts);

  // Excursions metrics — accurately computed from confirmed client reservations
  const allLiveTours = unifiedReservations
    .filter((r) => isConfirmedBooking(r.status))
    .flatMap((r) => r.tours.filter((t) => isConfirmedBooking(t.booking.status)));

  const asilahTourCount = allLiveTours
    .filter((t) => {
      const s = (
        t.city +
        " " +
        t.tourName +
        " " +
        (t.booking?.packId || "") +
        " " +
        (t.booking?.packName || "")
      ).toLowerCase();
      return s.includes("asilah") || s.includes("asella");
    })
    .reduce((s, t) => s + (t.numPeople || 1), 0);

  const tangierTourCount = allLiveTours
    .filter((t) => {
      const s = (
        t.city +
        " " +
        t.tourName +
        " " +
        (t.booking?.packId || "") +
        " " +
        (t.booking?.packName || "")
      ).toLowerCase();
      return s.includes("tangier") || s.includes("tanger");
    })
    .reduce((s, t) => s + (t.numPeople || 1), 0);

  const chefchaouenTourCount = allLiveTours
    .filter((t) => {
      const s = (
        t.city +
        " " +
        t.tourName +
        " " +
        (t.booking?.packId || "") +
        " " +
        (t.booking?.packName || "")
      ).toLowerCase();
      return s.includes("chefchaouen") || s.includes("chawan") || s.includes("chaouen");
    })
    .reduce((s, t) => s + (t.numPeople || 1), 0);

  const totalTourRevenue = allLiveTours.reduce((sum, t) => sum + t.totalPrice, 0);
  const totalTourCommission = allLiveTours.reduce((sum, t) => sum + t.commission, 0);
  const totalExcursionPassengers = allLiveTours.reduce((sum, t) => sum + (t.numPeople || 1), 0);

  // Combined totals
  const totalFestivalSales = moneyIn(festSales, accountCurrency);
  const totalGrossSales = totalFestivalSales + totalTourRevenue;

  const totalFestivalCommission = moneyIn(festEarned, accountCurrency);
  const totalCombinedEarnings = totalFestivalCommission + totalTourCommission;

  const totalDueToFestival = Math.max(0, totalGrossSales - totalCombinedEarnings);
  const festDue = Math.max(0, totalFestivalSales - totalFestivalCommission);
  const tourDue = Math.max(0, totalTourRevenue - totalTourCommission);

  const totalParticipantsCount = unifiedReservations
    .filter((r) => isConfirmedBooking(r.status))
    .reduce(
      (sum, r) =>
        sum +
        Math.max(
          1,
          r.allGuests.length,
          r.festivalBooking?.numPeople || 0,
          r.tours.reduce((ts, t) => ts + (t.numPeople || 1), 0),
        ),
      0,
    );
  const totalDisplayParticipants = totalParticipantsCount;

  const pendingReservations = unifiedReservations.filter(
    (r) => !isConfirmedBooking(r.status) && r.status !== "declined",
  );
  const pendingParticipantsCount = pendingReservations.reduce(
    (sum, r) =>
      sum +
      Math.max(
        1,
        r.allGuests.length,
        r.festivalBooking?.numPeople || 0,
        r.tours.reduce((ts, t) => ts + (t.numPeople || 1), 0),
      ),
    0,
  );
  const pendingSales = pendingReservations.reduce((sum, r) => sum + r.totalAmount, 0);

  const filteredReservations = unifiedReservations.filter((res) => {
    if (filterTab === "hotel" && !res.festivalBooking) return false;
    if (filterTab === "tours" && res.tours.length === 0) return false;

    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase().trim();
    return (
      res.customerName.toLowerCase().includes(term) ||
      res.guest1.toLowerCase().includes(term) ||
      (res.guest2 && res.guest2.toLowerCase().includes(term)) ||
      res.ticketCode.toLowerCase().includes(term) ||
      res.email.toLowerCase().includes(term) ||
      res.phone.includes(term) ||
      (res.roomNumber && res.roomNumber.includes(term))
    );
  });

  return (
    <div
      className="min-h-screen bg-slate-100 text-gray-900 notranslate"
      translate="no"
      style={{ fontFamily: "'Poppins','Segoe UI',system-ui,sans-serif" }}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap');`}</style>

      {viewAs && (
        <div className="bg-amber-400 text-[#13234d] text-xs sm:text-sm font-semibold px-4 py-2 text-center">
          Mode administrateur : vous consultez le portail de <strong>{partner.name}</strong> en
          tant que {viewAs.adminName}. Toute action effectuée ici est enregistrée au nom de ce
          partenaire.
        </div>
      )}
      <header className="bg-[#13234d] shadow-md sticky top-0 z-30">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-amber-500 grid place-items-center shrink-0 shadow-sm">
              <Users className="h-5 w-5 text-[#13234d]" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm tracking-wide truncate text-white font-bold">
                {partner.name}
              </p>
              <p className="text-[11px] text-slate-300 font-mono">{partner.code}</p>
            </div>
          </div>
          <button
            onClick={() => {
              clearPartnerSession();
              onSignOut();
            }}
            className="inline-flex items-center gap-2 text-xs text-slate-300 hover:text-red-300 transition cursor-pointer shrink-0 px-3 py-1.5 rounded-lg hover:bg-white/10"
          >
            <LogOut className="h-4 w-4" />
            {tr("Sign Out", "Déconnexion", "Cerrar sesión")}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-8">
        {/* ═══════════════════════════════════════════════════════════════ */}
        {/* TOP SUMMARY BAR (Total Participants, Total Sales, Total Commission & Total Due) */}
        {/* ═══════════════════════════════════════════════════════════════ */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* 1. Total Participants */}
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider font-extrabold text-gray-500">
                {tr("Confirmed Participants", "Participants Confirmés", "Participantes Confirmados")}
              </p>
              <p className="mt-1 font-display text-3xl font-black text-slate-900">
                {totalDisplayParticipants}
              </p>
              {pendingParticipantsCount > 0 && (
                <p className="text-xs text-amber-600 font-bold mt-1">
                  +{pendingParticipantsCount} {tr("pending confirmation", "en attente de confirmation", "pendiente de confirmación")}
                </p>
              )}
            </div>
            <div className="h-12 w-12 rounded-2xl bg-blue-50 border border-blue-200 grid place-items-center">
              <Users className="h-6 w-6 text-blue-600" />
            </div>
          </div>

          {/* 2. Total Sales / Total Ventes */}
          <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-900 to-indigo-950 text-white p-5 shadow-md flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider font-black text-blue-200">
                {tr("Confirmed Sales", "Ventes Confirmées", "Ventas Confirmadas")}
              </p>
              <p className="mt-1 font-display text-3xl font-black text-white">
                {totalGrossSales} {accountCurrencyLabel}
              </p>
              <p className="text-xs text-blue-200/80 font-medium mt-0.5">
                {formatForPartner(festSales, partner)} ({tr("Festival", "Festival", "Festival")}) +{" "}
                {totalTourRevenue} {accountCurrencyLabel} (
                {tr("Excursions", "Excursions", "Excursiones")})
              </p>
              {pendingSales > 0 && (
                <p className="text-[11px] text-amber-300 font-bold mt-1">
                  +{pendingSales} {accountCurrencyLabel} {tr("pending confirmation", "en attente de confirmation", "en espera de confirmación")}
                </p>
              )}
            </div>
            <div className="h-12 w-12 rounded-2xl bg-white/15 grid place-items-center">
              <TrendingUp className="h-6 w-6 text-blue-300" />
            </div>
          </div>

          {/* 3. Total Commissions */}
          <div className="rounded-2xl border border-emerald-300 bg-gradient-to-br from-emerald-600 to-teal-700 text-white p-5 shadow-md flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider font-black text-emerald-100">
                {tr("Confirmed Earnings", "Commissions Confirmées", "Ganancias Confirmadas")}
              </p>
              <p className="mt-1 font-display text-3xl font-black text-white">
                {totalCombinedEarnings} {accountCurrencyLabel}
              </p>
              <p className="text-xs text-emerald-100 font-medium mt-0.5">
                {formatForPartner(festEarned, partner)} ({tr("Festival", "Festival", "Festival")}) +{" "}
                {totalTourCommission} {accountCurrencyLabel} (
                {tr("Excursions", "Excursions", "Excursiones")})
              </p>
            </div>
            <div className="h-12 w-12 rounded-2xl bg-white/20 grid place-items-center">
              {isMadPartner ? (
                <span className="text-sm font-black text-white">MAD</span>
              ) : (
                <Euro className="h-6 w-6 text-white" />
              )}
            </div>
          </div>

          {/* 4. Total à verser au Festival (Red) */}
          <div className="rounded-2xl border border-rose-300 bg-gradient-to-br from-red-600 via-rose-600 to-red-700 text-white p-5 shadow-md flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider font-black text-rose-100">
                {tr(
                  "Due to Festival (Confirmed)",
                  "À verser au Festival (Confirmé)",
                  "A pagar al Festival (Confirmado)",
                )}
              </p>
              <p className="mt-1 font-display text-3xl font-black text-white">
                {totalDueToFestival} {accountCurrencyLabel}
              </p>
              <p className="text-xs text-rose-100 font-medium mt-0.5">
                {festDue} {accountCurrencyLabel} ({tr("Festival", "Festival", "Festival")}) +{" "}
                {tourDue} {accountCurrencyLabel} ({tr("Excursions", "Excursions", "Excursiones")})
              </p>
            </div>
            <div className="h-12 w-12 rounded-2xl bg-white/20 grid place-items-center">
              <Building2 className="h-6 w-6 text-white" />
            </div>
          </div>
        </div>

        {missionGoal > 0 && (
          <section
            className={`relative overflow-hidden rounded-2xl border shadow-lg ${
              missionComplete
                ? "border-emerald-300 bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-800"
                : "border-blue-300 bg-gradient-to-br from-[#13234d] via-blue-900 to-indigo-800"
            } text-white`}
          >
            <div className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
            <div className="pointer-events-none absolute -bottom-20 left-1/3 h-36 w-36 rounded-full bg-cyan-300/10 blur-3xl" />

            <div className="relative p-4 sm:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.16em] text-white backdrop-blur-sm">
                      <Trophy className={`h-3 w-3 ${missionComplete ? "text-emerald-300" : "text-amber-300"}`} />
                      {tr("Partner Mission", "Mission Partenaire", "Misión del Socio")}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[9px] font-black uppercase tracking-wider ${
                        missionComplete
                          ? "bg-emerald-300 text-emerald-950"
                          : "bg-amber-300 text-amber-950"
                      }`}
                    >
                      {missionComplete && <CheckCircle2 className="h-3 w-3" />}
                      {missionComplete
                        ? tr("Complete", "Terminée", "Completada")
                        : tr("In progress", "En cours", "En progreso")}
                    </span>
                  </div>

                  <h2 className="mt-3 font-display text-lg font-black tracking-tight text-white sm:text-xl">
                    {missionComplete
                      ? tr("Mission accomplished!", "Mission accomplie !", "¡Misión cumplida!")
                      : tr("Your mission is underway", "Votre mission est en cours", "Tu misión está en marcha")}
                  </h2>
                  <p className="mt-1 max-w-2xl text-[11px] leading-5 text-blue-100 sm:text-xs">
                    {missionComplete
                      ? tr(
                          `You reached the target of ${missionGoal} participants and unlocked the ${missionReward} reward. It is included in your earnings and deducted from the amount due to the festival.`,
                          `Vous avez atteint l'objectif de ${missionGoal} participants et débloqué la récompense de ${missionReward}. Elle est incluse dans vos gains et déduite du montant dû au festival.`,
                          `Alcanzaste el objetivo de ${missionGoal} participantes y desbloqueaste la recompensa de ${missionReward}. Está incluida en tus ganancias y se descuenta del importe adeudado al festival.`,
                        )
                      : tr(
                          `${missionRemaining} more ${missionRemaining === 1 ? "participant" : "participants"} to unlock your ${missionReward} reward.`,
                          `Encore ${missionRemaining} participant${missionRemaining === 1 ? "" : "s"} pour débloquer votre récompense de ${missionReward}.`,
                          `Faltan ${missionRemaining} participante${missionRemaining === 1 ? "" : "s"} para desbloquear tu recompensa de ${missionReward}.`,
                        )}
                  </p>

                  <div className="mt-3">
                    <div className="mb-1.5 flex items-end justify-between gap-4 text-[10px] font-bold">
                      <span className="text-blue-100">
                        {tr("Mission progress", "Progression de la mission", "Progreso de la misión")}
                      </span>
                      <span className="text-white">
                        {missionCreditedParticipants} / {missionGoal} · {missionPercent}%
                      </span>
                    </div>
                    <div
                      className="h-2 overflow-hidden rounded-full border border-white/15 bg-black/25 p-px"
                      role="progressbar"
                      aria-label={tr("Mission progress", "Progression de la mission", "Progreso de la misión")}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={missionPercent}
                    >
                      <div
                        className={`h-full rounded-full transition-[width] duration-700 ${
                          missionComplete
                            ? "bg-gradient-to-r from-emerald-300 to-cyan-300"
                            : "bg-gradient-to-r from-amber-300 via-yellow-300 to-cyan-300"
                        }`}
                        style={{ width: `${missionPercent}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      {
                        label: tr("Qualified", "Qualifiés", "Calificados"),
                        value: missionParticipants,
                      },
                      { label: tr("Goal", "Objectif", "Objetivo"), value: missionGoal },
                      {
                        label: tr("Remaining", "Restants", "Restantes"),
                        value: missionRemaining,
                      },
                      { label: tr("Reward", "Récompense", "Recompensa"), value: missionReward },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 backdrop-blur-sm"
                      >
                        <p className="text-[8px] font-bold uppercase tracking-wider text-blue-200">
                          {item.label}
                        </p>
                        <p className="mt-0.5 truncate text-sm font-black text-white" title={String(item.value)}>
                          {item.value}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mx-auto hidden shrink-0 sm:block sm:mx-2">
                  <div
                    className="grid h-24 w-24 place-items-center rounded-full p-1.5 shadow-xl"
                    style={{
                      background: `conic-gradient(${missionComplete ? "#6ee7b7" : "#fcd34d"} ${missionPercent * 3.6}deg, rgba(255,255,255,.14) 0deg)`,
                    }}
                  >
                    <div className="grid h-full w-full place-items-center rounded-full border border-white/15 bg-[#102044]/95 text-center shadow-inner">
                      <div>
                        <p className="font-display text-xl font-black text-white">{missionPercent}%</p>
                        <p className="mt-0.5 text-[7px] font-bold uppercase tracking-widest text-blue-200">
                          {missionComplete
                            ? tr("Completed", "Terminée", "Completada")
                            : tr("Completed", "Accomplie", "Completado")}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ═══════════════════════════════════════════════════════════════ */}
        {/* SELLING REFERRAL LINKS                                          */}
        {/* ═══════════════════════════════════════════════════════════════ */}
        <div className="space-y-4">
          {/* Main Packs Booking Link (Yellowish/Amber Accent) */}
          <div className="rounded-3xl border-2 border-amber-300 bg-white shadow-xs p-6 flex flex-col sm:flex-row gap-6 items-start">
            <div className="flex-1 space-y-3">
              <div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-bold uppercase tracking-wider mb-2">
                  <Ticket className="h-3.5 w-3.5 text-amber-600" />
                  {tr("Festival Packs Link", "Lien Packs Festival", "Enlace Packs Festival")}
                </span>
                <h3 className="font-display text-base font-bold text-gray-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  {tr(
                    "Your Main Pack Booking Link",
                    "Votre lien de réservation des packs",
                    "Tu enlace de reserva de packs",
                  )}
                </h3>
                <p className="mt-1 text-xs text-gray-500 leading-relaxed">
                  {tr(
                    "Send this link to your community for Hotel & Full Pass bookings. They choose their pack and receive their reservation confirmation.",
                    "Envoyez ce lien à votre communauté pour les réservations Hôtel & Full Pass.",
                    "Envía este enlace a tu comunidad para reservas de Hotel y Full Pass.",
                  )}
                </p>
                <div className="mt-3 flex items-center gap-2 flex-wrap">
                  <code className="text-xs font-mono text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl break-all">
                    {getBookingUrl(partner.code, L)}
                  </code>
                  <button
                    onClick={() => copy("book", getBookingUrl(partner.code, L))}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      copiedId === "book"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "bg-amber-100 text-amber-900 hover:bg-amber-500 hover:text-slate-950"
                    }`}
                  >
                    {copiedId === "book" ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === "book"
                      ? tr("Copied", "Copié", "Copiado")
                      : tr("Copy Link", "Copier le lien", "Copiar enlace")}
                  </button>
                </div>
              </div>
            </div>
            {refQr && (
              <div className="shrink-0 text-center mx-auto sm:mx-0">
                <div className="rounded-xl border border-amber-200 bg-white p-2.5 shadow-xs inline-block">
                  <img src={refQr} alt="Booking link QR" className="w-24 h-24" />
                </div>
                <p className="mt-1 text-[10px] text-gray-400 font-medium">
                  {tr("Packs QR Code", "QR Code Packs", "QR de Packs")}
                </p>
              </div>
            )}
          </div>

          {/* Tourism & Excursions Link (Blue Accent) */}
          <div className="rounded-3xl border-2 border-blue-400/80 bg-gradient-to-br from-[#0e275c] via-[#123880] to-[#1c4ea8] text-white shadow-xl shadow-blue-950/20 p-6 flex flex-col sm:flex-row gap-6 items-start relative overflow-hidden">
            <div className="absolute -top-12 -right-12 w-48 h-48 bg-blue-400/20 rounded-full blur-2xl pointer-events-none" />

            <div className="flex-1 space-y-3 relative z-10">
              <div>
                <div className="flex items-center gap-2 mb-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-400/20 text-blue-200 border border-blue-300/30 text-xs font-bold uppercase tracking-wider">
                    <Compass className="h-3.5 w-3.5 text-blue-300" />
                    {tr("Excursions Link", "Lien Excursions Guidées", "Enlace de Excursiones")}
                  </span>
                </div>

                <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Compass className="h-4 w-4 text-cyan-300" />
                  {tr(
                    "Your Cultural Excursions Referral Link",
                    "Votre lien pour les excursions culturelles",
                    "Tu enlace para excursiones culturales",
                  )}
                </h3>
                <p className="mt-1 text-xs text-blue-100/80 leading-relaxed">
                  {tr(
                    "Share with your clients so they can book their guided day trips to Asilah, Tangier & Chefchaouen. All excursion reservations are automatically linked with their festival pass.",
                    "Partagez avec vos clients pour qu'ils réservent leurs visites guidées à Asilah, Tanger et Chefchaouen.",
                    "Comparte con tus clientes para que reserven sus excursiones guiadas a Asilah, Tánger y Chefchaouen.",
                  )}
                </p>

                <div className="mt-3 flex items-center gap-2 flex-wrap">
                  <code className="text-xs font-mono text-cyan-200 bg-blue-950/70 border border-blue-400/40 px-3 py-2 rounded-xl break-all">
                    {getTourismBookingUrl(partner.code, L)}
                  </code>

                  <button
                    onClick={() => copy("tourism", getTourismBookingUrl(partner.code, L))}
                    className={`inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-lg ${
                      copiedId === "tourism"
                        ? "bg-emerald-500 text-white shadow-emerald-500/30"
                        : "bg-gradient-to-r from-blue-400 to-cyan-400 hover:from-blue-300 hover:to-cyan-300 text-slate-950 shadow-blue-400/30 scale-100 hover:scale-105"
                    }`}
                  >
                    {copiedId === "tourism" ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        <span>{tr("Copied!", "Copié !", "¡Copiado!")}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        <span>{tr("Copy Link", "Copier le lien", "Copiar enlace")}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {tourismQr && (
              <div className="shrink-0 text-center mx-auto sm:mx-0 relative z-10">
                <div className="rounded-xl border border-blue-400/40 bg-blue-950/80 p-2.5 shadow-md inline-block">
                  <img src={tourismQr} alt="Tourism link QR" className="w-24 h-24 rounded-lg" />
                </div>
                <p className="mt-1 text-[10px] text-blue-200 font-semibold uppercase tracking-wider">
                  {tr("Excursions QR", "QR Excursions", "QR Excursiones")}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════════ */}
        {/* 2. SALES & PERFORMANCE STATS (Expandable on Mobile, Direct on Desktop) */}
        {/* ═══════════════════════════════════════════════════════════════ */}
        <div className="space-y-4">
          {/* Mobile Expandable Toggle Button */}
          <div className="block sm:hidden">
            <button
              type="button"
              onClick={() => setShowMobileStats((prev) => !prev)}
              className={`w-full py-3.5 px-4 rounded-2xl border-2 font-black text-xs flex items-center justify-between transition cursor-pointer shadow-md ${
                showMobileStats
                  ? "bg-slate-900 text-white border-slate-800"
                  : "bg-gradient-to-r from-red-600 via-rose-600 to-red-600 text-white border-red-400 shadow-red-500/30"
              }`}
            >
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 text-white" />
                <span>
                  {showMobileStats
                    ? tr(
                        "Hide Details of your Sales",
                        "Masquer le détail de vos ventes",
                        "Ocultar detalle de tus ventas",
                      )
                    : tr(
                        "View Details of your Sales",
                        "Voir le détail de vos ventes",
                        "Ver detalle de tus ventas",
                      )}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {showMobileStats ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </div>
            </button>
          </div>

          {/* 2 COLOR-CODED RECTANGLES (Rooms & Passes + Tours) */}
          <div
            className={`${showMobileStats ? "block space-y-4" : "hidden sm:block sm:space-y-5"}`}
          >
            {/* 1. YELLOWISH RECTANGLE — FESTIVAL ROOMS & PASSES */}
            <div className="rounded-3xl border-2 border-amber-300 bg-gradient-to-br from-amber-50/90 via-yellow-50/70 to-amber-100/50 p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap border-b border-amber-200/80 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-amber-500 text-white grid place-items-center shadow-xs">
                    <Bed className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-black text-amber-950">
                      {tr(
                        "Festival Rooms & Passes",
                        "Chambres & Pass Festival",
                        "Habitaciones y Pases de Festival",
                      )}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className="px-3.5 py-1.5 rounded-xl bg-amber-200/90 text-amber-950 font-black border border-amber-300 shadow-2xs">
                    {ticketsSold} {tr("Participants", "Participants", "Participantes")}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                {/* Chambre Double (Shambadoob) */}
                <div className="bg-white/95 rounded-2xl border-2 border-amber-200 p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-amber-700">
                    <span className="text-[10px] font-black uppercase tracking-wider">
                      {tr("Double Room", "Chambre Double", "Hab. Doble")}
                    </span>
                    <Bed className="h-4 w-4 text-amber-600" />
                  </div>
                  <p className="mt-2 font-display text-2xl font-black text-amber-950">
                    {doubleRoomCount}
                  </p>
                </div>

                {/* Chambre Single */}
                <div className="bg-white/95 rounded-2xl border-2 border-amber-200 p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-amber-700">
                    <span className="text-[10px] font-black uppercase tracking-wider">
                      {tr("Single Room", "Chambre Single", "Hab. Individual")}
                    </span>
                    <Users className="h-4 w-4 text-amber-600" />
                  </div>
                  <p className="mt-2 font-display text-2xl font-black text-amber-950">
                    {singleRoomCount}
                  </p>
                </div>

                {/* Full Pass (Footpath) */}
                <div className="bg-white/95 rounded-2xl border-2 border-amber-200 p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-amber-700">
                    <span className="text-[10px] font-black uppercase tracking-wider">
                      {tr("Full Pass", "Full Pass Seul", "Full Pass")}
                    </span>
                    <Ticket className="h-4 w-4 text-amber-600" />
                  </div>
                  <p className="mt-2 font-display text-2xl font-black text-amber-950">
                    {fullPassCount}
                  </p>
                </div>

                {/* Festival Sales */}
                <div className="bg-gradient-to-br from-amber-500 to-amber-600 text-white rounded-2xl p-4 shadow-sm">
                  <div className="flex items-center justify-between text-amber-100">
                    <span className="text-[10px] font-black uppercase tracking-wider">
                      {tr("Festival Sales", "Ventes Festival", "Ventas Festival")}
                    </span>
                    {isMadPartner ? (
                      <span className="text-[10px] font-black text-white">MAD</span>
                    ) : (
                      <Euro className="h-4 w-4 text-white" />
                    )}
                  </div>
                  <p className="mt-2 font-display text-2xl font-black text-white">
                    {formatForPartner(festSales, partner)}
                  </p>
                </div>
              </div>
            </div>

            {/* 2. BLUE RECTANGLE — CULTURAL EXCURSIONS */}
            <div className="rounded-3xl border-2 border-blue-300 bg-gradient-to-br from-blue-50/90 via-sky-50/70 to-indigo-50/50 p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap border-b border-blue-200/80 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-blue-600 text-white grid place-items-center shadow-xs">
                    <Compass className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-black text-blue-950">
                      {tr(
                        "Cultural Excursions",
                        "Excursions Culturelles",
                        "Excursiones Culturales",
                      )}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className="px-3.5 py-1.5 rounded-xl bg-blue-200/90 text-blue-950 font-black border border-blue-300 shadow-2xs">
                    {totalExcursionPassengers} {tr("Participants", "Participants", "Participantes")}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                {/* Asilah Excursion */}
                <div className="bg-white/95 rounded-2xl border-2 border-blue-200 p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-blue-700">
                    <span className="text-[10px] font-black uppercase tracking-wider">Asilah</span>
                    <MapPin className="h-4 w-4 text-cyan-600" />
                  </div>
                  <p className="mt-2 font-display text-2xl font-black text-blue-950">
                    {asilahTourCount}
                  </p>
                </div>

                {/* Tangier Excursion */}
                <div className="bg-white/95 rounded-2xl border-2 border-blue-200 p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-blue-700">
                    <span className="text-[10px] font-black uppercase tracking-wider">Tangier</span>
                    <MapPin className="h-4 w-4 text-blue-600" />
                  </div>
                  <p className="mt-2 font-display text-2xl font-black text-blue-950">
                    {tangierTourCount}
                  </p>
                </div>

                {/* Chefchaouen Excursion */}
                <div className="bg-white/95 rounded-2xl border-2 border-blue-200 p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-blue-700">
                    <span className="text-[10px] font-black uppercase tracking-wider">
                      Chefchaouen
                    </span>
                    <MapPin className="h-4 w-4 text-indigo-600" />
                  </div>
                  <p className="mt-2 font-display text-2xl font-black text-blue-950">
                    {chefchaouenTourCount}
                  </p>
                </div>

                {/* Excursions Total Revenue */}
                <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-4 shadow-sm">
                  <div className="flex items-center justify-between text-blue-100">
                    <span className="text-[10px] font-black uppercase tracking-wider">
                      {tr("Excursions Revenue", "Total Excursions", "Total Excursiones")}
                    </span>
                    {isMadPartner ? (
                      <span className="text-[10px] font-black text-white">MAD</span>
                    ) : (
                      <Euro className="h-4 w-4 text-white" />
                    )}
                  </div>
                  <p className="mt-2 font-display text-2xl font-black text-white">
                    {totalTourRevenue} {accountCurrencyLabel}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════════════════════ */}
        {/* UNIFIED SINGLE-PAGE CLIENT RESERVATIONS LIST                     */}
        {/* ═══════════════════════════════════════════════════════════════ */}
        <div className="pt-2 space-y-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <h3 className="font-display text-lg font-black text-gray-950 flex items-center gap-2">
                <Ticket className="h-5 w-5 text-amber-600" />
                <span>
                  {tr(
                    "All Client Reservations",
                    "Toutes les Réservations Clients",
                    "Todas las Reservas de Clientes",
                  )}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-amber-100 text-amber-900 font-bold border border-amber-300">
                  {unifiedReservations.length}
                </span>
              </h3>
            </div>
          </div>

          {/* Search Input Bar */}
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={tr(
                "Search by participant name, reservation code (#TLF-...), phone, email, or room number...",
                "Rechercher par nom de participant, code réservation (#TLF-...), tél, email, ou N° de chambre...",
                "Buscar por nombre de participante, código de reserva (#TLF-...), teléfono, email o habitación...",
              )}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-300 bg-white text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 shadow-2xs"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600 font-bold"
              >
                ✕
              </button>
            )}
          </div>

          {isMadPartner && (
            <div className="mb-3 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <Lock className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                {tr(
                  "Note: Booking validation and confirmation for MAD accounts are managed directly by Festival Administration.",
                  "La validation et confirmation des réservations sont gérées directement par l'Administration du festival.",
                  "Nota: La validación y confirmación de reservas en Dirhams son gestionadas directamente por la Administración del festival.",
                )}
              </span>
            </div>
          )}

          {statusError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3">
              <p className="text-sm text-red-700">{statusError}</p>
            </div>
          )}

          {filteredReservations.length === 0 ? (
            <div className="rounded-2xl border border-gray-200 bg-white shadow-xs px-5 py-12 text-center text-xs text-gray-400">
              {tr(
                "No client reservations found matching your criteria.",
                "Aucune réservation client trouvée avec ces critères.",
                "No se encontraron reservas de clientes que coincidan con estos criterios.",
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredReservations.map((res) => {
                const isExpanded = !!expandedBookings[res.id];
                const hasTicket = res.status === "confirmed" || res.status === "checked-in";
                const isDouble =
                  res.guest2 != null ||
                  /double|doble|couple/i.test(res.festivalLabel || "") ||
                  (res.festivalBooking?.numPeople || 1) >= 2;
                const priceBreakdown = [
                  {
                    amount: res.festivalNetPrice,
                    label: tr("Total pack", "Total pack", "Total pack"),
                    isPack: true,
                    className: "text-slate-700",
                  },
                  {
                    amount: res.totalTourismPrice,
                    label: tr("excursion", "excursion", "excursión"),
                    isPack: false,
                    className: "text-slate-700",
                  },
                ].filter((part) => part.amount > 0);

                return (
                  <div
                    key={res.id}
                    className="rounded-3xl border-2 border-gray-200 bg-white shadow-xs overflow-hidden transition-all duration-200 hover:border-gray-300"
                  >
                    {/* Master Header Card Summary Row: ONLY Big Guest Name(s) + Total Amount + Actions */}
                    <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3 sm:gap-4 flex-wrap min-w-0">
                        {/* Big Guest Name(s) */}
                        <div className="min-w-0">
                          <h4 className="font-display text-base sm:text-lg lg:text-xl font-black text-slate-900 tracking-tight flex items-center gap-2 flex-wrap">
                            <Users className="h-5 w-5 text-amber-600 shrink-0" />
                            <span className="capitalize">{res.guest1}</span>
                            {res.guest2 && (
                              <>
                                <span className="text-amber-600 font-bold text-base">&amp;</span>
                                <span className="capitalize text-slate-900">{res.guest2}</span>
                              </>
                            )}
                            {res.allGuests.length > 2 && (
                              <span className="text-xs font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md">
                                +{res.allGuests.length - 2} {tr("more", "autres", "más")}
                              </span>
                            )}
                          </h4>
                        </div>

                        {/* Combined Total Amount with Sub-Breakdown Detail */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center px-3 py-1.5 rounded-xl font-black text-sm sm:text-base bg-slate-900 text-amber-400 shadow-2xs shrink-0">
                            {tr("Total:", "Total :", "Total:")} {res.totalAmount}{" "}
                            {accountCurrencyLabel}
                          </span>
                          {!hasTicket && (
                            <span className="text-[10px] text-amber-800 bg-amber-50 border border-amber-300 px-2.5 py-0.5 rounded-lg font-bold">
                              {tr(
                                "Pending confirmation",
                                "En attente de confirmation",
                                "Pendiente de confirmación",
                              )}
                            </span>
                          )}
                          {priceBreakdown.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-300 px-2.5 py-1 rounded-xl shadow-2xs">
                              {priceBreakdown.map((part, index) => (
                                <span key={part.label || "pack"} className={part.className}>
                                  {index > 0 ? "+ " : ""}
                                  {part.isPack
                                    ? `${part.label} ${part.amount} ${accountCurrencyLabel}`
                                    : `${part.amount} ${accountCurrencyLabel} ${part.label}`}
                                </span>
                              ))}
                            </span>
                          )}

                          {/* Moroccan MAD Payment Status Pill */}
                          {res.isMoroccanBooking && res.dueMad !== undefined && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {res.dueMad > 0 && res.paidMad !== undefined && res.paidMad >= res.dueMad ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                  <span>{tr("Paid 100%", "Payé à 100%", "Pagado 100%")} ({formatMad(res.paidMad)})</span>
                                </span>
                              ) : res.paidMad !== undefined && res.paidMad > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 text-amber-950 border-2 border-amber-400 shadow-2xs">
                                  <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                  <span>
                                    {tr("Deposit", "Acompte", "Abono")} {res.dueMad > 0 ? `${Math.round((res.paidMad / res.dueMad) * 100)}%` : ""} ({formatMad(res.paidMad)})
                                    <span className="ml-1 text-amber-800 font-extrabold">· {tr("Remaining:", "Reste :", "Resta:")} {formatMad(res.remainingMad || 0)}</span>
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-rose-50 text-rose-800 border border-rose-300 shadow-2xs">
                                  <AlertCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                                  <span>{tr("Unpaid", "Non payé", "Sin pagar")} · {tr("Due:", "À régler :", "A pagar:")} {formatMad(res.dueMad)}</span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Actions: View Details Toggle + Master Status */}
                      <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => toggleExpand(res.id)}
                          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                            isExpanded
                              ? "bg-[#13234d] text-white shadow-sm"
                              : "bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200"
                          }`}
                        >
                          <Info className="h-4 w-4" />
                          <span>
                            {isExpanded
                              ? tr("Hide details", "Masquer détails", "Ocultar")
                              : tr("View details", "Voir détails", "Ver detalles")}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>

                        {res.status === "checked-in" ? (
                          <span
                            className={`px-3.5 py-2 rounded-full text-[10px] tracking-widest uppercase font-black border ${statusStyles["checked-in"]}`}
                          >
                            {tr("Checked In", "Enregistré", "Registrado")}
                          </span>
                        ) : isMadPartner ? (
                          <span
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[10px] tracking-widest uppercase font-black border cursor-default select-none ${statusStyles[res.status] ?? statusStyles.pending}`}
                            title={tr(
                              "Status is verified and managed exclusively by Festival Admin",
                              "Le statut est vérifié et géré exclusivement par l'administration du festival",
                              "El estado es verificado y gestionado exclusivamente por el administrador",
                            )}
                          >
                            <Lock className="h-3 w-3 opacity-60" />
                            <span>
                              {res.status === "confirmed"
                                ? tr("Confirmed", "Confirmé", "Confirmada")
                                : res.status === "declined"
                                  ? tr("Declined", "Refusé", "Rechazada")
                                  : tr("Pending", "En attente", "Pendiente")}
                            </span>
                          </span>
                        ) : (
                          <select
                            value={res.status}
                            onChange={(e) =>
                              changeUnifiedStatus(res, e.target.value as BookingStatus)
                            }
                            className={`appearance-none rounded-full px-3.5 py-2 text-[10px] tracking-widest uppercase font-black border cursor-pointer focus:outline-none ${statusStyles[res.status] ?? statusStyles.pending}`}
                          >
                            <option value="pending">
                              {tr("Pending", "En attente", "Pendiente")}
                            </option>
                            <option value="confirmed">
                              {tr("Confirmed", "Confirmé", "Confirmada")}
                            </option>
                            <option value="declined">
                              {tr("Declined", "Refusé", "Rechazada")}
                            </option>
                          </select>
                        )}
                      </div>
                    </div>

                    {/* Expandable Master Details */}
                    {isExpanded && (
                      <div className="border-t border-gray-200 bg-slate-50/90 p-4 sm:p-6 text-xs text-gray-700 space-y-4">
                        {/* Expanded Top Meta: Ticket Code + QR link */}
                        <div className="flex items-center justify-between gap-3 flex-wrap bg-white p-3 rounded-2xl border border-gray-200 shadow-2xs">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 font-mono text-xs font-black bg-slate-900 text-amber-400 px-3 py-1.5 rounded-xl shadow-2xs">
                              <QrCode className="h-3.5 w-3.5 text-amber-400" />
                              <span>#{res.ticketCode}</span>
                            </span>
                          </div>
                        </div>
                        {/* Moroccan Payment Details Box */}
                        {res.isMoroccanBooking && res.dueMad !== undefined && (
                          <div className="bg-gradient-to-br from-amber-50/70 via-white to-amber-50/40 p-4 sm:p-5 rounded-2xl border-2 border-amber-300 shadow-xs space-y-3.5">
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                              <div className="flex items-center gap-2.5">
                                <div className="h-8 w-8 rounded-xl bg-amber-500 text-zinc-950 font-black text-xs grid place-items-center shadow-xs">
                                  MAD
                                </div>
                                <div>
                                  <h4 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                                    <span>{tr("Moroccan Payment Details (MAD)", "Détail du paiement en Dirhams (MAD)", "Detalle de pago en MAD")}</span>
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                                      {res.dueMad > 0 && res.paidMad !== undefined && res.paidMad >= res.dueMad
                                        ? tr("Settled", "Soldé", "Liquidado")
                                        : res.paidMad !== undefined && res.paidMad > 0
                                          ? tr("Partial Deposit", "Acompte versé", "Depósito parcial")
                                          : tr("Awaiting payment", "En attente", "Pendiente")}
                                    </span>
                                  </h4>
                                  <p className="text-[11px] text-slate-500">
                                    {tr(
                                      "Suivi du règlement du client · Espèces / Virement bancaire",
                                      "Suivi du règlement du client · Espèces / Virement bancaire",
                                      "Seguimiento del pago · Efectivo / Transferencia",
                                    )}
                                  </p>
                                </div>
                              </div>

                              {/* Quick WhatsApp Contact Button */}
                              {(() => {
                                const rawPhone = res.phone || res.festivalBooking?.phone || "";
                                const cleanPhone = rawPhone.replace(/[^0-9]/g, "").replace(/^0/, "212");
                                const paid = res.paidMad || 0;
                                const remaining = res.remainingMad || 0;
                                const due = res.dueMad;
                                const packName = res.festivalLabel || "Pass Tangier Latin Festival";
                                const clientName = res.customerName || "Participant";
                                const msg =
                                  paid > 0 && remaining > 0
                                    ? `Bonjour ${clientName}, concernant votre réservation Tangier Latin Festival (${packName}, billet #${res.ticketCode}) : nous avons bien reçu votre acompte de ${formatMad(paid)}. Il vous reste un solde de ${formatMad(remaining)} à régler. Merci !`
                                    : paid >= due
                                      ? `Bonjour ${clientName}, votre réservation Tangier Latin Festival (${packName}, billet #${res.ticketCode}) est intégralement réglée (${formatMad(paid)}). Au plaisir de vous accueillir !`
                                      : `Bonjour ${clientName}, concernant votre réservation Tangier Latin Festival (${packName}, billet #${res.ticketCode}) : le montant total à régler est de ${formatMad(due)}. Merci de bien vouloir nous confirmer votre règlement. À très bientôt !`;
                                const waLink = cleanPhone ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}` : "";

                                return (
                                  <div className="flex items-center gap-2">
                                    {cleanPhone ? (
                                      <a
                                        href={waLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs transition cursor-pointer"
                                        title={tr(
                                          "Contacter ou relancer le client sur WhatsApp avec message pré-rempli",
                                          "Contacter ou relancer le client sur WhatsApp avec message pré-rempli",
                                          "Contactar por WhatsApp",
                                        )}
                                      >
                                        <MessageSquare className="h-4 w-4" />
                                        <span>
                                          {remaining > 0
                                            ? tr("Relancer sur WhatsApp", "Relancer sur WhatsApp", "Recordar por WhatsApp")
                                            : tr("Message WhatsApp", "Message WhatsApp", "Mensaje WhatsApp")}
                                        </span>
                                      </a>
                                    ) : null}
                                    {rawPhone && (
                                      <a
                                        href={`tel:${rawPhone}`}
                                        className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition"
                                        title={`Appeler ${rawPhone}`}
                                      >
                                        <Phone className="h-4 w-4" />
                                      </a>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>

                            {/* Metric cards: Total Due, Paid (Acompte), Remaining (Reste) */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
                                <p className="text-[10px] uppercase font-bold text-slate-400">
                                  {tr("Total Due", "Montant total dû", "Total debido")}
                                </p>
                                <p className="text-base font-extrabold text-slate-900 mt-0.5">
                                  {formatMad(res.dueMad)}
                                </p>
                              </div>
                              <div className="bg-white p-3 rounded-xl border border-emerald-200 shadow-2xs">
                                <p className="text-[10px] uppercase font-bold text-emerald-700">
                                  {tr("Paid Deposit", "Montant payé (Acompte)", "Pagado (Depósito)")}
                                </p>
                                <p className="text-base font-extrabold text-emerald-700 mt-0.5">
                                  {formatMad(res.paidMad || 0)}
                                  {res.dueMad > 0 && (
                                    <span className="text-xs font-semibold text-emerald-600 ml-1.5">
                                      ({Math.round(((res.paidMad || 0) / res.dueMad) * 100)}%)
                                    </span>
                                  )}
                                </p>
                              </div>
                              <div
                                className={`p-3 rounded-xl border shadow-2xs ${
                                  (res.remainingMad || 0) > 0
                                    ? "bg-amber-100/70 border-amber-300"
                                    : "bg-white border-slate-200"
                                }`}
                              >
                                <p
                                  className={`text-[10px] uppercase font-bold ${
                                    (res.remainingMad || 0) > 0 ? "text-amber-900" : "text-slate-400"
                                  }`}
                                >
                                  {tr("Remaining Balance", "Reste à payer", "Saldo pendiente")}
                                </p>
                                <p
                                  className={`text-base font-black mt-0.5 ${
                                    (res.remainingMad || 0) > 0 ? "text-amber-950" : "text-slate-500"
                                  }`}
                                >
                                  {formatMad(res.remainingMad || 0)}
                                </p>
                              </div>
                            </div>

                            {/* Progress bar */}
                            <div className="space-y-1">
                              <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                                <div
                                  className={`h-full transition-all duration-300 ${
                                    (res.paidMad || 0) >= res.dueMad && res.dueMad > 0
                                      ? "bg-emerald-500"
                                      : (res.paidMad || 0) > 0
                                        ? "bg-amber-500"
                                        : "bg-rose-400"
                                  }`}
                                  style={{
                                    width: `${
                                      res.dueMad > 0
                                        ? Math.min(
                                            100,
                                            Math.max(
                                              0,
                                              Math.round(((res.paidMad || 0) / res.dueMad) * 100),
                                            ),
                                          )
                                        : 0
                                    }%`,
                                  }}
                                />
                              </div>
                              <div className="flex justify-between text-[11px] font-medium text-slate-500">
                                <span>
                                  {(res.paidMad || 0) >= res.dueMad && res.dueMad > 0
                                    ? tr("Paid in full ✓", "Payé intégralement ✓", "Pagado 100% ✓")
                                    : (res.paidMad || 0) > 0
                                      ? `${tr("Deposit paid", "Acompte réglé", "Depósito pagado")} (${Math.round(((res.paidMad || 0) / res.dueMad) * 100)}%)`
                                      : tr(
                                          "No payment received yet",
                                          "Aucun versement enregistré",
                                          "Sin pagos registrados",
                                        )}
                                </span>
                                <span className="font-bold text-slate-700">
                                  {(res.remainingMad || 0) > 0
                                    ? `${tr("Remaining:", "Reste :", "Resta:")} ${formatMad(res.remainingMad || 0)}`
                                    : tr("Balance 0 MAD", "Solde 0 MAD", "Saldo 0 MAD")}
                                </span>
                              </div>
                            </div>

                            {/* Payment Transactions Log */}
                            {res.paymentsList && res.paymentsList.length > 0 && (
                              <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
                                <div className="bg-slate-100/80 px-3 py-1.5 border-b border-slate-200 text-xs font-bold text-slate-700 flex justify-between">
                                  <span>
                                    {tr(
                                      "Payment transactions",
                                      "Versements enregistrés",
                                      "Pagos registrados",
                                    )}
                                  </span>
                                  <span className="text-slate-500 font-normal">
                                    {res.paymentsList.length} versement(s)
                                  </span>
                                </div>
                                <div className="divide-y divide-slate-100 text-xs">
                                  {res.paymentsList.map((p) => (
                                    <div
                                      key={p.id}
                                      className="px-3 py-2 flex items-center justify-between gap-2"
                                    >
                                      <div>
                                        <span className="font-bold text-slate-900">
                                          +{formatMad(p.amountMad)}
                                        </span>
                                        <span className="ml-2 text-slate-600 font-medium">
                                          {p.method === "cash"
                                            ? tr("Cash", "Espèces", "Efectivo")
                                            : p.method === "rib"
                                              ? tr(
                                                  "Bank transfer (RIB)",
                                                  "Virement bancaire (RIB)",
                                                  "Transferencia",
                                                )
                                              : p.method === "deposit"
                                                ? tr("Bank deposit", "Versement agence", "Depósito")
                                                : p.method}
                                        </span>
                                        {p.note && (
                                          <span className="ml-2 text-slate-400 italic">
                                            ({p.note})
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-slate-400 font-mono text-[11px]">
                                        {p.paidAt}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="grid sm:grid-cols-2 gap-3.5">
                          {/* 1. Yellowish Box — Hotel & Room Accommodation */}
                          <div className="bg-amber-50/90 p-4 rounded-2xl border-2 border-amber-300 shadow-2xs space-y-1.5">
                            <span className="text-[10px] font-black uppercase tracking-wider text-amber-900 block">
                              {tr(
                                "Hotel & Accommodation",
                                "Hébergement & Chambre",
                                "Alojamiento y Habitación",
                              )}
                            </span>
                            {res.festivalLabel ? (
                              <>
                                <p className="font-bold text-amber-950 text-sm flex items-center gap-1.5">
                                  <Bed className="h-4 w-4 text-amber-600 shrink-0" />
                                  <span>{res.festivalLabel}</span>
                                </p>
                                {packRoomCategory(
                                  res.festivalPack?.name || res.festivalLabel,
                                  1,
                                ) !== "fullpass" &&
                                  !res.festivalLabel?.toLowerCase().includes("sans") &&
                                  res.nights && (
                                    <p className="text-amber-900 font-medium">
                                      {`${res.nights} ${tr("Nights Stay", "Nuits", "Noches")}`}
                                      {res.arrivalDate && res.departureDate
                                        ? ` · ${new Date(res.arrivalDate).toLocaleDateString()} → ${new Date(res.departureDate).toLocaleDateString()}`
                                        : ""}
                                    </p>
                                  )}
                                <p className="text-amber-800">
                                  {tr("Pass Price:", "Prix Pass :", "Precio Pase:")}{" "}
                                  <strong className="text-amber-950 font-black">
                                    {res.festivalNetPrice} {accountCurrencyLabel}
                                  </strong>
                                  {res.festivalDiscount > 0 && (
                                    <span className="ml-1 text-emerald-700 font-bold">
                                      (-{res.festivalDiscount} {accountCurrencyLabel})
                                    </span>
                                  )}
                                </p>
                                {res.roomNumber && (
                                  <p className="font-bold text-amber-950 inline-block bg-amber-100 px-2 py-0.5 rounded border border-amber-300 text-[11px]">
                                    {tr(
                                      "Assigned Room:",
                                      "Chambre assignée :",
                                      "Habitación asignada:",
                                    )}{" "}
                                    #{res.roomNumber}
                                  </p>
                                )}
                              </>
                            ) : (
                              <p className="text-gray-400 italic mt-2">
                                {tr(
                                  "No hotel pack booked",
                                  "Aucun pack hôtel sélectionné",
                                  "Sin pack de hotel seleccionado",
                                )}
                              </p>
                            )}
                          </div>

                          {/* 2. Blue Box — Cultural Excursions Breakdown */}
                          <div className="bg-blue-50/90 p-4 rounded-2xl border-2 border-blue-300 shadow-2xs space-y-1.5">
                            <span className="text-[10px] font-black uppercase tracking-wider text-blue-900 block">
                              {tr(
                                "Cultural Excursions",
                                "Excursions Culturelles",
                                "Excursiones Culturales",
                              )}
                            </span>
                            {res.tours.length > 0 ? (
                              <div className="space-y-2">
                                {res.tours.map((t, tIdx) => (
                                  <div
                                    key={tIdx}
                                    className="bg-white/90 p-2.5 rounded-xl border border-blue-200 flex items-center justify-between gap-3 font-bold text-blue-950"
                                  >
                                    <span>{t.tourName}</span>
                                    <span className="text-blue-900 font-extrabold shrink-0">
                                      {tr("Total:", "Total :", "Total:")} {t.totalPrice}{" "}
                                      {accountCurrencyLabel}
                                    </span>
                                  </div>
                                ))}
                                <p className="text-[11px] text-blue-900 font-semibold flex items-center gap-1">
                                  <MapPin className="h-3.5 w-3.5 text-blue-600" />
                                  <span>
                                    {tr(
                                      "Pickup: Kenzi Solazur Lobby",
                                      "Départ : Hall Kenzi Solazur",
                                      "Salida: Lobby Kenzi Solazur",
                                    )}
                                  </span>
                                </p>
                              </div>
                            ) : (
                              <p className="text-gray-400 italic mt-2">
                                {tr(
                                  "No excursions booked",
                                  "Aucune excursion réservée",
                                  "Sin excursions reservadas",
                                )}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
