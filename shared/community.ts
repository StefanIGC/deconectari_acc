export type SavedAddress = {
  _id: string;
  label: string;
  address: string;
  displayName: string;
  latitude: number;
  longitude: number;
  createdAt: number;
};

export type IncidentComment = {
  _id: string;
  incidentId: string;
  sourceId: string;
  username: string;
  role: "user" | "admin";
  body: string;
  createdAt: number;
};
