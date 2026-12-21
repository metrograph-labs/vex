/**
 * The mount of the sheet component, for a host of components. `SHEET_RECORD` names `mountSheet` as the live component.
 * Its input and its result fit the mount contract of the catalog of splay.
 */
import { changesOf, editCell, sheetModel, type SheetModel, type SheetProps, type SheetRows } from "./model.ts";
import { renderTelemetry, SHEET_ATTRIBUTES, type SheetRenderCause, type SheetTelemetry } from "./telemetry.ts";
import { createSheetView } from "./view.ts";

/** The input of `mountSheet`: the props and the rows of a block of a page, and the function that gets the events. */
export interface SheetMountInput {
  /** The props. They pass the JSON Schema of the record. */
  readonly props?: SheetProps | null | undefined;
  /** The rows: data of the shape `table` after its check. */
  readonly rows?: SheetRows | null | undefined;
  /** This function gets each event. The event `change` has a `SheetChange` as its payload. */
  readonly emit: (event: string, payload?: unknown) => void;
  /** The color scheme of the page. */
  readonly theme: "light" | "dark";
  /** The logger of the warnings about formulas that do not compile. */
  readonly logger?: { warn(message: string, attributes: Readonly<Record<string, string>>): void } | undefined;
  /** The tracer and the meter of the page, for a span and the metrics of each render. */
  readonly telemetry?: SheetTelemetry | undefined;
}

/** A sheet that a host put in its page. */
export interface SheetMount {
  /**
   * This function shows new rows. With new props, a prop that they do not have gets its default again. Without new
   * props, the sheet keeps its props. It emits no event, because the host knows its own data.
   */
  update(rows: SheetRows | null | undefined, props?: SheetProps | null): void;
  /** This function removes the sheet from the page. */
  destroy(): void;
}

/**
 * This function puts a sheet in an element. After an edit of a person, it emits one event `change` for each cell with a
 * new value or a new error. The edited cell comes first.
 */
export function mountSheet(element: HTMLElement, input: SheetMountInput): SheetMount {
  const render = renderTelemetry(input.telemetry);
  let props = input.props;
  let model: SheetModel | undefined;
  let gone = false;

  const draw = (cause: SheetRenderCause, next: () => SheetModel): void => {
    const broken = model?.broken ?? 0;
    render(cause, () => {
      model = next();
      view.show(model);
      return { rows: model.cells.length, errors: model.errors };
    });
    if (model !== undefined && model.broken > 0 && model.broken !== broken) {
      input.logger?.warn("The sheet has formulas that do not compile.", { [SHEET_ATTRIBUTES.cause]: cause, "vex.sheet.formulas": String(model.broken) });
    }
  };

  const view = createSheetView(element, {
    theme: input.theme,
    onEdit: (row, column, text) => {
      const before = model;
      if (before === undefined) return;
      draw("edit", () => editCell(before, row, column, text));
      // The host can update or destroy the sheet in its handler, so the list of the changes is complete before the first event.
      for (const change of changesOf(before, model ?? before, row, column)) if (!gone) input.emit("change", change);
    },
  });

  try {
    draw("create", () => sheetModel(props, input.rows));
  } catch (error) {
    view.dispose();
    throw error;
  }
  return {
    update(rows, next) {
      if (gone) return;
      if (next !== undefined) props = next;
      draw("data", () => sheetModel(props, rows));
    },
    destroy() {
      gone = true;
      view.dispose();
    },
  };
}
