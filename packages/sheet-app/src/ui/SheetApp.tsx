/**
 * The sheet app. It keeps the history of the book, the selection, the view and the draft of a formula. The draft
 * changes the results as you type, and the history gets the formula when the edit ends. The app takes the formula
 * compiler as a property, so it depends only on the contract of the compiler.
 *
 * A book has one or more tables, and the screen shows one of them. Each edit changes the table on the screen.
 */
import type { Expr } from "@mark1russell7/vex";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { activeOf, addTable, bookOf, removeTable, showTable, withActive, type Book } from "../book.ts";
import { defaultChart } from "../chart-columns.ts";
import type * as Csv from "../csv.ts";
import { addColumn, addRow, cellFormulaOf, cellTextOf, convertColumn, deleteColumn, deleteRow, emptyDoc, freeLetter, indentRow, moveColumn, moveRow, outdentRow, setCellFormula, setCellText, setChart, updateColumn, type SheetDoc, type ValueType } from "../doc.ts";
import { evaluateBook, type Compiler } from "../engine.ts";
import { EXAMPLES, exampleBook } from "../examples.ts";
import { commit, historyOf, redo, undo, type History } from "../history.ts";
import { decodeShare, encodeShare, exportJson, importJson, loadLocal, saveLocal } from "../io.ts";
import { PLAIN_VIEW, visibleRows, type View } from "../view.ts";
import type { ChartProps } from "./Chart.tsx";
import { FormulaEditor } from "./FormulaEditor.tsx";
import { Grid, type CellRef } from "./Grid.tsx";
import { Inspector, type RowAction } from "./Inspector.tsx";

/** The program of a formula as a Vex chain. */
function VexChain({ expr, textOf }: { readonly expr: Expr; readonly textOf: Compiler["toVexChain"] }): ReactElement {
  const [text, setText] = useState("");
  useEffect(() => {
    let shown = true;
    const show = async (): Promise<void> => {
      let next = "The chain did not load. Load the page again to see it.";
      try {
        next = await textOf(expr);
      } catch {
        // The text above tells the reader. The sheet still works.
      }
      // The reader can change the formula before its text arrives. Then only the text of the new formula shows.
      if (shown) setText(next);
    };
    void show();
    return () => {
      shown = false;
    };
  }, [expr, textOf]);
  return (
    <pre className="vs-vex" aria-label="The formula as a Vex chain" tabIndex={0}>
      {text}
    </pre>
  );
}

/** The place of the chart when its code did not load, for example because the network failed. The sheet still works. */
function NoChart(): ReactElement {
  return (
    <section className="vs-chart" aria-label="The chart">
      <p className="vs-chart-empty">The chart did not load. Load the page again to see it.</p>
    </section>
  );
}

/** The chart. Its code loads when a document with a chart is on the screen, so the first load of the page is smaller. */
const Chart = lazy(async (): Promise<{ readonly default: (props: ChartProps) => ReactElement }> => {
  try {
    return { default: (await import("./Chart.tsx")).Chart };
  } catch {
    return { default: NoChart };
  }
});

/** The properties of the app. */
export interface SheetAppProps {
  readonly compiler: Compiler;
  /** The address of the documentation, for the link in the bar. */
  readonly docsHref?: string;
}

/** A link in the address that names a document. */
const LINK = /#(example|sheet)=/;

/** This function gives the document with a draft formula: the formula of a column, or the own formula of a cell. */
const withDraft = (doc: SheetDoc, draft: { readonly col: string; readonly row: string | null; readonly text: string }): SheetDoc =>
  draft.row === null ? updateColumn(doc, draft.col, { formula: draft.text }) : setCellFormula(doc, draft.row, draft.col, draft.text);

const firstCell = (doc: SheetDoc): CellRef => ({ row: doc.rows[0]?.id ?? "", col: doc.columns[0]?.id ?? "" });

/** This function gives a file to the user. */
function download(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The sheet app. */
export function SheetApp(props: SheetAppProps): ReactElement {
  const { compiler } = props;
  const [hist, setHist] = useState<History>(() => historyOf(loadLocal() ?? (EXAMPLES[0] === undefined ? bookOf(emptyDoc()) : exampleBook(EXAMPLES[0]))));
  const book = hist.present;
  const doc = activeOf(book);
  const [sel, setSel] = useState<CellRef>(() => firstCell(doc));
  const [editing, setEditing] = useState<(CellRef & { readonly text: string }) | undefined>(undefined);
  // The draft of a formula: the formula of a column (`row` is `null`), or the own formula of one cell.
  const [draft, setDraft] = useState<{ readonly col: string; readonly row: string | null; readonly text: string } | undefined>(undefined);
  const [view, setView] = useState<View>(PLAIN_VIEW);
  const [showVex, setShowVex] = useState(false);
  const [note, setNote] = useState("");
  // On a narrow screen the inspector is closed at the start, so the grid has the space. A wide screen always shows it.
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  // An edit changes the table on the screen. A change of the tables of the book changes the book.
  const apply = useCallback((f: (d: SheetDoc) => SheetDoc): void => setHist((h) => commit(h, withActive(h.present, f))), []);
  const applyBook = (f: (b: Book) => Book): void => {
    setHist((h) => commit(h, f(h.present)));
    setSel({ row: "", col: "" });
    setView(PLAIN_VIEW);
    setDraft(undefined);
    setEditing(undefined);
  };
  const load = (b: Book, message: string): void => {
    setHist((h) => commit(h, b));
    setSel(firstCell(activeOf(b)));
    setView(PLAIN_VIEW);
    setNote(message);
  };
  // A tab shows another table. It is not a change of the document, so undo does not go back to the last table.
  const showTab = (i: number): void => {
    setHist((h) => ({ ...h, present: showTable(h.present, i) }));
    setSel({ row: "", col: "" });
    setView(PLAIN_VIEW);
    setDraft(undefined);
    setEditing(undefined);
  };

  // The book of the link in the address. The link stays in the address while the book is the one of the link. This is
  // state and not a ref, because a ref shows a new link to the effect of an old render (V-083).
  const [linked, setLinked] = useState<Book | undefined>(undefined);

  // The browser keeps the document, so a new visit opens it again. After a change, the link in the address names an
  // old document. Thus the app removes the link, and a reload opens the changed document. This effect comes before
  // the effect that reads the link, because React starts the effects in this order.
  useEffect(() => {
    saveLocal(book);
    if (linked === undefined || linked === book) return;
    // A tab of the same book does not change the document.
    if (linked.tables === book.tables) return;
    setLinked(undefined);
    if (LINK.test(window.location.hash)) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }, [book, linked]);

  // An example link (`#example=<id>`) or a share link (`#sheet=<data>`) opens its document. The app reads the address
  // when it starts and each time the address changes, for example when a link opens in the same tab.
  useEffect(() => {
    const open = (): void => {
      const example = EXAMPLES.find((x) => x.id === /#example=([\w-]+)/.exec(window.location.hash)?.[1]);
      if (example !== undefined) {
        setLinked(exampleBook(example));
        load(exampleBook(example), `Opened the example "${example.title}".`);
        return;
      }
      const m = /#sheet=([\w-]+)/.exec(window.location.hash);
      if (m?.[1] === undefined) return;
      void decodeShare(m[1]).then((d) => {
        if (d === undefined) {
          setNote("The link has no valid sheet.");
          return;
        }
        setLinked(d);
        load(d, `Opened "${activeOf(d).title}" from the link.`);
      });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
    // The listener uses only the setters of the state, which do not change.
  }, []);

  // The draft formula changes the results at once. The history gets the formula when the edit ends.
  const shownBook = useMemo(() => (draft === undefined ? book : withActive(book, (d) => withDraft(d, draft))), [book, draft]);
  const shown = activeOf(shownBook);
  const ev = useMemo(() => evaluateBook(shownBook, compiler), [shownBook, compiler]);
  // In a grid, the row numbers are the addresses of the cells, so a grid keeps the order of its rows: it has no sort.
  const grid = shown.mode === "grid";
  const rows = useMemo(() => visibleRows(shown, ev, grid ? { ...view, sort: undefined } : view), [shown, ev, view, grid]);
  const rowIds = useMemo(() => rows.map((r) => r.id), [rows]);

  // The selection stays on a cell that exists.
  const row = rows.some((r) => r.id === sel.row) ? sel.row : (rows[0]?.id ?? "");
  const col = shown.columns.some((c) => c.id === sel.col) ? sel.col : (shown.columns[0]?.id ?? "");
  const here: CellRef = { row, col };
  const column = shown.columns.find((c) => c.id === col);
  const rowIndex = rows.findIndex((r) => r.id === row);
  // In a grid, the number of a row is its address, so a filter does not change it.
  const rowNumber = grid ? shown.rows.findIndex((r) => r.id === row) + 1 : rowIndex + 1;
  const compiled = column?.kind === "formula" ? ev.compiledCell(row, column.id) : undefined;
  // The own formula of the selected cell, or `undefined` when the cell takes the formula of its column.
  const own = column?.kind === "formula" ? cellFormulaOf(shown, row, column.id) : undefined;

  const move = (dr: number, dc: number): void => {
    const ri = Math.min(rows.length - 1, Math.max(0, rowIndex + dr));
    const ci = Math.min(shown.columns.length - 1, Math.max(0, shown.columns.findIndex((c) => c.id === col) + dc));
    setSel({ row: rows[ri]?.id ?? row, col: shown.columns[ci]?.id ?? col });
  };
  const startEdit = (cell: CellRef, text?: string): void => {
    const c = shown.columns.find((x) => x.id === cell.col);
    if (c === undefined) return;
    if (c.kind === "formula" && !grid) {
      const mine = cellFormulaOf(shown, cell.row, c.id);
      setDraft({ col: c.id, row: mine === undefined ? null : cell.row, text: mine ?? c.formula });
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".vs-bar .vs-editor-input")?.focus());
      return;
    }
    setSel(cell);
    setEditing({ ...cell, text: text ?? cellTextOf(shown, cell.row, c.id) });
  };
  const endEdit = (step: "down" | "right" | "none"): void => {
    if (editing !== undefined) apply((d) => setCellText(d, editing.row, editing.col, editing.text));
    setEditing(undefined);
    if (step === "down") move(1, 0);
    if (step === "right") move(0, 1);
    requestAnimationFrame(() => document.getElementById(`vs-cell-${row}-${col}`)?.focus());
  };
  const endDraft = (): void => {
    if (draft !== undefined) apply((d) => withDraft(d, draft));
    setDraft(undefined);
  };
  const rowAction = (action: RowAction): void => {
    // In a grid, a row in the middle moves the numbers of the rows after it, so the keys add a row at the end.
    if (action === "end" || (grid && (action === "below" || action === "child"))) {
      const r = addRow(doc);
      apply(() => r.doc);
      setSel({ row: r.id, col });
      return;
    }
    if (grid && action !== "delete") return;
    if (action === "below" || action === "child") {
      const r = addRow(doc, row, action === "child");
      apply(() => r.doc);
      setSel({ row: r.id, col });
      return;
    }
    if (action === "delete") {
      const next = rows[rowIndex + 1]?.id ?? rows[rowIndex - 1]?.id ?? row;
      apply((d) => (d.rows.length > 1 ? deleteRow(d, row) : d));
      setSel({ row: next, col });
      return;
    }
    apply((d) => (action === "indent" ? indentRow(d, row) : action === "outdent" ? outdentRow(d, row) : moveRow(d, row, action === "up" ? -1 : 1)));
  };
  const newColumn = (kind: "value" | "formula"): void => {
    if (grid) {
      // A grid gets the next free letter. Each cell of the column keeps its own text.
      const g = addColumn(doc, { name: freeLetter(doc), kind: "formula", formula: "" });
      apply(() => g.doc);
      setSel({ row, col: g.id });
      return;
    }
    const r = addColumn(doc, kind === "value" ? { name: "Column", kind, type: "number" } : { name: "Formula", kind, formula: "" });
    apply(() => r.doc);
    setSel({ row, col: r.id });
    // A new formula column opens the formula bar, so the user writes the formula at once.
    if (kind === "formula") {
      setDraft({ col: r.id, row: null, text: "= " });
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".vs-bar .vs-editor-input")?.focus());
    }
  };

  const onGridKey = (e: KeyboardEvent): void => {
    const mod = e.ctrlKey || e.metaKey;
    const keys: Record<string, () => void> = {
      ArrowUp: () => (e.altKey && e.shiftKey ? rowAction("up") : move(-1, 0)),
      ArrowDown: () => (e.altKey && e.shiftKey ? rowAction("down") : move(1, 0)),
      ArrowLeft: () => (e.altKey && e.shiftKey ? rowAction("outdent") : move(0, -1)),
      ArrowRight: () => (e.altKey && e.shiftKey ? rowAction("indent") : move(0, 1)),
      Home: () => move(0, -shown.columns.length),
      End: () => move(0, shown.columns.length),
      Enter: () => (mod ? rowAction(e.shiftKey ? "child" : "below") : startEdit(here)),
      F2: () => startEdit(here),
      Tab: () => move(0, e.shiftKey ? -1 : 1),
      Delete: () => (column?.kind === "value" || grid) && apply((d) => setCellText(d, row, col, "")),
      Backspace: () => (column?.kind === "value" || grid) && apply((d) => setCellText(d, row, col, "")),
    };
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      setHist(e.shiftKey ? redo : undo);
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      setHist(redo);
      return;
    }
    const action = keys[e.key];
    if (action !== undefined) {
      e.preventDefault();
      action();
      return;
    }
    // A printable key starts an edit of a value cell with that key.
    if (e.key.length === 1 && !mod && !e.altKey && (column?.kind === "value" || grid)) {
      e.preventDefault();
      startEdit(here, e.key);
    }
  };

  const share = async (): Promise<void> => {
    const url = `${window.location.origin}${window.location.pathname}#sheet=${await encodeShare(book)}`;
    window.history.replaceState(null, "", url);
    setLinked(book);
    try {
      await navigator.clipboard.writeText(url);
      setNote("The link is on the clipboard.");
    } catch {
      setNote("The link is in the address bar.");
    }
  };
  // The code of the CSV loads at its first use. Without it, the note tells the reason, and the sheet stays as it is.
  const loadCsv = async (): Promise<typeof Csv | undefined> => {
    try {
      return await import("../csv.ts");
    } catch {
      setNote("The code for CSV files did not load. Load the page again.");
      return undefined;
    }
  };
  const onFile = async (f: File): Promise<void> => {
    const text = await f.text();
    if (f.name.toLowerCase().endsWith(".json")) {
      const d = importJson(text);
      if (d === undefined) setNote(`"${f.name}" is not a valid sheet.`);
      else load(d, `Opened "${f.name}".`);
      return;
    }
    const d = (await loadCsv())?.readCsvFile(text, f.name);
    if (d === undefined) return;
    if (typeof d === "string") setNote(d);
    else load(bookOf(d), `Imported "${f.name}".`);
  };
  const saveCsv = async (): Promise<void> => {
    const csv = await loadCsv();
    if (csv !== undefined) download(`${doc.title || "sheet"}.csv`, "text/csv", csv.exportCsv(doc, ev));
  };

  return (
    <div className="vs-app">
      <header className="vs-top">
        <h1 className="vs-brand">
          <a href={props.docsHref ?? "../"}>
            Vex <span>Sheet</span>
          </a>
        </h1>
        <input className="vs-title" aria-label="The name of the table" value={doc.title} onChange={(e) => apply((d) => ({ ...d, title: e.target.value }))} />
        <div className="vs-tools" role="toolbar" aria-label="The sheet">
          <select
            className="vs-btn"
            aria-label="Open an example"
            value=""
            onChange={(e) => {
              const ex = EXAMPLES.find((x) => x.id === e.target.value);
              if (ex === undefined) return;
              // The address names the example, so the user can copy a link to it.
              window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#example=${ex.id}`);
              setLinked(exampleBook(ex));
              load(exampleBook(ex), `Opened the example "${ex.title}".`);
            }}
          >
            <option value="">Examples…</option>
            {EXAMPLES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
          <button type="button" className="vs-btn" onClick={() => load(bookOf(emptyDoc()), "A new document with one table.")}>
            New
          </button>
          <button type="button" className="vs-btn" disabled={hist.past.length === 0} onClick={() => setHist(undo)} aria-keyshortcuts="Control+Z">
            Undo
          </button>
          <button type="button" className="vs-btn" disabled={hist.future.length === 0} onClick={() => setHist(redo)} aria-keyshortcuts="Control+Y">
            Redo
          </button>
          <button type="button" className="vs-btn" onClick={() => file.current?.click()}>
            Import
          </button>
          <input ref={file} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            if (f !== undefined) void onFile(f);
            e.target.value = "";
          }} />
          <button type="button" className="vs-btn" onClick={() => void saveCsv()}>
            CSV
          </button>
          <button type="button" className="vs-btn" onClick={() => download(`${doc.title || "sheet"}.json`, "application/json", exportJson(book))}>
            JSON
          </button>
          <button type="button" className="vs-btn vs-btn-primary" onClick={() => void share()}>
            Share
          </button>
        </div>
      </header>

      <div className="vs-bar">
        <span className="vs-address" aria-live="polite">
          {column?.kind === "formula" && !grid ? <span className="vs-fn">ƒ </span> : ""}
          {grid ? `${column?.name ?? ""}${rowNumber}` : `${column?.name ?? ""} · row ${rowNumber}`}
          {own === undefined || grid ? "" : " · own formula"}
        </span>
        {column?.kind === "formula" && !grid ? (
          <div className="vs-bar-main">
            <FormulaEditor
              key={own === undefined ? column.id : `${column.id}:${row}`}
              label={own === undefined ? `The formula of the column ${column.name}` : `The own formula of ${column.name}, row ${rowIndex + 1}`}
              value={draft?.col === column.id && draft.row === (own === undefined ? null : row) ? draft.text : (own ?? column.formula)}
              onChange={(text) => setDraft({ col: column.id, row: own === undefined ? null : row, text })}
              onDone={endDraft}
              onCancel={() => setDraft(undefined)}
              highlight={compiler.highlight}
              error={compiled?.ok === false ? compiled.error : undefined}
              functions={compiler.functions ?? []}
              columns={shown.columns.filter((c) => c.id !== column.id).map((c) => c.name)}
            />
            {/* The cell gets a copy of the formula of the column as its own formula, or it takes the formula of the column again. */}
            <button
              type="button"
              className="vs-btn"
              aria-pressed={own !== undefined}
              title={own === undefined ? "Give this cell its own formula" : "Use the formula of the column in this cell"}
              onClick={() => {
                const formula = own === undefined ? column.formula : undefined;
                apply((d) => setCellFormula(d, row, column.id, formula));
                setDraft(undefined);
              }}
            >
              Own formula
            </button>
            <button type="button" className="vs-btn vs-vex-toggle" aria-pressed={showVex} onClick={() => setShowVex((v) => !v)}>
              Vex
            </button>
            {showVex && compiled?.ok === true ? (
              <VexChain expr={compiled.expr} textOf={compiler.toVexChain} />
            ) : null}
          </div>
        ) : (
          <input
            className="vs-bar-value"
            aria-label={`The value of ${column?.name ?? "the cell"}`}
            value={editing?.row === row && editing.col === col ? editing.text : cellTextOf(shown, row, col)}
            onFocus={() => editing === undefined && startEdit(here)}
            onChange={(e) => setEditing({ ...here, text: e.target.value })}
            onBlur={() => endEdit("none")}
            onKeyDown={(e) => {
              if (e.key === "Enter") endEdit("down");
              if (e.key === "Escape") setEditing(undefined);
            }}
          />
        )}
      </div>

      <div className="vs-main">
        <div className="vs-left" data-chart={shown.chart !== undefined}>
          <div className="vs-viewbar">
            <input className="vs-filter" type="search" placeholder="Filter rows" aria-label="Filter the rows" value={view.filter} onChange={(e) => setView((v) => ({ ...v, filter: e.target.value }))} />
            <button type="button" className="vs-btn" aria-pressed={shown.chart !== undefined} onClick={() => apply((d) => setChart(d, d.chart === undefined ? defaultChart(d, ev) : undefined))}>
              Chart
            </button>
            <button type="button" className="vs-btn vs-inspector-toggle" aria-expanded={inspectorOpen} aria-controls="vs-inspector" onClick={() => setInspectorOpen((o) => !o)}>
              Inspector
            </button>
            {view.sort === undefined ? null : (
              <button type="button" className="vs-btn" onClick={() => setView((v) => ({ ...v, sort: undefined }))}>
                Clear the sort
              </button>
            )}
          </div>
          {shown.chart === undefined ? null : (
            <Suspense fallback={<section className="vs-chart" aria-label="The chart" aria-busy="true" />}>
              <Chart
                doc={shown}
                ev={ev}
                rows={rowIds}
                spec={shown.chart}
                selected={row}
                onChange={(spec) => apply((d) => setChart(d, spec))}
                onSelectRow={(r) => setSel({ row: r, col })}
              />
            </Suspense>
          )}
          <Grid
            grid={grid}
            doc={shown}
            ev={ev}
            rows={rows}
            view={view}
            sel={here}
            editing={editing}
            onSelect={(c) => {
              if (editing !== undefined) endEdit("none");
              setSel(c);
            }}
            onStartEdit={(c) => startEdit(c)}
            onEditText={(text) => editing !== undefined && setEditing({ ...editing, text })}
            onEditDone={endEdit}
            onEditCancel={() => setEditing(undefined)}
            onToggle={(id) =>
              setView((v) => {
                const next = new Set(v.collapsed);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return { ...v, collapsed: next };
              })
            }
            onSort={(c) => setView((v) => ({ ...v, sort: v.sort?.column !== c ? { column: c, dir: 1 } : v.sort.dir === 1 ? { column: c, dir: -1 } : undefined }))}
            onAddColumn={newColumn}
            onKeyDown={onGridKey}
          />
        </div>
        <Inspector
          grid={grid}
          open={inspectorOpen}
          doc={shown}
          ev={ev}
          sel={here}
          rowNumber={rowNumber}
          onRename={(c, name) => apply((d) => updateColumn(d, c, { name }))}
          onType={(c, type: ValueType) => apply((d) => updateColumn(d, c, { type }))}
          onConvert={(c) => apply((d) => convertColumn(d, c))}
          onMoveColumn={(c, dir) => apply((d) => moveColumn(d, c, dir))}
          onDeleteColumn={(c) => apply((d) => (d.columns.length > 1 ? deleteColumn(d, c) : d))}
          onRow={rowAction}
        />
      </div>

      <nav className="vs-tabs" aria-label="The tables of the document">
        {book.tables.map((t, i) => (
          <button key={i} type="button" className="vs-tab" aria-current={i === book.active ? "page" : undefined} onClick={() => showTab(i)}>
            {t.mode === "grid" ? "▦ " : ""}
            {t.title.trim() === "" ? `Table ${i + 1}` : t.title}
          </button>
        ))}
        <button type="button" className="vs-btn" onClick={() => applyBook((b) => addTable(b, "table"))}>
          + Table
        </button>
        <button type="button" className="vs-btn" onClick={() => applyBook((b) => addTable(b, "grid"))}>
          + Grid
        </button>
        <button type="button" className="vs-btn vs-btn-danger" disabled={book.tables.length <= 1} onClick={() => applyBook((b) => removeTable(b, b.active))}>
          Delete table
        </button>
      </nav>

      <footer className="vs-status">
        <span>
          {doc.rows.length} rows · {doc.columns.length} columns · {ev.errors === 0 ? "no errors" : `${ev.errors} error${ev.errors === 1 ? "" : "s"}`}
        </span>
        <span role="status">{note}</span>
        <span className="vs-muted">Saved in this browser</span>
      </footer>
    </div>
  );
}
