"use client";

import { useRef, useState } from "react";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { useErrorMessage } from "@/lib/hooks";
import { format, formatXof } from "@/lib/i18n/format";
import { readSheetFile } from "@shared/sheet-file";
import { lineKey, readSwapSheet, type ImportedSwapLine } from "@shared/swap-sheet-import";
import { checkPastSwap, type PastSwapInput, type SwapEntry } from "@shared/station-work";
import { typeAh } from "@shared/swap-sheet";
import type { OperatorPerson } from "@shared/operators";
import { useApp } from "../app-provider";
import { useI18n } from "../i18n-provider";
import { Badge, Button } from "../ui";

type Status = "ready" | "present" | "other" | "error" | "added" | "failed";

interface PlannedLine {
  src: ImportedSwapLine;
  input: PastSwapInput | null;
  status: Status;
  /** Why the line cannot be added, or what the import assumed for it. */
  note: string | null;
  staffLabel: string;
}

/** "poinderecharge Grand Marché" and "Grand Marche" are the same station; so is its code if it ends the name. */
function sameStation(cell: string, name: string): boolean {
  const a = normName(cell).replace(/[^a-z0-9]+/g, " ").trim();
  const b = normName(name).replace(/[^a-z0-9]+/g, " ").trim();
  return !!a && (a === b || b.endsWith(` ${a}`) || a.endsWith(` ${b}`) || b.replace(/^poinderecharge /, "") === a.replace(/^poinderecharge /, ""));
}

const normName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Admins: a swap sheet in Excel (.xlsx) or CSV, as exported or filled in by hand on the annex's
 * columns, read back into the station's history. Each line becomes a swap "added afterwards"
 * (the same as "Ajouter un échange passé"). Lines already in the history and lines that cannot be
 * read are shown and left out; importing the same file twice adds nothing twice.
 */
export function SwapSheetImport({
  stationId,
  stationName,
  staff,
  defaultDay,
  onImported,
}: {
  stationId: string;
  stationName: string;
  staff: OperatorPerson[];
  /** The day of lines with only a time, when the file has no "Date :" cell. */
  defaultDay: string;
  onImported: () => void;
}) {
  const { t, locale } = useI18n();
  const { backend } = useApp();
  const errorMessage = useErrorMessage();
  const x = t.work.swapSheet.import;
  const fileRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [plan, setPlan] = useState<{ file: string; lines: PlannedLine[] } | null>(null);
  const [updateCounter, setUpdateCounter] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const xof = (n: number) => formatXof(n, locale);
  const errorText = (code: string) => (t.errors as Record<string, string>)[code] ?? t.errors.unknown;

  async function pick(file: File) {
    setMessage(null);
    setReading(true);
    try {
      let rows;
      try {
        rows = await readSheetFile(file.name, new Uint8Array(await file.arrayBuffer()));
      } catch (err) {
        return setMessage((err as Error).message === "xls_old" ? x.oldXls : x.unreadable);
      }
      const read = readSwapSheet(rows, defaultDay);
      if (!read.ok) return setMessage(x.noHeader);
      if (read.lines.length === 0) return setMessage(x.noLines);
      const counter = await backend.stationCounter(stationId);
      const types = (counter.rows ?? []).filter((r) => r.label);
      // The swaps already in the history over the file's days, to leave them out.
      const days = read.lines.map((l) => l.at?.slice(0, 10)).filter((d): d is string => !!d).sort();
      const existing: SwapEntry[] = days.length ? await backend.stationSwaps(stationId, { from: days[0], to: days[days.length - 1] }) : [];
      const staffByName = new Map(staff.map((p) => [normName(p.label), p]));
      const now = Date.now();
      const lines = read.lines.map((l): PlannedLine => {
        const notes: string[] = [];
        const person = l.agent ? (staffByName.get(normName(l.agent)) ?? staff.find((p) => normName(p.label).startsWith(normName(l.agent!)))) : undefined;
        if (l.agent && !person) notes.push(format(x.unknownAgent, { name: l.agent }));
        const staffLabel = person?.label ?? x.me;
        // Omnivoltaic's file holds several stations: only this station's lines are added here.
        if (l.station && !sameStation(l.station, stationName)) return { src: l, input: null, status: "other", note: format(x.otherStation, { station: l.station }), staffLabel };
        if (!l.at) return { src: l, input: null, status: "error", note: x.noTime, staffLabel };
        const amount = l.amountXof ?? counter.priceXof ?? null;
        if (amount == null) return { src: l, input: null, status: "error", note: x.noAmount, staffLabel };
        if (l.amountXof == null) notes.push(format(x.defaultAmount, { amount: xof(amount) }));
        const type = (l.typeAh && types.find((r) => typeAh(r.label) === l.typeAh)) || types[0];
        if (l.typeAh && types.length > 1 && type && typeAh(type.label) !== l.typeAh) notes.push(format(x.unknownType, { type: l.typeAh }));
        if (l.mmRef && !l.mmNetwork) notes.push(x.defaultNetwork);
        const input: PastSwapInput = {
          requestId: `import:${lineKey([stationId, l.line, l.at, amount, l.batteryOut, l.batteryIn, l.customerName, l.plate, l.mmRef])}`,
          at: l.at,
          staffId: person?.userId ?? null,
          batteryTypeId: type?.batteryTypeId ?? null,
          customerType: "cash",
          customerName: l.customerName,
          plate: l.plate,
          payment: l.mmRef ? "mobile_money" : "cash",
          mmNetwork: l.mmRef ? (l.mmNetwork ?? "tmoney") : null,
          mmRef: l.mmRef,
          amountXof: amount,
          batteryOut: l.batteryOut,
          batteryIn: l.batteryIn,
          updateCounter: true,
        };
        const checked = checkPastSwap(input, now);
        if (!checked.ok) return { src: l, input: null, status: "error", note: errorText(checked.error), staffLabel };
        // Already in the history: same minute, same sum, same battery handed out.
        const minute = l.at.slice(0, 16);
        const present = existing.some(
          (s) => s.createdAt.slice(0, 16) === minute && s.amountXof === amount && (s.batteryOut ?? "") === (checked.swap.batteryOut ?? ""),
        );
        if (present) return { src: l, input: null, status: "present", note: x.present, staffLabel };
        return { src: l, input, status: "ready", note: notes.join(" ") || null, staffLabel };
      });
      setDone(false);
      setProgress(null);
      setPlan({ file: file.name, lines });
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function importAll() {
    if (!plan) return;
    if (done || !plan.lines.some((l) => l.status === "ready")) return close();
    const lines = [...plan.lines];
    let count = 0;
    setProgress(0);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.status !== "ready" || !l.input) continue;
      try {
        await backend.addPastSwap(stationId, { ...l.input, updateCounter });
        lines[i] = { ...l, status: "added", note: null };
      } catch (err) {
        lines[i] = { ...l, status: "failed", note: errorMessage(err) };
      }
      count++;
      setProgress(count);
      setPlan({ ...plan, lines: [...lines] });
    }
    setProgress(null);
    setDone(true);
    onImported();
  }

  function close() {
    setPlan(null);
    setDone(false);
    setProgress(null);
  }

  const counts = (s: Status) => plan?.lines.filter((l) => l.status === s).length ?? 0;
  const ready = counts("ready");
  const tones: Record<Status, "green" | "neutral" | "red" | "blue" | "amber"> = { ready: "green", present: "neutral", other: "neutral", error: "red", added: "blue", failed: "red" };
  const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={reading} onClick={() => fileRef.current?.click()}>
          {reading ? x.reading : x.button}
        </Button>
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pick(f);
          }}
        />
        <span className="text-xs text-gp-muted">{x.hint}</span>
      </div>
      {message && (
        <p role="status" className="text-sm text-red-700 dark:text-red-300">
          {message}
        </p>
      )}
      {plan && (
        <ConfirmSheet
          open
          title={x.title}
          confirmLabel={done || ready === 0 ? x.close : progress !== null ? format(x.adding, { n: progress, total: ready + counts("added") + counts("failed") }) : format(x.confirm, { n: ready })}
          busy={progress !== null}
          onConfirm={() => void importAll()}
          onCancel={close}
        >
          <div className="space-y-3 text-sm">
            <p className="break-all text-gp-muted">{plan.file}</p>
            <p>
              {done
                ? format(x.result, { added: counts("added"), failed: counts("failed") })
                : format(x.summary, { ready, present: counts("present"), errors: counts("error") }) + (counts("other") ? ` ${format(x.otherCount, { n: counts("other") })}` : "")}
            </p>
            {!done && ready > 0 && (
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1 size-4" checked={updateCounter} onChange={(e) => setUpdateCounter(e.target.checked)} />
                <span>
                  {t.owner.history.add.updateCounter}
                  <span className="block text-xs text-gp-muted">{t.owner.history.add.updateCounterHint}</span>
                </span>
              </label>
            )}
            <ul className="max-h-[45vh] divide-y divide-gp-border overflow-y-auto rounded-xl border border-gp-border">
              {plan.lines.map((l) => (
                <li key={l.src.line} className="space-y-0.5 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="tabular-nums">
                      <span className="text-gp-muted">{format(x.line, { n: l.src.line })}</span> · {l.src.at ? dm(l.src.at) : "–"}
                    </span>
                    <Badge tone={tones[l.status]}>{x.status[l.status]}</Badge>
                  </div>
                  <div className="text-xs text-gp-muted">
                    {[
                      l.input ? xof(l.input.amountXof) : l.src.amountXof != null ? xof(l.src.amountXof) : null,
                      l.src.customerName ?? l.src.plate,
                      [l.src.batteryOut ? `↑ ${l.src.batteryOut}` : null, l.src.batteryIn ? `↓ ${l.src.batteryIn}` : null].filter(Boolean).join("  ") || null,
                      l.src.mmRef ? `MM ${l.src.mmRef}` : null,
                      l.staffLabel,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  {l.note && <div className={`text-xs ${l.status === "error" || l.status === "failed" ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-200"}`}>{l.note}</div>}
                </li>
              ))}
            </ul>
          </div>
        </ConfirmSheet>
      )}
    </>
  );
}
