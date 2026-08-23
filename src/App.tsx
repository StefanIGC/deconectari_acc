import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAction, useQuery } from "convex/react";
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  Building2,
  CalendarClock,
  CalendarDays,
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
  MessageCircle,
  Pencil,
  PlusCircle,
  Radar,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  History,
  UserPlus,
  Waves,
  X,
} from "lucide-react";
import { api } from "../convex/_generated/api";
import type { IncidentComment, SavedAddress } from "../shared/community";
import { formatDistance, incidentsWithinRadius, nearbyAddressSuggestions, type GeoPoint, type NearbyIncident } from "../shared/geo";
import { CATEGORY_LABELS, INCIDENT_CATEGORIES, type IncidentCategory, type IncidentDraft, type StoredIncident } from "../shared/incident";
import { formatServiceDate, incidentBelongsToDate, incidentPeriod, incidentServiceDate, incidentWasVisibleOnDate, localDateKey } from "../shared/incidentTime";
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
type ViewMode = "current" | "history";
type IncidentDeleteScope = "today" | "all";
type IncidentDeleteResult = { deleted: number; commentsDeleted: number; scope: IncidentDeleteScope };
type LocationResolver = (address: string) => Promise<GeoPoint | null>;
type AddressSuggestor = (address: string) => Promise<GeoPoint[]>;
type ReverseGeocoder = (latitude: number, longitude: number) => Promise<GeoPoint | null>;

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
  const incidents = (useQuery(api.incidents.listAll, {}) ?? []) as StoredIncident[];
  const summary = (useQuery(api.incidents.summary, {}) ?? null) as Summary | null;
  const loginAction = useAction(api.auth.login);
  const registerAction = useAction(api.auth.register);
  const logoutAction = useAction(api.auth.logout);
  const meAction = useAction(api.auth.me);
  const refreshAction = useAction(api.scrape.refreshNow);
  const locateAction = useAction(api.geocoding.locateAddress);
  const suggestAddressesAction = useAction(api.geocoding.suggestAddresses);
  const reverseGeocodeAction = useAction(api.geocoding.reverseGeocode);
  const comments = (useQuery(api.comments.listForActiveIncidents, {}) ?? []) as IncidentComment[];
  const addCommentAction = useAction(api.community.addComment);
  const listSavedAddressesAction = useAction(api.userData.listSavedAddresses);
  const saveAddressAction = useAction(api.userData.saveAddress);
  const removeAddressAction = useAction(api.userData.removeAddress);
  const createIncidentAction = useAction(api.communityIncidents.create);
  const updateIncidentAction = useAction(api.communityIncidents.update);
  const removeIncidentAction = useAction(api.communityIncidents.remove);
  const bulkRemoveIncidentsAction = useAction(api.communityIncidents.bulkRemove);
  const [session, setSession] = useState<Session | null>(() => readSession());
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);

  useEffect(() => {
    if (!session?.token) return;
    void meAction({ token: session.token }).then((current: Omit<Session, "token"> | null) => {
      if (!current) {
        localStorage.removeItem(SESSION_KEY);
        setSession(null);
      }
    });
  }, []); // Validate only the restored session.

  useEffect(() => {
    if (!session?.token) {
      setSavedAddresses([]);
      return;
    }
    void listSavedAddressesAction({ token: session.token })
      .then((addresses) => setSavedAddresses(addresses as SavedAddress[]))
      .catch(() => setSavedAddresses([]));
  }, [session?.token]);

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
    const located = (await locateAction({ address })) as GeoPoint | null;
    if (located) return located;
    const normalizedAddress = normalizeText(address);
    const exactKnown = incidents.find(
      (incident) =>
        normalizeText(incident.address) === normalizedAddress &&
        incident.geocodeQuality === "exact" &&
        incident.latitude !== undefined &&
        incident.longitude !== undefined,
    );
    if (!exactKnown) return null;
    return {
      latitude: exactKnown.latitude!,
      longitude: exactKnown.longitude!,
      displayName: exactKnown.geocodeDisplayName || exactKnown.address,
      quality: "exact",
    };
  };

  const saveAddress = async (address: string, location: GeoPoint) => {
    if (!session) throw new Error("Autentifică-te pentru a salva adresa.");
    const addresses = await saveAddressAction({
      token: session.token,
      label: address,
      address,
      displayName: location.displayName,
      latitude: location.latitude,
      longitude: location.longitude,
    });
    setSavedAddresses(addresses as SavedAddress[]);
  };

  const suggestAddresses: AddressSuggestor = async (address) => (await suggestAddressesAction({ address })) as GeoPoint[];
  const reverseGeocode: ReverseGeocoder = async (latitude, longitude) =>
    (await reverseGeocodeAction({ latitude, longitude })) as GeoPoint | null;

  const removeAddress = async (addressId: string) => {
    if (!session) return;
    const addresses = await removeAddressAction({ token: session.token, addressId: addressId as any });
    setSavedAddresses(addresses as SavedAddress[]);
  };

  const addComment = async (incidentId: string, body: string) => {
    if (!session) throw new Error("Autentifică-te pentru a comenta.");
    await addCommentAction({ token: session.token, incidentId: incidentId as any, body });
  };

  const createIncident = async (draft: IncidentDraft) => {
    if (!session) throw new Error("Autentifică-te pentru a raporta o deconectare.");
    await createIncidentAction({ token: session.token, ...draft });
  };

  const updateIncident = async (incidentId: string, draft: IncidentDraft) => {
    if (!session || session.role !== "admin") throw new Error("Este necesar un cont de administrator.");
    await updateIncidentAction({
      token: session.token,
      incidentId: incidentId as any,
      ...draft,
      verificationStatus: draft.verificationStatus ?? "verified",
    });
  };

  const removeIncident = async (incidentId: string) => {
    if (!session || session.role !== "admin") throw new Error("Este necesar un cont de administrator.");
    await removeIncidentAction({ token: session.token, incidentId: incidentId as any });
  };

  const bulkRemoveIncidents = async (scope: IncidentDeleteScope): Promise<IncidentDeleteResult> => {
    if (!session || session.role !== "admin") throw new Error("Este necesar un cont de administrator.");
    return await bulkRemoveIncidentsAction({ token: session.token, scope }) as IncidentDeleteResult;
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
      onSuggestAddresses={suggestAddresses}
      onReverseGeocode={reverseGeocode}
      comments={comments}
      savedAddresses={savedAddresses}
      onSaveAddress={saveAddress}
      onRemoveAddress={removeAddress}
      onAddComment={addComment}
      onCreateIncident={createIncident}
      onUpdateIncident={updateIncident}
      onRemoveIncident={removeIncident}
      onBulkRemoveIncidents={bulkRemoveIncidents}
    />
  );
}

function DemoApp() {
  const [session, setSession] = useState<Session | null>(() => readSession());
  const [lastRefresh, setLastRefresh] = useState(Date.now() - 18 * 60_000);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [comments, setComments] = useState<IncidentComment[]>([]);
  const [demoIncidents, setDemoIncidents] = useState<StoredIncident[]>(mockIncidents);
  const summary = { ...buildSummary(demoIncidents), latestRun: { ...buildSummary(demoIncidents).latestRun!, completedAt: lastRefresh } };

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
    const normalizedAddress = normalizeText(address);
    const matched = demoIncidents.find(
      (incident) =>
        normalizeText(incident.address) === normalizedAddress &&
        incident.latitude !== undefined &&
        incident.longitude !== undefined,
    );
    if (!matched) return null;
    return {
      latitude: matched.latitude!,
      longitude: matched.longitude!,
      displayName: matched.geocodeDisplayName || matched.address,
      quality: matched.geocodeQuality || "exact",
    };
  };

  const suggestAddresses: AddressSuggestor = async (address) => {
    await new Promise((resolve) => setTimeout(resolve, 180));
    const normalized = normalizeText(address);
    return demoIncidents
      .filter((incident) => normalizeText(incident.address).includes(normalized) && incident.latitude !== undefined && incident.longitude !== undefined)
      .slice(0, 6)
      .map((incident) => ({
        latitude: incident.latitude!,
        longitude: incident.longitude!,
        displayName: incident.address,
        quality: "exact" as const,
      }));
  };
  const reverseGeocode: ReverseGeocoder = async (latitude, longitude) => ({
    latitude,
    longitude,
    displayName: `Punct selectat (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`,
    quality: "exact",
  });

  const saveAddress = async (address: string, location: GeoPoint) => {
    if (!session) throw new Error("Autentifică-te pentru a salva adresa.");
    setSavedAddresses((current) => {
      const filtered = current.filter((saved) => normalizeText(saved.address) !== normalizeText(address));
      return [{ _id: `saved-${Date.now()}`, label: address, address, displayName: location.displayName, latitude: location.latitude, longitude: location.longitude, createdAt: Date.now() }, ...filtered];
    });
  };

  const removeAddress = async (addressId: string) => setSavedAddresses((current) => current.filter((saved) => saved._id !== addressId));

  const addComment = async (incidentId: string, body: string) => {
    if (!session) throw new Error("Autentifică-te pentru a comenta.");
    const incident = demoIncidents.find((item) => (item._id || item.sourceId) === incidentId);
    setComments((current) => [{
      _id: `comment-${Date.now()}`,
      incidentId,
      sourceId: incident?.sourceId || incidentId,
      username: session.username,
      role: session.role,
      body,
      createdAt: Date.now(),
    }, ...current]);
  };

  const createIncident = async (draft: IncidentDraft) => {
    if (!session) throw new Error("Autentifică-te pentru a raporta o deconectare.");
    const now = Date.now();
    const sourceId = `community-demo-${now}`;
    setDemoIncidents((current) => [{
      ...draft,
      sourceId,
      ticketNumber: draft.ticketNumber || "",
      street: draft.address,
      house: "",
      publishedAt: draft.detectedAt,
      tankerLocation: "",
      drainLocation: "",
      rawText: [draft.address, draft.reason, draft.status].filter(Boolean).join(" | "),
      rawCells: [],
      sourceUrl: "",
      active: true,
      firstSeenAt: now,
      lastSeenAt: now,
      sourceKind: "community",
      verificationStatus: "unverified",
      submittedByUsername: session.username,
    }, ...current]);
  };

  const updateIncident = async (incidentId: string, draft: IncidentDraft) => {
    if (session?.role !== "admin") throw new Error("Este necesar un cont de administrator.");
    setDemoIncidents((current) => current.map((incident) => (incident._id || incident.sourceId) === incidentId ? {
      ...incident,
      ...draft,
      street: draft.address,
      house: "",
      manuallyEdited: true,
      updatedAt: Date.now(),
      updatedByUsername: session.username,
    } : incident));
  };

  const removeIncident = async (incidentId: string) => {
    if (session?.role !== "admin") throw new Error("Este necesar un cont de administrator.");
    setDemoIncidents((current) => current.filter((incident) => (incident._id || incident.sourceId) !== incidentId));
  };

  const bulkRemoveIncidents = async (scope: IncidentDeleteScope): Promise<IncidentDeleteResult> => {
    if (session?.role !== "admin") throw new Error("Este necesar un cont de administrator.");
    const today = localDateKey();
    const selected = demoIncidents.filter((incident) => scope === "all" || incidentBelongsToDate(incident, today));
    const selectedIds = new Set(selected.map((incident) => incident._id || incident.sourceId));
    const selectedSourceIds = new Set(selected.map((incident) => incident.sourceId));
    const deletedComments = comments.filter((comment) => selectedIds.has(comment.incidentId) || selectedSourceIds.has(comment.sourceId));
    setDemoIncidents((current) => current.filter((incident) => !selectedIds.has(incident._id || incident.sourceId)));
    setComments((current) => current.filter((comment) => !selectedIds.has(comment.incidentId) && !selectedSourceIds.has(comment.sourceId)));
    return { deleted: selected.length, commentsDeleted: deletedComments.length, scope };
  };

  return (
    <Dashboard
      incidents={demoIncidents}
      summary={summary}
      session={session}
      connected={false}
      onAuthenticate={authenticate}
      onLogout={logout}
      onRefresh={refresh}
      onLocateAddress={locateAddress}
      onSuggestAddresses={suggestAddresses}
      onReverseGeocode={reverseGeocode}
      comments={comments}
      savedAddresses={savedAddresses}
      onSaveAddress={saveAddress}
      onRemoveAddress={removeAddress}
      onAddComment={addComment}
      onCreateIncident={createIncident}
      onUpdateIncident={updateIncident}
      onRemoveIncident={removeIncident}
      onBulkRemoveIncidents={bulkRemoveIncidents}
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
  onSuggestAddresses,
  onReverseGeocode,
  comments,
  savedAddresses,
  onSaveAddress,
  onRemoveAddress,
  onAddComment,
  onCreateIncident,
  onUpdateIncident,
  onRemoveIncident,
  onBulkRemoveIncidents,
}: {
  incidents: StoredIncident[];
  summary: Summary;
  session: Session | null;
  connected: boolean;
  onAuthenticate: (mode: AuthMode, username: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onRefresh: () => Promise<unknown>;
  onLocateAddress: LocationResolver;
  onSuggestAddresses: AddressSuggestor;
  onReverseGeocode: ReverseGeocoder;
  comments: IncidentComment[];
  savedAddresses: SavedAddress[];
  onSaveAddress: (address: string, location: GeoPoint) => Promise<void>;
  onRemoveAddress: (addressId: string) => Promise<void>;
  onAddComment: (incidentId: string, body: string) => Promise<void>;
  onCreateIncident: (draft: IncidentDraft) => Promise<void>;
  onUpdateIncident: (incidentId: string, draft: IncidentDraft) => Promise<void>;
  onRemoveIncident: (incidentId: string) => Promise<void>;
  onBulkRemoveIncidents: (scope: IncidentDeleteScope) => Promise<IncidentDeleteResult>;
}) {
  const [address, setAddress] = useState("");
  const [committedAddress, setCommittedAddress] = useState("");
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [autocompleteSuggestions, setAutocompleteSuggestions] = useState<GeoPoint[]>([]);
  const [autocompleteLoading, setAutocompleteLoading] = useState(false);
  const [mapPickerActive, setMapPickerActive] = useState(false);
  const [activeCategory, setActiveCategory] = useState<IncidentCategory | "all">("all");
  const [activeSector, setActiveSector] = useState("all");
  const [viewMode, setViewMode] = useState<ViewMode>("current");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");
  const [selectedLocation, setSelectedLocation] = useState<GeoPoint | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [radiusMeters, setRadiusMeters] = useState(1_000);
  const [mapDate, setMapDate] = useState(() => localDateKey());
  const [savingAddress, setSavingAddress] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [incidentEditor, setIncidentEditor] = useState<{ mode: "create" } | { mode: "edit"; incident: StoredIncident } | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [focusedIncident, setFocusedIncident] = useState<{ sourceId: string; request: number } | null>(null);
  const searchRef = useRef<HTMLFormElement>(null);
  const locationRequestRef = useRef(0);
  const autocompleteRequestRef = useRef(0);

  const today = useMemo(() => localDateKey(), []);
  const yesterday = useMemo(() => localDateKey(Date.now() - 86_400_000), []);
  const { currentIncidents, historicalIncidents } = useMemo(() => {
    const current: StoredIncident[] = [];
    const history: StoredIncident[] = [];
    for (const incident of incidents) {
      const period = incidentPeriod(incident, today);
      if (period === "upcoming" || (period === "current" && incident.active)) current.push(incident);
      else history.push(incident);
    }
    current.sort((a, b) => {
      const rank = (incident: StoredIncident) => {
        const period = incidentPeriod(incident, today);
        if (period === "upcoming") return 2;
        return incidentServiceDate(incident) === today ? 0 : 1;
      };
      return rank(a) - rank(b) || b.lastSeenAt - a.lastSeenAt;
    });
    history.sort((a, b) => {
      const byDate = (incidentServiceDate(b) ?? "").localeCompare(incidentServiceDate(a) ?? "");
      return byDate || b.lastSeenAt - a.lastSeenAt;
    });
    return { currentIncidents: current, historicalIncidents: history };
  }, [incidents, today]);
  const viewIncidents = viewMode === "current" ? currentIncidents : historicalIncidents;
  const todayIncidentCount = useMemo(
    () => incidents.filter((incident) => incidentBelongsToDate(incident, today)).length,
    [incidents, today],
  );
  const viewSummary = useMemo(() => ({ ...buildSummary(viewIncidents), latestRun: summary.latestRun }), [summary.latestRun, viewIncidents]);
  const mapIncidents = useMemo(
    () => incidents.filter((incident) => incidentWasVisibleOnDate(incident, mapDate)),
    [incidents, mapDate],
  );
  const geographicMatches = useMemo(
    () => (selectedLocation ? incidentsWithinRadius(mapIncidents, selectedLocation, radiusMeters) : []),
    [mapIncidents, radiusMeters, selectedLocation],
  );
  const radiusSuggestions = useMemo(() => {
    return nearbyAddressSuggestions(geographicMatches, 8);
  }, [geographicMatches]);
  const nearbyIds = useMemo(() => new Set(geographicMatches.map((incident) => incident.sourceId)), [geographicMatches]);
  const commentsBySource = useMemo(() => {
    const grouped = new Map<string, IncidentComment[]>();
    for (const comment of comments) grouped.set(comment.sourceId, [...(grouped.get(comment.sourceId) ?? []), comment]);
    return grouped;
  }, [comments]);
  const selectedAddressSaved = useMemo(
    () => savedAddresses.some((saved) => normalizeText(saved.address) === normalizeText(committedAddress)),
    [committedAddress, savedAddresses],
  );
  const sectors = useMemo(
    () => [...new Set(viewIncidents.map((incident) => incident.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ro")),
    [viewIncidents],
  );
  const filtered = useMemo(
    () =>
      viewIncidents.filter(
        (incident) =>
          (activeCategory === "all" || incident.category === activeCategory) &&
          (activeSector === "all" || incident.sector === activeSector),
      ),
    [viewIncidents, activeCategory, activeSector],
  );

  const selectView = (mode: ViewMode) => {
    setViewMode(mode);
    setActiveCategory("all");
    setActiveSector("all");
  };

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!searchRef.current?.contains(event.target as Node)) setSuggestionsOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    const value = address.trim();
    const isCommitted = normalizeText(value) === normalizeText(committedAddress);
    if (value.length < 4 || isCommitted) {
      autocompleteRequestRef.current += 1;
      setAutocompleteSuggestions([]);
      setAutocompleteLoading(false);
      return;
    }
    const requestId = autocompleteRequestRef.current + 1;
    autocompleteRequestRef.current = requestId;
    setAutocompleteLoading(true);
    const timer = window.setTimeout(() => {
      void onSuggestAddresses(value)
        .then((results) => {
          if (autocompleteRequestRef.current !== requestId) return;
          setAutocompleteSuggestions(results);
          setSuggestionsOpen(results.length > 0);
        })
        .catch(() => {
          if (autocompleteRequestRef.current === requestId) setAutocompleteSuggestions([]);
        })
        .finally(() => {
          if (autocompleteRequestRef.current === requestId) setAutocompleteLoading(false);
        });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [address, committedAddress]);

  const scrollToMap = () => requestAnimationFrame(() => document.getElementById("map")?.scrollIntoView({ behavior: "smooth", block: "start" }));

  const showIncidentOnMap = (incident: StoredIncident) => {
    setMapPickerActive(false);
    setMapDate(incidentServiceDate(incident) ?? localDateKey(incident.lastSeenAt));
    setFocusedIncident((current) => ({ sourceId: incident.sourceId, request: (current?.request ?? 0) + 1 }));
    scrollToMap();
  };

  const locate = async (value: string) => {
    const requestId = locationRequestRef.current + 1;
    locationRequestRef.current = requestId;
    setSelectedLocation(null);
    setLocationError("");
    setLocationLoading(true);
    try {
      const location = await onLocateAddress(value);
      if (requestId !== locationRequestRef.current) return;
      if (!location) setLocationError("Adresa nu a putut fi localizată exact pe hartă. Verifică denumirea și numărul, apoi încearcă din nou.");
      setSelectedLocation(location);
      setSuggestionsOpen(Boolean(location));
      if (location) scrollToMap();
    } catch (error) {
      if (requestId !== locationRequestRef.current) return;
      setLocationError(error instanceof Error ? error.message : "Adresa nu a putut fi localizată.");
    } finally {
      if (requestId === locationRequestRef.current) setLocationLoading(false);
    }
  };

  const chooseAddress = (value: string) => {
    setMapPickerActive(false);
    setAddress(value);
    setCommittedAddress(value);
    setSuggestionsOpen(false);
    setAutocompleteSuggestions([]);
    setSaveMessage("");
    void locate(value);
    scrollToMap();
  };

  const chooseAutocomplete = (location: GeoPoint) => {
    setMapPickerActive(false);
    autocompleteRequestRef.current += 1;
    locationRequestRef.current += 1;
    const value = location.displayName;
    setAddress(value);
    setCommittedAddress(value);
    setSelectedLocation(location);
    setLocationError("");
    setLocationLoading(false);
    setAutocompleteSuggestions([]);
    setSuggestionsOpen(false);
    setSaveMessage("");
    scrollToMap();
  };

  const choosePointOnMap = async (latitude: number, longitude: number) => {
    const requestId = locationRequestRef.current + 1;
    locationRequestRef.current = requestId;
    autocompleteRequestRef.current += 1;
    setMapPickerActive(false);
    setSuggestionsOpen(false);
    setAutocompleteSuggestions([]);
    setLocationError("");
    setLocationLoading(true);
    const fallbackName = `Punct selectat (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`;
    const fallback: GeoPoint = { latitude, longitude, displayName: fallbackName, quality: "exact" };
    setAddress(fallbackName);
    setCommittedAddress(fallbackName);
    setSelectedLocation(fallback);
    try {
      const resolved = await onReverseGeocode(latitude, longitude);
      if (locationRequestRef.current !== requestId || !resolved) return;
      setAddress(resolved.displayName);
      setCommittedAddress(resolved.displayName);
      setSelectedLocation(resolved);
    } catch (error) {
      if (locationRequestRef.current === requestId) setLocationError(error instanceof Error ? error.message : "Punctul nu a putut fi identificat.");
    } finally {
      if (locationRequestRef.current === requestId) setLocationLoading(false);
    }
  };

  const chooseSavedAddress = (saved: SavedAddress) => {
    setMapPickerActive(false);
    locationRequestRef.current += 1;
    setAddress(saved.address);
    setCommittedAddress(saved.address);
    setSuggestionsOpen(false);
    setAutocompleteSuggestions([]);
    setLocationError("");
    setLocationLoading(false);
    setSaveMessage("");
    setSelectedLocation({
      latitude: saved.latitude,
      longitude: saved.longitude,
      displayName: saved.displayName,
      quality: "exact",
    });
    scrollToMap();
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

  const bulkRemove = async (scope: IncidentDeleteScope) => {
    const result = await onBulkRemoveIncidents(scope);
    const label = scope === "today" ? "pentru ziua curentă" : "din toate zilele";
    setRefreshMessage(`Au fost șterse ${result.deleted} ${result.deleted === 1 ? "deconectare" : "deconectări"} ${label}${result.commentsDeleted > 0 ? ` și ${result.commentsDeleted} comentarii asociate` : ""}.`);
  };

  const saveCurrentAddress = async () => {
    if (!selectedLocation || selectedLocation.quality !== "exact") return;
    setSavingAddress(true);
    setSaveMessage("");
    try {
      await onSaveAddress(committedAddress, selectedLocation);
      setSaveMessage("Adresa a fost salvată în contul tău.");
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "Adresa nu a putut fi salvată.");
    } finally {
      setSavingAddress(false);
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
          <a href="#incidents" onClick={() => selectView("current")}>Astăzi</a>
          <a href="#incidents" onClick={() => selectView("history")}>Istoric</a>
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
              <button
                className={`search-leading map-picker-trigger ${mapPickerActive ? "active" : ""}`}
                type="button"
                aria-label="Alege locația direct pe hartă"
                aria-pressed={mapPickerActive}
                title="Alege locația direct pe hartă"
                onClick={() => {
                  setMapPickerActive((active) => !active);
                  setSuggestionsOpen(false);
                  scrollToMap();
                }}
              ><MapPin size={22} /></button>
              <input
                value={address}
                onChange={(event) => { setAddress(event.target.value); setSuggestionsOpen(true); }}
                onFocus={() => setSuggestionsOpen(true)}
                placeholder="Ex: str. Albișoara 86/3"
                aria-label="Adresa ta"
                autoComplete="off"
              />
              <button type="submit">Verifică <ArrowRight size={18} /></button>
              {suggestionsOpen && normalizeText(address) !== normalizeText(committedAddress) && (autocompleteLoading || autocompleteSuggestions.length > 0) && (
                <div className="suggestions" role="listbox" aria-label="Sugestii de adrese">
                  <div className="suggestions-title"><Search size={13} /> {autocompleteLoading ? "Căutăm adrese pe hartă…" : "Adrese găsite pe hartă"}</div>
                  {!autocompleteLoading && autocompleteSuggestions.map((suggestion) => (
                    <button type="button" key={`${suggestion.latitude}-${suggestion.longitude}`} onClick={() => chooseAutocomplete(suggestion)}>
                      <MapPin size={15} /> <span><strong>{suggestion.displayName.split(",").slice(0, 3).join(",")}</strong><small>{suggestion.displayName}</small></span>
                    </button>
                  ))}
                </div>
              )}
              {suggestionsOpen && !autocompleteLoading && autocompleteSuggestions.length === 0 && !locationLoading && selectedLocation && normalizeText(address) === normalizeText(committedAddress) && radiusSuggestions.length > 0 && (
                <div className="suggestions" role="listbox">
                  <div className="suggestions-title"><Radar size={13} /> Adrese afectate în raza de {formatDistance(radiusMeters)}</div>
                  {radiusSuggestions.map((suggestion) => (
                    <button
                      type="button"
                      key={suggestion.sourceId}
                      onClick={() => chooseAddress(suggestion.address)}
                    >
                      <MapPin size={15} /> <span><strong>{suggestion.address}</strong><small>{formatDistance(suggestion.distanceMeters)} · {suggestion.sector || "Sector nespecificat"}</small></span>
                    </button>
                  ))}
                </div>
              )}
            </form>
            <div className="search-hint"><ShieldCheck size={15} /> Scrie pentru autocomplete sau apasă pictograma locației ca să alegi punctul direct pe hartă.</div>
            {session && savedAddresses.length > 0 && (
              <div className="saved-addresses">
                <span><BookmarkCheck size={14} /> Adresele mele</span>
                <div>
                  {savedAddresses.map((saved) => (
                    <div className="saved-address-chip" key={saved._id}>
                      <button type="button" onClick={() => chooseSavedAddress(saved)}><MapPin size={13} /> {saved.label}</button>
                      <button
                        type="button"
                        onClick={() => {
                          setSaveMessage("");
                          void onRemoveAddress(saved._id)
                            .then(() => setSaveMessage("Adresa a fost eliminată din contul tău."))
                            .catch((error) => setSaveMessage(error instanceof Error ? error.message : "Adresa nu a putut fi eliminată."));
                        }}
                        aria-label={`Șterge ${saved.label}`}
                      ><X size={12} /></button>
                    </div>
                  ))}
                </div>
              </div>
            )}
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
            matches={geographicMatches}
            radiusMeters={radiusMeters}
            locationResolved={Boolean(selectedLocation)}
            locationLoading={locationLoading}
            locationError={locationError}
            session={session}
            location={selectedLocation}
            isSaved={selectedAddressSaved}
            saving={savingAddress}
            saveMessage={saveMessage}
            commentsBySource={commentsBySource}
            onSave={() => void saveCurrentAddress()}
            onAddComment={onAddComment}
            onRequestLogin={() => setAuthOpen(true)}
            onShowIncidentOnMap={showIncidentOnMap}
            onClear={() => {
              locationRequestRef.current += 1;
              setCommittedAddress("");
              setAddress("");
              setSelectedLocation(null);
              setLocationError("");
            }}
          />
        )}

        <section className="map-section" id="map">
          <div className="section-heading map-heading">
            <div><span className="section-kicker">Hartă interactivă</span><h2>{mapDate === today ? "Deconectări în apropiere" : "Arhiva deconectărilor"}</h2><p>{mapDate === today ? "Vezi toate cazurile localizate și zona verificată în jurul adresei tale." : `${mapIncidents.length} cazuri păstrate pentru data selectată.`}</p></div>
            <div className="map-controls">
              <label className="map-date-filter"><CalendarDays size={16} /><span>Data</span><input type="date" value={mapDate} onChange={(event) => { setMapDate(event.target.value); setFocusedIncident(null); }} /></label>
              {mapDate !== yesterday && <button className="map-today-button" type="button" onClick={() => { setMapDate(yesterday); setFocusedIncident(null); }}>Ieri</button>}
              {mapDate !== today && <button className="map-today-button" type="button" onClick={() => { setMapDate(today); setFocusedIncident(null); }}>Astăzi</button>}
              <label className="radius-filter"><Radar size={16} /><span>Rază</span><select value={radiusMeters} onChange={(event) => setRadiusMeters(Number(event.target.value))}><option value={500}>500 m</option><option value={1000}>1 km</option><option value={2000}>2 km</option><option value={5000}>5 km</option></select><ChevronDown size={15} /></label>
            </div>
          </div>
          {mapPickerActive && <div className="map-picker-notice"><MapPin size={17} /><span><strong>Alege locația ta</strong> — apasă punctul exact direct pe hartă.</span><button type="button" onClick={() => setMapPickerActive(false)}>Anulează</button></div>}
          <IncidentMap
            incidents={mapIncidents}
            selectedLocation={selectedLocation}
            radiusMeters={radiusMeters}
            nearbyIds={nearbyIds}
            focusedIncident={focusedIncident}
            pickMode={mapPickerActive}
            onPickLocation={(latitude, longitude) => void choosePointOnMap(latitude, longitude)}
          />
          <p className="map-note"><MapIcon size={15} /> Toate cazurile apar individual pe hartă. Cele fără adresă precisă sunt plasate aproximativ în localitatea sau sectorul potrivit și au contur întrerupt; nu sunt incluse în calculul razei.</p>
        </section>

        <section className="metrics" aria-label="Rezumat date">
          <article><span className="metric-icon teal"><CalendarDays size={19} /></span><div><strong>{currentIncidents.length}</strong><small>azi și planificate</small></div></article>
          <article><span className="metric-icon blue"><History size={19} /></span><div><strong>{historicalIncidents.length}</strong><small>în arhivă</small></div></article>
          <article><span className="metric-icon amber"><Clock3 size={19} /></span><div><strong>{formatDate(summary.latestRun?.completedAt)}</strong><small>ultima actualizare</small></div></article>
          <article><span className="metric-icon green"><Check size={19} /></span><div><strong>{summary.latestRun?.status === "failed" ? "Eroare" : "Sincronizat"}</strong><small>cu pagina ACC</small></div></article>
        </section>

        {session?.role === "admin" && (
          <section className="admin-strip">
            <div><Sparkles size={20} /><span><strong>Mod administrator</strong><small>Poți porni imediat o citire completă a paginii ACC.</small></span></div>
            <button type="button" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw size={17} className={refreshing ? "spin" : ""} /> {refreshing ? "Se actualizează…" : "Actualizează acum"}
            </button>
            <button className="admin-danger" type="button" onClick={() => setBulkDeleteOpen(true)}>
              <Trash2 size={17} /> Șterge deconectările
            </button>
            {refreshMessage && <p>{refreshMessage}</p>}
          </section>
        )}

        {!connected && (
          <div className="demo-notice"><Sparkles size={16} /> Previzualizare locală cu date demonstrative. La conectarea Convex vor apărea datele live.</div>
        )}

        <section className="incidents-section" id="incidents">
          <div className="section-heading">
            <div>
              <span className="section-kicker">{viewMode === "current" ? "Situația curentă" : "Arhiva ACC"}</span>
              <h2>{viewMode === "current" ? "Sistările de azi și cele planificate" : "Istoricul sistărilor"}</h2>
              <p className="section-description">{viewMode === "current" ? "Cazurile de astăzi sunt afișate primele; anunțurile planificate rămân vizibile până la data lor." : "Aici găsești cazurile încheiate sau eliminate de la actualizările zilnice."}</p>
            </div>
            <div className="incident-heading-actions">
              <button
                className="report-incident-button"
                type="button"
                onClick={() => session ? setIncidentEditor({ mode: "create" }) : setAuthOpen(true)}
              ><PlusCircle size={16} /> Raportează o deconectare</button>
              <label className="sector-filter"><Filter size={16} /><select value={activeSector} onChange={(event) => setActiveSector(event.target.value)}><option value="all">Toate sectoarele</option>{sectors.map((sector) => <option key={sector}>{sector}</option>)}</select><ChevronDown size={15} /></label>
            </div>
          </div>
          <div className="period-tabs" role="tablist" aria-label="Perioada sistărilor">
            <button className={viewMode === "current" ? "active" : ""} onClick={() => selectView("current")} type="button"><CalendarDays size={15} /> Astăzi și planificate <span>{currentIncidents.length}</span></button>
            <button className={viewMode === "history" ? "active" : ""} onClick={() => selectView("history")} type="button"><History size={15} /> Istoric <span>{historicalIncidents.length}</span></button>
          </div>
          <div className="category-tabs" role="tablist">
            <button className={activeCategory === "all" ? "active" : ""} onClick={() => setActiveCategory("all")} type="button">Toate <span>{viewSummary.total}</span></button>
            {INCIDENT_CATEGORIES.map((category) => (
              <button className={activeCategory === category ? "active" : ""} onClick={() => setActiveCategory(category)} type="button" key={category}>
                {CATEGORY_LABELS[category]} <span>{viewSummary.byCategory[category] ?? 0}</span>
              </button>
            ))}
          </div>
          {filtered.length > 0 ? (
            <div className="incident-grid">{filtered.map((incident) => <IncidentCard
              key={incident.sourceId}
              incident={incident}
              comments={commentsBySource.get(incident.sourceId) ?? []}
              session={session}
              onAddComment={onAddComment}
              onRequestLogin={() => setAuthOpen(true)}
              onShowOnMap={showIncidentOnMap}
              onEditIncident={(selected) => setIncidentEditor({ mode: "edit", incident: selected })}
              onDeleteIncident={onRemoveIncident}
              archived={viewMode === "history"}
            />)}</div>
          ) : (
            <div className="empty-state"><Search size={28} /><h3>Nu sunt cazuri în această selecție</h3><p>{viewMode === "history" ? "Arhiva va păstra automat cazurile după încheierea lor." : "Schimbă categoria sau sectorul pentru a vedea alte înregistrări."}</p></div>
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
      {incidentEditor && session && (
        <IncidentEditorModal
          mode={incidentEditor.mode}
          incident={incidentEditor.mode === "edit" ? incidentEditor.incident : undefined}
          isAdmin={session.role === "admin"}
          onClose={() => setIncidentEditor(null)}
          onSubmit={async (draft) => {
            if (incidentEditor.mode === "edit") await onUpdateIncident(incidentEditor.incident._id || incidentEditor.incident.sourceId, draft);
            else await onCreateIncident(draft);
            setIncidentEditor(null);
          }}
        />
      )}
      {bulkDeleteOpen && session?.role === "admin" && (
        <BulkDeleteModal
          todayCount={todayIncidentCount}
          totalCount={incidents.length}
          onClose={() => setBulkDeleteOpen(false)}
          onDelete={bulkRemove}
        />
      )}
    </div>
  );
}

function BulkDeleteModal({
  todayCount,
  totalCount,
  onClose,
  onDelete,
}: {
  todayCount: number;
  totalCount: number;
  onClose: () => void;
  onDelete: (scope: IncidentDeleteScope) => Promise<void>;
}) {
  const [scope, setScope] = useState<IncidentDeleteScope | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!scope) return;
    setBusy(true);
    setError("");
    try {
      await onDelete(scope);
      onClose();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Deconectările nu au putut fi șterse.");
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="bulk-delete-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title">
        <button className="modal-close" type="button" onClick={onClose} disabled={busy} aria-label="Închide"><X size={18} /></button>
        <div className="modal-symbol danger"><Trash2 size={22} /></div>
        <h2 id="bulk-delete-title">Șterge deconectările</h2>
        <p>Alege exact ce perioadă vrei să elimini din aplicație.</p>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <label className={`delete-scope-option ${scope === "today" ? "selected" : ""} ${todayCount === 0 ? "disabled" : ""}`}>
              <input type="radio" name="delete-scope" value="today" checked={scope === "today"} onChange={() => setScope("today")} disabled={todayCount === 0} />
              <span><strong>Doar ziua curentă</strong><small>{todayCount} {todayCount === 1 ? "deconectare" : "deconectări"}. Cele planificate pentru zile viitoare și istoricul rămân.</small></span>
              <CalendarDays size={19} />
            </label>
            <label className={`delete-scope-option ${scope === "all" ? "selected" : ""}`}>
              <input type="radio" name="delete-scope" value="all" checked={scope === "all"} onChange={() => setScope("all")} />
              <span><strong>Toate deconectările</strong><small>{totalCount} {totalCount === 1 ? "deconectare" : "deconectări"}, inclusiv istoricul și cele planificate.</small></span>
              <Database size={19} />
            </label>
          </fieldset>
          <div className="bulk-delete-warning"><AlertTriangle size={17} /><span>Acțiunea este definitivă. Se șterg și comentariile asociate, iar înregistrările eliminate nu vor reapărea la refresh.</span></div>
          {error && <div className="auth-error"><AlertTriangle size={15} /> {error}</div>}
          <div className="bulk-delete-actions">
            <button type="button" onClick={onClose} disabled={busy}>Anulează</button>
            <button className="danger" type="submit" disabled={!scope || busy}>{busy ? "Se șterg…" : "Confirmă ștergerea"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function AddressResult({
  address,
  matches,
  radiusMeters,
  locationResolved,
  locationLoading,
  locationError,
  session,
  location,
  isSaved,
  saving,
  saveMessage,
  commentsBySource,
  onSave,
  onAddComment,
  onRequestLogin,
  onShowIncidentOnMap,
  onClear,
}: {
  address: string;
  matches: NearbyIncident[];
  radiusMeters: number;
  locationResolved: boolean;
  locationLoading: boolean;
  locationError: string;
  session: Session | null;
  location: GeoPoint | null;
  isSaved: boolean;
  saving: boolean;
  saveMessage: string;
  commentsBySource: Map<string, IncidentComment[]>;
  onSave: () => void;
  onAddComment: (incidentId: string, body: string) => Promise<void>;
  onRequestLogin: () => void;
  onShowIncidentOnMap: (incident: StoredIncident) => void;
  onClear: () => void;
}) {
  const important = matches;
  const hasRelevant = important.length > 0;
  const hasLocationError = !locationLoading && !locationResolved && Boolean(locationError);
  return (
    <section className={`address-result ${locationLoading ? "is-pending" : hasLocationError ? "has-error" : hasRelevant ? "has-warning" : "is-clear"}`} id="address-result">
      <div className="result-symbol">{locationLoading ? <RefreshCw className="spin" size={24} /> : hasLocationError || hasRelevant ? <AlertTriangle size={26} /> : <Check size={26} />}</div>
      <div className="result-copy">
        <span>Rezultat pentru</span><h2>{address}</h2>
        {locationLoading ? (
          <p>Localizăm adresa și calculăm distanța până la fiecare caz…</p>
        ) : hasLocationError ? (
          <p>Nu putem calcula raza până când adresa nu este localizată exact pe hartă.</p>
        ) : hasRelevant ? (
          <p>Am găsit <strong>{important.length} {important.length === 1 ? "caz relevant" : "cazuri relevante"}</strong> în raza de {formatDistance(radiusMeters)}.</p>
        ) : (
          <p>Nu am găsit o deconectare activă în raza de {formatDistance(radiusMeters)}.</p>
        )}
        {locationError && <small className="location-error">{locationError}</small>}
        {!locationLoading && location?.quality === "exact" && (
          session ? (
            <button className={`save-address-button ${isSaved ? "saved" : ""}`} type="button" onClick={onSave} disabled={saving || isSaved}>
              {isSaved ? <BookmarkCheck size={15} /> : <BookmarkPlus size={15} />}
              {isSaved ? "Adresă salvată" : saving ? "Se salvează…" : "Salvează adresa"}
            </button>
          ) : (
            <button className="save-address-button secondary" type="button" onClick={onRequestLogin}><BookmarkPlus size={15} /> Autentifică-te pentru a salva</button>
          )
        )}
        {!locationLoading && location?.quality === "approximate" && <small className="location-error">Poziția este aproximativă și nu poate fi salvată automat.</small>}
        {saveMessage && <small className="save-message">{saveMessage}</small>}
      </div>
      <button className="clear-result" onClick={onClear} type="button" aria-label="Șterge rezultatul"><X size={18} /></button>
      {!locationLoading && hasRelevant && <div className="match-list">{important.slice(0, 6).map((incident) => <IncidentCard key={incident.sourceId} incident={incident} compact distanceMeters={incident.distanceMeters} comments={commentsBySource.get(incident.sourceId) ?? []} session={session} onAddComment={onAddComment} onRequestLogin={onRequestLogin} onShowOnMap={onShowIncidentOnMap} />)}</div>}
    </section>
  );
}

function IncidentCard({
  incident,
  compact = false,
  archived = false,
  distanceMeters: distance,
  comments = [],
  session,
  onAddComment,
  onRequestLogin,
  onShowOnMap,
  onEditIncident,
  onDeleteIncident,
}: {
  incident: StoredIncident;
  compact?: boolean;
  archived?: boolean;
  distanceMeters?: number;
  comments?: IncidentComment[];
  session?: Session | null;
  onAddComment?: (incidentId: string, body: string) => Promise<void>;
  onRequestLogin?: () => void;
  onShowOnMap?: (incident: StoredIncident) => void;
  onEditIncident?: (incident: StoredIncident) => void;
  onDeleteIncident?: (incidentId: string) => Promise<void>;
}) {
  const Icon = incidentIcon(incident.category);
  const timing = formatServiceDate(incident);
  const temporalState = incidentPeriod(incident);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const isUnverified = incident.verificationStatus === "unverified" || (incident.sourceKind === "community" && !incident.verificationStatus);

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    const body = commentBody.trim();
    if (!body || !onAddComment) return;
    setCommentBusy(true);
    setCommentError("");
    try {
      await onAddComment(incident._id || incident.sourceId, body);
      setCommentBody("");
    } catch (error) {
      setCommentError(error instanceof Error ? error.message : "Comentariul nu a putut fi trimis.");
    } finally {
      setCommentBusy(false);
    }
  };

  const deleteIncident = async () => {
    if (!onDeleteIncident) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await onDeleteIncident(incident._id || incident.sourceId);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Sistarea nu a putut fi ștearsă.");
      setDeleteBusy(false);
    }
  };

  return (
    <article id={`incident-${incident.sourceId}`} className={`incident-card tone-${categoryTone(incident.category)} ${compact ? "compact" : ""}`}>
      <div className="incident-top">
        <span className="category-icon"><Icon size={18} /></span>
        <span className="category-name">{CATEGORY_LABELS[incident.category]}</span>
        {archived && <span className="temporal-badge archived"><History size={11} /> Arhivă</span>}
        {!archived && temporalState === "upcoming" && <span className="temporal-badge upcoming"><CalendarClock size={11} /> Planificată</span>}
        {isUnverified && <span className="verification-badge unverified"><ShieldAlert size={11} /> Neverificată</span>}
        {incident.sourceKind === "community" && !isUnverified && <span className="verification-badge verified"><ShieldCheck size={11} /> Verificată</span>}
        {distance !== undefined && <span className="distance-badge">{formatDistance(distance)}</span>}
        {incident.ticketNumber && <span className="ticket">#{incident.ticketNumber}</span>}
        {session?.role === "admin" && onEditIncident && onDeleteIncident && (
          <span className="incident-admin-actions">
            <button type="button" onClick={() => onEditIncident(incident)} aria-label={`Modifică ${incident.address}`}><Pencil size={13} /></button>
            <button className="danger" type="button" onClick={() => setDeleteConfirm(true)} aria-label={`Șterge ${incident.address}`}><Trash2 size={13} /></button>
          </span>
        )}
      </div>
      {deleteConfirm && (
        <div className="delete-confirm">
          <span>Ștergi definitiv această sistare?</span>
          <button type="button" onClick={() => void deleteIncident()} disabled={deleteBusy}>{deleteBusy ? "Se șterge…" : "Da, șterge"}</button>
          <button type="button" onClick={() => setDeleteConfirm(false)} disabled={deleteBusy}>Anulează</button>
          {deleteError && <small>{deleteError}</small>}
        </div>
      )}
      <h3><MapPin size={17} /> {incident.address || incident.sector || "Adresă nespecificată"}</h3>
      <p className="reason">{incident.reason || incident.rawText || "Detalii indisponibile"}</p>
      {incident.status && <div className="incident-status"><span>Stare</span> {incident.status}</div>}
      {incident.affectedStreets.length > 0 && <p className="affected"><strong>Străzi afectate:</strong> {incident.affectedStreets.slice(0, 4).join(", ")}{incident.affectedStreets.length > 4 ? "…" : ""}</p>}
      <div className="incident-meta"><span><Building2 size={14} /> {incident.sector || "Sector nespecificat"}</span><span><Clock3 size={14} /> {timing}</span></div>
      {onShowOnMap && (
        <button className="incident-map-button" type="button" onClick={() => onShowOnMap(incident)}>
          <MapIcon size={14} /> Vezi pe hartă
        </button>
      )}
      {incident.sourceKind === "community" && <div className="community-source"><CircleUserRound size={12} /> Raportată de {incident.submittedByUsername || "un utilizator"}</div>}
      <div className="incident-comments">
        <button type="button" className="comments-toggle" onClick={() => setCommentsOpen((open) => !open)} aria-expanded={commentsOpen}>
          <MessageCircle size={14} /> Comentarii <span>{comments.length}</span>
        </button>
        {commentsOpen && (
          <div className="comments-panel">
            {comments.length > 0 ? comments.map((comment) => (
              <article className="comment" key={comment._id}>
                <div><strong>{comment.username}</strong>{comment.role === "admin" && <span>admin</span>}<time>{formatDate(comment.createdAt)}</time></div>
                <p>{comment.body}</p>
              </article>
            )) : <p className="no-comments">Nu există comentarii încă.</p>}
            {session ? (
              <form onSubmit={submitComment}>
                <textarea value={commentBody} onChange={(event) => setCommentBody(event.target.value)} placeholder="Scrie un comentariu util…" maxLength={500} required />
                {commentError && <small>{commentError}</small>}
                <button type="submit" disabled={commentBusy || commentBody.trim().length < 2}><Send size={13} /> {commentBusy ? "Se trimite…" : "Trimite"}</button>
              </form>
            ) : (
              <button className="comment-login" type="button" onClick={onRequestLogin}><LogIn size={13} /> Autentifică-te pentru a comenta</button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function IncidentEditorModal({
  mode,
  incident,
  isAdmin,
  onClose,
  onSubmit,
}: {
  mode: "create" | "edit";
  incident?: StoredIncident;
  isAdmin: boolean;
  onClose: () => void;
  onSubmit: (draft: IncidentDraft) => Promise<void>;
}) {
  const [category, setCategory] = useState<IncidentCategory>(incident?.category ?? "water_interruption");
  const [ticketNumber, setTicketNumber] = useState(incident?.ticketNumber ?? "");
  const [address, setAddress] = useState(incident?.address ?? "");
  const [sector, setSector] = useState(incident?.sector ?? "");
  const [reason, setReason] = useState(incident?.reason ?? "");
  const [status, setStatus] = useState(incident?.status ?? (mode === "create" ? "Raportată de utilizator" : ""));
  const [detectedAt, setDetectedAt] = useState(incident?.detectedAt ?? "");
  const [disconnectedAt, setDisconnectedAt] = useState(incident?.disconnectedAt ?? "");
  const [reconnectAt, setReconnectAt] = useState(incident?.reconnectAt ?? "");
  const [affectedStreets, setAffectedStreets] = useState((incident?.affectedStreets ?? []).join("\n"));
  const [verificationStatus, setVerificationStatus] = useState<"verified" | "unverified">(
    incident?.verificationStatus ?? (incident?.sourceKind === "community" ? "unverified" : "verified"),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit({
        category,
        ticketNumber,
        address,
        sector,
        reason,
        status,
        detectedAt,
        disconnectedAt,
        reconnectAt,
        affectedStreets: affectedStreets.split(/\r?\n/).map((street) => street.trim()).filter(Boolean),
        verificationStatus: mode === "create" ? "unverified" : verificationStatus,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Sistarea nu a putut fi salvată.");
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="incident-editor-modal" role="dialog" aria-modal="true" aria-labelledby="incident-editor-title">
        <button className="modal-close" type="button" onClick={onClose} disabled={busy} aria-label="Închide"><X size={19} /></button>
        <div className="modal-symbol report"><PlusCircle size={25} /></div>
        <span className="section-kicker">{mode === "create" ? "Sesizare comunitară" : "Administrare sistare"}</span>
        <h2 id="incident-editor-title">{mode === "create" ? "Raportează o deconectare" : "Modifică deconectarea"}</h2>
        <p>{mode === "create" ? "Sesizarea va apărea public cu marcajul «Neverificată»." : "Modificările administrative sunt păstrate și după sincronizarea ACC."}</p>
        <form onSubmit={submit}>
          <div className="editor-grid">
            <label>Tipul sistării<select value={category} onChange={(event) => setCategory(event.target.value as IncidentCategory)}>{INCIDENT_CATEGORIES.map((item) => <option value={item} key={item}>{CATEGORY_LABELS[item]}</option>)}</select></label>
            <label>Sector / localitate<input value={sector} onChange={(event) => setSector(event.target.value)} maxLength={100} placeholder="Ex: Rîșcani" /></label>
            <label className="editor-wide">Adresa afectată<input value={address} onChange={(event) => setAddress(event.target.value)} maxLength={180} placeholder="Ex: str. Albișoara 86/3" required /></label>
            <label className="editor-wide">Detalii<textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Descrie lipsa apei, avaria sau lucrările observate" required /></label>
            <label>Stare<input value={status} onChange={(event) => setStatus(event.target.value)} maxLength={120} placeholder="Ex: În desfășurare" /></label>
            <label>Număr tichet<input value={ticketNumber} onChange={(event) => setTicketNumber(event.target.value)} maxLength={40} placeholder="Opțional" /></label>
            <label>Detectată / publicată<input value={detectedAt} onChange={(event) => setDetectedAt(event.target.value)} maxLength={80} placeholder="Ex: 22.08.2026 14:30" /></label>
            <label>Deconectare<input value={disconnectedAt} onChange={(event) => setDisconnectedAt(event.target.value)} maxLength={80} placeholder="Data sau intervalul" /></label>
            <label>Reconectare estimată<input value={reconnectAt} onChange={(event) => setReconnectAt(event.target.value)} maxLength={80} placeholder="Data sau ora estimată" /></label>
            {mode === "edit" && isAdmin && <label>Verificare<select value={verificationStatus} onChange={(event) => setVerificationStatus(event.target.value as "verified" | "unverified")}><option value="unverified">Neverificată</option><option value="verified">Verificată de admin</option></select></label>}
            <label className="editor-wide">Alte străzi afectate<textarea value={affectedStreets} onChange={(event) => setAffectedStreets(event.target.value)} placeholder="Câte o stradă pe fiecare rând" /></label>
          </div>
          {mode === "create" && <div className="unverified-notice"><ShieldAlert size={16} /> Informația provine de la un utilizator și trebuie confirmată de un administrator.</div>}
          {error && <div className="auth-error"><AlertTriangle size={15} /> {error}</div>}
          <div className="editor-actions"><button type="button" onClick={onClose} disabled={busy}>Anulează</button><button className="primary" type="submit" disabled={busy}>{busy ? <RefreshCw className="spin" size={16} /> : mode === "create" ? <PlusCircle size={16} /> : <Check size={16} />}{busy ? "Se salvează…" : mode === "create" ? "Publică neverificată" : "Salvează modificările"}</button></div>
        </form>
      </section>
    </div>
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
