import * as cheerio from "cheerio";

const TARGET_URL = "https://www.acc.md/disconnections";
const CATEGORY_ALIASES = {
  "Avarieri canalizare": ["avarieri canalizare"],
  "Avarieri apeduct": ["avarieri apeduct"],
  "Sistari curente": ["sistari curente", "sistari curenta"],
  "Sistari planificate": ["sistari planificate", "sistari planificata"]
};

function compactText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function normalizeText(value) {
  return compactText(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalCategory(value) {
  const normalized = normalizeText(value);
  if (!normalized) return null;

  for (const [canonical, aliases] of Object.entries(CATEGORY_ALIASES)) {
    if (aliases.some((entry) => normalized.includes(normalizeText(entry)))) {
      return canonical;
    }
  }

  return null;
}

function findSectionScope($, triggerEl) {
  const trigger = $(triggerEl);
  const panelId = compactText(trigger.attr("aria-controls"));

  if (panelId) {
    const escaped = panelId.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const panel = $(`[id="${escaped}"]`).first();
    if (panel.length) return panel;
  }

  const parent = trigger.parent();
  if (parent.find("tr").length) return parent;

  const wrapper = $("<div></div>");
  let sibling = trigger.next();
  while (sibling.length && !sibling.hasClass("one-step-disconnections")) {
    wrapper.append(sibling.clone());
    sibling = sibling.next();
  }

  if (wrapper.find("tr").length) return wrapper;
  return $.root();
}

function extractRowsFromScope($, scope, sectionLabel, sectionCategory, indexOffset) {
  const rows = scope.find("tr").toArray();
  const records = [];
  let currentSector = null;

  for (const row of rows) {
    const rowEl = $(row);
    const rowClass = rowEl.attr("class") || "";
    const cells = rowEl
      .find("td,th")
      .toArray()
      .map((cell) => compactText($(cell).text()))
      .filter(Boolean);

    if (cells.length === 0) continue;

    if (/\bsector_title\b/i.test(rowClass)) {
      currentSector = compactText(cells.join(" "));
      continue;
    }

    if (cells.length < 3) continue;

    const first = cells[0] || "";
    const second = cells[1] || "";
    const isHeaderLike = /num[aă]r|f[iî]s[ăa]|nr\.?/i.test(first) && /adres/i.test(second);
    if (isHeaderLike) continue;

    const numarFisa = first;
    const adresa = second;
    const motiv = cells[cells.length - 1];

    const parsedFields = {
      Categorie: sectionCategory,
      Sector: currentSector,
      "Numar fisa": numarFisa,
      Adresa: adresa,
      Motiv: motiv,
      Sectiune: sectionLabel
    };

    if (cells.length > 3) {
      const extras = cells.slice(2, -1);
      extras.forEach((value, idx) => {
        if (value) parsedFields[`Info ${idx + 1}`] = value;
      });
    }

    records.push({
      index: indexOffset + records.length,
      clicked_selector: ".one-step-disconnections",
      detail_source: "table-row",
      detail_lines: cells,
      detail_text: cells.join("\n"),
      parsed_fields: parsedFields,
      raw_cells: cells
    });
  }

  return records;
}

async function scrapeAcc(categoryFilter) {
  const response = await fetch(TARGET_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; ACC-Scraper/1.0)"
    }
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch source page (${response.status})`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  const triggers = $(".one-step-disconnections").toArray();
  const allRecords = [];
  const seen = new Set();
  const availableSections = [];

  triggers.forEach((triggerEl) => {
    const sectionLabel = compactText($(triggerEl).text());
    if (sectionLabel) availableSections.push(sectionLabel);

    const sectionCategory = canonicalCategory(sectionLabel) || sectionLabel;
    if (categoryFilter && sectionCategory !== categoryFilter) return;

    const scope = findSectionScope($, triggerEl);
    const rows = extractRowsFromScope($, scope, sectionLabel, sectionCategory, allRecords.length);

    rows.forEach((record) => {
      const signature = [
        record.parsed_fields?.Categorie,
        record.parsed_fields?.Sector,
        record.parsed_fields?.["Numar fisa"],
        record.parsed_fields?.Adresa,
        record.parsed_fields?.Motiv
      ]
        .map(compactText)
        .join("||");

      if (!signature || seen.has(signature)) return;
      seen.add(signature);
      allRecords.push({ ...record, index: allRecords.length });
    });
  });

  const sectors = [...new Set(allRecords.map((r) => compactText(r.parsed_fields?.Sector)).filter(Boolean))];

  return {
    source_url: TARGET_URL,
    selector: ".one-step-disconnections",
    scraped_at_utc: new Date().toISOString(),
    expanded_sections: triggers.length,
    total_records: allRecords.length,
    total_sectors: sectors.length,
    category: categoryFilter || null,
    available_sections: [...new Set(availableSections)],
    sectors,
    records: allRecords
  };
}

function readCategory(req) {
  const bodyCategory = typeof req.body === "object" ? req.body?.category : null;
  const queryCategory = req.query?.category;
  return canonicalCategory(bodyCategory || queryCategory || "");
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const category = readCategory(req);
    const payload = await scrapeAcc(category);
    res.status(200).json(payload);
  } catch (error) {
    res.status(500).json({ error: error.message || "Unexpected error" });
  }
}
