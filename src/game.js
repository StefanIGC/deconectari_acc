const startBtn = document.getElementById("startScrape");
const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");

const CATEGORY_ORDER = [
  "Avarieri canalizare",
  "Avarieri apeduct",
  "Sistari curente",
  "Sistari planificate"
];

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalize(value) {
  if (Array.isArray(value)) return value.filter(Boolean).join(" | ");
  return String(value ?? "").trim();
}

function groupRecords(records) {
  const grouped = new Map();

  for (const category of CATEGORY_ORDER) {
    grouped.set(category, new Map());
  }

  for (const item of records) {
    const fields = item?.parsed_fields || {};
    const category = normalize(fields.Categorie) || "Sistari curente";
    const sector = normalize(fields.Sector) || "Raion necunoscut";

    if (!grouped.has(category)) {
      grouped.set(category, new Map());
    }

    const sectorMap = grouped.get(category);
    if (!sectorMap.has(sector)) {
      sectorMap.set(sector, []);
    }

    sectorMap.get(sector).push(item);
  }

  return grouped;
}

function renderAddressRow(item) {
  const fields = item?.parsed_fields || {};
  const fisa = normalize(fields["Numar fisa"]) || "-";
  const adresa = normalize(fields.Adresa) || "-";
  const motiv = normalize(fields.Motiv) || "-";

  return `
    <li class="address-row">
      <p><strong>${escapeHtml(adresa)}</strong></p>
      <p>Fisa: ${escapeHtml(fisa)}</p>
      <p>Motiv: ${escapeHtml(motiv)}</p>
    </li>
  `;
}

function renderSectorBlock(sectorName, items) {
  return `
    <section class="raion-block">
      <h3>${escapeHtml(sectorName)} <small>(${items.length})</small></h3>
      <ul class="address-list">
        ${items.map(renderAddressRow).join("")}
      </ul>
    </section>
  `;
}

function renderCategoryBlock(categoryName, sectorsMap) {
  const sectorEntries = [...sectorsMap.entries()].sort(([a], [b]) => a.localeCompare(b, "ro"));

  return `
    <section class="category-block">
      <h2>${escapeHtml(categoryName)} <small>(${sectorEntries.length} raioane)</small></h2>
      ${
        sectorEntries.length > 0
          ? sectorEntries.map(([sectorName, items]) => renderSectorBlock(sectorName, items)).join("")
          : '<p class="empty">Nu exista date in aceasta sectiune.</p>'
      }
    </section>
  `;
}

function renderRecords(payload) {
  const records = Array.isArray(payload.records) ? payload.records : [];
  const grouped = groupRecords(records);

  resultsEl.innerHTML = CATEGORY_ORDER
    .map((category) => renderCategoryBlock(category, grouped.get(category) || new Map()))
    .join("");
}

async function startScrape() {
  startBtn.disabled = true;
  statusEl.textContent = "Se colecteaza toate cele 4 sectiuni...";
  resultsEl.innerHTML = "";

  try {
    const response = await fetch("/api/scrape", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });

    if (!response.ok) {
      throw new Error(`Cerere esuata (${response.status})`);
    }

    const payload = await response.json();
    renderRecords(payload);

    const sectors = new Set((payload.records || []).map((r) => normalize(r?.parsed_fields?.Sector)).filter(Boolean));
    statusEl.textContent = `Gata: ${payload.total_records ?? 0} adrese, ${sectors.size} raioane, 4 sectiuni.`;
  } catch (error) {
    statusEl.textContent = `Eroare: ${error.message}`;
  } finally {
    startBtn.disabled = false;
  }
}

startBtn.addEventListener("click", startScrape);
