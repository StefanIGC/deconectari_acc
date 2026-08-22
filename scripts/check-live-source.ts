import { ACC_FETCH_HEADERS, parseAccDisconnections } from "../shared/accParser";
import { load } from "cheerio";
import { compactText } from "../shared/text";

const response = await fetch("https://acc.md/disconnections", { headers: ACC_FETCH_HEADERS });
if (!response.ok) throw new Error(`ACC source returned ${response.status}`);

const html = await response.text();
const incidents = parseAccDisconnections(html);
const counts = Object.groupBy(incidents, (incident) => incident.category);
const $ = load(html);
const tableMappings = [
  { category: "water_interruption", sectionId: "2" },
  { category: "aqueduct_incident", sectionId: "3" },
  { category: "sewer_incident", sectionId: "4" },
] as const;
const sourceTableRows: Array<{ category: string; sector: string; cells: string[] }> = [];

for (const mapping of tableMappings) {
  let sector = "";
  $(`section#descriptionDisconnection[data-id="${mapping.sectionId}"] table tbody tr`).each((_index, element) => {
    const row = $(element);
    if (row.hasClass("sector_title")) {
      const title = compactText(row.text());
      sector = title.startsWith("(") && title.endsWith(")") ? compactText(title.slice(1, -1)) : title;
      return;
    }
    if (row.hasClass("spacer")) return;
    const cells = row.find("td").map((_cellIndex, cell) => compactText($(cell).text())).get();
    if (cells.length >= 4 && !cells.every((cell) => !cell)) sourceTableRows.push({ category: mapping.category, sector, cells });
  });
}

const parsedTableRows = incidents.filter((incident) => incident.category !== "planned_notice");
if (parsedTableRows.length !== sourceTableRows.length) {
  throw new Error(`Parser mismatch: ${parsedTableRows.length} parsed table rows vs ${sourceTableRows.length} source rows.`);
}
for (const [index, sourceRow] of sourceTableRows.entries()) {
  const parsed = parsedTableRows[index];
  if (parsed.category !== sourceRow.category || parsed.sector !== sourceRow.sector || JSON.stringify(parsed.rawCells) !== JSON.stringify(sourceRow.cells)) {
    throw new Error(`Parser mismatch at table row ${index + 1}.`);
  }
}
const invalidRecords = incidents.filter((incident) => !incident.address && !incident.reason && !incident.rawText);
if (invalidRecords.length > 0) throw new Error(`${invalidRecords.length} parsed records have no usable details.`);

console.log(
  JSON.stringify(
    {
      total: incidents.length,
      counts: Object.fromEntries(
        Object.entries(counts).map(([category, records]) => [category, records.length]),
      ),
      validation: {
        sourceTableRows: sourceTableRows.length,
        rawCellsMatched: parsedTableRows.length,
        invalidRecords: invalidRecords.length,
      },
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
