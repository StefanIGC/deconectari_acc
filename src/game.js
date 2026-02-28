const refreshBtn = document.getElementById("refreshBtn");
const tabsEl = document.getElementById("tabs");
const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");

const TABS = ["Sistări planificate", "Sistări curente", "Avarieri apeduct", "Avarieri canalizare"];
const TAB_CANON = {
  "Sistări planificate": "Sistari planificate",
  "Sistări curente": "Sistari curente",
  "Avarieri apeduct": "Avarieri apeduct",
  "Avarieri canalizare": "Avarieri canalizare"
};

let activeTab = TABS[0];
let groupedData = new Map();
let totalLoaded = 0;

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

function normalizeCategory(value) {
  const raw = normalize(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (raw.includes("sistari planificate")) return "Sistari planificate";
  if (raw.includes("sistari curente")) return "Sistari curente";
  if (raw.includes("avarieri apeduct")) return "Avarieri apeduct";
  if (raw.includes("avarieri canalizare")) return "Avarieri canalizare";
  return null;
}

function initGroupedData() {
  const map = new Map();
  for (const tab of TABS) {
    map.set(TAB_CANON[tab], new Map());
  }
  return map;
}

function groupRecords(records) {
  const categoryMap = initGroupedData();

  for (const item of records) {
    const fields = item?.parsed_fields || {};
    const category = normalizeCategory(fields.Categorie || fields.Sectiune);
    if (!category) continue;

    const raion = normalize(fields.Sector) || "Raion necunoscut";
    if (!categoryMap.has(category)) categoryMap.set(category, new Map());

    const raionMap = categoryMap.get(category);
    if (!raionMap.has(raion)) raionMap.set(raion, []);
    raionMap.get(raion).push(item);
  }

  return categoryMap;
}

function renderRows(items) {
  return items
    .map((item) => {
      const fields = item?.parsed_fields || {};
      const fisa = normalize(fields["Numar fisa"]) || "-";
      const adresa = normalize(fields.Adresa) || "-";
      const motiv = normalize(fields.Motiv) || "-";

      return `
        <li class="address-row">
          <p><strong>${escapeHtml(adresa)}</strong></p>
          <p>Fișă: ${escapeHtml(fisa)}</p>
          <p>Motiv: ${escapeHtml(motiv)}</p>
        </li>
      `;
    })
    .join("");
}

function countCategoryItems(categoryKey) {
  const raionMap = groupedData.get(categoryKey) || new Map();
  return [...raionMap.values()].reduce((sum, items) => sum + items.length, 0);
}

function renderActiveTab() {
  const categoryKey = TAB_CANON[activeTab];
  const raionMap = groupedData.get(categoryKey) || new Map();
  const groups = [...raionMap.entries()].sort(([a], [b]) => a.localeCompare(b, "ro"));

  if (groups.length === 0) {
    resultsEl.innerHTML = `
      <section class="category-block">
        <h2>${escapeHtml(activeTab)}</h2>
        <p class="empty">Nu există date în această secțiune.</p>
      </section>
    `;
    statusEl.textContent = `${activeTab}: 0 adrese. Total încărcat: ${totalLoaded}.`;
    return;
  }

  resultsEl.innerHTML = `
    <section class="category-block">
      <h2>${escapeHtml(activeTab)} <small>(${groups.length} raioane)</small></h2>
      ${groups
        .map(
          ([raion, items]) => `
            <section class="raion-block">
              <h3>${escapeHtml(raion)} <small>(${items.length} adrese)</small></h3>
              <ul class="address-list">${renderRows(items)}</ul>
            </section>
          `
        )
        .join("")}
    </section>
  `;

  statusEl.textContent = `${activeTab}: ${countCategoryItems(categoryKey)} adrese. Total încărcat: ${totalLoaded}.`;
}

function renderTabs() {
  tabsEl.innerHTML = TABS.map((tab) => {
    const activeClass = tab === activeTab ? " is-active" : "";
    return `<button type="button" class="tab${activeClass}" data-tab="${escapeHtml(tab)}">${escapeHtml(tab)}</button>`;
  }).join("");

  tabsEl.querySelectorAll(".tab").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.getAttribute("data-tab");
      if (!tab || tab === activeTab) return;
      activeTab = tab;
      renderTabs();
      renderActiveTab();
    });
  });
}

async function fetchAllData() {
  refreshBtn.disabled = true;
  statusEl.textContent = "Se încarcă toate secțiunile...";

  try {
    const response = await fetch("/api/scrape", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });

    if (!response.ok) {
      let detail = "";
      try {
        const errPayload = await response.json();
        detail = errPayload?.error ? `: ${errPayload.error}` : "";
      } catch {
        detail = "";
      }
      throw new Error(`Cerere eșuată (${response.status})${detail}`);
    }

    const payload = await response.json();
    const records = Array.isArray(payload.records) ? payload.records : [];

    groupedData = groupRecords(records);
    totalLoaded = records.length;

    renderTabs();
    renderActiveTab();
  } catch (error) {
    statusEl.textContent = `Eroare: ${error.message}`;
  } finally {
    refreshBtn.disabled = false;
  }
}

refreshBtn.addEventListener("click", fetchAllData);
renderTabs();
groupedData = initGroupedData();
renderActiveTab();
