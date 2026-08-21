import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { Crosshair, MapPinned } from "lucide-react";
import type { GeoPoint } from "../shared/geo";
import { CATEGORY_LABELS, type IncidentCategory, type StoredIncident } from "../shared/incident";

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
  const locationNote = incident.geocodeQuality === "approximate" ? "Poziție aproximativă" : "Poziție localizată";
  return `
    <div class="map-popup">
      <span>${escapeHtml(CATEGORY_LABELS[incident.category])}</span>
      <strong>${escapeHtml(incident.address || incident.sector || "Adresă nespecificată")}</strong>
      <p>${escapeHtml(incident.reason || "Detalii indisponibile")}</p>
      <small>${escapeHtml(locationNote)}</small>
      <a href="#incident-${escapeHtml(incident.sourceId)}">Vezi detaliile</a>
    </div>`;
}

export function IncidentMap({
  incidents,
  selectedLocation,
  radiusMeters,
  nearbyIds,
}: {
  incidents: StoredIncident[];
  selectedLocation: GeoPoint | null;
  radiusMeters: number;
  nearbyIds: Set<string>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const located = useMemo(
    () => incidents.filter((incident) => incident.latitude !== undefined && incident.longitude !== undefined),
    [incidents],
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
    const layer = overlayRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    for (const incident of located) {
      const point: L.LatLngExpression = [incident.latitude!, incident.longitude!];
      bounds.push(point);
      const nearby = nearbyIds.has(incident.sourceId);
      L.circleMarker(point, {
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
      map.fitBounds(L.latLng(selectedLocation.latitude, selectedLocation.longitude).toBounds(radiusMeters * 2), {
        padding: [36, 36],
        maxZoom: 15,
      });
    } else if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [28, 28], maxZoom: 13 });
    }
  }, [located, nearbyIds, radiusMeters, selectedLocation]);

  return (
    <div className="map-frame">
      <div className="map-status">
        <MapPinned size={17} />
        <strong>{located.length}</strong>
        <span>cazuri poziționate</span>
      </div>
      {selectedLocation && (
        <div className="map-location-pill"><Crosshair size={15} /> Zona verificată în jurul adresei</div>
      )}
      <div className="incident-map" ref={containerRef} aria-label="Harta deconectărilor și avariilor" />
      <div className="map-legend" aria-label="Legenda hărții">
        {(Object.entries(CATEGORY_COLORS) as Array<[IncidentCategory, string]>).map(([category, color]) => (
          <span key={category}><i style={{ background: color }} />{CATEGORY_LABELS[category]}</span>
        ))}
        <span><i className="approximate-dot" />Poziție aproximativă</span>
      </div>
    </div>
  );
}
