/**
 * The view of the sheet component: a table in the DOM with no framework. It keeps the elements of the cells, and a new
 * model changes only the cells that are different. A person moves with the arrow keys and edits a cell in its place.
 */
import { formatValue } from "../values.ts";
import { canEdit, inputText, type SheetCell, type SheetModel } from "./model.ts";

/** The options of the view. */
export interface SheetViewOptions {
  readonly theme: "light" | "dark";
  /** This function gets the new text of a cell after an edit of a person. */
  readonly onEdit: (row: number, column: number, text: string) => void;
}

/** The view of a sheet in the element of a host. */
export interface SheetView {
  /** This function shows a model. */
  show(model: SheetModel): void;
  /** This function removes the sheet from the page. */
  dispose(): void;
}

/** The position of a cell. The total row has `null` as its row. */
interface Position {
  readonly row: number | null;
  readonly column: number;
}

/** An element of a cell, and the cell that it shows. */
interface Slot {
  readonly el: HTMLElement;
  shown: SheetCell | undefined;
}

const count = (n: number, one: string): string => `${formatValue(n)} ${one}${n === 1 ? "" : "s"}`;

/** This function puts an empty sheet in `host`. The function `show` fills it. */
export function createSheetView(host: HTMLElement, options: SheetViewOptions): SheetView {
  const page = host.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string): HTMLElementTagNameMap[K] => {
    const el = page.createElement(tag);
    el.className = name;
    return el;
  };
  const root = make("section", "vex-sheet");
  root.setAttribute("data-theme", options.theme);
  const title = make("p", "vex-sheet-title");
  const scroll = make("div", "vex-sheet-scroll");
  const table = make("table", "vex-sheet-table");
  table.setAttribute("role", "grid");
  const head = make("thead", "vex-sheet-head");
  const body = make("tbody", "vex-sheet-body");
  const foot = make("tfoot", "vex-sheet-foot");
  const summary = make("p", "vex-sheet-summary");
  const note = make("p", "vex-sheet-note");
  note.setAttribute("role", "status");
  table.append(head, body, foot);
  scroll.append(table);
  root.append(title, scroll, summary, note);

  let model: SheetModel | undefined;
  let layout = "";
  let lines: { readonly el: HTMLElement; readonly slots: readonly Slot[] }[] = [];
  let totals: readonly Slot[] = [];
  const places = new WeakMap<object, Position>();
  let active: Position | undefined;
  let editing: { readonly at: Position; readonly input: HTMLInputElement } | undefined;
  let pressed: Position | undefined;

  const isAt = (a: Position | undefined, b: Position | undefined): boolean => a !== undefined && a.row === b?.row && a.column === b.column;
  const slotOf = (at: Position | undefined): Slot | undefined => (at === undefined ? undefined : at.row === null ? totals[at.column] : lines[at.row]?.slots[at.column]);

  const paint = (slot: Slot, cell: SheetCell | undefined, open: boolean): void => {
    const { el, shown } = slot;
    if (shown !== undefined && shown.text === cell?.text && shown.value === cell.value && shown.error?.message === cell.error?.message) return;
    slot.shown = cell;
    // The input of an open editor stays. The text comes when the editor closes.
    if (!open) el.textContent = cell?.text ?? "";
    el.className = `vex-sheet-cell${typeof cell?.value === "number" ? " vex-sheet-number" : ""}${cell?.error === undefined ? "" : " vex-sheet-error"}`;
    if (cell?.error === undefined) {
      el.removeAttribute("title");
      el.removeAttribute("aria-invalid");
    } else {
      el.setAttribute("title", cell.error.message);
      el.setAttribute("aria-invalid", "true");
    }
  };

  /** This function makes one row: its head, and one empty cell for each column. */
  const line = (name: string, row: number | null, columns: number): { readonly el: HTMLElement; readonly slots: readonly Slot[] } => {
    const el = make("tr", row === null ? "vex-sheet-total" : "vex-sheet-row");
    const first = make("th", "vex-sheet-index");
    first.setAttribute("scope", "row");
    first.textContent = name;
    const slots = Array.from({ length: columns }, (_, column): Slot => {
      const cell = make("td", "vex-sheet-cell");
      cell.setAttribute("tabindex", "-1");
      places.set(cell, { row, column });
      return { el: cell, shown: undefined };
    });
    el.append(first, ...slots.map((s) => s.el));
    return { el, slots };
  };

  /** This function writes the note of the active cell: its error, or else the formula that gives its value. */
  const describe = (): void => {
    const at = active;
    const column = at === undefined ? undefined : model?.columns[at.column];
    const error = slotOf(at)?.shown?.error;
    const formula = at?.row === null ? column?.total : column?.formula;
    const text = error !== undefined ? `${error.code} ${error.message}` : formula === undefined ? "" : `${column?.title ?? ""} = ${formula.replace(/^\s*=\s*/, "")}`;
    if (note.textContent !== text) note.textContent = text;
  };

  const select = (at: Position, focus: boolean): void => {
    const slot = slotOf(at);
    if (slot === undefined) return;
    slotOf(active)?.el.setAttribute("tabindex", "-1");
    active = at;
    slot.el.setAttribute("tabindex", "0");
    if (focus) slot.el.focus();
  };

  const move = (rows: number, columns: number): void => {
    if (active === undefined || model === undefined) return;
    const last = lines.length - 1 + (totals.length > 0 ? 1 : 0);
    const row = Math.min(last, Math.max(0, (active.row ?? lines.length) + rows));
    const column = Math.min(model.columns.length - 1, Math.max(0, active.column + columns));
    select({ row: row === lines.length ? null : row, column }, true);
    describe();
  };

  const close = (commit: boolean): void => {
    const open = editing;
    if (open === undefined) return;
    // The removal of an input with the focus sends `focusout`, so the editor closes first.
    editing = undefined;
    const slot = slotOf(open.at);
    if (slot !== undefined) slot.el.textContent = slot.shown?.text ?? "";
    const { row, column } = open.at;
    if (commit && row !== null && model !== undefined && open.input.value !== inputText(model, row, column)) options.onEdit(row, column, open.input.value);
  };

  const open = (draft?: string): void => {
    const at = active;
    const slot = slotOf(at);
    if (at === undefined || at.row === null || slot === undefined || model === undefined || !canEdit(model, at.column)) return;
    const input = make("input", "vex-sheet-input");
    input.value = draft ?? inputText(model, at.row, at.column);
    input.setAttribute("aria-label", `${model.columns[at.column]?.title ?? ""}, row ${at.row + 1}`);
    editing = { at, input };
    slot.el.replaceChildren(input);
    input.focus();
    if (draft === undefined) input.select();
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    const steps: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Home: [0, -Infinity], End: [0, Infinity] };
    if (editing !== undefined) {
      if (event.key !== "Enter" && event.key !== "Tab" && event.key !== "Escape") return;
      event.preventDefault();
      close(event.key !== "Escape");
      move(event.key === "Enter" ? 1 : 0, event.key === "Tab" ? (event.shiftKey ? -1 : 1) : 0);
      return;
    }
    const step = steps[event.key];
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (step !== undefined) move(step[0], step[1]);
    else if (event.key === "Enter" || event.key === "F2") open();
    else if (event.key === "Delete" || event.key === "Backspace") {
      if (active === undefined || active.row === null || model === undefined || !canEdit(model, active.column)) return;
      if (inputText(model, active.row, active.column) !== "") options.onEdit(active.row, active.column, "");
    } else if (event.key.length === 1 && event.key !== " ") open(event.key);
    else return;
    event.preventDefault();
  };

  const placeOf = (event: Event): Position | undefined => (event.target === null ? undefined : places.get(event.target));
  table.addEventListener("keydown", onKey);
  table.addEventListener("focusin", (event) => {
    const at = placeOf(event);
    if (at === undefined) return;
    select(at, false);
    describe();
  });
  table.addEventListener("focusout", (event) => {
    if (event.target === editing?.input) close(true);
  });
  // A click on the active cell opens its editor. The focus moves before the click, so the press keeps the state.
  table.addEventListener("mousedown", (event) => {
    const at = placeOf(event);
    pressed = isAt(active, at) && page.activeElement === slotOf(at)?.el ? at : undefined;
  });
  table.addEventListener("click", (event) => {
    const at = placeOf(event);
    if (at === undefined) return;
    if (isAt(pressed, at)) open();
    else select(at, true);
  });

  host.append(root);

  return {
    show(next) {
      const wide = next.columns.length;
      const key = JSON.stringify([next.columns.map((c) => [c.name, c.title]), next.totals === undefined]);
      if (key !== layout) {
        close(false);
        layout = key;
        const heads = make("tr", "vex-sheet-heads");
        const corner = make("th", "vex-sheet-index");
        corner.setAttribute("scope", "col");
        corner.textContent = "#";
        heads.append(
          corner,
          ...next.columns.map((c) => {
            const cell = make("th", "vex-sheet-column");
            cell.setAttribute("scope", "col");
            cell.textContent = c.title;
            return cell;
          }),
        );
        head.replaceChildren(heads);
        body.replaceChildren();
        lines = [];
        const total = next.totals === undefined ? undefined : line("Total", null, wide);
        totals = total?.slots ?? [];
        foot.replaceChildren(...(total === undefined ? [] : [total.el]));
        active = undefined;
      }
      if (editing?.at.row !== undefined && editing.at.row !== null && editing.at.row >= next.cells.length) close(false);
      model = next;
      const focused = active !== undefined && page.activeElement === slotOf(active)?.el;
      for (const gone of lines.splice(next.cells.length)) gone.el.remove();
      const added = next.cells.slice(lines.length).map((_, i) => line(String(lines.length + i + 1), lines.length + i, wide));
      lines.push(...added);
      const show = (slots: readonly Slot[], cells: readonly (SheetCell | undefined)[], row: number | null): void => {
        for (const [column, slot] of slots.entries()) paint(slot, cells[column], isAt(editing?.at, { row, column }));
      };
      for (const [row, l] of lines.entries()) show(l.slots, next.cells[row] ?? [], row);
      show(totals, next.totals ?? [], null);
      // The new rows go into the page one time, with their text.
      body.append(...added.map((l) => l.el));

      if (slotOf(active) === undefined) {
        const row = lines.length === 0 ? null : Math.min(active?.row ?? 0, lines.length - 1);
        active = undefined;
        select({ row, column: 0 }, focused);
      }
      title.textContent = next.label;
      table.setAttribute("aria-label", next.label);
      table.setAttribute("aria-readonly", String(!next.editable));
      summary.textContent = `${lines.length === 0 ? "No rows" : count(lines.length, "row")}, ${count(wide, "column")}${next.errors === 0 ? "" : `, ${count(next.errors, "cell")} with an error`}`;
      describe();
    },
    dispose() {
      editing = undefined;
      root.remove();
    },
  };
}
