// The swap detail for Omnivoltaic ("DETAIL DES OPERATIONS DE SWAP", their official blank model,
// several stations in one file): the model's own .xlsx (public/modeles/fiche-swap-omnivoltaic.xlsx)
// with the swaps written in its rows, so the file keeps its layout, colours, filters, notes and
// print setup. Columns A-N: N°, Date, Heure, Station, Agent, Client, Plaque ou chassis, Batterie IN,
// SOC IN, Batterie OUT, SOC OUT, Montant FCFA, Reference paiement, Type.
import { unzip, zipStored } from "./sheet-file";
import type { SwapEntry } from "./station-work";

/** One swap line of the model, in its column order. */
export interface OvtLine {
  station: string;
  /** ISO time (UTC = Lomé time). */
  at: string;
  agent: string;
  customer: string;
  plate: string;
  batteryIn: string;
  socIn: number | null;
  batteryOut: string;
  socOut: number | null;
  amountXof: number;
  payment: string;
  type: string;
}

/** The model's first data line and the empty lines it already holds (8 to 307). */
const FIRST_ROW = 8;
const MODEL_ROWS = 300;

/**
 * The lines of `swaps` of each station (any order): grouped by station in the given order, oldest
 * first. `payment` names how a swap was paid (the Mobile Money id with its network, else "Espèces"…).
 */
export function ovtLines(stations: readonly { name: string; swaps: readonly SwapEntry[] }[], payment: (s: SwapEntry) => string): OvtLine[] {
  return stations.flatMap(({ name, swaps }) =>
    [...swaps]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((s) => ({
        station: name,
        at: s.createdAt,
        agent: s.person ?? "",
        customer: s.customerName ?? s.customer ?? s.driver ?? "",
        plate: s.plate ?? "",
        batteryIn: s.batteryIn ?? "",
        socIn: s.inPct ?? null,
        batteryOut: s.batteryOut ?? "",
        socOut: s.outPct ?? null,
        amountXof: s.amountXof,
        payment: payment(s),
        type: s.batteryTypeLabel ?? "",
      })),
  );
}

const dmy = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** Line 4 of the model: "PERIODE : DU 01/12/2026 AU 16/12/2026     |     STATIONS : A, B". */
export function ovtSubtitle(from: string, to: string, stations: readonly string[]): string {
  const period = from === to ? dmy(from) : `DU ${dmy(from)} AU ${dmy(to)}`;
  return `PERIODE : ${period}     |     STATIONS : ${stations.join(", ")}`;
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Excel's day number of an ISO time (whole days since 30/12/1899) and the time as a fraction of a day. */
const serialDay = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000 + 25569;
const dayFraction = (iso: string) => (Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16))) / 1440;

/**
 * The model filled in: `template` is the blank model's bytes. The model's own styles are used for
 * numbers (N°, SOC with "%", "FCFA" amounts) and two styles are added for the date and the time.
 */
export async function fillOvtTemplate(template: Uint8Array, lines: readonly OvtLine[], subtitle: string): Promise<Uint8Array> {
  const files = await unzip(template, () => true);
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const get = (name: string) => {
    const f = files.get(name);
    if (!f) throw new Error(`template_${name}`);
    return dec.decode(f);
  };

  // Styles: date and time, bordered and centred like the SOC cells.
  let styles = get("xl/styles.xml");
  const xfCount = Number(/<cellXfs count="(\d+)"/.exec(styles)?.[1] ?? "0");
  const textStyle = 0;
  const dateStyle = xfCount;
  const timeStyle = xfCount + 1;
  styles = styles
    .replace(/<numFmts count="(\d+)">/, (_, n: string) => `<numFmts count="${Number(n) + 2}"><numFmt numFmtId="190" formatCode="dd/mm/yyyy"/><numFmt numFmtId="191" formatCode="hh:mm"/>`)
    .replace(/<cellXfs count="\d+">([\s\S]*?)<\/cellXfs>/, (_, xfs: string) => {
      const xf = (fmt: number) => `<xf numFmtId="${fmt}" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyAlignment="1" xfId="0"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>`;
      return `<cellXfs count="${xfCount + 2}">${xfs}${xf(190)}${xf(191)}</cellXfs>`;
    });

  // Sheet: the model's title rows, then one row per swap, then its remaining empty rows.
  let sheet = get("xl/worksheets/sheet1.xml");
  const head = /<sheetData>([\s\S]*?)<row r="8"/.exec(sheet)?.[1];
  if (head === undefined) throw new Error("template_rows");
  const titleRows = head.replace(/(<c r="A4"[^>]*><is><t>)[\s\S]*?(<\/t><\/is><\/c>)/, `$1${esc(subtitle)}$2`);
  const total = Math.max(MODEL_ROWS, lines.length);
  const last = FIRST_ROW + total - 1;
  const counters = new Map<string, number>();
  const rows: string[] = [];
  for (let i = 0; i < total; i++) {
    const r = FIRST_ROW + i;
    const l = lines[i];
    if (!l) {
      rows.push(`<row r="${r}"><c r="A${r}" s="1" t="n"></c><c r="I${r}" s="3" t="n"></c><c r="K${r}" s="3" t="n"></c><c r="L${r}" s="2" t="n"></c></row>`);
      continue;
    }
    // The N° starts again at 1 for each station (the model's note allows it).
    const n = (counters.get(l.station) ?? 0) + 1;
    counters.set(l.station, n);
    const num = (col: string, v: number | null, s: number) => (v == null ? `<c r="${col}${r}" s="${s}"/>` : `<c r="${col}${r}" s="${s}"><v>${v}</v></c>`);
    const str = (col: string, v: string) => (v ? `<c r="${col}${r}" s="${textStyle}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>` : `<c r="${col}${r}" s="${textStyle}"/>`);
    rows.push(
      `<row r="${r}">` +
        num("A", n, 1) +
        num("B", serialDay(l.at), dateStyle) +
        num("C", Number(dayFraction(l.at).toFixed(10)), timeStyle) +
        str("D", l.station) +
        str("E", l.agent) +
        str("F", l.customer) +
        str("G", l.plate) +
        str("H", l.batteryIn) +
        num("I", l.socIn, 3) +
        str("J", l.batteryOut) +
        num("K", l.socOut, 3) +
        num("L", l.amountXof, 2) +
        str("M", l.payment) +
        str("N", l.type) +
        `</row>`,
    );
  }
  sheet = sheet
    .replace(/<sheetData>[\s\S]*<\/sheetData>/, () => `<sheetData>${titleRows}${rows.join("")}</sheetData>`)
    .replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A3:N${last}"/>`)
    .replace(/<autoFilter ref="[^"]*"\/>/, `<autoFilter ref="A7:N${last}"/>`)
    // The model opens on its last selected line: open on the first one instead.
    .replace(/(<selection pane="bottomRight" activeCell=")A61(" sqref=")A61:XFD61(")/, "$1E8$2E8$3");
  const workbook = get("xl/workbook.xml").replace(/(_xlnm\._FilterDatabase"[^>]*>[^<]*\$A\$7:\$N\$)\d+/, `$1${last}`);

  files.set("xl/styles.xml", enc.encode(styles));
  files.set("xl/worksheets/sheet1.xml", enc.encode(sheet));
  files.set("xl/workbook.xml", enc.encode(workbook));
  return zipStored([...files].map(([name, data]) => ({ name, data })));
}
