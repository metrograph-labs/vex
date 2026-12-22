/**
 * The telemetry of the renders of the sheet component: one span and one point of each metric for each render.
 *
 * The component imports no OpenTelemetry package, because a page with no bundler loads it. Thus the host gives the tracer
 * and the meter. An OpenTelemetry tracer and meter fit these types. With no tracer and no meter, a render records nothing.
 */

/** The scope of the tracer and the meter of the sheet component. */
export const SHEET_SCOPE = "@vex/sheet-app";

/** The name of the span of one render. */
export const SHEET_RENDER_SPAN = "vex.sheet.render";

/** The names of the metrics of the renders. */
export const SHEET_METRICS = {
  /** The count of the renders, by cause, state and type of error. */
  renders: "vex.sheet.renders",
  /** The time of one render in seconds, by cause, state and type of error. */
  duration: "vex.sheet.render.duration",
} as const;

/** The names of the attributes of the span and the metric points of a render. */
export const SHEET_ATTRIBUTES = {
  /** The cause of the render: `create`, `data` or `edit`. */
  cause: "vex.sheet.cause",
  /** The state after the render: `ready`, `empty` for no rows, or `fault` for one or more cells with an error. */
  state: "vex.sheet.state",
  /** The count of the rows. Only the span has it. */
  rows: "vex.sheet.rows",
  /** The count of the cells with an error. Only the span has it. */
  errors: "vex.sheet.cell.errors",
  /** The type of the error of a render that throws. */
  error: "error.type",
} as const;

/** The cause of a render: the mount, new rows or props of the host, or an edit of a person. */
export type SheetRenderCause = "create" | "data" | "edit";

type Attributes = Readonly<Record<string, string | number>>;

/** The description of a metric. */
export interface SheetMetricOptions {
  readonly unit?: string;
  readonly description?: string;
  readonly advice?: { readonly explicitBucketBoundaries?: number[] };
}

/** The part of an OpenTelemetry span that the component uses. */
export interface SheetSpan {
  setAttributes(attributes: Attributes): unknown;
  setStatus(status: { readonly code: number; readonly message?: string }): unknown;
  end(): void;
}

/** The parts of an OpenTelemetry tracer and meter that the component uses. */
export interface SheetTelemetry {
  readonly tracer?: { startSpan(name: string, options?: { readonly attributes?: Attributes }): SheetSpan } | undefined;
  readonly meter?:
    | {
        createCounter(name: string, options?: SheetMetricOptions): { add(value: number, attributes?: Attributes): void };
        createHistogram(name: string, options?: SheetMetricOptions): { record(value: number, attributes?: Attributes): void };
      }
    | undefined;
}

/** The facts of a render that its span has. */
export interface SheetRenderFacts {
  readonly rows: number;
  readonly errors: number;
}

/** The code of the status of a span with an error, as `SpanStatusCode.ERROR` of OpenTelemetry. */
const STATUS_ERROR = 2;

/** The limits of the buckets of the time of a render, in seconds. A frame of 60 Hz has 16.7 ms. */
const BUCKETS = [0.001, 0.0025, 0.005, 0.01, 0.0167, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5];

/** This function starts `step`, and an error of the telemetry does not stop the sheet. */
function safe<T>(step: () => T): T | undefined {
  try {
    return step();
  } catch {
    return undefined;
  }
}

/** This function gives the state of the sheet after a render. */
const stateOf = (facts: SheetRenderFacts): string => (facts.errors > 0 ? "fault" : facts.rows === 0 ? "empty" : "ready");

/**
 * This function gives the function that records each render of one sheet around `run`. An error of `run` goes to the
 * caller after its record. No signal has the label, a name of a column, a formula or a value of the data.
 */
export function renderTelemetry(telemetry: SheetTelemetry | undefined): (cause: SheetRenderCause, run: () => SheetRenderFacts) => void {
  const { tracer, meter } = telemetry ?? {};
  const renders = safe(() => meter?.createCounter(SHEET_METRICS.renders, { unit: "{render}", description: "The renders of the sheets, by cause, state and type of error" }));
  const duration = safe(() => meter?.createHistogram(SHEET_METRICS.duration, { unit: "s", description: "The time of one render of a sheet, by cause, state and type of error", advice: { explicitBucketBoundaries: BUCKETS } }));
  return (cause, run) => {
    let point: Attributes = { [SHEET_ATTRIBUTES.cause]: cause };
    const span = safe(() => tracer?.startSpan(SHEET_RENDER_SPAN, { attributes: point }));
    const started = performance.now();
    try {
      const facts = run();
      point = { ...point, [SHEET_ATTRIBUTES.state]: stateOf(facts) };
      safe(() => span?.setAttributes({ ...point, [SHEET_ATTRIBUTES.rows]: facts.rows, [SHEET_ATTRIBUTES.errors]: facts.errors }));
    } catch (error) {
      const type = error instanceof Error ? error.name : "_OTHER";
      point = { ...point, [SHEET_ATTRIBUTES.error]: type };
      safe(() => {
        // The message of an exception can have a value of the data, so the span has only the type.
        span?.setAttributes(point);
        span?.setStatus({ code: STATUS_ERROR });
      });
      throw error;
    } finally {
      const seconds = (performance.now() - started) / 1000;
      safe(() => renders?.add(1, point));
      safe(() => duration?.record(seconds, point));
      safe(() => span?.end());
    }
  };
}
