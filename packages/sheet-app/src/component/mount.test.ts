import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { metrics, SpanStatusCode, trace } from "@opentelemetry/api";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeHost, type FakeElement } from "../../test/fake-page.ts";
import { mountSheet, type SheetMount, type SheetMountInput } from "./mount.ts";
import type { SheetProps, SheetRows } from "./model.ts";
import { SHEET_ATTRIBUTES, SHEET_METRICS, SHEET_RENDER_SPAN, SHEET_SCOPE } from "./telemetry.ts";

const PROPS: SheetProps = { label: "Order", columns: [{ name: "Item" }, { name: "Qty", total: "SUM(all.Qty)" }, { name: "Price" }, { name: "Cost", formula: "Qty * Price", total: "SUM(all.Cost)" }] };
const rowsOf = (n: number, price = 2): SheetRows => ({ rows: Array.from({ length: n }, (_, i) => ({ Item: `Part ${i}`, Qty: i, Price: price })) });

interface Page {
  readonly host: FakeElement;
  readonly sheet: SheetMount;
  readonly events: unknown[][];
  /** The text of a cell. The row -1 is the total row. */
  readonly cell: (row: number, column: number) => FakeElement;
}

function mount(props: SheetProps | undefined, rows: SheetRows | undefined, more: Partial<SheetMountInput> = {}): Page {
  const host = fakeHost();
  const events: unknown[][] = [];
  const sheet = mountSheet(host as unknown as HTMLElement, { props, rows, theme: "light", emit: (...event) => events.push(event), ...more });
  const cell = (row: number, column: number): FakeElement => {
    const line = row < 0 ? host.all("vex-sheet-total")[0] : host.all("vex-sheet-row")[row];
    const found = line?.all("vex-sheet-cell")[column];
    if (found === undefined) throw new Error(`The sheet has no cell ${row}, ${column}.`);
    return found;
  };
  return { host, sheet, events, cell };
}

/** This function writes `text` in a cell, as a person does it with the keyboard. */
function write(page: Page, row: number, column: number, text: string, key = "Enter"): void {
  const cell = page.cell(row, column);
  cell.focus();
  cell.fire("keydown", { key: "Enter" });
  const input = cell.all("vex-sheet-input")[0];
  if (input === undefined) throw new Error("The cell has no editor.");
  input.value = text;
  input.fire("keydown", { key });
}

describe("mountSheet", () => {
  it("draws 1,000 rows with their formulas and the total row", () => {
    const { host, cell } = mount(PROPS, rowsOf(1000));
    expect(host.all("vex-sheet-row")).toHaveLength(1000);
    expect(host.all("vex-sheet-column").map((c) => c.textContent)).toEqual(["Item", "Qty", "Price", "Cost"]);
    expect(cell(999, 3).textContent).toBe("1,998");
    expect(cell(-1, 3).textContent).toBe("999,000");
    expect(cell(-1, 0).textContent).toBe("");
    expect(host.all("vex-sheet-summary")[0]?.textContent).toBe("1,000 rows, 4 columns");
  });

  it("takes new rows with no new mount: the elements of the page stay", () => {
    const { host, sheet, cell, events } = mount(PROPS, rowsOf(1000));
    const table = host.all("vex-sheet-table")[0];
    const kept = cell(3, 3);
    sheet.update(rowsOf(1200, 3));
    expect(host.children).toHaveLength(1);
    expect(host.all("vex-sheet-table")).toEqual([table]);
    expect(cell(3, 3)).toBe(kept);
    expect(kept.textContent).toBe("9");
    expect(host.all("vex-sheet-row")).toHaveLength(1200);
    expect(cell(1199, 0).textContent).toBe("Part 1199");
    sheet.update(rowsOf(2));
    expect(host.all("vex-sheet-row")).toHaveLength(2);
    expect(cell(-1, 3).textContent).toBe("2");
    sheet.update(null);
    expect(host.all("vex-sheet-summary")[0]?.textContent).toBe("No rows, 4 columns");
    expect(events).toEqual([]);
  });

  it("writes only the cells that are different", () => {
    const { sheet, cell } = mount(PROPS, rowsOf(5));
    const writes = [cell(0, 0), cell(4, 0), cell(4, 3)].map((el) => vi.spyOn(el, "textContent", "set"));
    sheet.update(rowsOf(5, 3));
    expect(writes.map((w) => w.mock.calls.length)).toEqual([0, 0, 1]);
  });

  it("shows new props, keeps the props with no new ones, and gives an absent prop its default again", () => {
    const { host, sheet } = mount(PROPS, rowsOf(2));
    const heads = (): string[] => host.all("vex-sheet-column").map((c) => c.textContent);
    sheet.update(rowsOf(3));
    expect(heads()).toEqual(["Item", "Qty", "Price", "Cost"]);
    sheet.update(rowsOf(3), { columns: [{ name: "Qty", title: "Count" }] });
    expect(heads()).toEqual(["Count"]);
    expect(host.all("vex-sheet-title")[0]?.textContent).toBe("Sheet");
    expect(host.all("vex-sheet-total")).toHaveLength(0);
    expect(host.all("vex-sheet-row")).toHaveLength(3);
  });

  it("gives one event for each changed cell of an edit, with the edited cell first", () => {
    const page = mount(PROPS, rowsOf(1000));
    write(page, 5, 1, "7");
    expect(page.events).toEqual([
      ["change", { row: 5, column: "Qty", cause: "edit", value: 7 }],
      ["change", { row: 5, column: "Cost", cause: "formula", value: 14 }],
      ["change", { row: null, column: "Qty", cause: "formula", value: 499_502 }],
      ["change", { row: null, column: "Cost", cause: "formula", value: 999_004 }],
    ]);
    expect(page.cell(5, 3).textContent).toBe("14");
  });

  it("gives no event for the same text, for Escape and for a formula cell", () => {
    const page = mount(PROPS, rowsOf(3));
    write(page, 1, 1, "1");
    write(page, 1, 1, "9", "Escape");
    expect(page.cell(1, 1).textContent).toBe("1");
    page.cell(1, 3).focus();
    page.cell(1, 3).fire("keydown", { key: "Enter" });
    expect(page.host.all("vex-sheet-input")).toEqual([]);
    expect(page.events).toEqual([]);
  });

  it("lets the host update or destroy the sheet in the handler of an event", () => {
    const seen: unknown[] = [];
    const page: Page = mount(PROPS, rowsOf(3), {
      emit: (_event, payload) => {
        seen.push(payload);
        page.sheet.destroy();
        page.sheet.update(rowsOf(9));
      },
    });
    write(page, 1, 1, "8");
    expect(seen).toHaveLength(1);
    expect(page.host.children).toEqual([]);
  });

  it("shows the error of a wrong formula in its cells and in the note of the active cell", () => {
    const { host, cell } = mount({ columns: [{ name: "Qty" }, { name: "Bad", formula: "Qty *", total: "Nope" }] }, rowsOf(2));
    for (const row of [0, 1, -1]) {
      expect(cell(row, 1).textContent).toBe("#VALUE!");
      expect(cell(row, 1).getAttribute("aria-invalid")).toBe("true");
    }
    expect(cell(0, 1).getAttribute("title")).toContain('the formula of "Bad" has an error');
    expect(cell(0, 0).getAttribute("aria-invalid")).toBeNull();
    cell(-1, 1).focus();
    expect(host.all("vex-sheet-note")[0]?.textContent).toMatch(/^#VALUE! .*Nope/);
    expect(host.all("vex-sheet-summary")[0]?.textContent).toBe("2 rows, 2 columns, 3 cells with an error");
  });

  it("shows the error of a wrong text, and removes it after a correct text", () => {
    const page = mount(PROPS, rowsOf(3));
    write(page, 1, 1, "many");
    expect(page.cell(1, 1).textContent).toBe("#VALUE!");
    expect(page.cell(1, 1).getAttribute("title")).toContain('"many" is not a number');
    expect(page.events[0]).toEqual(["change", { row: 1, column: "Qty", cause: "edit", value: "many", error: "#VALUE!" }]);
    write(page, 1, 1, "4");
    expect(page.cell(1, 1).textContent).toBe("4");
    expect(page.cell(1, 1).getAttribute("title")).toBeNull();
    expect(page.cell(1, 1).getAttribute("aria-invalid")).toBeNull();
  });

  it("moves with the keys, and has one cell in the tab order", () => {
    const { host, cell } = mount(PROPS, rowsOf(3));
    const active = (): FakeElement | null => host.ownerDocument.activeElement;
    const press = (key: string): void => active()?.fire("keydown", { key });
    cell(0, 0).focus();
    press("ArrowUp");
    press("ArrowRight");
    press("ArrowDown");
    expect(active()).toBe(cell(1, 1));
    press("End");
    expect(active()).toBe(cell(1, 3));
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    expect(active()).toBe(cell(-1, 3));
    expect(host.all("vex-sheet-note")[0]?.textContent).toBe("Cost = SUM(all.Cost)");
    press("ArrowUp");
    expect(active()).toBe(cell(2, 3));
    expect(host.all("vex-sheet-cell").filter((c) => c.getAttribute("tabindex") === "0")).toEqual([cell(2, 3)]);
  });

  it("opens the editor with the second click and with a character, and Tab writes and goes on", () => {
    const page = mount(PROPS, rowsOf(3));
    const cell = page.cell(1, 1);
    cell.click();
    expect(cell.all("vex-sheet-input")).toEqual([]);
    cell.click();
    expect(cell.all("vex-sheet-input")[0]?.value).toBe("1");
    page.cell(0, 0).focus();
    expect(cell.textContent).toBe("1");
    cell.focus();
    cell.fire("keydown", { key: "8" });
    const input = cell.all("vex-sheet-input")[0];
    expect(input?.value).toBe("8");
    input?.fire("keydown", { key: "Tab" });
    expect(page.events[0]).toEqual(["change", { row: 1, column: "Qty", cause: "edit", value: 8 }]);
    expect(page.host.ownerDocument.activeElement).toBe(page.cell(1, 2));
  });

  it("keeps an open editor when new rows come, and closes it when its row goes", () => {
    const page = mount(PROPS, rowsOf(3));
    const cell = page.cell(2, 1);
    cell.focus();
    cell.fire("keydown", { key: "5" });
    page.sheet.update(rowsOf(4, 3));
    expect(cell.all("vex-sheet-input")[0]?.value).toBe("5");
    page.sheet.update(rowsOf(1));
    expect(page.host.all("vex-sheet-input")).toEqual([]);
    expect(page.events).toEqual([]);
  });

  it("has no editor when the prop editable is false", () => {
    const page = mount({ ...PROPS, editable: false }, rowsOf(1));
    page.cell(0, 1).focus();
    for (const key of ["Enter", "5", "Delete"]) page.cell(0, 1).fire("keydown", { key });
    expect(page.host.all("vex-sheet-input")).toEqual([]);
    expect(page.host.all("vex-sheet-table")[0]?.getAttribute("aria-readonly")).toBe("true");
    expect(page.events).toEqual([]);
  });

  it("gives one warning when formulas do not compile, with no text of the sheet", () => {
    const warn = vi.fn<(message: string, attributes: Readonly<Record<string, string>>) => void>();
    const { sheet } = mount({ columns: [{ name: "Secret", formula: "Hidden *" }] }, rowsOf(2), { logger: { warn } });
    sheet.update(rowsOf(3));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[1]).toEqual({ "vex.sheet.cause": "create", "vex.sheet.formulas": "1" });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Secret|Hidden/);
  });
});

const telemetry = (): NonNullable<SheetMountInput["telemetry"]> => ({ tracer: trace.getTracer(SHEET_SCOPE), meter: metrics.getMeter(SHEET_SCOPE) });
const broken = (): never => {
  throw new Error("no");
};

describe("the telemetry of mountSheet", () => {
  const capture = captureTelemetry();
  let unregister: (() => void) | undefined;
  beforeAll(() => {
    unregister = capture.register();
  });
  beforeEach(() => capture.reset());
  afterAll(async () => {
    unregister?.();
    await capture.shutdown();
  });
  it("records one span and one point of each metric for each render", async () => {
    const page = mount(PROPS, rowsOf(1000), { telemetry: telemetry() });
    page.sheet.update(rowsOf(3));
    write(page, 1, 1, "many");
    page.sheet.update({ rows: [] });
    const spans = await capture.spans();
    expect(spans.map((s) => s.name)).toEqual(Array.from({ length: 4 }, () => SHEET_RENDER_SPAN));
    expect(spans.map((s) => s.attributes)).toEqual([
      { [SHEET_ATTRIBUTES.cause]: "create", [SHEET_ATTRIBUTES.state]: "ready", [SHEET_ATTRIBUTES.rows]: 1000, [SHEET_ATTRIBUTES.errors]: 0 },
      { [SHEET_ATTRIBUTES.cause]: "data", [SHEET_ATTRIBUTES.state]: "ready", [SHEET_ATTRIBUTES.rows]: 3, [SHEET_ATTRIBUTES.errors]: 0 },
      { [SHEET_ATTRIBUTES.cause]: "edit", [SHEET_ATTRIBUTES.state]: "fault", [SHEET_ATTRIBUTES.rows]: 3, [SHEET_ATTRIBUTES.errors]: 4 },
      { [SHEET_ATTRIBUTES.cause]: "data", [SHEET_ATTRIBUTES.state]: "empty", [SHEET_ATTRIBUTES.rows]: 0, [SHEET_ATTRIBUTES.errors]: 0 },
    ]);
    const points = await capture.metricPoints();
    for (const name of Object.values(SHEET_METRICS)) {
      expect(points.filter((p) => p.name === name).map((p) => p.attributes)).toEqual(expect.arrayContaining(spans.map((s) => ({ [SHEET_ATTRIBUTES.cause]: s.attributes[SHEET_ATTRIBUTES.cause], [SHEET_ATTRIBUTES.state]: s.attributes[SHEET_ATTRIBUTES.state] }))));
    }
  });

  it("has no text of the sheet in a signal", async () => {
    mount({ label: "Secret label", columns: [{ name: "Secret", formula: "Hidden *" }] }, { rows: [{ Secret: "Private value" }] }, { telemetry: telemetry() });
    const text = JSON.stringify([(await capture.spans()).map((s) => [s.name, s.attributes, s.events, s.status]), await capture.metricPoints()]);
    expect(text).toContain(SHEET_RENDER_SPAN);
    expect(text).not.toMatch(/Secret|Hidden|Private/);
  });

  it("records a render that throws, gives the error to the host, and leaves the element empty", async () => {
    const host = fakeHost();
    const rows: SheetRows = {
      get rows(): SheetRows["rows"] {
        throw new TypeError("Private value");
      },
    };
    expect(() => mountSheet(host as unknown as HTMLElement, { rows, theme: "dark", emit: () => undefined, telemetry: telemetry() })).toThrow("Private value");
    expect(host.children).toEqual([]);
    const [span] = await capture.spans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes[SHEET_ATTRIBUTES.error]).toBe("TypeError");
    expect(JSON.stringify([span?.attributes, span?.events, span?.status])).not.toContain("Private");
  });

  it("draws with no telemetry, and with telemetry that throws", async () => {
    expect(mount(PROPS, rowsOf(2)).cell(1, 3).textContent).toBe("2");
    expect(mount(PROPS, rowsOf(2), { telemetry: { tracer: { startSpan: broken }, meter: { createCounter: broken, createHistogram: broken } } }).cell(1, 3).textContent).toBe("2");
    expect(await capture.spans()).toEqual([]);
  });
});
