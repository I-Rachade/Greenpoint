"use client";

import { useState } from "react";
import { downloadText, toCsv } from "@/lib/csv";
import { isNativeApp } from "@/lib/native";
import { fillOvtTemplate, ovtLines, ovtSubtitle } from "@shared/ovt-sheet";
import type { SwapEntry } from "@shared/station-work";
import { useErrorMessage } from "@/lib/hooks";
import { formatXof } from "@/lib/i18n/format";
import { swapDayRange } from "@shared/station-work";
import { swapSheet, swapSheetRows, type SwapSheet, type SwapSheetLabels } from "@shared/swap-sheet";
import { useApp } from "../app-provider";
import { useI18n } from "../i18n-provider";
import { Button, Input } from "../ui";
import type { OperatorPerson } from "@shared/operators";
import { SwapSheetImport } from "./swap-sheet-import";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const today = () => new Date().toISOString().slice(0, 10);

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The annex as a page to print or save as PDF (landscape A4, the training sheet's layout). */
export function swapSheetHtml(sheet: SwapSheet, labels: SwapSheetLabels, total: string): string {
  const head = labels.columns.map((c) => `<th>${esc(c)}</th>`).join("");
  const body = sheet.rows.map((r) => `<tr>${r.map((c, i) => `<td${i === 0 ? ' class="n"' : ""}>${esc(c)}</td>`).join("")}</tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(labels.title)} - ${esc(sheet.station)} - ${esc(sheet.date)}</title>
<style>
@page { size: A4 landscape; margin: 10mm; }
body { font: 11px/1.3 Arial, Helvetica, sans-serif; color: #0b2545; margin: 0; }
h1 { text-align: center; font-size: 18px; margin: 4px 0 10px; letter-spacing: .02em; }
table { width: 100%; border-collapse: collapse; }
td, th { border: 1px solid #9fb3c8; padding: 5px 4px; vertical-align: middle; }
.meta td { background: #f1f4f8; font-weight: 700; }
.meta td.v { background: #fff; font-weight: 400; }
thead th { background: #0b2545; color: #fff; font-size: 10px; text-align: center; }
td.n { text-align: center; color: #555; width: 24px; }
tr.total td { background: #f1f4f8; font-weight: 700; text-align: right; }
tr.total td.sum { background: #fff4cc; }
p { margin: 6px 0 0; font-size: 10px; }
</style></head><body>
<h1>${esc(labels.title)}</h1>
<table class="meta"><tr><td>${esc(labels.station)}</td><td class="v">${esc(sheet.station)}</td><td>${esc(labels.date)}</td><td class="v">${esc(sheet.date)}</td><td>${esc(labels.agent)}</td><td class="v">${esc(sheet.agents)}</td></tr></table>
<table><thead><tr>${head}</tr></thead><tbody>${body}
<tr class="total"><td colspan="9">${esc(labels.total)}</td><td class="sum">${esc(total)}</td><td colspan="2"></td></tr></tbody></table>
<p><b>${esc(labels.calc)}</b> ${esc(labels.signature)} ______________________________</p>
<script>window.onload = function () { window.print(); };</script>
</body></html>`;
}

/** Saves bytes as a file (download, or the phone's share sheet in the app). */
async function downloadBytes(name: string, bytes: Uint8Array, type: string) {
  const blob = new Blob([bytes as BlobPart], { type });
  const file = typeof File === "function" ? new File([blob], name, { type }) : null;
  if (isNativeApp() && file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const slug = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase();

/**
 * Exports swaps as the swap sheet: pick the days (owners and admins; staff get today's own
 * swaps), then Omnivoltaic's Excel model (several stations in one file), the annex as CSV for a
 * spreadsheet, or the printable annex (print or PDF). Without a station (all stations picked),
 * only the Omnivoltaic file, with every station of `allStations`.
 * With `importer` (admins), a sheet in Excel or CSV can also be read back into the history.
 */
export function SwapSheetExport({
  stationId,
  stationName,
  pickDates,
  importer,
  allStations = [],
}: {
  stationId: string | null;
  stationName: string;
  pickDates: boolean;
  importer?: { staff: OperatorPerson[]; onImported: () => void };
  /** The stations exported together when no station is picked. */
  allStations?: readonly { id: string; name: string }[];
}) {
  const { t, locale } = useI18n();
  const { backend } = useApp();
  const errorMessage = useErrorMessage();
  const x = t.work.swapSheet;
  const pay = t.work.swap.payments;
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState<"ovt" | "csv" | "print" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const labels: SwapSheetLabels = { ...x.sheet, networks: { tmoney: "T-Money", flooz: "Flooz" } };
  const stations = stationId ? [{ id: stationId, name: stationName }] : allStations;

  async function run(kind: "ovt" | "csv" | "print") {
    setMessage(null);
    const day = today();
    const [a, b] = pickDates ? [from, to] : [day, day];
    if (!swapDayRange(a, b)) return setMessage(t.errors.invalid_date_range);
    // The printable page opens now, while the tap still counts as one (pop-up blockers).
    const win = kind === "print" ? window.open("", "_blank") : null;
    setBusy(kind);
    try {
      const filter = pickDates ? { from: a, to: b } : {};
      const perStation: { name: string; swaps: SwapEntry[] }[] = [];
      for (const st of stations) perStation.push({ name: st.name, swaps: await backend.stationSwaps(st.id, filter) });
      const swaps = perStation.flatMap((p) => p.swaps);
      if (swaps.length === 0) {
        win?.close();
        return setMessage(x.none);
      }
      const range = `${a}${a === b ? "" : `_${b}`}`;
      const name = `${x.fileName}-${stationId ? slug(stationName) : x.allFileName}-${range}`;
      if (kind === "ovt") {
        // Omnivoltaic's own model, filled in: same layout, colours, filters and notes.
        const res = await fetch("/modeles/fiche-swap-omnivoltaic.xlsx");
        if (!res.ok) throw new Error("template");
        const template = new Uint8Array(await res.arrayBuffer());
        const payment = (s: SwapEntry) =>
          s.payment === "mobile_money" && s.mmRef ? `${s.mmRef}${s.mmNetwork ? ` (${labels.networks[s.mmNetwork]})` : ""}` : pay[s.payment];
        const lines = ovtLines(
          perStation.filter((p) => p.swaps.length > 0),
          payment,
        );
        const subtitle = ovtSubtitle(a, b, perStation.filter((p) => p.swaps.length > 0).map((p) => p.name));
        const bytes = await fillOvtTemplate(template, lines, subtitle);
        await downloadBytes(`${x.ovtFileName}-${stationId ? slug(stationName) : x.allFileName}-${range}.xlsx`, bytes, XLSX_TYPE);
      } else if (kind === "csv") {
        // Plain numbers in the spreadsheet, so its sums work.
        const sheet = swapSheet(swaps, { station: stationName, from: a, to: b, labels, amount: String });
        await downloadText(`${name}.csv`, toCsv(swapSheetRows(sheet, labels, String)));
      } else {
        const xof = (n: number) => formatXof(n, locale);
        const sheet = swapSheet(swaps, { station: stationName, from: a, to: b, labels, amount: xof });
        const html = swapSheetHtml(sheet, labels, xof(sheet.totalXof));
        if (win) {
          win.document.open();
          win.document.write(html);
          win.document.close();
        } else {
          // The app or a blocked pop-up: the page as a file, to open and print.
          await downloadText(`${name}.html`, html, "text/html;charset=utf-8");
        }
      }
    } catch (err) {
      win?.close();
      setMessage(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-gp-border bg-gp-surface p-4">
      <p className="font-semibold">{importer ? x.titleWithImport : x.title}</p>
      {!stationId && <p className="text-sm text-gp-muted">{x.allStations}</p>}
      {pickDates ? (
        <div className="flex flex-wrap gap-3">
          <label className="space-y-1 text-sm">
            <span className="block font-medium">{x.from}</span>
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-medium">{x.to}</span>
            <Input type="date" value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
      ) : (
        <p className="text-sm text-gp-muted">{x.todayOnly}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy !== null} onClick={() => void run("ovt")}>
          {x.ovt}
        </Button>
        {stationId && (
          <>
            <Button variant="secondary" disabled={busy !== null} onClick={() => void run("csv")}>
              {x.csv}
            </Button>
            <Button variant="secondary" disabled={busy !== null} onClick={() => void run("print")}>
              {x.print}
            </Button>
          </>
        )}
      </div>
      {message && (
        <p role="status" className="text-sm text-gp-muted">
          {message}
        </p>
      )}
      {importer && stationId && (
        <div className="space-y-2 border-t border-gp-border pt-3">
          <SwapSheetImport stationId={stationId} stationName={stationName} staff={importer.staff} defaultDay={from} onImported={importer.onImported} />
        </div>
      )}
    </div>
  );
}
