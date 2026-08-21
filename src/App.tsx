import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAction, useQuery } from "convex/react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  CircleUserRound,
  Clock3,
  Database,
  Droplets,
  ExternalLink,
  Filter,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Waves,
  X,
} from "lucide-react";
import { api } from "../convex/_generated/api";
import { CATEGORY_LABELS, INCIDENT_CATEGORIES, type IncidentCategory, type StoredIncident } from "../shared/incident";
import { buildAddressSuggestions, matchIncidents, type IncidentMatch } from "../shared/matching";
import { normalizeText } from "../shared/text";
import { mockIncidents } from "./mockData";

type Session = {
  token: string;
  username: string;
  role: "user" | "admin";
  expiresAt: number;
};

type Summary = {
  total: number;
  sectors: number;
  byCategory: Record<IncidentCategory, number>;
  latestRun: null | {
    status: "success" | "failed";
    completedAt: number;
    recordsFound: number;
    trigger: "scheduled" | "manual";
  };
};

type AuthMode = "login" | "register";

const SESSION_KEY = "apa-aproape-session";

function readSession(): Session | null {
  try {
    const value = localStorage.getItem(SESSION_KEY);
    return value ? (JSON.parse(value) as Session) : null;
  } catch {
    return null;
  }
}

function formatDate(value?: number | string): string {
  if (!value) return "Nespecificat";
  if (typeof value === "string") return value;
  return new Intl.DateTimeFormat("ro-MD", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

function incidentIcon(category: IncidentCategory) {
  if (category === "sewer_incident") return Waves;
  if (category === "aqueduct_incident") return AlertTriangle;
  if (category === "planned_notice") return CalendarClock;
  return Droplets;
}

function categoryTone(category: IncidentCategory): string {
  return {
    planned_notice: "amber",
    water_interruption: "red",
    aqueduct_incident: "blue",
    sewer_incident: "violet",
  }[category];
}

function buildSummary(incidents: StoredIncident[]): Summary {
  const byCategory = Object.fromEntries(INCIDENT_CATEGORIES.map((category) => [category, 0])) as Record<
    IncidentCategory,
    number
  >;
  incidents.forEach((incident) => (byCategory[incident.category] += 1));
  return {
    total: incidents.length,
    sectors: new Set(incidents.map((incident) => incident.sector).filter(Boolean)).size,
    byCategory,
    latestRun: {
      status: "success",
      completedAt: Date.now() - 18 * 60_000,
      recordsFound: incidents.length,
      trigger: "scheduled",
    },
  };
}

export default function App({ connected }: { connected: boolean }) {
  return connected ? <ConnectedApp /> : <DemoApp />;
}

function ConnectedApp() {
  const incidents = (useQuery(api.incidents.list, {}) ?? []) as StoredIncident[];
  const summary = (useQuery(api.incidents.summary, {}) ?? null) as Summary | null;
  const loginAction = useAction(api.auth.login);
  const registerAction = useAction(api.auth.register);
  const logoutAction = useAction(api.auth.logout);
  const meAction = useAction(api.auth.me);
  const refreshAction = useAction(api.scrape.refreshNow);
  const [session, setSession] = useState<Session | null>(() => readSession());

  useEffect(() => {
    if (!session?.token) return;
    void meAction({ token: session.token }).then((current: Omit<Session, "token"> | null) => {
      if (!current) {
        localStorage.removeItem(SESSION_KEY);
        setSession(null);
      }
    });
  }, []); // Validate only the restored session.

  const authenticate = async (mode: AuthMode, username: string, password: string) => {
    const result = (await (mode === "login" ? loginAction : registerAction)({ username, password })) as Session;
    const nextSession = { ...result, token: result.token };
    localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    setSession(nextSession);
  };

  const logout = async () => {
    if (session) await logoutAction({ token: session.token });
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
  };

  const refresh = async () => {
    if (!session) throw new Error("Autentifică-te ca administrator.");
    return refreshAction({ sessionToken: session.token });
  };

  return (
    <Dashboard
      incidents={incidents}
      summary={summary ?? buildSummary(incidents)}
      session={session}
      connected
      onAuthenticate={authenticate}
      onLogout={logout}
      onRefresh={refresh}
    />
  );
}

function DemoApp() {
  const [session, setSession] = useState<Session | null>(() => readSession());
  const [lastRefresh, setLastRefresh] = useState(Date.now() - 18 * 60_000);
  const summary = { ...buildSummary(mockIncidents), latestRun: { ...buildSummary(mockIncidents).latestRun!, completedAt: lastRefresh } };

  const authenticate = async (mode: AuthMode, username: string, password: string) => {
    await new Promise((resolve) => setTimeout(resolve, 450));
    if (mode === "login" && username === "admin" && password !== "admin") {
      throw new Error("Numele de utilizator sau parola nu este corectă.");
    }
    const nextSession: Session = {
      token: "demo-token",
      username,
      role: username.toLocaleLowerCase() === "admin" ? "admin" : "user",
      expiresAt: Date.now() + 30 * 86_400_000,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    setSession(nextSession);
  };

  const logout = async () => {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
  };

  const refresh = async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    setLastRefresh(Date.now());
    return { recordsFound: mockIncidents.length, inserted: 0, updated: mockIncidents.length, deactivated: 0 };
  };

  return (
    <Dashboard
      incidents={mockIncidents}
      summary={summary}
      session={session}
      connected={false}
      onAuthenticate={authenticate}
      onLogout={logout}
      onRefresh={refresh}
    />
  );
}

function Dashboard({
  incidents,
  summary,
  session,
  connected,
  onAuthenticate,
  onLogout,
  onRefresh,
}: {
  incidents: StoredIncident[];
  summary: Summary;
  session: Session | null;
  connected: boolean;
  onAuthenticate: (mode: AuthMode, username: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onRefresh: () => Promise<unknown>;
}) {
  const [address, setAddress] = useState("");
  const [committedAddress, setCommittedAddress] = useState("");
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<IncidentCategory | "all">("all");
  const [activeSector, setActiveSector] = useState("all");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");
  const searchRef = useRef<HTMLFormElement>(null);

  const suggestions = useMemo(() => buildAddressSuggestions(incidents, address), [incidents, address]);
  const matches = useMemo(() => matchIncidents(incidents, committedAddress), [incidents, committedAddress]);
  const sectors = useMemo(
    () => [...new Set(incidents.map((incident) => incident.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ro")),
    [incidents],
  );
  const filtered = useMemo(
    () =>
      incidents.filter(
        (incident) =>
          (activeCategory === "all" || incident.category === activeCategory) &&
          (activeSector === "all" || incident.sector === activeSector),
      ),
    [incidents, activeCategory, activeSector],
  );

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!searchRef.current?.contains(event.target as Node)) setSuggestionsOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const submitAddress = (event?: FormEvent) => {
    event?.preventDefault();
    const value = address.trim();
    if (!value) return;
    setCommittedAddress(value);
    setSuggestionsOpen(false);
    requestAnimationFrame(() => document.getElementById("address-result")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  const refresh = async () => {
    setRefreshing(true);
    setRefreshMessage("");
    try {
      const result = (await onRefresh()) as { recordsFound?: number };
      setRefreshMessage(`Actualizare reușită: ${result.recordsFound ?? "toate"} înregistrări analizate.`);
    } catch (error) {
      setRefreshMessage(error instanceof Error ? error.message : "Actualizarea a eșuat.");
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="site-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Apă Aproape — pagina principală">
          <span className="brand-mark"><Droplets size={21} strokeWidth={2.4} /></span>
          <span><strong>Apă Aproape</strong><small>Chișinău & suburbii</small></span>
        </a>
        <nav className="topnav" aria-label="Navigare principală">
          <a href="#incidents">Toate cazurile</a>
          <a href="https://acc.md/disconnections" target="_blank" rel="noreferrer">Sursa ACC <ExternalLink size={13} /></a>
        </nav>
        {session ? (
          <div className="account-menu">
            <span className={`role-pill ${session.role}`}><CircleUserRound size={16} /> {session.username}</span>
            <button className="icon-button" type="button" onClick={() => void onLogout()} aria-label="Deconectare"><LogOut size={18} /></button>
          </div>
        ) : (
          <button className="login-button" type="button" onClick={() => setAuthOpen(true)}><LogIn size={17} /> Intră în cont</button>
        )}
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-orb orb-one" />
          <div className="hero-orb orb-two" />
          <div className="hero-copy">
            <div className="eyebrow"><span className="live-dot" /> Date publice actualizate zilnic</div>
            <h1>Este apă la tine<br />în <em>cartier?</em></h1>
            <p>Scrie adresa și verificăm sistările, avariile și lucrările publicate de Apă-Canal Chișinău.</p>
            <form className="address-search" onSubmit={submitAddress} ref={searchRef}>
              <MapPin className="search-leading" size={22} />
              <input
                value={address}
                onChange={(event) => { setAddress(event.target.value); setSuggestionsOpen(true); }}
                onFocus={() => setSuggestionsOpen(true)}
                placeholder="Ex: str. Albișoara 86/3"
                aria-label="Adresa ta"
                autoComplete="street-address"
              />
              <button type="submit">Verifică <ArrowRight size={18} /></button>
              {suggestionsOpen && address.trim().length > 1 && suggestions.length > 0 && (
                <div className="suggestions" role="listbox">
                  {suggestions.map((suggestion) => (
                    <button
                      type="button"
                      key={suggestion}
                      onClick={() => { setAddress(suggestion); setCommittedAddress(suggestion); setSuggestionsOpen(false); }}
                    >
                      <MapPin size={15} /> <span>{suggestion}</span>
                    </button>
                  ))}
                </div>
              )}
            </form>
            <div className="search-hint"><ShieldCheck size={15} /> Adresa rămâne în browserul tău și nu este salvată.</div>
          </div>
          <div className="hero-visual" aria-hidden="true">
            <div className="city-card">
              <div className="map-grid" />
              <div className="river" />
              <span className="map-label label-one">Rîșcani</span>
              <span className="map-label label-two">Centru</span>
              <span className="map-label label-three">Botanica</span>
              <span className="map-pin pin-one"><Droplets size={17} /></span>
              <span className="map-pin pin-two warning"><AlertTriangle size={16} /></span>
              <div className="map-float"><span>Actualizat</span><strong>{formatDate(summary.latestRun?.completedAt)}</strong></div>
            </div>
          </div>
        </section>

        {committedAddress && (
          <AddressResult address={committedAddress} matches={matches} onClear={() => { setCommittedAddress(""); setAddress(""); }} />
        )}

        <section className="metrics" aria-label="Rezumat date">
          <article><span className="metric-icon teal"><Database size={19} /></span><div><strong>{summary.total}</strong><small>înregistrări active</small></div></article>
          <article><span className="metric-icon blue"><Building2 size={19} /></span><div><strong>{summary.sectors}</strong><small>sectoare & localități</small></div></article>
          <article><span className="metric-icon amber"><Clock3 size={19} /></span><div><strong>{formatDate(summary.latestRun?.completedAt)}</strong><small>ultima actualizare</small></div></article>
          <article><span className="metric-icon green"><Check size={19} /></span><div><strong>{summary.latestRun?.status === "failed" ? "Eroare" : "Sincronizat"}</strong><small>cu pagina ACC</small></div></article>
        </section>

        {session?.role === "admin" && (
          <section className="admin-strip">
            <div><Sparkles size={20} /><span><strong>Mod administrator</strong><small>Poți porni imediat o citire completă a paginii ACC.</small></span></div>
            <button type="button" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw size={17} className={refreshing ? "spin" : ""} /> {refreshing ? "Se actualizează…" : "Actualizează acum"}
            </button>
            {refreshMessage && <p>{refreshMessage}</p>}
          </section>
        )}

        {!connected && (
          <div className="demo-notice"><Sparkles size={16} /> Previzualizare locală cu date demonstrative. La conectarea Convex vor apărea datele live.</div>
        )}

        <section className="incidents-section" id="incidents">
          <div className="section-heading">
            <div><span className="section-kicker">Situația curentă</span><h2>Toate deconectările</h2></div>
            <label className="sector-filter"><Filter size={16} /><select value={activeSector} onChange={(event) => setActiveSector(event.target.value)}><option value="all">Toate sectoarele</option>{sectors.map((sector) => <option key={sector}>{sector}</option>)}</select><ChevronDown size={15} /></label>
          </div>
          <div className="category-tabs" role="tablist">
            <button className={activeCategory === "all" ? "active" : ""} onClick={() => setActiveCategory("all")} type="button">Toate <span>{summary.total}</span></button>
            {INCIDENT_CATEGORIES.map((category) => (
              <button className={activeCategory === category ? "active" : ""} onClick={() => setActiveCategory(category)} type="button" key={category}>
                {CATEGORY_LABELS[category]} <span>{summary.byCategory[category] ?? 0}</span>
              </button>
            ))}
          </div>
          {filtered.length > 0 ? (
            <div className="incident-grid">{filtered.map((incident) => <IncidentCard key={incident.sourceId} incident={incident} />)}</div>
          ) : (
            <div className="empty-state"><Search size={28} /><h3>Nu sunt cazuri în această selecție</h3><p>Schimbă categoria sau sectorul pentru a vedea alte înregistrări.</p></div>
          )}
        </section>
      </main>

      <footer>
        <div className="brand footer-brand"><span className="brand-mark"><Droplets size={20} /></span><span><strong>Apă Aproape</strong><small>Informație clară, aproape de casă.</small></span></div>
        <p>Serviciu independent bazat pe datele publice de pe <a href="https://acc.md/disconnections" target="_blank" rel="noreferrer">acc.md</a>. Pentru urgențe, contactează dispeceratul ACC.</p>
      </footer>

      {authOpen && (
        <AuthModal
          mode={authMode}
          onModeChange={setAuthMode}
          onClose={() => setAuthOpen(false)}
          onAuthenticate={async (mode, username, password) => { await onAuthenticate(mode, username, password); setAuthOpen(false); }}
        />
      )}
    </div>
  );
}

function AddressResult({ address, matches, onClear }: { address: string; matches: IncidentMatch[]; onClear: () => void }) {
  const important = matches.filter((match) => match.matchScore >= 50);
  const hasRelevant = important.length > 0;
  return (
    <section className={`address-result ${hasRelevant ? "has-warning" : "is-clear"}`} id="address-result">
      <div className="result-symbol">{hasRelevant ? <AlertTriangle size={26} /> : <Check size={26} />}</div>
      <div className="result-copy">
        <span>Rezultat pentru</span><h2>{address}</h2>
        {hasRelevant ? <p>Am găsit <strong>{important.length} {important.length === 1 ? "caz relevant" : "cazuri relevante"}</strong> pe această stradă sau în sectorul apropiat.</p> : <p>Nu am găsit o deconectare activă asociată direct acestei adrese.</p>}
      </div>
      <button className="clear-result" onClick={onClear} type="button" aria-label="Șterge rezultatul"><X size={18} /></button>
      {hasRelevant && <div className="match-list">{important.slice(0, 4).map((incident) => <IncidentCard key={incident.sourceId} incident={incident} compact matchLevel={incident.matchLevel} />)}</div>}
    </section>
  );
}

function IncidentCard({ incident, compact = false, matchLevel }: { incident: StoredIncident; compact?: boolean; matchLevel?: IncidentMatch["matchLevel"] }) {
  const Icon = incidentIcon(incident.category);
  const timing = incident.reconnectAt || incident.disconnectedAt || incident.detectedAt || incident.publishedAt;
  return (
    <article className={`incident-card tone-${categoryTone(incident.category)} ${compact ? "compact" : ""}`}>
      <div className="incident-top"><span className="category-icon"><Icon size={18} /></span><span className="category-name">{CATEGORY_LABELS[incident.category]}</span>{matchLevel && <span className="match-badge">{matchLevel === "exact" ? "Adresă" : matchLevel === "street" ? "Stradă" : "Sector"}</span>}{incident.ticketNumber && <span className="ticket">#{incident.ticketNumber}</span>}</div>
      <h3><MapPin size={17} /> {incident.address || incident.sector || "Adresă nespecificată"}</h3>
      <p className="reason">{incident.reason || incident.rawText || "Detalii indisponibile"}</p>
      {incident.affectedStreets.length > 0 && <p className="affected"><strong>Străzi afectate:</strong> {incident.affectedStreets.slice(0, 4).join(", ")}{incident.affectedStreets.length > 4 ? "…" : ""}</p>}
      <div className="incident-meta"><span><Building2 size={14} /> {incident.sector || "Sector nespecificat"}</span><span><Clock3 size={14} /> {timing || "Ora nu este indicată"}</span></div>
    </article>
  );
}

function AuthModal({ mode, onModeChange, onClose, onAuthenticate }: { mode: AuthMode; onModeChange: (mode: AuthMode) => void; onClose: () => void; onAuthenticate: (mode: AuthMode, username: string, password: string) => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(""); setLoading(true);
    try { await onAuthenticate(mode, username, password); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Autentificarea a eșuat."); }
    finally { setLoading(false); }
  };
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button className="modal-close" type="button" onClick={onClose} aria-label="Închide"><X size={19} /></button>
        <div className="modal-symbol"><Droplets size={25} /></div>
        <span className="section-kicker">Contul tău</span>
        <h2 id="auth-title">{mode === "login" ? "Bine ai revenit" : "Creează un cont"}</h2>
        <p>{mode === "login" ? "Intră pentru a accesa funcțiile contului." : "Înregistrează-te ca utilizator simplu."}</p>
        <div className="auth-tabs"><button className={mode === "login" ? "active" : ""} onClick={() => onModeChange("login")} type="button"><LogIn size={16} /> Autentificare</button><button className={mode === "register" ? "active" : ""} onClick={() => onModeChange("register")} type="button"><UserPlus size={16} /> Cont nou</button></div>
        <form onSubmit={submit}>
          <label>Nume de utilizator<input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="numele tău" autoComplete="username" required /></label>
          <label>Parolă<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder="minimum 5 caractere" autoComplete={mode === "login" ? "current-password" : "new-password"} required /></label>
          {error && <div className="auth-error"><AlertTriangle size={15} /> {error}</div>}
          <button className="auth-submit" type="submit" disabled={loading}>{loading ? <RefreshCw className="spin" size={17} /> : mode === "login" ? <LogIn size={17} /> : <UserPlus size={17} />}{loading ? "Se verifică…" : mode === "login" ? "Intră în cont" : "Creează contul"}</button>
        </form>
        {mode === "login" && <p className="admin-hint"><ShieldCheck size={15} /> Acces inițial administrator: <code>admin / admin</code></p>}
      </section>
    </div>
  );
}
