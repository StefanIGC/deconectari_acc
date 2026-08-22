export const INCIDENT_CATEGORIES = [
  "planned_notice",
  "water_interruption",
  "aqueduct_incident",
  "sewer_incident",
] as const;

export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];
export type IncidentSourceKind = "acc" | "community";
export type IncidentVerification = "verified" | "unverified";

export type IncidentDraft = {
  category: IncidentCategory;
  ticketNumber: string;
  sector: string;
  address: string;
  reason: string;
  status: string;
  detectedAt: string;
  disconnectedAt: string;
  reconnectAt: string;
  affectedStreets: string[];
  verificationStatus?: IncidentVerification;
};

export type ParsedIncident = {
  sourceId: string;
  category: IncidentCategory;
  ticketNumber: string;
  sector: string;
  street: string;
  house: string;
  address: string;
  reason: string;
  status: string;
  detectedAt: string;
  disconnectedAt: string;
  reconnectAt: string;
  publishedAt: string;
  affectedStreets: string[];
  tankerLocation: string;
  drainLocation: string;
  rawText: string;
  rawCells: string[];
  sourceUrl: string;
};

export type StoredIncident = ParsedIncident & {
  _id?: string;
  active: boolean;
  firstSeenAt: number;
  lastSeenAt: number;
  latitude?: number;
  longitude?: number;
  geocodeQuality?: "exact" | "approximate";
  geocodeDisplayName?: string;
  sourceKind?: IncidentSourceKind;
  verificationStatus?: IncidentVerification;
  submittedBy?: string;
  submittedByUsername?: string;
  manuallyEdited?: boolean;
  updatedAt?: number;
  updatedBy?: string;
  updatedByUsername?: string;
};

export const CATEGORY_LABELS: Record<IncidentCategory, string> = {
  planned_notice: "Sistări planificate",
  water_interruption: "Sistări curente",
  aqueduct_incident: "Avarieri apeduct",
  sewer_incident: "Avarieri canalizare",
};
