/**
 * The types of a standalone module (COMPILE.MODULE.TYPES). This file gives the text of the declaration file of a module
 * that `emitModule` prints. The types come only from the options, so this file does not read the program. The text says
 * which field a record can be without (COMPILE.MODULE.OPTIONAL).
 */
import { kindOfDomain, primitiveOf, type Kind, type ListKind } from "./facts.ts";
import { ERROR_NOTE, nameReason } from "./module-copy.ts";
import { dispatchReason } from "./module-dispatch.ts";
import { type DispatchModuleOptions, type Emitted, type ModuleOptions, runOf } from "./module.ts";

/** The type of a list of the input in the form `envelope`: a `vex.list` with items that keep the check of a run. */
const LIST_TYPE = [
  "/** A list of the input: a `vex.list` of Vex. */",
  "export interface ModuleList<T> {",
  '  readonly kind: "vex.list";',
  "  readonly items: readonly { readonly key: string; readonly result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code: string; readonly kind: string; readonly message: string; readonly path: readonly unknown[] } } }[];",
  "}",
];

/** This function gives the type of a value of a kind. A kind of a domain has no type here, so its value is `unknown`. */
function typeOf(kind: Kind | ListKind | "any", plain: boolean): string {
  if (typeof kind === "object") return plain ? `readonly (${typeOf(kind.list, plain)} | typeof VEX_ERROR)[]` : `ModuleList<${typeOf(kind.list, plain)}>`;
  return kind === "number" || kind === "string" || kind === "boolean" ? kind : "unknown";
}

/** This function gives the kind of the values in the lists of a kind, at each depth. */
const innerKind = (kind: Kind | ListKind | "any"): Kind | "any" => (typeof kind === "object" ? innerKind(kind.list) : kind);

/**
 * This function gives the reason why the check of the input has no code: a kind that no domain has. A module with the
 * option `input` at `trust` has no such check, so it takes each kind.
 */
function kindReason({ schema, domains = [], input }: ModuleOptions | DispatchModuleOptions): string | undefined {
  if (input === "trust") return undefined;
  const known: ReadonlySet<string> = new Set(domains.map(kindOfDomain));
  const kinds = [...Object.values(schema.fields ?? {}), ...Object.values(schema.vars ?? {})].map(innerKind);
  const open = kinds.find((k) => k !== "any" && primitiveOf(k) === undefined && !known.has(k));
  return open === undefined ? undefined : `the schema has the kind ${open}, and no domain has it`;
}

/** This function gives the name of a property: a JavaScript name as it is, and each other text in quotes. */
const propertyName = (name: string): string => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

/** This function gives the text of an interface with one property for each kind. A property in `optional` can be absent. */
function interfaceOf(note: string, name: string, kinds: Readonly<Record<string, Kind | ListKind | "any">>, optional: (name: string) => boolean, plain: boolean): readonly string[] {
  const lines = Object.entries(kinds).map(([k, kind]) => {
    const type = typeOf(kind, plain);
    if (!optional(k)) return `  readonly ${propertyName(k)}: ${type};`;
    return `  readonly ${propertyName(k)}?: ${type === "unknown" ? type : `${type} | null | undefined`};`;
  });
  return [`/** ${note} */`, ...(lines.length === 0 ? [`export type ${name} = object;`] : [`export interface ${name} {`, ...lines, "}"])];
}

/**
 * This function gives the text of the declaration file (`.d.ts`) of a module that `emitModule` prints with the same
 * options (COMPILE.MODULE.TYPES). An optional field of the schema has a `?` in the type of a record, and its value can be
 * `null` or `undefined`. A field of the kind `any` can be absent too. The value of a key has the type `unknown`, because
 * the options do not say it. For options that `emitModule` refuses because of a value of an option, this function gives
 * the same reason. It does not read the program, so it does not give a reason of the program.
 */
export function emitModuleTypes(options: ModuleOptions | DispatchModuleOptions): Emitted {
  const run = runOf(options);
  if ("reason" in run) return { ok: false, reason: run.reason };
  const bad = (options.dispatch === "run" ? dispatchReason(options) : undefined) ?? nameReason(run.name) ?? kindReason(options);
  if (bad !== undefined) return { ok: false, reason: bad };
  const fields: Readonly<Record<string, Kind | ListKind | "any">> = options.schema.fields ?? {};
  const vars: Readonly<Record<string, Kind | ListKind | "any">> = options.schema.vars ?? {};
  const optional: ReadonlySet<string> = new Set(options.schema.optional);
  const lists = !run.plain && [...Object.values(fields), ...Object.values(vars)].some((k) => typeof k === "object");
  const records = run.record ? "Readonly<Record<string, ModuleRecord>>" : "readonly ModuleRecord[]";
  const more = `${run.tree ? ", parents: readonly number[]" : run.graph ? ", edges: readonly (readonly number[])[]" : ""}${options.keys === true ? ", keys: readonly string[]" : ""}`;
  const source = [
    "// Generated by @mark1russell7/vex-compiler from the options of a Vex module. Do not edit.",
    ERROR_NOTE,
    "export declare class VexContractError extends Error {}",
    "/** The value of a key where the program gives an error of Vex. */",
    "export declare const VEX_ERROR: { readonly vexError: true };",
    ...(lists ? LIST_TYPE : []),
    ...interfaceOf("A record of the input.", "ModuleRecord", fields, (f) => fields[f] === "any" || optional.has(f), run.plain),
    ...interfaceOf("The variables of a run.", "ModuleVars", vars, () => false, run.plain),
    `/** This function gives the value of the program at each ${run.record ? "key" : "record"}, or \`VEX_ERROR\` where the program gives an error. */`,
    `export declare function ${run.name}(records: ${records}, vars: ModuleVars${more}): ${run.record ? "Record<string, unknown>" : "unknown[]"};`,
    "",
  ].join("\n");
  return { ok: true, source };
}
