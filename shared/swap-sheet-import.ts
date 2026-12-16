// Reads a swap sheet back ("ANNEXE - FICHE DE SWAP", as exported by swap-sheet.ts or filled in by
// hand in Excel on the same columns): one line per swap, with its day and time (Lomé = UTC).
// The columns are found by their titles (French or English), so a sheet with columns moved,
// missing or renamed close to the annex still reads. Excel may have turned times, dates and
// percentages into numbers: they are read back from those too.
import type { MmNetwork } from "./energy-swap";
import type { SheetCell } from "./sheet-file";

export interface ImportedSwapLine {
  /** Line number in the file (1 = first line), to show the person where a problem is. */
  line: number;
  /** When it happened (ISO, UTC = Lomé time), or null when the line has no readable time or day. */
  at: string | null;
  /** "30" from "30" or "Omnivoltaic 30 Ah"; "" when the column is empty. */
  typeAh: string;
  customerName: string | null;
  plate: string | null;
  batteryIn: string | null;
  batteryOut: string | null;
  /** null when the cell is empty or not a sum. */
  amountXof: number | null;
  mmRef: string | null;
  mmNetwork: MmNetwork | null;
  /** The "Signature Agent" column: who served the customer, by name. */
  agent: string | null;
  /** The "Station" column (Omnivoltaic's multi-station model), else null. */
  station: string | null;
}

export type SwapSheetReadError = "no_header";

type Column = "station" | "hour" | "type" | "customer" | "plate" | "batteryIn" | "inPct" | "batteryOut" | "outPct" | "amount" | "mm" | "agent" | "date";

const norm = (v: SheetCell) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, " ")
    .trim();

/** Which column a header cell names (null: not one we read, such as "N°"). */
function columnName(cell: SheetCell): Column | null {
  const h = norm(cell);
  if (!h) return null;
  const has = (...words: string[]) => words.some((w) => new RegExp(`(^| )${w}( |$)`).test(h));
  if (h.includes("%") || has("pct", "soc", "charge")) return has("out", "sortie", "donnee") ? "outPct" : has("in", "entree", "rendue") ? "inPct" : null;
  if (has("mobile", "money", "mm", "trans", "transaction", "momo", "reference", "ref", "paiement", "payment")) return "mm";
  if (has("batterie", "battery", "batt", "id")) {
    if (has("out", "donnee", "pleine", "sortie")) return "batteryOut";
    if (has("in", "rendue", "vide", "entree")) return "batteryIn";
  }
  if (has("heure", "hour", "time", "horaire")) return "hour";
  if (has("station", "site")) return "station";
  if (has("date", "jour", "day")) return "date";
  if (has("type", "ah")) return "type";
  if (has("plaque", "plate", "immatriculation", "chassis")) return "plate";
  if (has("client", "customer", "nom", "name")) return "customer";
  if (has("montant", "amount", "prix", "price", "fcfa", "xof")) return "amount";
  if (has("agent", "signature", "staff", "personnel")) return "agent";
  return null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A day as YYYY-MM-DD from "16/12/2026", "16.12.2026", "2026-12-16", "16/12/26" or an Excel date number. */
export function readDay(v: SheetCell): string | null {
  if (typeof v === "number") {
    if (v < 1) return null;
    const d = new Date(Math.round((v - 25569) * 86_400) * 1000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v ?? "").trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
  if (m) return valid(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

function valid(y: number, mo: number, d: number): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const iso = `${y}-${pad(mo)}-${pad(d)}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}

/**
 * When a line happened, from its time cell and the sheet's day: "09:30", "9h30", "16/12 09:30"
 * (several days, as exported), "16/12/2026 09:30", or Excel's numbers (0.3958 = 09:30, 46372.39 = day and time).
 */
export function readWhen(v: SheetCell, day: string | null): string | null {
  if (typeof v === "number") {
    if (v >= 1) {
      const d = new Date(Math.round((v - 25569) * 1440) * 60_000);
      return Number.isFinite(d.getTime()) ? d.toISOString() : null;
    }
    if (!day || v < 0) return null;
    const minutes = Math.round(v * 1440);
    return new Date(Date.parse(`${day}T00:00:00Z`) + minutes * 60_000).toISOString();
  }
  const s = String(v ?? "").trim();
  if (!s) return null;
  const time = /(\d{1,2})\s*[:hH]\s*(\d{2})?(?:\s*:\s*\d{2})?\s*$/.exec(s);
  if (!time) return null;
  const hh = Number(time[1]);
  const mm = Number(time[2] ?? 0);
  if (hh > 23 || mm > 59) return null;
  const before = s.slice(0, time.index).trim();
  let date = day;
  if (before) {
    date = readDay(before);
    if (!date) {
      // "16/12" over several days: the year of the sheet's day.
      const dm = /^(\d{1,2})[/.-](\d{1,2})$/.exec(before);
      if (!dm || !day) return null;
      date = valid(Number(day.slice(0, 4)), Number(dm[2]), Number(dm[1]));
    }
  }
  if (!date) return null;
  return `${date}T${pad(hh)}:${pad(mm)}:00.000Z`;
}

/** A sum in FCFA: 1500, "1 500", "1.500 FCFA", "1 500 F". */
export function readAmount(v: SheetCell): number | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : v >= 0 ? Math.round(v) : null;
  const s = String(v ?? "").replace(/[\s  .]/g, "").replace(/(fcfa|xof|cfa|f)$/i, "");
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** A text cell: trimmed, without the ' a spreadsheet export puts before = + - @; numbers as written. */
function text(v: SheetCell): string | null {
  if (v == null) return null;
  const s = (typeof v === "number" ? String(v) : v).trim().replace(/^'(?=[=+\-@])/, "");
  return s || null;
}

/** "12345 (T-Money)" → ref and network; a ref alone has no network (the person picks it). */
export function readMm(v: SheetCell): { mmRef: string | null; mmNetwork: MmNetwork | null } {
  const s = text(v);
  // A payment without a reference ("Espèces", "Green Credit"…): not Mobile Money.
  if (!s || /^(especes|espece|cash|liquide|green credit|wallet|flotte|fleet|facture a la flotte|hors app|none|aucun)$/.test(norm(s))) return { mmRef: null, mmNetwork: null };
  const net = /t\s*-?\s*money|tmoney|mixx|yas/i.test(s) ? "tmoney" : /flooz|moov/i.test(s) ? "flooz" : null;
  const ref = s.replace(/\(([^)]*)\)/g, " ").replace(/\b(t\s*-?\s*money|tmoney|flooz|moov|mixx|yas)\b/gi, " ").replace(/\s+/g, " ").trim();
  return { mmRef: ref || null, mmNetwork: net };
}

/** "Omnivoltaic 30 Ah", "S6 / 30Ah", "30" → "30". */
const readAh = (v: SheetCell) => {
  const s = text(v) ?? "";
  const m = /(\d+(?:[.,]\d+)?)\s*ah\b/i.exec(s) ?? /^\s*(\d+(?:[.,]\d+)?)\s*$/.exec(s);
  return m ? m[1].replace(",", ".") : s;
};

/**
 * The swap lines of a sheet's rows. `defaultDay` (YYYY-MM-DD) is the day of lines with only a
 * time when the sheet has no "Date :" cell. Lines stop at the "MONTANT TOTAL" line.
 */
export function readSwapSheet(rows: SheetCell[][], defaultDay: string | null): { ok: true; lines: ImportedSwapLine[]; day: string | null } | { ok: false; error: SwapSheetReadError } {
  // The header: the first line naming at least a time and an amount or a battery.
  let headerAt = -1;
  let cols = new Map<Column, number>();
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const found = new Map<Column, number>();
    (rows[r] ?? []).forEach((cell, i) => {
      const c = columnName(cell);
      if (c && !found.has(c)) found.set(c, i);
    });
    if ((found.has("hour") || found.has("date")) && (found.has("amount") || found.has("batteryOut") || found.has("batteryIn"))) {
      headerAt = r;
      cols = found;
      break;
    }
  }
  if (headerAt < 0) return { ok: false, error: "no_header" };

  // The sheet's day: the cell after "Date :" above the header (the first day of a range).
  let day: string | null = null;
  for (let r = 0; r < headerAt && !day; r++) {
    const row = rows[r] ?? [];
    for (let i = 0; i < row.length && !day; i++) {
      if (!/^(date|jour|day)$/.test(norm(row[i]))) continue;
      const next = row.slice(i + 1).find((c) => c != null && String(c).trim() !== "");
      if (next != null) day = readDay(typeof next === "string" ? next.split(/[–—]|\s-\s/)[0].trim() : next);
    }
  }
  day ??= defaultDay;

  const cell = (row: SheetCell[], c: Column) => (cols.has(c) ? (row[cols.get(c)!] ?? null) : null);
  const lines: ImportedSwapLine[] = [];
  for (let r = headerAt + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const words = row.map(norm).join(" ");
    if (/\b(montant total|total amount|total)\b/.test(words) && !cell(row, "hour")) break;
    if (/^(calcul|calculation|signature)/.test(words)) break;
    const hour = cell(row, "hour");
    const ownDay = cell(row, "date");
    const lineDay = ownDay != null && String(ownDay).trim() !== "" ? readDay(ownDay) : day;
    const outV = text(cell(row, "batteryOut"));
    const inV = text(cell(row, "batteryIn"));
    const amountCell = cell(row, "amount");
    const hasAmount = amountCell != null && String(amountCell).trim() !== "";
    const hasHour = hour != null && String(hour).trim() !== "";
    // An empty or numbering-only line (the paper sheet has blank numbered lines).
    if (!hasHour && !hasAmount && !outV && !inV) continue;
    const mm = readMm(cell(row, "mm"));
    lines.push({
      line: r + 1,
      at: hasHour ? readWhen(hour, lineDay) : null,
      typeAh: readAh(cell(row, "type")),
      customerName: text(cell(row, "customer")),
      plate: text(cell(row, "plate")),
      batteryIn: inV,
      batteryOut: outV,
      amountXof: hasAmount ? readAmount(amountCell) : null,
      mmRef: mm.mmRef,
      mmNetwork: mm.mmNetwork,
      agent: text(cell(row, "agent")),
      station: text(cell(row, "station")),
    });
  }
  return { ok: true, lines, day };
}

/** A short stable id for a line (FNV-1a, 2 × 32 bits), so importing the same file twice adds nothing twice. */
export function lineKey(parts: readonly (string | number | null | undefined)[]): string {
  const s = parts.map((p) => (p == null ? "" : String(p))).join("\u0001");
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}
