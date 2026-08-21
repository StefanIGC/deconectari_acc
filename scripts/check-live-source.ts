import { parseAccDisconnections } from "../shared/accParser";

const response = await fetch("https://acc.md/disconnections");
if (!response.ok) throw new Error(`ACC source returned ${response.status}`);

const incidents = parseAccDisconnections(await response.text());
const counts = Object.groupBy(incidents, (incident) => incident.category);

console.log(
  JSON.stringify(
    {
      total: incidents.length,
      counts: Object.fromEntries(
        Object.entries(counts).map(([category, records]) => [category, records.length]),
      ),
      sample: incidents.slice(0, 3).map(({ category, address, sector, reason, sourceId }) => ({
        category,
        address,
        sector,
        reason,
        sourceId: sourceId.slice(0, 8),
      })),
    },
    null,
    2,
  ),
);
