import { createHash } from "node:crypto";
import { load, type CheerioAPI } from "cheerio";
import type { IncidentCategory, ParsedIncident } from "./incident";
import { compactText, uniqueStrings } from "./text";

export const ACC_DISCONNECTIONS_URL = "https://acc.md/disconnections";
export const ACC_FETCH_HEADERS = {
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "ro-MD,ro;q=0.9",
  "Cache-Control": "no-cache",
  "User-Agent": "ApaAproape/1.2 (+https://apa-aproape.stefanchiciuc.workers.dev)",
} as const;

function identityText(value: unknown): string {
  return compactText(value)
    .toLocaleLowerCase("ro")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[șş]/g, "s")
    .replace(/[țţ]/g, "t")
    .replace(/[îâ]/g, "i")
    .replace(/[^a-z0-9/ -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sourceId(parts: string[]): string {
  return createHash("sha256").update(parts.map(identityText).join("||")).digest("hex");
}

function splitAffectedStreets(value: string): string[] {
  const cleaned = compactText(value)
    .replace(/^(str[aă]zi(?:le)? afectate|vor fi afecta[țţ]i.*?:)/i, "")
    .replace(/\b(ne cerem scuze|în legătură cu|in legatura cu).*$/i, "");

  return uniqueStrings(
    cleaned
      .split(/[,;\n]+/)
      .map((item) => item.replace(/^(și|si)\s+/i, ""))
      .filter((item) => item.length >= 3),
  );
}

function makeIncident(input: Omit<ParsedIncident, "sourceId" | "sourceUrl">): ParsedIncident {
  const identity = input.ticketNumber
    ? [input.category, input.ticketNumber, input.address]
    : [input.category, input.publishedAt, input.address];

  return {
    ...input,
    sourceId: sourceId(identity),
    sourceUrl: ACC_DISCONNECTIONS_URL,
  };
}

function parseNoticeRows($: CheerioAPI): ParsedIncident[] {
  const incidents: ParsedIncident[] = [];

  $('section[id="descriptionDisconnection"][data-id="1"] .disconections > .row').each((_index, element) => {
    const row = $(element);
    const paragraphs = row
      .find("p")
      .map((_paragraphIndex, paragraph) => compactText($(paragraph).text()))
      .get()
      .filter(Boolean);

    if (paragraphs.length < 2) return;

    const publishedAt = paragraphs[0];
    const rawText = paragraphs.slice(1).join("\n");
    const emphasized = row
      .find("strong, em")
      .map((_emphasisIndex, emphasis) => compactText($(emphasis).text()))
      .get()
      .filter((value) => /^(?:str\.?|strada|bd\.?|sat\.?|or\.?|sector(?:ul)?|pia[țţ]a|șos|şos)/i.test(value));
    const address = compactText(emphasized.sort((a, b) => b.length - a.length)[0] ?? paragraphs[1]);
    const affectedStreets = splitAffectedStreets(address);
    const schedule = rawText.match(/(?:intervalul|de la ora)\s*([^,.]{3,80})/i)?.[1] ?? "";

    incidents.push(
      makeIncident({
        category: "planned_notice",
        ticketNumber: "",
        sector: rawText.match(/(?:sectorul|sat\.?|or\.)\s+([^,.:]{2,40})/i)?.[1] ?? "",
        street: affectedStreets[0] ?? address,
        house: "",
        address,
        reason: compactText(rawText.match(/în\s+legătură\s+cu\s+(.{0,180})/i)?.[1]) || "Lucrări planificate",
        status: "planificat",
        detectedAt: "",
        disconnectedAt: schedule,
        reconnectAt: "",
        publishedAt,
        affectedStreets,
        tankerLocation: "",
        drainLocation: "",
        rawText,
        rawCells: paragraphs,
      }),
    );
  });

  return incidents;
}

type TableMapping = {
  category: IncidentCategory;
  sectionId: string;
};

const TABLE_MAPPINGS: TableMapping[] = [
  { category: "water_interruption", sectionId: "2" },
  { category: "aqueduct_incident", sectionId: "3" },
  { category: "sewer_incident", sectionId: "4" },
];

function parseTableSection($: CheerioAPI, mapping: TableMapping): ParsedIncident[] {
  const incidents: ParsedIncident[] = [];
  const section = $(`section[id="descriptionDisconnection"][data-id="${mapping.sectionId}"]`);
  let sector = "";

  section.find("table tbody tr").each((_rowIndex, rowElement) => {
    const row = $(rowElement);
    if (row.hasClass("sector_title")) {
      const title = compactText(row.text());
      sector = title.startsWith("(") && title.endsWith(")") ? compactText(title.slice(1, -1)) : title;
      return;
    }
    if (row.hasClass("spacer")) return;

    const cells = row
      .find("td")
      .map((_cellIndex, cell) => compactText($(cell).text()))
      .get();
    if (cells.length < 4 || cells.every((cell) => !cell)) return;

    const hasLeadingStatus = cells.length >= 5;
    const status = hasLeadingStatus ? cells[0] : "";
    const ticketNumber = hasLeadingStatus ? cells[1] : cells[0];
    const street = hasLeadingStatus ? cells[2] : cells[1];
    const house = hasLeadingStatus ? cells[3] : cells[2];
    const reason = hasLeadingStatus ? cells[4] : cells[3];
    const detectedAt = cells[5] ?? "";
    const affectedRaw = cells[6] ?? "";
    const disconnectedAt = cells[7] ?? "";
    const reconnectAt = cells[8] ?? "";
    const tankerLocation = cells[9] ?? "";
    const drainLocation = cells[10] ?? "";
    const address = compactText([street, house].filter(Boolean).join(" "));

    if (!ticketNumber && !address && !reason) return;

    incidents.push(
      makeIncident({
        category: mapping.category,
        ticketNumber,
        sector,
        street,
        house,
        address,
        reason,
        status,
        detectedAt,
        disconnectedAt,
        reconnectAt,
        publishedAt: "",
        affectedStreets: splitAffectedStreets(affectedRaw),
        tankerLocation,
        drainLocation,
        rawText: cells.filter(Boolean).join(" | "),
        rawCells: cells,
      }),
    );
  });

  return incidents;
}

export function parseAccDisconnections(html: string): ParsedIncident[] {
  const $ = load(html);
  const incidents = [
    ...parseNoticeRows($),
    ...TABLE_MAPPINGS.flatMap((mapping) => parseTableSection($, mapping)),
  ];
  const unique = new Map(incidents.map((incident) => [incident.sourceId, incident]));
  return [...unique.values()];
}
