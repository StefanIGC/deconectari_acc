#!/usr/bin/env ruby
# frozen_string_literal: true

require "json"
require "optparse"
require "selenium-webdriver"
require "time"

DEFAULT_URL = "https://www.acc.md/disconnections"
DEFAULT_SELECTOR = ".one-step-disconnections"

CATEGORY_ALIASES = {
  "Sistari planificate" => [/sistari\s+planificate/i, /sistări\s+planificate/i],
  "Sistari curente" => [/sistari\s+curente/i, /sistări\s+curente/i],
  "Avarieri apeduct" => [/avarieri\s+apeduct/i],
  "Avarieri canalizare" => [/avarieri\s+canalizare/i]
}.freeze

def compact_text(value)
  value.to_s.gsub(/\s+/, " ").strip
end

def safe_text(element)
  compact_text(element.text)
rescue Selenium::WebDriver::Error::StaleElementReferenceError
  ""
end

def build_driver(headless:)
  options = Selenium::WebDriver::Chrome::Options.new
  options.add_argument("--headless=new") if headless
  options.add_argument("--disable-gpu")
  options.add_argument("--window-size=1440,2800")
  options.add_argument("--no-sandbox")
  options.add_argument("--disable-dev-shm-usage")

  Selenium::WebDriver.for(:chrome, options: options)
end

def click_element(driver, element)
  driver.execute_script("arguments[0].scrollIntoView({block: 'center'});", element)
  element.click
rescue Selenium::WebDriver::Error::ElementClickInterceptedError,
       Selenium::WebDriver::Error::ElementNotInteractableError
  driver.execute_script("arguments[0].click();", element)
end

def detect_category(section_label)
  normalized = compact_text(section_label)
  return nil if normalized.empty?

  CATEGORY_ALIASES.each do |canonical, matchers|
    return canonical if matchers.any? { |pattern| normalized.match?(pattern) }
  end

  normalized
end

def find_section_scope(driver, trigger)
  panel_id = trigger.attribute("aria-controls").to_s.strip

  unless panel_id.empty?
    begin
      panel = driver.find_element(id: panel_id)
      return panel if panel
    rescue Selenium::WebDriver::Error::NoSuchElementError
      # fallback below
    end
  end

  scope = driver.execute_script(
    <<~JS,
      const origin = arguments[0];
      if (!origin) return document.body;

      const byDataId = origin.closest('[id="descriptionDisconnection"][data-id]');
      if (byDataId) return byDataId;

      let sibling = origin.nextElementSibling;
      while (sibling) {
        if (sibling.classList && sibling.classList.contains('one-step-disconnections')) break;
        if (sibling.querySelector && (sibling.querySelector('tr') || sibling.querySelector('.disconections .row') || sibling.querySelector('.disconnections .row'))) {
          return sibling;
        }
        sibling = sibling.nextElementSibling;
      }

      let node = origin;
      for (let i = 0; i < 5 && node; i += 1) {
        node = node.parentElement;
        if (!node) break;

        if (node.querySelector && (node.querySelector('tr') || node.querySelector('.disconections .row') || node.querySelector('.disconnections .row'))) {
          return node;
        }
      }

      return document.body;
    JS
    trigger
  )

  scope || driver.find_element(tag_name: "body")
end

def parse_sistari_rows(scope, category:, section_label:, index_offset:)
  rows = scope.find_elements(css: ".disconections .row, .disconnections .row")
  records = []

  rows.each do |row|
    tokens = row.find_elements(css: "div, span, p")
                .map { |cell| safe_text(cell) }
                .map { |text| compact_text(text) }
                .reject(&:empty?)

    if tokens.empty?
      tokens = row.text.to_s.split(/\n|\t|\s{2,}/).map { |t| compact_text(t) }.reject(&:empty?)
    end

    next if tokens.empty?

    adresa = tokens[1] || tokens[0] || ""
    motiv = tokens[-1] || ""
    numar_fisa = tokens[0].to_s.match?(/\d/) ? tokens[0] : ""

    parsed_fields = {
      "Categorie" => category,
      "Sector" => "Raion necunoscut",
      "Numar fisa" => numar_fisa,
      "Adresa" => adresa,
      "Motiv" => motiv,
      "Sectiune" => section_label
    }

    records << {
      index: index_offset + records.length,
      clicked_selector: DEFAULT_SELECTOR,
      detail_source: "sistari-row",
      detail_lines: tokens,
      detail_text: tokens.join("\n"),
      parsed_fields: parsed_fields,
      raw_cells: tokens
    }
  end

  records
end

def parse_avarieri_table(scope, category:, section_label:, index_offset:)
  rows = scope.find_elements(css: "tr")
  records = []
  current_sector = nil

  rows.each do |row|
    row_class = row.attribute("class").to_s
    cells = row.find_elements(css: "td,th")
               .map { |cell| safe_text(cell) }
               .map { |text| compact_text(text) }
               .reject(&:empty?)

    next if cells.empty?

    if row_class.match?(/\bsector_title\b/i)
      current_sector = cells.join(" ")
      next
    end

    next if cells.length < 3

    header_like = cells[0].match?(/num[aă]r|f[iî]s[ăa]|nr\.?/i) && cells[1].match?(/adres/i)
    next if header_like

    parsed_fields = {
      "Categorie" => category,
      "Sector" => current_sector || "Raion necunoscut",
      "Numar fisa" => cells[0],
      "Adresa" => cells[1],
      "Motiv" => cells[-1],
      "Sectiune" => section_label
    }

    if cells.length > 3
      cells[2..-2].each_with_index do |value, idx|
        next if value.empty?

        parsed_fields["Info #{idx + 1}"] = value
      end
    end

    records << {
      index: index_offset + records.length,
      clicked_selector: DEFAULT_SELECTOR,
      detail_source: "table-row",
      detail_lines: cells,
      detail_text: cells.join("\n"),
      parsed_fields: parsed_fields,
      raw_cells: cells
    }
  end

  records
end

def scrape_disconnections(url:, selector:, headless:, wait_seconds:)
  driver = build_driver(headless: headless)
  wait = Selenium::WebDriver::Wait.new(timeout: wait_seconds)

  driver.navigate.to(url)
  wait.until { driver.find_elements(css: selector).any? }

  triggers = driver.find_elements(css: selector)
  all_records = []
  seen = {}

  triggers.each_with_index do |_trigger, idx|
    fresh_triggers = driver.find_elements(css: selector)
    break if idx >= fresh_triggers.length

    trigger = fresh_triggers[idx]
    section_label = safe_text(trigger)
    category = detect_category(section_label)

    click_element(driver, trigger)
    sleep 0.5

    scope = find_section_scope(driver, trigger)

    rows = if category == "Sistari planificate" || category == "Sistari curente"
             parse_sistari_rows(scope, category: category, section_label: section_label, index_offset: all_records.length)
           else
             parse_avarieri_table(scope, category: category, section_label: section_label, index_offset: all_records.length)
           end

    rows.each do |record|
      signature = [
        record.dig(:parsed_fields, "Categorie"),
        record.dig(:parsed_fields, "Sector"),
        record.dig(:parsed_fields, "Numar fisa"),
        record.dig(:parsed_fields, "Adresa"),
        record.dig(:parsed_fields, "Motiv"),
        record[:detail_text]
      ].map { |v| compact_text(v) }.join("||")

      next if signature.empty? || seen[signature]

      seen[signature] = true
      all_records << record.merge(index: all_records.length)
    end
  end

  sectors = all_records
            .map { |r| compact_text(r.dig(:parsed_fields, "Sector")) }
            .reject(&:empty?)
            .uniq

  {
    source_url: url,
    selector: selector,
    scraped_at_utc: Time.now.utc.iso8601,
    expanded_sections: triggers.length,
    total_records: all_records.length,
    total_sectors: sectors.length,
    sectors: sectors,
    records: all_records
  }
ensure
  driver&.quit
end

options = {
  url: DEFAULT_URL,
  selector: DEFAULT_SELECTOR,
  output: "acc_disconnections.json",
  headless: true,
  wait: 25
}

OptionParser.new do |opts|
  opts.banner = "Usage: ruby scripts/acc_disconnections_scraper.rb [options]"

  opts.on("--url URL", "Target page URL (default: #{DEFAULT_URL})") { |v| options[:url] = v }
  opts.on("--selector CSS", "Clickable element selector (default: #{DEFAULT_SELECTOR})") { |v| options[:selector] = v }
  opts.on("--output FILE", "Output JSON file (default: acc_disconnections.json)") { |v| options[:output] = v }
  opts.on("--wait SECONDS", Integer, "Max wait in seconds (default: 25)") { |v| options[:wait] = v }
  opts.on("--headed", "Run with visible browser window") { options[:headless] = false }
end.parse!

payload = scrape_disconnections(
  url: options[:url],
  selector: options[:selector],
  headless: options[:headless],
  wait_seconds: options[:wait]
)

File.write(options[:output], JSON.pretty_generate(payload))
puts "Saved #{payload[:total_records]} records to #{options[:output]}"
