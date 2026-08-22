import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { Crosshair, MapPinned } from "lucide-react";
import { approximateLocation, type GeoPoint } from "../shared/geo";
import { CATEGORY_LABELS, type IncidentCategory, type StoredIncident } from "../shared/incident";
import { hasRecognizableStreet } from "../shared/addressNormalization";
import { normalizeText } from "../shared/text";

const CHISINAU_CENTER: L.LatLngExpression = [47.0105, 28.8638];

const CATEGORY_COLORS: Record<IncidentCategory, string> = {
  planned_notice: "#d58b2d",
  water_interruption: "#b84f45",
  aqueduct_incident: "#367ba2",
  sewer_incident: "#7962a0",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#039;",
    '"': "&quot;",
  })[character]!);
}

function popup(incident: StoredIncident): string {
  const locationNote = incident.geocodeQuality === "approximate"
    ? "Poziție aproximativă"
    : incident.geocodeDisplayName?.startsWith("Poziție calculată")
      ? "Poziție calculată pe strada și numărul indicate"
      : "Poziție localizată";
  const verificationNote = incident.verificationStatus === "unverified" || (incident.sourceKind === "community" && !incident.verificationStatus)
    ? " · Neverificată"
    : "";
  return `
    <div class="map-popup">
      <span>${escapeHtml(CATEGORY_LABELS[incident.category])}</span>
      <strong>${escapeHtml(incident.address || incident.sector || "Adresă nespecificată")}</strong>
      <p>${escapeHtml(incident.reason || "Detalii indisponibile")}</p>
      <small>${escapeHtml(`${locationNote}${verificationNote}`)}</small>
      <a href="#incident-${escapeHtml(incident.sourceId)}">Vezi detaliile</a>
    </div>`;
}

function approximatePopup(sector: string, incidents: StoredIncident[]): string {
  const cases = incidents
    .slice(0, 6)
    .map((incident) => `<li><a href="#incident-${escapeHtml(incident.sourceId)}">${escapeHtml(incident.address || incident.reason)}</a></li>`)
    .join("");
  return `
    <div class="map-popup approximate-popup">
      <span>Zonă aproximativă</span>
      <strong>${escapeHtml(sector || "Chișinău")}</strong>
      <p>${incidents.length} ${incidents.length === 1 ? "caz fără coordonată precisă" : "cazuri fără coordonate precise"}. Nu sunt incluse în calculul razei.</p>
      <ul>${cases}</ul>
    </div>`;
}

export function IncidentMap({
  incidents,
  selectedLocation,
  radiusMeters,
  nearbyIds,
  focusedIncident,
  pickMode = false,
  onPickLocation,
}: {
  incidents: StoredIncident[];
  selectedLocation: GeoPoint | null;
  radiusMeters: number;
  nearbyIds: Set<string>;
  focusedIncident?: { sourceId: string; request: number } | null;
  pickMode?: boolean;
  onPickLocation?: (latitude: number, longitude: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const located = useMemo(
    () => incidents.filter(
      (incident) =>
        incident.latitude !== undefined &&
        incident.longitude !== undefined &&
        (incident.geocodeQuality !== "approximate" ||
          incident.geocodeDisplayName?.startsWith("Poziție aproximativă pe") === true ||
          hasRecognizableStreet(incident)),
    ),
    [incidents],
  );
  const approximateGroups = useMemo(() => {
    const groups = new Map<string, { sector: string; latitude: number; longitude: number; incidents: StoredIncident[] }>();
    for (const incident of incidents) {
      const hasCoordinates = incident.latitude !== undefined && incident.longitude !== undefined;
      const streetLevelApproximation = incident.geocodeDisplayName?.startsWith("Poziție aproximativă pe") === true;
      if (hasCoordinates && (incident.geocodeQuality !== "approximate" || streetLevelApproximation || hasRecognizableStreet(incident))) continue;
      const fallback = hasCoordinates
        ? { latitude: incident.latitude!, longitude: incident.longitude! }
        : approximateLocation(incident.sector, incident.sourceId);
      const groupLabel = incident.sector || "Chișinău";
      const key = normalizeText(incident.sector || incident.geocodeDisplayName || "Chișinău");
      const existing = groups.get(key);
      if (existing) {
        const count = existing.incidents.length;
        existing.latitude = (existing.latitude * count + fallback.latitude) / (count + 1);
        existing.longitude = (existing.longitude * count + fallback.longitude) / (count + 1);
        existing.incidents.push(incident);
      } else {
        groups.set(key, {
          sector: groupLabel,
          latitude: fallback.latitude,
          longitude: fallback.longitude,
          incidents: [incident],
        });
      }
    }
    return [...groups.values()];
  }, [incidents]);
  const approximateCount = useMemo(
    () => approximateGroups.reduce((total, group) => total + group.incidents.length, 0),
    [approximateGroups],
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: CHISINAU_CENTER,
      zoom: 12,
      scrollWheelZoom: false,
      zoomControl: true,
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;
    overlayRef.current = L.layerGroup().addTo(map);
    requestAnimationFrame(() => map.invalidateSize());
    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;
    const pick = (event: L.LeafletMouseEvent) => onPickLocation?.(event.latlng.lat, event.latlng.lng);
    container.classList.toggle("pick-mode", pickMode);
    if (pickMode) map.on("click", pick);
    return () => {
      map.off("click", pick);
      container.classList.remove("pick-mode");
    };
  }, [onPickLocation, pickMode]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = overlayRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    let focusedMarker: L.CircleMarker | null = null;
    let focusedPoint: L.LatLngExpression | null = null;
    let focusedIsApproximate = false;

    for (const incident of located) {
      const point: L.LatLngExpression = [incident.latitude!, incident.longitude!];
      bounds.push(point);
      const nearby = nearbyIds.has(incident.sourceId);
      const marker = L.circleMarker(point, {
        radius: nearby ? 10 : 7,
        color: nearby ? "#0c4d52" : "#ffffff",
        weight: nearby ? 3 : 2,
        fillColor: CATEGORY_COLORS[incident.category],
        fillOpacity: incident.geocodeQuality === "approximate" ? 0.58 : 0.9,
        dashArray: incident.geocodeQuality === "approximate" ? "3 3" : undefined,
      })
        .bindPopup(popup(incident), { maxWidth: 310 })
        .bindTooltip(incident.address || CATEGORY_LABELS[incident.category], { direction: "top", offset: [0, -7] })
        .addTo(layer);
      if (focusedIncident?.sourceId === incident.sourceId) {
        focusedMarker = marker;
        focusedPoint = point;
        focusedIsApproximate = incident.geocodeQuality === "approximate";
      }
    }

    for (const group of approximateGroups) {
      const point: L.LatLngExpression = [group.latitude, group.longitude];
      bounds.push(point);
      const marker = L.circleMarker(point, {
        radius: Math.min(18, 9 + Math.sqrt(group.incidents.length) * 2),
        color: "#ffffff",
        weight: 3,
        fillColor: "#879793",
        fillOpacity: 0.78,
        dashArray: "3 3",
      })
        .bindPopup(approximatePopup(group.sector, group.incidents), { maxWidth: 330 })
        .bindTooltip(`${group.incidents.length} cazuri — ${group.sector || "zonă aproximativă"}`, { direction: "top" })
        .addTo(layer);
      if (group.incidents.some((incident) => incident.sourceId === focusedIncident?.sourceId)) {
        focusedMarker = marker;
        focusedPoint = point;
        focusedIsApproximate = true;
      }
    }

    if (selectedLocation) {
      const selected: L.LatLngExpression = [selectedLocation.latitude, selectedLocation.longitude];
      L.circle(selected, {
        radius: radiusMeters,
        color: "#0d5c63",
        weight: 2,
        fillColor: "#4da797",
        fillOpacity: 0.12,
      }).addTo(layer);
      L.circleMarker(selected, {
        radius: 10,
        color: "#ffffff",
        weight: 4,
        fillColor: "#0d5c63",
        fillOpacity: 1,
      })
        .bindTooltip("Adresa selectată", { permanent: false, direction: "top" })
        .addTo(layer);
      if (!focusedMarker) map.fitBounds(L.latLng(selectedLocation.latitude, selectedLocation.longitude).toBounds(radiusMeters * 2), {
        padding: [36, 36],
        maxZoom: 15,
      });
    } else if (!focusedMarker && bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [28, 28], maxZoom: 13 });
    } else if (!focusedMarker) {
      map.setView(CHISINAU_CENTER, 12);
    }

    if (focusedMarker && focusedPoint) {
      map.flyTo(focusedPoint, focusedIsApproximate ? 14 : 17, { animate: true, duration: 0.7 });
      focusedMarker.openPopup();
    }
  }, [approximateGroups, focusedIncident, located, nearbyIds, radiusMeters, selectedLocation]);

  return (
    <div className="map-frame">
      <div className="map-status">
        <MapPinned size={17} />
        <strong>{located.length}</strong>
        <span>adrese pe hartă</span>
        {approximateCount > 0 && <><b>+{approximateCount}</b><span>în {approximateGroups.length} zone</span></>}
      </div>
      {selectedLocation && (
        <div className="map-location-pill"><Crosshair size={15} /> Zona verificată în jurul adresei</div>
      )}
      <div className="incident-map" ref={containerRef} aria-label="Harta deconectărilor și avariilor" />
      <div className="map-legend" aria-label="Legenda hărții">
        {(Object.entries(CATEGORY_COLORS) as Array<[IncidentCategory, string]>).map(([category, color]) => (
          <span key={category}><i style={{ background: color }} />{CATEGORY_LABELS[category]}</span>
        ))}
        <span><i className="street-approximate-dot" />Adresă cu poziție aproximativă</span>
        <span><i className="approximate-dot" />Grup de sector — exclus din rază</span>
      </div>
    </div>
  );
}
