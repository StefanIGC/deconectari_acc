import { describe, expect, it } from "vitest";
import { parseAccDisconnections } from "../shared/accParser";

const fixture = `
<section id="descriptionDisconnection" data-id="1">
  <div class="disconections">
    <div class="row">
      <div><p>21.08.26 10:33</p></div>
      <div>
        <p>În intervalul <strong>09:00 – 17:00, 26 august 2026</strong>, fără apă vor fi consumatorii:</p>
        <p><strong><em>str. Podgorenilor, str. Vasile Badiu</em></strong></p>
        <p>În legătură cu executarea lucrărilor planificate la apeduct.</p>
      </div>
    </div>
  </div>
</section>
<section id="descriptionDisconnection" data-id="3">
  <table><tbody>
    <tr class="sector_title"><td colspan="11">Centru</td></tr>
    <tr><td>În lucru</td><td>28097</td><td>str. Armenească</td><td>26</td><td>Scurgere de sub asfalt</td><td>21.08.2026</td><td>Armenească 20-30</td><td>09:40</td><td>19:00</td><td></td><td></td></tr>
  </tbody></table>
</section>
<section id="descriptionDisconnection" data-id="4">
  <table><tbody>
    <tr class="sector_title"><td colspan="5">Botanica</td></tr>
    <tr><td></td><td>6005</td><td>bd. Cuza-Vodă</td><td>9/3</td><td>Fântână înnămolită</td></tr>
  </tbody></table>
</section>`;

describe("parseAccDisconnections", () => {
  it("parses notices, aqueduct incidents and sewer incidents", () => {
    const records = parseAccDisconnections(fixture);
    expect(records).toHaveLength(3);
    expect(records.map((record) => record.category)).toEqual([
      "planned_notice",
      "aqueduct_incident",
      "sewer_incident",
    ]);
  });

  it("keeps detailed table fields and produces stable IDs", () => {
    const first = parseAccDisconnections(fixture);
    const second = parseAccDisconnections(fixture);
    const aqueduct = first.find((record) => record.category === "aqueduct_incident");

    expect(aqueduct).toMatchObject({
      ticketNumber: "28097",
      sector: "Centru",
      address: "str. Armenească 26",
      reconnectAt: "19:00",
      affectedStreets: ["Armenească 20-30"],
    });
    expect(first.map((record) => record.sourceId)).toEqual(second.map((record) => record.sourceId));
  });

  it("preserves locality qualifiers while unwrapping sector-only parentheses", () => {
    const qualified = parseAccDisconnections(fixture.replace(">Centru<", ">Bubuieci (Ciocana)<"));
    const wrapped = parseAccDisconnections(fixture.replace(">Botanica<", ">(Botanica)<"));

    expect(qualified.find((record) => record.ticketNumber === "28097")?.sector).toBe("Bubuieci (Ciocana)");
    expect(wrapped.find((record) => record.ticketNumber === "6005")?.sector).toBe("Botanica");
  });

  it("keeps table incident IDs stable when mutable details change", () => {
    const original = parseAccDisconnections(fixture).find((record) => record.ticketNumber === "28097");
    const updated = parseAccDisconnections(fixture.replace("Scurgere de sub asfalt", "Lucrări în desfășurare")).find(
      (record) => record.ticketNumber === "28097",
    );

    expect(original?.sourceId).toBe(updated?.sourceId);
    expect(original?.reason).not.toBe(updated?.reason);
  });

  it("keeps IDs stable when ACC alternates diacritics", () => {
    const withDiacritics = parseAccDisconnections(fixture).find((record) => record.ticketNumber === "28097");
    const withoutDiacritics = parseAccDisconnections(fixture.replaceAll("Armenească", "Armeneasca")).find(
      (record) => record.ticketNumber === "28097",
    );

    expect(withDiacritics?.sourceId).toBe(withoutDiacritics?.sourceId);
  });

  it("does not merge the same ticket number reported at different addresses", () => {
    const duplicateRow = '<tr><td>În lucru</td><td>28097</td><td>str. Test</td><td>10</td><td>Altă avarie</td><td>21.08.2026</td><td></td><td></td><td></td><td></td><td></td></tr>';
    const withDuplicate = fixture.replace("</tbody></table>\n</section>\n<section id=\"descriptionDisconnection\" data-id=\"4\">", `${duplicateRow}</tbody></table>\n</section>\n<section id=\"descriptionDisconnection\" data-id=\"4\">`);
    const records = parseAccDisconnections(withDuplicate).filter((record) => record.ticketNumber === "28097");

    expect(records).toHaveLength(2);
    expect(new Set(records.map((record) => record.sourceId)).size).toBe(2);
  });

  it("preserves distinct ACC rows that differ by a street qualifier", () => {
    const duplicateRow = '<tr><td>În lucru</td><td>28097</td><td>Armenească</td><td>26</td><td>Scurgere de sub asfalt</td><td>21.08.2026</td><td></td><td></td><td></td><td></td><td></td></tr>';
    const withSecondSourceRow = fixture.replace("</tbody></table>\n</section>\n<section id=\"descriptionDisconnection\" data-id=\"4\">", `${duplicateRow}</tbody></table>\n</section>\n<section id=\"descriptionDisconnection\" data-id=\"4\">`);
    const records = parseAccDisconnections(withSecondSourceRow).filter((record) => record.ticketNumber === "28097");

    expect(records).toHaveLength(2);
    expect(new Set(records.map((record) => record.sourceId)).size).toBe(2);
  });
});
