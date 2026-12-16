import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCsv, readSheetFile } from "@shared/sheet-file";
import { lineKey, readAmount, readMm, readSwapSheet, readWhen } from "@shared/swap-sheet-import";
import { swapSheet, swapSheetRows, type SwapSheetLabels } from "@shared/swap-sheet";
import { fillOvtTemplate, ovtLines, ovtSubtitle } from "@shared/ovt-sheet";
import { toCsv } from "@/lib/csv";
import type { SwapEntry } from "@shared/station-work";

const labels: SwapSheetLabels = {
  title: "ANNEXE - FICHE DE SWAP",
  station: "Station :",
  date: "Date :",
  agent: "Agent :",
  columns: ["N°", "Heure", "Type (Ah)", "Client", "N° Plaque", "Batterie IN ID", "IN %", "Batterie OUT ID", "OUT %", "Montant", "ID trans. Mobile Money", "Signature Agent"],
  total: "MONTANT TOTAL",
  calc: "Calcul : (% OUT - % IN) × tarif 100 % ÷ 100.",
  signature: "Signature Agent :",
  networks: { tmoney: "T-Money", flooz: "Flooz" },
};

const entry = (o: Partial<SwapEntry>): SwapEntry =>
  ({
    id: "s",
    stationId: "st",
    createdAt: "2026-11-02T08:15:00.000Z",
    customerType: "cash",
    payment: "cash",
    amountXof: 1500,
    person: "Kofi",
    batteryTypeLabel: "Omnivoltaic 30 Ah",
    batteryIn: "101104",
    batteryOut: "101105",
    inPct: 12,
    outPct: 100,
    customer: null,
    driver: null,
    customerName: "Ama",
    plate: "TG-1234-AB",
    mmRef: null,
    mmNetwork: null,
    ...o,
  }) as SwapEntry;

describe("readSwapSheet", () => {
  it("reads back the CSV the app exports, over one day", () => {
    const swaps = [entry({}), entry({ createdAt: "2026-11-02T17:40:00.000Z", payment: "mobile_money", mmRef: "887766", mmNetwork: "flooz", customerName: null, plate: null, batteryIn: null, amountXof: 1200 })];
    const csv = toCsv(swapSheetRows(swapSheet(swaps, { station: "Bè", from: "2026-11-02", to: "2026-11-02", labels, amount: String }), labels, String));
    const read = readSwapSheet(parseCsv(csv), null);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.day).toBe("2026-11-02");
    expect(read.lines).toHaveLength(2);
    expect(read.lines[0]).toMatchObject({
      at: "2026-11-02T08:15:00.000Z",
      typeAh: "30",
      customerName: "Ama",
      plate: "TG-1234-AB",
      batteryIn: "101104",
      batteryOut: "101105",
      amountXof: 1500,
      mmRef: null,
      agent: "Kofi",
    });
    expect(read.lines[1]).toMatchObject({ at: "2026-11-02T17:40:00.000Z", amountXof: 1200, mmRef: "887766", mmNetwork: "flooz", batteryIn: null });
  });

  it("reads an export over several days (each time carries its day)", () => {
    const swaps = [entry({}), entry({ createdAt: "2026-11-04T10:00:00.000Z" })];
    const csv = toCsv(swapSheetRows(swapSheet(swaps, { station: "Bè", from: "2026-11-02", to: "2026-11-04", labels, amount: String }), labels, String));
    const read = readSwapSheet(parseCsv(csv), null);
    expect(read.ok && read.lines.map((l) => l.at)).toEqual(["2026-11-02T08:15:00.000Z", "2026-11-04T10:00:00.000Z"]);
  });

  it("reads an Excel .xlsx filled in by hand (times, dates and numbers as Excel stores them)", async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, "fixtures/fiche-swap.xlsx")));
    const rows = await readSheetFile("fiche.xlsx", bytes);
    const read = readSwapSheet(rows, null);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.day).toBe("2026-12-15");
    expect(read.lines).toHaveLength(2);
    expect(read.lines[0]).toMatchObject({ line: 5, at: "2026-12-15T09:30:00.000Z", typeAh: "30", batteryIn: "101104", batteryOut: "101105", amountXof: 1500, agent: "Kofi" });
    expect(read.lines[1]).toMatchObject({ at: "2026-12-15T14:05:00.000Z", typeAh: "30", batteryOut: "B-77", amountXof: 1200, mmRef: "887766", mmNetwork: "flooz" });
  });

  it("takes the given day when the sheet has none, and finds columns in another order (English)", () => {
    const rows = [
      ["Time", "Amount", "Battery OUT ID", "Customer"],
      ["8h05", "1 500 FCFA", "A1", "Yao"],
      ["", "", "", ""],
      ["25:00", "x", "", ""],
    ];
    const read = readSwapSheet(rows, "2026-12-01");
    expect(read.ok && read.lines).toEqual([
      expect.objectContaining({ line: 2, at: "2026-12-01T08:05:00.000Z", amountXof: 1500, batteryOut: "A1", customerName: "Yao" }),
      expect.objectContaining({ line: 4, at: null, amountXof: null }),
    ]);
  });

  it("refuses a file without the sheet's columns", () => {
    expect(readSwapSheet([["Nom", "Téléphone"], ["Ama", "90000000"]], null)).toEqual({ ok: false, error: "no_header" });
  });
});

describe("cells", () => {
  it("reads times, sums and Mobile Money ids", () => {
    expect(readWhen(0.5, "2026-12-01")).toBe("2026-12-01T12:00:00.000Z");
    expect(readWhen("16/12/2026 07:45", null)).toBe("2026-12-16T07:45:00.000Z");
    expect(readWhen("09:30", null)).toBeNull();
    expect(readAmount("1.500")).toBe(1500);
    expect(readAmount("abc")).toBeNull();
    expect(readMm("ABC123 (T-Money)")).toEqual({ mmRef: "ABC123", mmNetwork: "tmoney" });
    expect(readMm("ABC123")).toEqual({ mmRef: "ABC123", mmNetwork: null });
  });

  it("gives the same key to the same line", () => {
    expect(lineKey(["a", 1, null])).toBe(lineKey(["a", 1, null]));
    expect(lineKey(["a", 1, null])).not.toBe(lineKey(["a", 2, null]));
    expect(lineKey(["x"])).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("Omnivoltaic model", () => {
  const template = () => new Uint8Array(readFileSync(join(__dirname, "../../../public/modeles/fiche-swap-omnivoltaic.xlsx")));
  const pay = (s: SwapEntry) => (s.mmRef ? `${s.mmRef} (Flooz)` : "Espèces");

  it("fills the model and reads it back, several stations in one file", async () => {
    const lines = ovtLines(
      [
        { name: "Grand Marché", swaps: [entry({ createdAt: "2026-11-02T17:40:00.000Z", mmRef: "887766", mmNetwork: "flooz", payment: "mobile_money" }), entry({})] },
        { name: "Bè", swaps: [entry({ createdAt: "2026-11-03T06:05:00.000Z", batteryTypeLabel: "S6 / 30Ah", inPct: null, outPct: null })] },
      ],
      pay,
    );
    expect(lines.map((l) => [l.station, l.at])).toEqual([
      ["Grand Marché", "2026-11-02T08:15:00.000Z"],
      ["Grand Marché", "2026-11-02T17:40:00.000Z"],
      ["Bè", "2026-11-03T06:05:00.000Z"],
    ]);
    const bytes = await fillOvtTemplate(template(), lines, ovtSubtitle("2026-11-02", "2026-11-03", ["Grand Marché", "Bè"]));
    const rows = await readSheetFile("x.xlsx", bytes);
    expect(rows[3][0]).toBe("PERIODE : DU 02/11/2026 AU 03/11/2026     |     STATIONS : Grand Marché, Bè");
    expect(rows[6]).toEqual(["N°", "Date", "Heure", "Station", "Agent", "Client", "Plaque ou chassis", "Batterie IN", "SOC IN", "Batterie OUT", "SOC OUT", "Montant FCFA", "Reference paiement", "Type"]);
    expect(rows[7].slice(0, 4)).toEqual([1, 46328, expect.closeTo(8.25 / 24, 8), "Grand Marché"]);
    expect(rows[9][0]).toBe(1); // N° starts again for the next station
    const read = readSwapSheet(rows, null);
    expect(read.ok && read.lines).toEqual([
      expect.objectContaining({ line: 8, station: "Grand Marché", at: "2026-11-02T08:15:00.000Z", amountXof: 1500, mmRef: null, batteryIn: "101104", typeAh: "30", agent: "Kofi" }),
      expect.objectContaining({ line: 9, station: "Grand Marché", at: "2026-11-02T17:40:00.000Z", mmRef: "887766", mmNetwork: "flooz" }),
      expect.objectContaining({ line: 10, station: "Bè", at: "2026-11-03T06:05:00.000Z", typeAh: "30" }),
    ]);
  });

  it("adds rows past the model's 300", async () => {
    const swaps = Array.from({ length: 305 }, (_, i) => entry({ createdAt: new Date(Date.UTC(2026, 10, 2, 0, i)).toISOString() }));
    const bytes = await fillOvtTemplate(template(), ovtLines([{ name: "Bè", swaps }], pay), "x");
    const rows = await readSheetFile("x.xlsx", bytes);
    expect(rows[311][3]).toBe("Bè");
    const read = readSwapSheet(rows, null);
    expect(read.ok && read.lines.length).toBe(305);
  });
});
