/**
 * The tools of the MCP server of Vex, as plain functions. A program, the records of a space and the variables are JSON
 * data. A value of a domain in that data has the JSON form of a literal of the IR, for example
 * `{ "$vex": "domain", "domain": "Vec2", "value": [1, 2] }`. A result has the same form.
 */
import { createRequire } from "node:module";
import { deps, domainOf, evaluate, explain, formatTrace, isDocument, isVexList, lit, MAX_NESTING, monotoneError, nestingOf, parse, programStep, serialize, shapeError, sizeError, sizeOf, slopeOf, space, stepError, type AnyDomain, type Expr, type Result, type SlopeSeed, type Space, type VexError, type VexStep } from "@mark1russell7/vex";
import type { FieldType } from "@mark1russell7/vex/query";
import { tableCells, tableTotals, type RowValues, type TableColumn } from "@mark1russell7/vex/table";
import { generate, type Schema } from "@mark1russell7/vex-compiler";
import { emitModule, emitModuleTypes, type ModuleOptions } from "@mark1russell7/vex-compiler/module";
import { AngleDomain, BoolDomain, ColorDomain, DateDomain, DigraphDomain, InsetsDomain, JsonDomain, LiftedNDVectorDomain, NDVectorDomain, NumDomain, NumRecordDomain, TextDomain, Vec2Domain, XYDomain } from "@mark1russell7/vex-domains";
import { QuantityDomain } from "@mark1russell7/vex-domains/quantity";

/** The part of a package file that tells the version and the form of a package. */
interface PackageFile {
  readonly version: string;
  readonly main: string;
}

/** The package file of the compiler that this server uses. */
const COMPILER: PackageFile = createRequire(import.meta.url)("@mark1russell7/vex-compiler/package.json") as PackageFile;

/**
 * This function gives the version of a compiler from its package file. A release has its entry in `build`. A working
 * copy has its entry in `src`, and its code can be newer than its version, so the text tells that.
 */
export const compilerVersion = (file: PackageFile): string => (file.main.startsWith("./build/") ? file.version : `${file.version} (working copy)`);

/** The error of a tool for an input that is not valid. The server gives its message to the caller. */
export class ToolError extends Error {}

/** The domains that a tool uses without the input `domains`, in this order. */
export const DEFAULT_DOMAINS: readonly AnyDomain[] = [NumDomain, BoolDomain, TextDomain, Vec2Domain, XYDomain, InsetsDomain, ColorDomain, AngleDomain, DateDomain, NDVectorDomain, NumRecordDomain];

const KNOWN: readonly (readonly [string, AnyDomain])[] = [
  ["NumDomain", NumDomain],
  ["BoolDomain", BoolDomain],
  ["TextDomain", TextDomain],
  ["Vec2Domain", Vec2Domain],
  ["XYDomain", XYDomain],
  ["InsetsDomain", InsetsDomain],
  ["ColorDomain", ColorDomain],
  ["AngleDomain", AngleDomain],
  ["DateDomain", DateDomain],
  ["QuantityDomain", QuantityDomain],
  ["DigraphDomain", DigraphDomain],
  ["NDVectorDomain", NDVectorDomain],
  ["LiftedNDVectorDomain", LiftedNDVectorDomain],
  ["NumRecordDomain", NumRecordDomain],
  ["JsonDomain", JsonDomain],
];

/** This function gives the domains of a list of names: the import name, for example `Vec2Domain`, or the domain name `Vec2`. */
export function domainsOf(names: readonly string[] | undefined): readonly AnyDomain[] {
  if (names === undefined) return DEFAULT_DOMAINS;
  return names.map((n) => {
    const d = KNOWN.find(([importName, x]) => importName === n || x.name === n)?.[1];
    if (d === undefined) throw new ToolError(`no domain has the name "${n}". The names are ${KNOWN.map(([x]) => x).join(", ")}`);
    return d;
  });
}

/**
 * This function gives the expression of a program as JSON data: the tagged IR or a document (DOC.ENTRY). It checks the
 * program as `parse` does. A program above the highest step `maxStep` is not valid (STEP.MAX), and the default is B.
 */
export function programOf(program: unknown, domains: readonly AnyDomain[], maxStep?: VexStep): Expr {
  const r = parse(typeof program === "string" ? program : JSON.stringify(program), domains);
  if (r.ok) {
    // LOOP.SIZE: a step of a loop that can double the size of a list makes the program not valid.
    // STEP.MAX: a program above the highest step of the host is not valid, and the reason names its step.
    const size = nestingOf(r.value) > MAX_NESTING ? undefined : (sizeError(r.value, { domains }) ?? stepError(r.value, maxStep === undefined ? {} : { maxStep }) ?? monotoneError(r.value, { domains }));
    if (size === undefined) return r.value;
    throw new ToolError(`the program is not valid: ${size}.`);
  }
  // The error of a document has its location, so only a program in the tagged IR gets the reason of shapeError.
  const data = typeof program === "string" ? safeJson(program) : program;
  // A reason of the kernel ends with a period already.
  const reason = r.error.message.endsWith(".") ? r.error.message : `${r.error.message}.`;
  throw new ToolError(`the program is not valid: ${reason} ${isDocument(data) ? "" : (shapeError(data) ?? "")}`.trim());
}

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/** This function gives the value of JSON data, with the values of the domains in it. */
export function dataOf(data: unknown, domains: readonly AnyDomain[]): unknown {
  const r = parse(JSON.stringify({ tag: "lit", value: data }), domains);
  if (!r.ok || r.value.tag !== "lit") throw new ToolError(`the data is not valid: ${r.ok ? "not a literal" : r.error.message}`);
  return r.value.value;
}

/** This function gives the JSON form of a value: the JSON form of a literal, or the text of the value. */
export function jsonOf(value: unknown, domains: readonly AnyDomain[]): unknown {
  if (isVexList(value)) return { list: value.items.map((it) => ({ key: it.key, ...resultJson(it.result, domains) })) };
  const r = serialize(lit(value), domains);
  if (r.ok) return (JSON.parse(r.value) as { readonly value: unknown }).value;
  const d = domainOf(domains, value);
  return { text: d?.show === undefined ? String(value) : d.show(value) };
}

/** The JSON form of an error of Vex: its code, its kind, its message and the path of its node. */
const errorJson = (e: VexError): unknown => ({ code: e.code, kind: e.kind, message: e.message, path: e.path });

/** This function gives the JSON form of a result. */
export function resultJson(r: Result<unknown>, domains: readonly AnyDomain[]): { readonly ok: boolean; readonly value?: unknown; readonly error?: unknown } {
  return r.ok ? { ok: true, value: jsonOf(r.value, domains) } : { ok: false, error: errorJson(r.error) };
}

/** The records of a space, as JSON data. */
export interface SpaceInput {
  readonly kind: "array" | "record" | "grid" | "tree" | "graph";
  readonly records: unknown;
  readonly parents?: Readonly<Record<string, string | null>> | undefined;
  readonly edges?: Readonly<Record<string, readonly string[]>> | undefined;
}

/** This function gives the space of the input. */
export function spaceOf(input: SpaceInput, domains: readonly AnyDomain[]): Space {
  const records = dataOf(input.records, domains);
  const record = (): Readonly<Record<string, unknown>> => {
    if (typeof records !== "object" || records === null || Array.isArray(records)) throw new ToolError(`a space of the kind ${input.kind} needs an object of records by key`);
    return records as Readonly<Record<string, unknown>>;
  };
  switch (input.kind) {
    case "array":
      if (!Array.isArray(records)) throw new ToolError("a space of the kind array needs a list of records");
      return space.array(records);
    case "grid":
      if (!Array.isArray(records) || !records.every(Array.isArray)) throw new ToolError("a space of the kind grid needs a list of rows of records");
      return space.grid(records as readonly (readonly unknown[])[]);
    case "record":
      return space.record(record());
    case "tree":
      return space.tree(record(), input.parents ?? {});
    case "graph":
      return space.graph(record(), input.edges ?? {});
  }
}

/** The input of a tool that evaluates a program. */
export interface RunInput {
  readonly program: unknown;
  readonly space: SpaceInput;
  readonly domains?: readonly string[] | undefined;
  readonly vars?: Readonly<Record<string, unknown>> | undefined;
  /** The highest step that the tool accepts (STEP.MAX). The default is B. */
  readonly maxStep?: VexStep | undefined;
}

/**
 * This function gives the facts of a program: its step with the reason (STEP.LOWEST), its reads and its size. It
 * also tells if the compiler gives generated code.
 */
export function check(input: { readonly program: unknown; readonly domains?: readonly string[] | undefined; readonly maxStep?: VexStep | undefined }): unknown {
  const domains = domainsOf(input.domains);
  const e = programOf(input.program, domains, input.maxStep);
  const step = programStep(e);
  const g = generate(e, { domains, ...(input.maxStep === undefined ? {} : { maxStep: input.maxStep }) });
  return {
    ok: true,
    step: step.step,
    stepReason: step.reason,
    nodes: sizeOf(e),
    nesting: nestingOf(e),
    reads: deps(e).map((d) => ({ path: d.path.join("."), at: d.at, axes: d.axes })),
    tier2: g.ok ? "the compiler gives generated code" : `tier 1 only: ${g.reason}`,
  };
}

/** The most points of work at each key for `vex_evaluate` (WORK.LIMIT). The program comes from the caller of the tool, and the server is one process. */
const EVALUATE_WORK = 1_000_000;

/** The most points of work for `vex_explain`. It is smaller, because a trace keeps an event for each node of each step. */
const EXPLAIN_WORK = 100_000;

/** This function evaluates a program at each origin, or at each key of the space. A program above the limit gives `#WORK!` at that key. */
export function evaluateAll(input: RunInput & { readonly origins?: readonly string[] | undefined }): unknown {
  const domains = domainsOf(input.domains);
  const e = programOf(input.program, domains, input.maxStep);
  const s = spaceOf(input.space, domains);
  const vars = input.vars === undefined ? {} : (dataOf(input.vars, domains) as Readonly<Record<string, unknown>>);
  return (input.origins ?? s.keys).map((origin) => ({ key: origin, ...resultJson(evaluate(e, { space: s, origin, domains, vars, maxWork: EVALUATE_WORK }), domains) }));
}

/**
 * This function gives the trace of a program at one origin: each node, with its focus, its reads and its result. The
 * first line gives the step of the program at the root, with the reason (STEP.LOWEST).
 */
export function explainAt(input: RunInput & { readonly origin: string }): string {
  const domains = domainsOf(input.domains);
  const e = programOf(input.program, domains, input.maxStep);
  const s = spaceOf(input.space, domains);
  const vars = input.vars === undefined ? {} : (dataOf(input.vars, domains) as Readonly<Record<string, unknown>>);
  const step = programStep(e);
  return `step ${step.step}: ${step.reason}\n${formatTrace(explain(e, { space: s, origin: input.origin, domains, vars, maxWork: EXPLAIN_WORK }), domains)}`;
}

/** This function gives the program of the slope of a program (SLOPE.RESULT), or the reason that it has none. */
export function slopeProgram(input: {
  readonly program: unknown;
  readonly domains?: readonly string[] | undefined;
  readonly vars?: Readonly<Record<string, SlopeSeed>> | undefined;
  readonly fields?: Readonly<Record<string, SlopeSeed>> | undefined;
  readonly maxStep?: VexStep | undefined;
}): unknown {
  const domains = domainsOf(input.domains);
  const e = programOf(input.program, domains, input.maxStep);
  const r = slopeOf(e, { domains, ...(input.vars === undefined ? {} : { vars: input.vars }), ...(input.fields === undefined ? {} : { fields: input.fields }) });
  if (!r.ok) return { ok: false, reason: r.reason };
  const text = serialize(r.program, domains);
  return text.ok ? { ok: true, program: JSON.parse(text.value) as unknown } : { ok: false, reason: text.error.message };
}

/** A column of the tool `vex_table`, as JSON data. A formula has a program, and the type of its values in `result`. */
export interface TableColumnInput {
  readonly name: string;
  readonly type: FieldType | "formula";
  readonly result?: FieldType | undefined;
  readonly program?: unknown;
}

/**
 * This function gives the formula cells and the totals of a table (TABLE.ENTRY). A program that is not valid gives the
 * error of the tool, with the name of its column. A program that is not a formula of a table gives an error in its cells.
 */
export function tableOf(input: { readonly columns: readonly TableColumnInput[]; readonly rows: readonly RowValues[]; readonly domains?: readonly string[] | undefined; readonly maxStep?: VexStep | undefined }): unknown {
  const domains = domainsOf(input.domains);
  if (new Set(input.columns.map((column) => column.name)).size !== input.columns.length) throw new ToolError("two columns of the table have the same name");
  const columns = input.columns.map(({ name, type, result, program }): TableColumn => {
    if (type !== "formula") return { name, type };
    if (program === undefined) throw new ToolError(`the formula column "${name}" has no program`);
    try {
      return { name, type, result: result ?? "number", program: programOf(program, domains, input.maxStep) };
    } catch (error) {
      throw error instanceof ToolError ? new ToolError(`in the column "${name}", ${error.message}`) : error;
    }
  });
  const { rows, errors } = tableCells(columns, input.rows, { domains });
  return { rows, errors, totals: tableTotals(columns, input.rows.map((values, i) => ({ values, formulas: rows[i] })), { domains }) };
}

/**
 * This function gives the source of a standalone ES module of a program and the text of its types. For a program
 * that has no module, it gives the reason. Each result names its compiler.
 */
export function moduleOf(input: { readonly program: unknown; readonly domains?: readonly string[] | undefined; readonly schema: Schema; readonly name?: string | undefined; readonly space?: "array" | "tree" | "graph" | "record" | undefined; readonly maxStep?: VexStep | undefined }): unknown {
  const domains = domainsOf(input.domains);
  const e = programOf(input.program, domains, input.maxStep);
  const options: ModuleOptions = { domains, schema: input.schema, ...(input.name === undefined ? {} : { name: input.name }), ...(input.space === undefined ? {} : { space: input.space }) };
  const compiler = compilerVersion(COMPILER);
  // The types have a reason for a bad option, and the module has a reason for a bad program too.
  const types = emitModuleTypes(options);
  if (!types.ok) return { ok: false, reason: types.reason, compiler };
  const m = emitModule(e, options);
  return m.ok ? { ok: true, source: m.source, types: types.source, compiler } : { ok: false, reason: m.reason, compiler };
}
