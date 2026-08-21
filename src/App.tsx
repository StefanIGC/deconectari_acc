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
  Map as MapIcon,
  MapPin,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Waves,
  X,
} from "lucide-react";
import { api } from "../convex/_generated/api";
import { formatDistance, incidentsWithinRadius, type GeoPoint, type NearbyIncident } from "../shared/geo";
import { CATEGORY_LABELS, INCIDENT_CATEGORIES, type IncidentCategory, type StoredIncident } from "../shared/incident";
import { buildAddressSuggestions, matchIncidents, type IncidentMatch } from "../shared/matching";
import { normalizeText } from "../shared/text";
import { IncidentMap } from "./IncidentMap";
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
type LocationResolver = (address: string) => Promise<GeoPoint | null>;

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
  const locateAction = useAction(api.geocoding.locateAddress);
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

  const locateAddress: LocationResolver = async (address) => {
    const known = matchIncidents(incidents, address).find(
      (incident) => incident.matchScore >= 50 && incident.latitude !== undefined && incident.longitude !== undefined,
    );
    if (known?.geocodeQuality === "exact") {
      return {
        latitude: known.latitude!,
        longitude: known.longitude!,
        displayName: known.geocodeDisplayName || known.address,
        quality: known.geocodeQuality || "exact",
      };
    }
    const located = (await locateAction({ address })) as GeoPoint | null;
    if (located || !known) return located;
    return {
      latitude: known.latitude!,
      longitude: known.longitude!,
      displayName: known.geocodeDisplayName || known.address,
      quality: "approximate",
    };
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
      onLocateAddress={locateAddress}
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

  const locateAddress: LocationResolver = async (address) => {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const matched = matchIncidents(mockIncidents, address).find(
      (incident) => incident.latitude !== undefined && incident.longitude !== undefined,
    );
    if (!matched) return { latitude: 47.0105, longitude: 28.8638, displayName: address, quality: "approximate" };
    return {
      latitude: matched.latitude!,
      longitude: matched.longitude!,
      displayName: matched.geocodeDisplayName || matched.address,
      quality: matched.geocodeQuality || "exact",
    };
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
      onLocateAddress={locateAddress}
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
  onLocateAddress,
}: {
  incidents: StoredIncident[];
  summary: Summary;
  session: Session | null;
  connected: boolean;
  onAuthenticate: (mode: AuthMode, username: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onRefresh: () => Promise<unknown>;
  onLocateAddress: LocationResolver;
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
  const [selectedLocation, setSelectedLocation] = useState<GeoPoint | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [radiusMeters, setRadiusMeters] = useState(1_000);
  const searchRef = useRef<HTMLFormElement>(null);

  const suggestions = useMemo(() => buildAddressSuggestions(incidents, address), [incidents, address]);
  const fuzzyMatches = useMemo(() => matchIncidents(incidents, committedAddress), [incidents, committedAddress]);
  const geographicMatches = useMemo(
    () => (selectedLocation ? incidentsWithinRadius(incidents, selectedLocation, radiusMeters) : []),
    [incidents, radiusMeters, selectedLocation],
  );
  const nearbyIds = useMemo(() => new Set(geographicMatches.map((incident) => incident.sourceId)), [geographicMatches]);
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

  const locate = async (value: string) => {
    setSelectedLocation(null);
    setLocationError("");
    setLocationLoading(true);
    try {
      const location = await onLocateAddress(value);
      if (!location) setLocationError("Adresa nu a putut fi localizată pe hartă. Afișăm potrivirile după denumire.");
      setSelectedLocation(location);
    } catch (error) {
      setLocationError(error instanceof Error ? error.message : "Adresa nu a putut fi localizată.");
    } finally {
      setLocationLoading(false);
    }
  };

  const chooseAddress = (value: string) => {
    setAddress(value);
    setCommittedAddress(value);
    setSuggestionsOpen(false);
    void locate(value);
    requestAnimationFrame(() => document.getElementById("address-result")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  const submitAddress = (event?: FormEvent) => {
    event?.preventDefault();
    const value = address.trim();
    if (!value) return;
    chooseAddress(value);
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
          <a href="#map">Harta</a>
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
                      onClick={() => chooseAddress(suggestion)}
                    >
                      <MapPin size={15} /> <span>{suggestion}</span>
                    </button>
                  ))}
                </div>
              )}
            </form>
            <div className="search-hint"><ShieldCheck size={15} /> Adresa este folosită doar pentru localizare și nu este salvată de aplicație.</div>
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
          <AddressResult
            address={committedAddress}
            matches={selectedLocation ? geographicMatches : fuzzyMatches}
            radiusMeters={radiusMeters}
            locationResolved={Boolean(selectedLocation)}
            locationLoading={locationLoading}
            locationError={locationError}
            onClear={() => {
              setCommittedAddress("");
              setAddress("");
              setSelectedLocation(null);
              setLocationError("");
            }}
          />
        )}

        <section className="map-section" id="map">
          <div className="section-heading map-heading">
            <div><span className="section-kicker">Hartă interactivă</span><h2>Deconectări în apropiere</h2><p>Vezi toate cazurile localizate și zona verificată în jurul adresei tale.</p></div>
            <label className="radius-filter"><Radar size={16} /><span>Rază</span><select value={radiusMeters} onChange={(event) => setRadiusMeters(Number(event.target.value))}><option value={500}>500 m</option><option value={1000}>1 km</option><option value={2000}>2 km</option><option value={5000}>5 km</option></select><ChevronDown size={15} /></label>
          </div>
          <IncidentMap incidents={incidents} selectedLocation={selectedLocation} radiusMeters={radiusMeters} nearbyIds={nearbyIds} />
          <p className="map-note"><MapIcon size={15} /> Marcajele punctate indică o poziție aproximativă de sector; marcajele pline au fost localizate după adresă.</p>
        </section>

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

type SearchResultIncident = IncidentMatch | NearbyIncident;

function AddressResult({
  address,
  matches,
  radiusMeters,
  locationResolved,
  locationLoading,
  locationError,
  onClear,
}: {
  address: string;
  matches: SearchResultIncident[];
  radiusMeters: number;
  locationResolved: boolean;
  locationLoading: boolean;
  locationError: string;
  onClear: () => void;
}) {
  const important = matches.filter(
    (match) => "distanceMeters" in match || ("matchScore" in match && match.matchScore >= 50),
  );
  const hasRelevant = important.length > 0;
  return (
    <section className={`address-result ${locationLoading ? "is-pending" : hasRelevant ? "has-warning" : "is-clear"}`} id="address-result">
      <div className="result-symbol">{locationLoading ? <RefreshCw className="spin" size={24} /> : hasRelevant ? <AlertTriangle size={26} /> : <Check size={26} />}</div>
      <div className="result-copy">
        <span>Rezultat pentru</span><h2>{address}</h2>
        {locationLoading ? (
          <p>Localizăm adresa și calculăm distanța până la fiecare caz…</p>
        ) : hasRelevant ? (
          <p>Am găsit <strong>{important.length} {important.length === 1 ? "caz relevant" : "cazuri relevante"}</strong> {locationResolved ? `în raza de ${formatDistance(radiusMeters)}` : "după denumirea străzii sau sector"}.</p>
        ) : (
          <p>Nu am găsit o deconectare activă {locationResolved ? `în raza de ${formatDistance(radiusMeters)}` : "asociată direct acestei adrese"}.</p>
        )}
        {locationError && <small className="location-error">{locationError}</small>}
      </div>
      <button className="clear-result" onClick={onClear} type="button" aria-label="Șterge rezultatul"><X size={18} /></button>
      {!locationLoading && hasRelevant && <div className="match-list">{important.slice(0, 6).map((incident) => <IncidentCard key={incident.sourceId} incident={incident} compact matchLevel={"matchLevel" in incident ? incident.matchLevel : undefined} distanceMeters={"distanceMeters" in incident ? incident.distanceMeters : undefined} />)}</div>}
    </section>
  );
}

function IncidentCard({ incident, compact = false, matchLevel, distanceMeters: distance }: { incident: StoredIncident; compact?: boolean; matchLevel?: IncidentMatch["matchLevel"]; distanceMeters?: number }) {
  const Icon = incidentIcon(incident.category);
  const timing = incident.reconnectAt || incident.disconnectedAt || incident.detectedAt || incident.publishedAt;
  return (
    <article id={`incident-${incident.sourceId}`} className={`incident-card tone-${categoryTone(incident.category)} ${compact ? "compact" : ""}`}>
      <div className="incident-top"><span className="category-icon"><Icon size={18} /></span><span className="category-name">{CATEGORY_LABELS[incident.category]}</span>{distance !== undefined && <span className="distance-badge">{formatDistance(distance)}</span>}{matchLevel && <span className="match-badge">{matchLevel === "exact" ? "Adresă" : matchLevel === "street" ? "Stradă" : "Sector"}</span>}{incident.ticketNumber && <span className="ticket">#{incident.ticketNumber}</span>}</div>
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
