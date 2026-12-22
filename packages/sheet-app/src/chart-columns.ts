/**
 * The columns that a chart can draw, and the first chart of a document. The button of the chart needs only this module.
 * The drawing and its data (`chart.ts`) load when the document has a chart, so a sheet without a chart loads less.
 */
import { LocalDate, Vec2 } from "@mark1russell7/vex-domains";
import type { ChartSpec, SheetDoc } from "./doc.ts";
import type { Evaluation } from "./engine.ts";

/** The kind of a series: a line of numbers, or a path of vectors. */
export type SeriesKind = "line" | "path";

/** A column that a chart can draw. */
export interface ChartColumn {
  readonly id: string;
  readonly name: string;
  readonly kind: SeriesKind;
}

/** This function gives the kind of a column from its first value: a number gives a line, and a vector gives a path. */
export function seriesKind(doc: SheetDoc, ev: Evaluation, column: string): SeriesKind | undefined {
  for (const r of doc.rows) {
    const res = ev.cell(r.id, column);
    if (res?.ok !== true) continue;
    if (typeof res.value === "number") return "line";
    return res.value instanceof Vec2 ? "path" : undefined;
  }
  return undefined;
}

/** This function gives the columns that a chart can draw, in the order of the document. */
export function chartColumns(doc: SheetDoc, ev: Evaluation): readonly ChartColumn[] {
  return doc.columns.flatMap((c) => {
    const kind = seriesKind(doc, ev, c.id);
    return kind === undefined ? [] : [{ id: c.id, name: c.name, kind }];
  });
}

/** A column that the horizontal axis can use: a column of numbers or a column of dates. */
export interface AxisColumn {
  readonly id: string;
  readonly name: string;
  readonly dates: boolean;
}

/** This function gives the columns that the horizontal axis can use, in the order of the document. */
export function axisColumns(doc: SheetDoc, ev: Evaluation): readonly AxisColumn[] {
  return doc.columns.flatMap((c) => {
    const first = doc.rows.map((r) => ev.cell(r.id, c.id)).find((r) => r?.ok === true);
    const v = first?.ok === true ? first.value : undefined;
    return typeof v === "number" || v instanceof LocalDate ? [{ id: c.id, name: c.name, dates: v instanceof LocalDate }] : [];
  });
}

/** This function gives a first chart for a document: the first formula column that a chart can draw, over the rows. */
export function defaultChart(doc: SheetDoc, ev: Evaluation): ChartSpec {
  const all = chartColumns(doc, ev);
  const formulas = new Set(doc.columns.filter((c) => c.kind === "formula").map((c) => c.id));
  const first = all.find((c) => formulas.has(c.id)) ?? all[0];
  return { x: null, series: first === undefined ? [] : [first.id] };
}
