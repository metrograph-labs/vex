/**
 * Standalone modules that find the domain of each op in the run (docs/COMPILER.md §4.4, COMPILE.MODULE.DISPATCH). This
 * printer gives a module for the option `dispatch` at `run` of `emitModule`. The printer of `module.ts` needs the kind
 * of each value. It selects the domain of an op when it prints. The kind of a field of a JSON document has no such
 * fact. Thus this printer gives one function for each op and each count of its arguments. The function tests the first
 * argument with the domains of the program, in their order, as the interpreter does.
 *
 * Thus an op can give a value of each kind: a number, a text, a record, an array or a list. A record is a value too, and
 * an op or a list op can take it. The module has copies of the functions of the domains, so it has no import of Vex.
 *
 * A list of the module is a `VL`, which has an array of keys and an array of values. An error item holds the sentinel `E`.
 * A domain,
 * a record and the host get a list as a `vex.list`. The module keeps the pair of the two forms for the run. An error
 * of Vex is a thrown `E`. A binding, an argument of a call, an item and the key of the run catch it.
 *
 * A loop that reads only the space and the variables of the run is a constant of the run. The module evaluates it one
 * time, at its first read. The root and `./module` of this package do not export this file.
 */
import { type AnyDomain, type Axis, children, type Expr, type ExprOf, isFieldName, isListOp, isOpName, isVexList, type ItemNames, liftsAt, limitAxis, MAX_ITERATIONS, moveExpr, type Addr, type Names, type OpSpec, takesCount, vexList } from "@mark1russell7/vex";
import { kindOfDomain, primitiveOf, type Kind, type ListKind } from "./facts.ts";
import { memoNodes } from "./memo.ts";
import { copied, ERROR_NOTE, formOf, innerName, nameReason, SAMPLES } from "./module-copy.ts";
import { nameFault } from "./module-names.ts";
import { hasWord, liveDecls, namesOfCode } from "./module-tidy.ts";
import type { DispatchModuleOptions } from "./module.ts";
import { NotStandalone } from "./scope-key.ts";
import { originalOf } from "./unshared.ts";

/** A kind that the printer knows. It only saves a test in the run, and `undefined` is always correct. */
type Known = "number" | "string" | "boolean" | "list" | undefined;

/** A part of the program as code: its statements, and the expression of its value after them. */
interface Piece {
  readonly s: readonly string[];
  readonly code: string;
  readonly kind: Known;
  /** True for a name or a literal, so the code can read the value two times. */
  readonly atom: boolean;
  /** True when no statement and no part of the expression can throw. */
  readonly safe: boolean;
}

/** A value with a name in the program. A held value can be the sentinel `E`, so a read of it can throw. */
interface NamedValue {
  readonly t: "value";
  readonly code: string;
  readonly held: boolean;
  readonly kind: Known;
}

/** A function with a name in the program (FN.BIND): the name of its code and the count of its parameters. */
interface NamedFunction {
  readonly t: "fn";
  readonly code: string;
  readonly params: number;
}

type Env = ReadonlyMap<string, NamedValue | NamedFunction>;

/** The position of the focus. `sure` is true for the position of a record. Another focus can be -1: a key of a list. */
class Focus {
  readonly code: string;
  readonly sure: boolean;
  used = false;

  constructor(code: string, sure: boolean) {
    this.code = code;
    this.sure = sure;
  }

  /** This method gives the code of the position, and it notes the read. */
  read(): string {
    this.used = true;
    return this.code;
  }
}

/** The place of a part of the program: its names and its focus. */
interface Place {
  readonly env: Env;
  readonly focus: Focus;
}

/** The parts of a loop that differ between `each`, `fold` and a data limit. */
interface LoopBody {
  /** This function gives the statement for an error item with the key `key` of the list of the axis. */
  readonly bad: (key: string) => readonly string[];
  /** This function gives the statements for a target. `tests` continue the loop for a target that `where` removes. */
  readonly target: (tests: readonly string[], place: Place, key: string) => readonly string[];
}

/** An op that applies to a list: the code of its value for the code of the list and of each argument. */
type OnList = (list: string, at: (i: number) => string) => string;

/** The declarations that a module can use. The last step keeps only the declarations that the code reads. */
const HELPERS: Readonly<Record<string, string>> = {
  F: "const F = () => { throw E; };",
  // The two forms of each list of a run. A run starts with an empty map, so it does not see a change between two runs.
  W: "let W = new WeakMap();",
  VL: `class VL {
  constructor(k, v) {
    this.k = k;
    this.v = v;
    this.p = this.g = this.i = undefined;
  }
}`,
  P: `function P(x) {
  if (!(x instanceof VL)) return x;
  if (x.p === undefined) {
    const items = x.v.map((y, i) => Object.freeze({ key: x.k[i], result: Object.freeze(y === E ? { ok: false, error: VEX_ERROR } : { ok: true, value: P(y) }) }));
    x.p = Object.freeze({ kind: "vex.list", items: Object.freeze(items) });
  }
  W.set(x.p, x);
  return x.p;
}`,
  VI: `function VI(items) {
  const k = [], v = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const r = typeof it === "object" && it !== null ? it.result : undefined;
    if (typeof r !== "object" || r === null || typeof it.key !== "string") return undefined;
    if (r.ok === true ? r.value === undefined : r.ok !== false || !VX(r.error)) return undefined;
    k.push(it.key);
    v.push(r.ok ? r.value : E);
  }
  return new VL(k, v);
}`,
  // A list op of the interpreter does not skip an item of #DEPTH! (EVAL.DEPTH), so a list with one is not a list here.
  VX: 'const VX = (e) => e === VEX_ERROR || (typeof e === "object" && e !== null && typeof e.code === "string" && e.code !== "#DEPTH!" && typeof e.kind === "string" && typeof e.message === "string" && Array.isArray(e.path));',
  V: `function V(x) {
  if (x instanceof VL) return x;
  if (typeof x !== "object" || x === null) return undefined;
  const array = Array.isArray(x);
  if (!array && (x.kind !== "vex.list" || !Array.isArray(x.items))) return undefined;
  let l = W.get(x);
  if (l === undefined) {
    l = array ? new VL(Array.from(x, (_y, i) => String(i)), Array.from(x, (y) => (y === undefined || y === null ? E : y))) : VI(x.items);
    if (l !== undefined) W.set(x, l);
  }
  return l;
}`,
  L: "const L = (x) => V(x) ?? F();",
  LK: "function LK(x, t) { const l = V(x); return l !== undefined && l.v.every((y) => y === E || t(y)); }",
  B: 'const B = (x) => (typeof x === "boolean" ? x : F());',
  H: "const H = (x) => (x === E ? F() : x);",
  N: "const N = (x) => (x === undefined || x === null ? F() : x);",
  G: 'const G = (x, f) => ((typeof x === "object" && x !== null) || typeof x === "function" ? N(Reflect.get(x, f)) : F());',
  RC: "const RC = (r, i) => (i < 0 ? F() : r[i]);",
  AT: 'const AT = (i, n) => (Number.isInteger(i) && i >= 0 && i < n ? i : F());',
  KI: "function KI(k, n) { const i = Number(k); return i >= 0 && i < n && String(i) === k && Number.isInteger(i) ? i : -1; }",
  KA: 'const KA = (k, n) => (typeof k === "string" ? AT(KI(k, n), n) : F());',
  OA: "const OA = (i, d, n) => (i < 0 ? F() : AT(i + d, n));",
  OT: "const OT = (i, n) => (n === 2 ? (i === 0 ? 1 : 0) : F());",
  S: "const S = (o) => o !== undefined && o !== null && o.strict === true;",
  GD: `function GD(l, strict) {
  if (l.g === undefined) {
    if (l.v.includes(E)) {
      l.g = new VL(l.k.filter((_k, i) => l.v[i] !== E), l.v.filter((y) => y !== E));
      l.g.g = l.g;
    } else l.g = l;
  }
  return strict && l.g !== l ? F() : l.g;
}`,
  IV: 'const IV = (x) => typeof x === "number" || typeof x === "string" || typeof x === "boolean";',
  IW: "const IW = (i) => (Number.isSafeInteger(i) && i >= 0 ? i : F());",
  VS: `function VS(l, o, t) {
  const { v } = GD(l, S(o));
  for (let i = 0; i < v.length; i++) if (typeof v[i] !== t) F();
  return v;
}`,
  FN: "const FN = (x) => (Number.isFinite(x) ? x : F());",
  l_count: "const l_count = (l, o) => GD(l, S(o)).v.length;",
  l_sum: `function l_sum(l, o) {
  const v = VS(l, o, "number");
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i];
  return FN(s);
}`,
  l_mean: `function l_mean(l, o) {
  const v = VS(l, o, "number");
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i];
  return v.length === 0 ? F() : FN(s / v.length);
}`,
  l_min: 'function l_min(l, o) { const v = VS(l, o, "number"); return v.length === 0 ? F() : v.reduce((a, b) => Math.min(a, b)); }',
  l_max: 'function l_max(l, o) { const v = VS(l, o, "number"); return v.length === 0 ? F() : v.reduce((a, b) => Math.max(a, b)); }',
  l_any: 'const l_any = (l, o) => VS(l, o, "boolean").includes(true);',
  l_all: 'const l_all = (l, o) => !VS(l, o, "boolean").includes(false);',
  l_none: 'const l_none = (l, o) => !VS(l, o, "boolean").includes(true);',
  l_values: "const l_values = (l, o) => Object.freeze(GD(l, S(o)).v.map((x) => P(x)));",
  l_keys: "const l_keys = (l, o) => Object.freeze([...GD(l, S(o)).k]);",
  l_first: "function l_first(l, o) { const { v } = GD(l, S(o)); return v.length === 0 ? F() : v[0]; }",
  l_nth: "function l_nth(l, i, o) { const { v } = GD(l, S(o)); return IW(i) < v.length ? v[i] : F(); }",
  l_take: "function l_take(l, n, o) { const g = GD(l, S(o)); return new VL(g.k.slice(0, IW(n)), g.v.slice(0, n)); }",
  l_drop: "function l_drop(l, n, o) { const g = GD(l, S(o)); return new VL(g.k.slice(IW(n)), g.v.slice(n)); }",
  l_append: "function l_append(l, m, o) { const g = GD(l, S(o)), h = GD(L(m), S(o)); return new VL([...g.k, ...h.k], [...g.v, ...h.v]); }",
  l_without: `function l_without(l, m, o) {
  const g = GD(l, S(o)), gone = new Set(GD(L(m), S(o)).k);
  return new VL(g.k.filter((k) => !gone.has(k)), g.v.filter((_x, i) => !gone.has(g.k[i])));
}`,
  l_setNth: `function l_setNth(l, i, x, o) {
  const g = GD(l, S(o));
  if (IW(i) >= g.v.length || x === undefined) F();
  const v = [...g.v];
  v[i] = x;
  return new VL(g.k, v);
}`,
  l_flat: `function l_flat(l, o) {
  const k = [], v = [];
  for (const x of GD(l, S(o)).v) {
    const g = GD(L(x), S(o));
    for (let i = 0; i < g.v.length; i++) {
      k.push(g.k[i]);
      v.push(g.v[i]);
    }
  }
  return new VL(k, v);
}`,
  l_distinct: `function l_distinct(l, o) {
  const g = GD(l, S(o)), k = [], v = [], seen = new Set();
  for (let i = 0; i < g.v.length; i++) {
    const x = g.v[i];
    if (!IV(x)) F();
    if (Number.isNaN(x) || !seen.has(x)) {
      k.push(g.k[i]);
      v.push(x);
    }
    seen.add(x);
  }
  return new VL(k, v);
}`,
  l_join: 'function l_join(l, sep, o) { const v = VS(l, o, "string"); return typeof sep === "string" ? v.join(sep) : F(); }',
  l_indexOf: "function l_indexOf(l, x, o) { const i = GD(l, S(o)).v.indexOf(IV(x) ? x : F()); return i < 0 ? F() : i; }",
  l_get: `function l_get(l, key, o) {
  const g = GD(l, S(o));
  if (g.i === undefined) {
    g.i = new Map();
    for (let i = 0; i < g.k.length; i++) if (!g.i.has(g.k[i])) g.i.set(g.k[i], g.v[i]);
  }
  return typeof key === "string" && g.i.has(key) ? g.i.get(key) : F();
}`,
  l_group: `function l_group(l, keys, o) {
  const h = L(keys);
  GD(l, S(o));
  GD(h, S(o));
  if (h.v.length !== l.v.length) F();
  const groups = new Map();
  for (let i = 0; i < l.v.length; i++) {
    const x = l.v[i], key = h.v[i];
    if (x === E || key === E) continue;
    if (typeof key !== "string") F();
    let g = groups.get(key);
    if (g === undefined) groups.set(key, (g = new VL([], [])));
    g.k.push(l.k[i]);
    g.v.push(x);
  }
  return new VL([...groups.keys()], [...groups.values()]);
}`,
  l_sortBy: `function l_sortBy(l, o, by) {
  const g = GD(l, S(o)), v = by === undefined ? g.v : g.v.map((x) => by(x)), t = typeof v[0];
  if (v.some((x) => typeof x !== t || (t !== "number" && t !== "string") || Number.isNaN(x))) F();
  const order = v.map((_x, i) => i).sort((i, j) => (v[i] < v[j] ? -1 : v[i] > v[j] ? 1 : 0));
  return new VL(order.map((i) => g.k[i]), order.map((i) => g.v[i]));
}`,
  l_reduce: `function l_reduce(l, o, step, empty) {
  const { v } = GD(l, S(o));
  if (v.length === 0) return empty();
  let a = v[0];
  for (let i = 1; i < v.length; i++) a = step(a, v[i]);
  return a;
}`,
  l_includes: `function l_includes(l, x, o, has, eq) {
  const { v } = GD(l, S(o));
  if (!has(x)) F();
  for (let i = 0; i < v.length; i++) if (B(eq(x, v[i]))) return true;
  return false;
}`,
  l_fill: `function l_fill(n, x) {
  if (!Number.isSafeInteger(n) || n < 0 || n > ${String(MAX_ITERATIONS)} || x === undefined) F();
  return new VL(Array.from({ length: n }, (_x, i) => String(i)), new Array(n).fill(x));
}`,
};

/** The list ops with a second argument before their options, as in the interpreter. */
const WITH_ARGUMENT: ReadonlySet<string> = new Set(["take", "nth", "drop", "append", "without", "get", "indexOf", "group", "join"]);

/** The kind of the value of a list op, for the ops with one kind. The ops of the last line give a list of the module. */
const LIST_KINDS: Readonly<Record<string, Known>> = {
  count: "number", sum: "number", mean: "number", min: "number", max: "number", indexOf: "number",
  any: "boolean", all: "boolean", none: "boolean", includes: "boolean", join: "string",
  sortBy: "list", take: "list", drop: "list", append: "list", flat: "list", without: "list", distinct: "list", group: "list", setNth: "list",
};

/** This function indents some lines by one block. */
const ind = (lines: readonly string[]): readonly string[] => lines.map((x) => `  ${x}`);

/** This function gives a name or a literal that cannot throw. */
const atom = (code: string, kind?: Known): Piece => ({ s: [], code, kind, atom: true, safe: true });

/** This function gives the statements of some pieces, in their order. */
const stmts = (...pieces: readonly Piece[]): readonly string[] => pieces.flatMap((x) => x.s);

/** The code of a part that always gives an error of Vex. */
const FAILS: Piece = { s: [], code: "F()", kind: undefined, atom: false, safe: false };

/** This function gives the axis inside the tests of an axis, the tests in their order, and true for a reverse order. */
function partsOf(axis: Axis): { readonly base: Axis; readonly tests: readonly Expr[]; readonly reverse: boolean } {
  const tests: Expr[] = [];
  let x = axis;
  while (x.t === "where") {
    tests.unshift(x.test);
    x = x.axis;
  }
  return x.t === "reverse" ? { base: x.axis, tests, reverse: true } : { base: x, tests, reverse: false };
}

/** This function gives the value of an expression of literals and records, or `undefined` for another expression. */
function fixedOf(e: Expr): { readonly value: unknown } | undefined {
  if (e.tag === "lit") return { value: e.value };
  if (e.tag !== "rec") return undefined;
  const fields = Object.entries(e.fields).map(([name, x]) => [name, fixedOf(x)] as const);
  return fields.some(([, x]) => x === undefined) ? undefined : { value: Object.fromEntries(fields.map(([name, x]) => [name, x?.value])) };
}

/** This function tells if a key of a memo node has one value for the run. Such a key reads only variables of the run. */
const ofRun = (key: Expr, env: Env): boolean => (key.tag === "var" ? !env.has(key.name) : (key.tag === "lit" || key.tag === "app" || key.tag === "rec") && children(key).every((x) => ofRun(x, env)));

/** The printer of one module. */
class DispatchPrinter {
  readonly #options: DispatchModuleOptions;
  readonly #domains: readonly AnyDomain[];
  readonly #memo: ReadonlyMap<Expr, readonly Expr[]>;
  /** The copies of the domains, the functions of the op sites and the literals, by name. */
  readonly decls = new Map<string, string>();
  /** The names of `decls` that hold a copy of a function of a domain. */
  readonly copies = new Set<string>();
  /** The constants of the run. */
  readonly constants: string[] = [];
  /** The variables of the run that the program reads, with the name of each in the code. */
  readonly vars = new Map<string, string>();
  readonly #lazy = new Map<Expr, string>();
  readonly #sites = new Map<string, string>();
  #names = 0;

  constructor(expr: Expr, options: DispatchModuleOptions) {
    this.#options = options;
    this.#domains = (options.domains ?? []).map(formOf);
    this.#memo = memoNodes(expr);
    const open = this.#domains.find((d) => d.methods === "all");
    if (open !== undefined) throw new NotStandalone(`the domain ${open.name} takes each method of a value as an op, so a module cannot copy its ops`);
  }

  #fresh(prefix: string): string {
    return `${prefix}${String(this.#names++)}`;
  }

  /** This method gives statements that catch an error of Vex. With `faults` at `throw`, another exception goes on. */
  try(body: readonly string[], caught: readonly string[]): readonly string[] {
    const head = this.#options.faults === "throw" ? ["} catch (x) {", "  if (x !== E) throw x;"] : ["} catch {"];
    return ["try {", ...ind(body), ...head, ...ind(caught), "}"];
  }

  // ---------------------------------------------------------------- the domains

  /** This method gives the values that check the copy of a function with a parameter of the domain `i`. */
  #samples(i: number): readonly unknown[] {
    const d = this.#domains[i] as AnyDomain;
    if (d.primitive !== undefined) return SAMPLES[d.primitive];
    if (d.samples === undefined) throw new NotStandalone(`the domain ${d.name} gives no samples, so a module cannot check a copy of its op`);
    return d.samples();
  }

  /** This method gives the values that check the copy of a function with a parameter of each kind. */
  #mixed(): readonly unknown[] {
    return [...SAMPLES.string, ...SAMPLES.number, ...SAMPLES.boolean, {}, [], vexList([]), ...this.#domains.flatMap((d): readonly unknown[] => (d.primitive === undefined && d.samples !== undefined ? d.samples() : []))];
  }

  /** This method declares a copy of a function of a domain, and gives its name. */
  #copy(name: string, f: (...a: never[]) => unknown, samples: readonly (readonly unknown[])[], what: string): string {
    if (!this.copies.has(name)) this.decls.set(name, `const ${name} = ${copied(f, samples, what)};`);
    this.copies.add(name);
    return name;
  }

  /** This method gives code that tells if the domain `i` accepts a value (KIND.PRIMITIVE). A test that throws gives false. */
  #accepts(i: number, code: string): string {
    const d = this.#domains[i] as AnyDomain;
    if (d.primitive !== undefined) return `typeof ${code} === "${d.primitive}"`;
    const name = `T${String(i)}`;
    if (!this.decls.has(name)) {
      const is = this.#copy(`D${String(i)}_is`, d.is, [[...this.#mixed(), null, undefined]], `the test "is" of the domain ${d.name}`);
      this.decls.set(name, `const ${name} = (x) => { try { return ${is}(x); } catch { return false; } };`);
    }
    return `${name}(${code})`;
  }

  /**
   * This method gives the name of the check of the value of an op (CALL.RESULT). The value is not `undefined` or `null`,
   * a number is finite, and the check `valid` of the first domain that accepts the value gives true.
   */
  #check(): string {
    if (this.decls.has("CK")) return "CK";
    const valid = this.#domains.findLastIndex((d) => d.valid !== undefined);
    const tests = this.#domains.slice(0, valid + 1).map((d, i) => {
      const copy = d.valid === undefined ? undefined : this.#copy(`D${String(i)}_valid`, d.valid, [this.#samples(i)], `the check "valid" of the domain ${d.name}`);
      return `  if (${this.#accepts(i, "x")}) return ${copy === undefined ? "x" : `${copy}(x) ? x : F()`};`;
    });
    this.decls.set("CK", ["function CK(x) {", '  if (x === undefined || x === null || (typeof x === "number" && !Number.isFinite(x))) F();', ...tests, "  return x;", "}"].join("\n"));
    return "CK";
  }

  /** This method gives the domains with a function for an op, in their order. */
  #having(op: string): readonly number[] {
    if (!isOpName(op)) return [];
    return this.#domains.flatMap((d, i) => {
      if (!Object.hasOwn(d.ops, op)) return [];
      if ((d.ops[op] as OpSpec<unknown>).fn === undefined) throw new NotStandalone(`the op "${op}" of the domain ${d.name} is a method of its values, so a module cannot copy it`);
      return [i];
    });
  }

  /** This method gives the statements for the op of the domain `i` on the names `args`. They return the value of the op. */
  #domainOp(i: number, op: string, args: readonly string[]): readonly string[] {
    const d = this.#domains[i] as AnyDomain;
    const spec = d.ops[op] as OpSpec<unknown>;
    const given = args.slice(1);
    if (!takesCount(spec, given.length)) return ["return F();"];
    const lifts = (j: number): boolean => d.fromScalar !== undefined && liftsAt(spec.liftScalar, j);
    const lifted = given.flatMap((x, j) => (lifts(j) ? [`if (typeof ${x} === "number") ${x} = ${this.#copy(`D${String(i)}_from`, d.fromScalar as (x: number) => unknown, [SAMPLES.number], `the lift of the domain ${d.name}`)}(${x});`] : []));
    const kindOf = (j: number): string => spec.params?.[j] ?? "any";
    const checks = given.flatMap((x, j) => {
      const kind = kindOf(j);
      return kind === "any" ? [] : [`if (!(${kind === "domain" ? this.#accepts(i, x) : `typeof ${x} === "${kind}"`})) F();`];
    });
    const samples = given.map((_x, j) => {
      const kind = kindOf(j);
      if (kind === "domain") return this.#samples(i);
      if (kind !== "any") return SAMPLES[kind as "number" | "string" | "boolean"];
      // Two parameters of each kind have all the pairs. A third one has three values, so the check stays short.
      return j < 2 ? this.#mixed() : [1, "a", {}];
    });
    // A copy at each count of arguments, because the function can read an argument that a call does not give.
    const index = Object.keys(d.ops).indexOf(op);
    const copy = this.#copy(`D${String(i)}_${String(index)}_${String(args.length)}`, spec.fn as (...a: never[]) => unknown, [this.#samples(i), ...samples], `the op "${op}" of the domain ${d.name}`);
    return [...given.map((x) => `${x} = P(${x});`), "let r;", "try {", ...ind([...lifted, ...checks, `r = ${copy}(${args.join(", ")});`]), "} catch {", "  F();", "}", `return ${this.#check()}(r);`];
  }

  /**
   * This method gives the name of the function of an op site (COMPILE.MODULE.DISPATCH). A list goes to the list op first.
   * Then the first domain with the op that accepts the value takes it. An array goes to the list op last (LIST.ARRAY).
   * `extra` tells the sites apart whose list op has a literal option. A step of a list op has no `onList`.
   */
  #site(op: string, count: number, onList: OnList | undefined, extra = ""): string {
    const key = `${op} ${String(count)} ${onList === undefined ? "step" : "site"} ${extra}`;
    const known = this.#sites.get(key);
    if (known !== undefined) return known;
    const name = this.#fresh("d");
    this.#sites.set(key, name);
    const args = Array.from({ length: count }, (_x, i) => `a${String(i)}`);
    const at = (i: number): string => args[i] ?? "undefined";
    const having = this.#having(op);
    const lines = [
      ...(onList === undefined ? ["a0 = P(a0);"] : ['if (typeof a0 === "object" && !Array.isArray(a0)) {', "  const l = V(a0);", `  if (l !== undefined) return ${onList("l", at)};`, "}"]),
      ...having.flatMap((i) => [`if (${this.#accepts(i, "a0")}) {`, ...ind(this.#domainOp(i, op, args)), "}"]),
      ...(onList === undefined ? [] : [`if (Array.isArray(a0)) return ${onList("V(a0)", at)};`]),
      ...(op === "fill" && extra === "" ? [`return l_fill(a0, ${at(1)});`] : ["return F();"]),
    ];
    this.decls.set(name, [`function ${name}(${args.join(", ")}) {`, ...ind(lines), "}"].join("\n"));
    return name;
  }

  // ---------------------------------------------------------------- the values

  /** This method gives the code of a literal inside another literal. A list there is a `vex.list`. */
  #inner(value: unknown): string {
    if (value === undefined) return "undefined";
    if (Array.isArray(value)) return `Object.freeze([${Array.from(value, (x) => this.#inner(x)).join(", ")}])`;
    const piece = this.#literal(value);
    return piece.kind === "list" ? `P(${piece.code})` : piece.code;
  }

  /** This method gives a literal. An object is one constant of the module. */
  #literal(value: unknown): Piece {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new NotStandalone("a literal is a number that is not finite");
      return atom(Object.is(value, -0) ? "-0" : String(value), "number");
    }
    if (typeof value === "string") return atom(JSON.stringify(value), "string");
    if (typeof value === "boolean") return atom(String(value), "boolean");
    if (value === null) return atom("null");
    const constant = (code: string, kind?: Known): Piece => {
      const name = this.#fresh("q");
      this.decls.set(name, `const ${name} = ${code};`);
      return atom(name, kind);
    };
    if (isVexList(value)) return constant(`new VL(${JSON.stringify(value.items.map((x) => x.key))}, [${value.items.map((x) => (x.result.ok ? this.#inner(x.result.value) : "E")).join(", ")}])`, "list");
    if (Array.isArray(value)) return constant(this.#inner(value));
    if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) return constant(`Object.freeze({ ${Object.entries(value).map(([k, x]) => `[${JSON.stringify(k)}]: ${this.#inner(x)}`).join(", ")} })`);
    throw new NotStandalone("a literal is not a value of JSON or a list");
  }

  /** This method gives the code of a part of the program at a place. */
  expr(e: Expr, at: Place): Piece {
    const keys = this.#memo.get(e);
    return keys !== undefined && keys.every((x) => ofRun(x, at.env)) ? this.#constant(e) : this.#print(e, at);
  }

  /** This method gives a read of a constant of the run (COMPILE.MODULE.DISPATCH.ONCE). Its first read evaluates it. */
  #constant(e: Expr): Piece {
    const original = originalOf(e);
    let name = this.#lazy.get(original);
    if (name === undefined) {
      name = this.#fresh("c");
      this.#lazy.set(original, name);
      const value = this.#print(e, { env: new Map(), focus: new Focus("-1", false) });
      const cell = `${name}v`;
      this.constants.push(`let ${cell} = Z;`, `const ${name} = () => {`, ...ind([`if (${cell} === Z) {`, ...ind(this.try([...value.s, `${cell} = ${value.code};`], [`${cell} = E;`])), "}", `return H(${cell});`]), "};");
    }
    return { s: [], code: `${name}()`, kind: undefined, atom: false, safe: false };
  }

  #print(e: Expr, at: Place): Piece {
    switch (e.tag) {
      case "lit":
        return this.#literal(e.value);
      case "var":
        return this.#var(e.name, at);
      case "ref":
        return this.#ref(e, at);
      case "rec": {
        const fields = Object.entries(e.fields).map(([name, x]) => [name, this.expr(x, at)] as const);
        const code = `Object.freeze({ ${fields.map(([name, x]) => `[${JSON.stringify(name)}]: ${this.#outer(x)}`).join(", ")} })`;
        return { s: stmts(...fields.map(([, x]) => x)), code, kind: undefined, atom: false, safe: fields.every(([, x]) => x.safe) };
      }
      case "let":
        return this.#let(e, at);
      case "call":
        return this.#call(e, at);
      case "app":
        return this.#app(e, at);
      case "each":
        return this.#each(e, at);
      case "fold":
        return this.#fold(e, at);
      case "iterate":
        return this.#iterate(e, at);
      case "fn":
        throw new NotStandalone("a function outside the bindings of a let");
      case "fix":
      case "last":
      case "ext":
        throw new NotStandalone(`the form "${e.tag}" with the option "dispatch" at "run"`);
    }
  }

  /** This method gives a value for a domain, a record or the host: a list is a `vex.list`. */
  #outer(x: Piece): string {
    return x.kind === undefined || x.kind === "list" ? `P(${x.code})` : x.code;
  }

  /** This method gives a boolean, or an error for another value. */
  #bool(x: Piece): string {
    return x.kind === "boolean" ? x.code : `B(${x.code})`;
  }

  /** This method gives a value that code can read more than one time. */
  #named(x: Piece): Piece {
    if (x.atom) return x;
    const name = this.#fresh("b");
    return { ...x, s: [...x.s, `const ${name} = ${x.code};`], code: name, atom: true };
  }

  /** This method gives a name that holds the value of a part, or the sentinel `E` for its error. */
  #hold(e: Expr, at: Place): { readonly s: readonly string[]; readonly held: NamedValue } {
    const bound = e.tag === "var" ? at.env.get(e.name) : undefined;
    if (bound?.t === "value") return { s: [], held: bound };
    const x = this.expr(e, at);
    if (x.safe) {
      const named = this.#named(x);
      return { s: named.s, held: { t: "value", code: named.code, held: false, kind: x.kind } };
    }
    const name = this.#fresh("b");
    return { s: [`let ${name};`, ...this.try([...x.s, `${name} = ${x.code};`], [`${name} = E;`])], held: { t: "value", code: name, held: true, kind: x.kind } };
  }

  #var(name: string, at: Place): Piece {
    const bound = at.env.get(name);
    if (bound?.t === "fn") throw new NotStandalone(`the name "${name}" is a function, not a value`);
    if (bound !== undefined) return bound.held ? { s: [], code: `H(${bound.code})`, kind: bound.kind, atom: false, safe: false } : atom(bound.code, bound.kind);
    const { vars } = this.#options.schema;
    if (vars === undefined || !Object.hasOwn(vars, name)) throw new NotStandalone(`a variable that is not in the schema: "${name}"`);
    const code = this.vars.get(name) ?? this.#fresh("v");
    this.vars.set(name, code);
    return atom(code, primitiveOf(vars[name] as Kind));
  }

  /** This method gives the focus after the moves of an address (NAV.COMPUTED). Each move is one statement. */
  #moved(moves: Addr, at: Place): { readonly s: readonly string[]; readonly focus: Focus } {
    const s: string[] = [];
    // Each computed key evaluates at the place of the address.
    const keys = moves.map((m) => {
      const e = moveExpr(m);
      const x = e === undefined ? undefined : this.#named(this.expr(e, at));
      s.push(...(x?.s ?? []));
      return x?.code;
    });
    let { focus } = at;
    moves.forEach((m, i) => {
      const step = (code: string): void => {
        const name = this.#fresh("j");
        s.push(`const ${name} = ${code};`);
        focus = new Focus(name, true);
      };
      switch (m.t) {
        case "key":
          return step(`KA(${keys[i] ?? JSON.stringify(m.key)}, n)`);
        case "index":
          return step(`AT(${keys[i] ?? JSON.stringify(m.i)}, n)`);
        case "other":
          return step(`OT(${focus.read()}, n)`);
        case "offset":
          return step(m.d.length === 1 ? `OA(${focus.read()}, ${String(m.d[0])}, n)` : "F()");
        case "origin":
          focus = new Focus("o", true);
          return undefined;
        case "parent":
          throw new NotStandalone('the move "parent" with the option "dispatch" at "run"');
      }
    });
    return { s, focus };
  }

  #ref(e: ExprOf<"ref">, at: Place): Piece {
    const { s, focus } = this.#moved(e.at ?? [], at);
    const record = focus.sure ? `R[${focus.read()}]` : `RC(R, ${focus.read()})`;
    const [field, ...more] = e.path;
    const safe = s.length === 0 && focus.sure;
    if (field === undefined) return { s, code: record, kind: undefined, atom: false, safe };
    const { fields } = this.#options.schema;
    if (fields === undefined || !Object.hasOwn(fields, field) || !isFieldName(field)) throw new NotStandalone(`a read of a field that is not in the schema: "${e.path.join(".")}"`);
    const kind = fields[field] as Kind | ListKind | "any";
    const read = `${record}[${JSON.stringify(field)}]`;
    if (more.length > 0) return { s, code: more.reduce((x, f) => (isFieldName(f) ? `G(${x}, ${JSON.stringify(f)})` : "F()"), read), kind: undefined, atom: false, safe: false };
    // A record can be without a field of the kind any and without an optional field (COMPILE.MODULE.OPTIONAL).
    if (kind === "any" || this.#options.schema.optional?.includes(field) === true) return { s, code: `N(${read})`, kind: kind === "any" ? undefined : primitiveOf(kind), atom: false, safe: false };
    return { s, code: read, kind: primitiveOf(kind), atom: false, safe };
  }

  #let(e: ExprOf<"let">, at: Place): Piece {
    const s: string[] = [];
    const env = new Map(at.env);
    for (const [name, x] of Object.entries(e.bind)) {
      if (x.tag === "fn") {
        env.set(name, this.#function(x, at, s));
        continue;
      }
      const { s: before, held } = this.#hold(x, at);
      s.push(...before);
      env.set(name, held);
    }
    const body = this.expr(e.body, { env, focus: at.focus });
    return { ...body, s: [...s, ...body.s], safe: body.safe };
  }

  /** This method declares a function of the program (FN.BIND). It takes the focus of its call and its parameters. */
  #function(e: ExprOf<"fn">, at: Place, s: string[]): NamedFunction {
    const code = this.#fresh("f");
    const focus = new Focus(this.#fresh("j"), false);
    const params = e.params.map((name) => [name, { t: "value", code: this.#fresh("p"), held: true, kind: undefined }] as const);
    const body = this.expr(e.body, { env: new Map<string, NamedValue | NamedFunction>([...at.env, ...params]), focus });
    s.push(`const ${code} = (${[focus.code, ...params.map(([, x]) => x.code)].join(", ")}) => {`, ...ind([...body.s, `return ${body.code};`]), "};");
    return { t: "fn", code, params: e.params.length };
  }

  /** This method gives a call (FN.CALL). An argument that fails has an effect only where the body reads it (FN.ARGS). */
  #call(e: ExprOf<"call">, at: Place): Piece {
    const bound = at.env.get(e.fn);
    if (bound?.t !== "fn") throw new NotStandalone(`a call of "${e.fn}", which is not a function`);
    if (bound.params !== e.args.length) throw new NotStandalone(`a call of "${e.fn}" with ${String(e.args.length)} arguments, not ${String(bound.params)}`);
    const args = e.args.map((x) => this.#hold(x, at));
    return { s: args.flatMap((x) => x.s), code: `${bound.code}(${[at.focus.read(), ...args.map((x) => x.held.code)].join(", ")})`, kind: undefined, atom: false, safe: false };
  }

  #app(e: ExprOf<"app">, at: Place): Piece {
    const { op, args } = e;
    switch (op) {
      case "if":
        return this.#if(args, at);
      case "and":
      case "or":
        return this.#logic(op, args, at);
      case "ifError":
        return this.#ifError(args, at);
      case "errors":
        throw new NotStandalone('the list op "errors", because a module does not keep the errors of Vex');
    }
    if (args.length === 0) throw new NotStandalone(`the op "${op}" without arguments`);
    const listOp = isListOp(op);
    if (!listOp && op !== "fill" && this.#having(op).length === 0) throw new NotStandalone(`no domain of the program has the op "${op}"`);
    const pieces = args.map((x) => this.expr(x, at));
    const s = stmts(...pieces);
    const [onList, extra] = listOp ? this.#listOp(op, args) : [undefined, ""];
    const codes = pieces.map((x) => x.code);
    if (onList !== undefined && pieces[0]?.kind === "list") return { s, code: onList(codes[0] as string, (i) => codes[i] ?? "undefined"), kind: LIST_KINDS[op], atom: false, safe: false };
    // A site of an op that no list op has is not a step, because its function gives `fill` too.
    return { s, code: `${this.#site(op, args.length, onList, extra)}(${codes.join(", ")})`, kind: undefined, atom: false, safe: false };
  }

  /**
   * This method gives the code of a list op on a list, and the text that tells its literal options apart. The op of
   * `reduce` and the options of `reduce` and `sortBy` are literals, because the printer selects their domains.
   */
  #listOp(op: string, args: readonly Expr[]): readonly [OnList, string] {
    const literal = (i: number, what: string): unknown => {
      const e = args[i];
      if (e === undefined) return undefined;
      const x = fixedOf(e);
      if (x === undefined) throw new NotStandalone(`${what} of "${op}" is not a literal`);
      return x.value;
    };
    switch (op) {
      case "sortBy": {
        const by = (literal(1, "the option") as { readonly by?: unknown } | null | undefined)?.by;
        if (by !== undefined && typeof by !== "string") return [(): string => "F()", "none"];
        const step = by === undefined ? "undefined" : this.#site(by, 1, undefined);
        return [(l, at) => `l_sortBy(${l}, ${at(1)}, ${step})`, step];
      }
      case "reduce": {
        const name = literal(1, "the op");
        const domain = (literal(2, "the option") as { readonly domain?: unknown } | null | undefined)?.domain;
        if (typeof name !== "string") return [(): string => "F()", "none"];
        const step = this.#site(name, 2, undefined);
        const empty = this.#identity(name, domain);
        return [(l, at) => `l_reduce(${l}, ${at(2)}, ${step}, ${empty})`, `${step} ${empty}`];
      }
      case "includes": {
        const eq = this.#site("eq", 2, undefined);
        const has = this.#having("eq").map((i) => this.#accepts(i, "x"));
        this.decls.set("HE", `const HE = (x) => { x = P(x); return ${has.join(" || ") || "false"}; };`);
        return [(l, at) => `l_includes(${l}, ${at(1)}, ${at(2)}, HE, ${eq})`, ""];
      }
      case "setNth":
        return [(l, at) => `l_setNth(${l}, ${at(1)}, ${at(2)}, ${at(3)})`, ""];
      default:
        return [WITH_ARGUMENT.has(op) ? (l, at): string => `l_${op}(${l}, ${at(1)}, ${at(2)})` : (l, at): string => `l_${op}(${l}, ${at(1)})`, ""];
    }
  }

  /** This method gives a function for the value of `reduce` over no values (LIST.EMPTY): the identity of one domain, or an error. */
  #identity(op: string, domain: unknown): string {
    const found = this.#domains.flatMap((d, i) => (Object.hasOwn(d.ops, op) && (d.ops[op] as OpSpec<unknown>).identity !== undefined && (domain === undefined || d.name === domain) ? [i] : []));
    const [only, second] = found;
    if (only === undefined || second !== undefined) return "F";
    const d = this.#domains[only] as AnyDomain;
    const copy = this.#copy(`D${String(only)}_${String(Object.keys(d.ops).indexOf(op))}_id`, (d.ops[op] as OpSpec<unknown>).identity as () => unknown, [], `the identity of the op "${op}" of the domain ${d.name}`);
    this.decls.set(`${copy}e`, `const ${copy}e = () => { try { return ${copy}(); } catch { return F(); } };`);
    return `${copy}e`;
  }

  // ---------------------------------------------------------------- the special forms

  /** This method gives an argument of a special form. A form without the argument gives an error where it reads it. */
  #arg(args: readonly Expr[], i: number, at: Place): Piece {
    const e = args[i];
    return e === undefined ? FAILS : this.expr(e, at);
  }

  #if(args: readonly Expr[], at: Place): Piece {
    const [cond, a, b] = [0, 1, 2].map((i) => this.#arg(args, i, at)) as [Piece, Piece, Piece];
    const kind = a.kind === b.kind ? a.kind : undefined;
    const safe = cond.safe && cond.kind === "boolean" && a.safe && b.safe;
    if (a.s.length === 0 && b.s.length === 0) return { s: cond.s, code: `(${this.#bool(cond)} ? ${a.code} : ${b.code})`, kind, atom: false, safe };
    const name = this.#fresh("b");
    return { s: [...cond.s, `let ${name};`, `if (${this.#bool(cond)}) {`, ...ind([...a.s, `${name} = ${a.code};`]), "} else {", ...ind([...b.s, `${name} = ${b.code};`]), "}"], code: name, kind, atom: true, safe };
  }

  #logic(op: "and" | "or", args: readonly Expr[], at: Place): Piece {
    const [first = FAILS, ...rest] = args.map((x) => this.expr(x, at));
    const safe = [first, ...rest].every((x) => x.safe && x.kind === "boolean");
    if (rest.every((x) => x.s.length === 0)) return { s: first.s, code: `(${[first, ...rest].map((x) => this.#bool(x)).join(op === "and" ? " && " : " || ")})`, kind: "boolean", atom: false, safe };
    const name = this.#fresh("b");
    const s = rest.flatMap((x) => [`if (${op === "and" ? "" : "!"}${name}) {`, ...ind([...x.s, `${name} = ${this.#bool(x)};`]), "}"]);
    return { s: [...first.s, `let ${name} = ${this.#bool(first)};`, ...s], code: name, kind: "boolean", atom: true, safe };
  }

  #ifError(args: readonly Expr[], at: Place): Piece {
    const [first, second] = [this.#arg(args, 0, at), this.#arg(args, 1, at)];
    if (first.safe) return first;
    const name = this.#fresh("b");
    const s = [`let ${name};`, ...this.try([...first.s, `${name} = ${first.code};`], [...second.s, `${name} = ${second.code};`])];
    return { s, code: name, kind: first.kind === second.kind ? first.kind : undefined, atom: true, safe: second.safe };
  }

  // ---------------------------------------------------------------- the loops

  /** This method gives the statements of a loop over the targets of an axis. */
  #loop(e: { readonly axis: Axis; readonly at?: Addr; readonly as?: ItemNames }, at: Place, body: LoopBody): readonly string[] {
    const { base, tests, reverse } = partsOf(e.axis);
    const { s, focus: from } = this.#moved(e.at ?? [], at);
    const testsOf = (place: Place): readonly string[] =>
      tests.flatMap((x) => {
        const t = this.expr(x, place);
        return [...t.s, `if (!${this.#bool(t)}) continue;`];
      });
    const j = this.#fresh("j");
    const loopOver = (head: string, first: readonly string[] = []): readonly string[] => {
      const focus = new Focus(j, true);
      const place = { env: at.env, focus };
      return [...s, `for (${head}) {`, ...ind([...first, ...body.target(testsOf(place), place, `String(${j})`)]), "}"];
    };
    const rows = reverse ? `let ${j} = n - 1; ${j} >= 0; ${j}--` : `let ${j} = 0; ${j} < n; ${j}++`;
    switch (base.t) {
      case "all":
        return loopOver(rows);
      case "others":
        return loopOver(rows, [`if (${j} === ${from.read()}) continue;`]);
      case "other":
        return loopOver(`const ${j} of [OT(${from.read()}, n)]`);
      case "window": {
        if (!Number.isInteger(base.from) || !Number.isInteger(base.to)) throw new NotStandalone('the axis "window" with a bound that is not an integer');
        const f = from.read();
        const [low, high] = [`Math.max(0, ${f} + ${String(base.from)})`, `Math.min(n - 1, ${f} + ${String(base.to)})`];
        const z = this.#fresh("z");
        const loop = loopOver(reverse ? `let ${j} = ${high}, ${z} = ${low}; ${j} >= ${z}; ${j}--` : `let ${j} = ${low}, ${z} = ${high}; ${j} <= ${z}; ${j}++`);
        return from.sure ? loop : [`if (${f} < 0) F();`, ...loop];
      }
      case "list":
        return this.#listLoop(e.as, base.list, reverse, { env: at.env, focus: from }, s, j, testsOf, body);
      case "ancestors":
      case "children":
      case "descendants":
      case "neighbors":
      case "predecessors":
      case "reachable":
      case "reverse":
      case "siblings":
      case "successors":
      case "table":
      case "where":
        throw new NotStandalone(`the axis "${base.t}" with the option "dispatch" at "run"`);
    }
  }

  /** This method gives a loop over the items of a list (AXIS.LIST). The index counts the items with a value. */
  #listLoop(as: ItemNames | undefined, list: Expr, reverse: boolean, at: Place, before: readonly string[], j: string, testsOf: (place: Place) => readonly string[], body: LoopBody): readonly string[] {
    const source = this.expr(list, at);
    const [l, i, k, x, c, p] = ["l", "i", "k", "x", "i", "i"].map((prefix) => this.#fresh(prefix)) as [string, string, string, string, string, string];
    const focus = new Focus(j, false);
    const items = new Map(at.env);
    if (as !== undefined) items.set(as[0], { t: "value", code: x, held: false, kind: undefined });
    if (as?.[1] !== undefined) items.set(as[1], { t: "value", code: p, held: false, kind: "number" });
    const inner = body.target(testsOf({ env: at.env, focus }), { env: items, focus }, k);
    const counts = as?.[1] !== undefined;
    return [
      ...before,
      ...source.s,
      `const ${l} = ${source.kind === "list" ? source.code : `L(${source.code})`};`,
      ...(counts ? [`let ${c} = ${reverse ? `GD(${l}, false).v.length` : "-1"};`] : []),
      reverse ? `for (let ${i} = ${l}.v.length - 1; ${i} >= 0; ${i}--) {` : `for (let ${i} = 0; ${i} < ${l}.v.length; ${i}++) {`,
      ...ind([
        `const ${k} = ${l}.k[${i}], ${x} = ${l}.v[${i}];`,
        `if (${x} === E) {`,
        ...ind(body.bad(k)),
        "}",
        ...(counts ? [`const ${p} = ${reverse ? "--" : "++"}${c};`] : []),
        ...(focus.used ? [`const ${j} = KI(${k}, n);`] : []),
        ...inner,
      ]),
      "}",
    ];
  }

  #each(e: ExprOf<"each">, at: Place): Piece {
    const [k, v] = [this.#fresh("k"), this.#fresh("w")];
    const loop = this.#loop(e, at, {
      bad: (key) => [`${k}.push(${key});`, `${v}.push(E);`, "continue;"],
      target: (tests, place, key) => {
        const x = this.expr(e.body, place);
        if (x.safe && tests.length === 0) return [...x.s, `${k}.push(${key});`, `${v}.push(${x.code});`];
        const t = this.#fresh("b");
        return [`let ${t};`, ...this.try([...tests, ...x.s, `${t} = ${x.code};`], [`${t} = E;`]), `${k}.push(${key});`, `${v}.push(${t});`];
      },
    });
    return { s: [`const ${k} = [], ${v} = [];`, ...loop], code: `new VL(${k}, ${v})`, kind: "list", atom: false, safe: false };
  }

  /** This method gives the first values of the names of a loop (LOOP.NAMES), and the statements of one step. */
  #loopNames(e: { readonly init: Names; readonly step: Names }, at: Place): { readonly s: readonly string[]; readonly names: Env; readonly step: (place: Place) => readonly string[] } {
    const names = new Map<string, NamedValue>();
    const s: string[] = [];
    for (const [name, x] of Object.entries(e.init)) {
      const first = this.expr(x, at);
      const code = this.#fresh("a");
      s.push(...first.s, `let ${code} = ${first.code};`);
      // A step can change the kind of a value, so the printer does not know the kind.
      names.set(name, { t: "value", code, held: false, kind: undefined });
    }
    const step = (place: Place): readonly string[] => {
      // Each step reads the values before it, so the names change after all the values.
      const next = Object.entries(e.step).map(([name, x]) => {
        const value = this.expr(x, place);
        const code = this.#fresh("b");
        return { before: [...value.s, `const ${code} = ${value.code};`], after: `${(names.get(name) as NamedValue).code} = ${code};` };
      });
      return [...next.flatMap((x) => x.before), ...next.map((x) => x.after)];
    };
    return { s, names, step };
  }

  #fold(e: ExprOf<"fold">, at: Place): Piece {
    const { s, names, step } = this.#loopNames(e, at);
    const loop = this.#loop(e, at, {
      bad: () => ["F();"],
      // The names of an item come after the names of the loop, so they hide them (AXIS.LIST.SCOPE).
      target: (tests, { env, focus }) => {
        const items = [e.as?.[0], e.as?.[1]].flatMap((name) => (name === undefined ? [] : [[name, env.get(name) as NamedValue] as const]));
        return [...tests, ...step({ env: new Map([...at.env, ...names, ...items]), focus })];
      },
    });
    const result = this.expr(e.result, { env: new Map([...at.env, ...names]), focus: at.focus });
    return { ...result, s: [...s, ...loop, ...result.s], safe: false };
  }

  #iterate(e: ExprOf<"iterate">, at: Place): Piece {
    const { s, names, step } = this.#loopNames(e, at);
    const place = { env: new Map([...at.env, ...names]), focus: at.focus };
    const axis = limitAxis(e);
    const count = this.#fresh("i");
    const limit = axis === undefined ? [] : [`let ${count} = 0;`, ...this.#loop({ axis }, at, { bad: () => ["F();"], target: (tests) => [...tests, `${count}++;`] }), `if (${count} > ${String(MAX_ITERATIONS)}) F();`];
    const k = this.#fresh("i");
    const until = e.until === undefined ? undefined : this.expr(e.until, place);
    const end = axis === undefined ? JSON.stringify(e.limit) : count;
    const body = [...(until === undefined ? [] : [...until.s, `if (${this.#bool(until)}) break;`]), `if (${k} === ${end}) ${until === undefined ? "break" : "F()"};`, ...step(place)];
    const result = this.expr(e.result, place);
    return { ...result, s: [...s, ...limit, `for (let ${k} = 0; ; ${k}++) {`, ...ind(body), "}", ...result.s], safe: false };
  }

  // ---------------------------------------------------------------- the input

  /** This method gives code that is true for an input of a kind of the schema. */
  accepts(kind: Kind | ListKind, code: string): string {
    if (typeof kind === "object") return `LK(${code}, (x) => ${this.accepts(kind.list, "x")})`;
    const primitive = primitiveOf(kind);
    if (primitive !== undefined) return `typeof ${code} === "${primitive}"`;
    const i = this.#domains.findIndex((d) => kindOfDomain(d) === kind);
    if (i < 0) throw new NotStandalone(`the schema has the kind ${kind}, and no domain has it`);
    return this.#accepts(i, code);
  }
}

/**
 * This function gives the reason why no module with the option `dispatch` at `run` has the other options, or `undefined`.
 * `emitModuleTypes` uses it too, so the types of a module and the module refuse the same options.
 */
export function dispatchReason(options: DispatchModuleOptions): string | undefined {
  if (options.space !== undefined && options.space !== "array") return `the space "${options.space}" with the option "dispatch" at "run"`;
  if (options.lists === "plain") return 'the option "lists" at "plain" with the option "dispatch" at "run"';
  if (options.keys === true) return 'the option "keys" with the option "dispatch" at "run"';
  return undefined;
}

/**
 * This function gives the source of the module of a program with the option `dispatch` at `run`. The program passed the
 * checks of the interpreter, and each place of it has its own object. A part of the program or an option that such a
 * module does not have throws a `NotStandalone` with the reason.
 */
export function printDispatched(expr: Expr, options: DispatchModuleOptions, name: string): string {
  const bad = dispatchReason(options) ?? nameReason(name);
  if (bad !== undefined) throw new NotStandalone(bad);
  const p = new DispatchPrinter(expr, options);
  const value = p.expr(expr, { env: new Map(), focus: new Focus("o", true) });
  // A missing field of the kind any gives the error of Vex at its read, as in the interpreter (REF.MISSING).
  const absent = (f: string): string => (options.schema.optional?.includes(f) === true ? `r[${JSON.stringify(f)}] === undefined || r[${JSON.stringify(f)}] === null || ` : "");
  const fields = Object.entries(options.schema.fields ?? {}).flatMap(([f, k]) => (k === "any" ? [] : [` || !(${absent(f)}${p.accepts(k, `r[${JSON.stringify(f)}]`)})`])).join("");
  const vars = Object.entries(options.schema.vars ?? {}).map(([f, k]) => (k === "any" ? ` || vars[${JSON.stringify(f)}] === undefined` : ` || !(${p.accepts(k, `vars[${JSON.stringify(f)}]`)})`)).join("");
  const C = "const C = (m) => { throw new VexContractError(m); };";
  const run = [
    '  if (!Array.isArray(records)) C("the records are not an array");',
    "  W = new WeakMap();",
    "  const R = records;",
    "  const n = R.length;",
    "  for (let i = 0; i < n; i++) {",
    "    const r = R[i];",
    `    if (typeof r !== "object" || r === null${fields}) C(\`the record \${i} does not keep the schema\`);`,
    "  }",
    `  if (typeof vars !== "object" || vars === null${vars}) C("the variables do not keep the schema");`,
    ...[...p.vars].map(([v, code]) => `  const ${code} = vars[${JSON.stringify(v)}];`),
    ...ind(p.constants),
    "  const out = new Array(n);",
    "  for (let o = 0; o < n; o++) {",
    ...ind(ind(p.try([...value.s, `out[o] = P(${value.code});`], ["out[o] = VEX_ERROR;"]))),
    "  }",
    "  return out;",
    "}",
  ];
  const decls = liveDecls(new Map([...Object.entries(HELPERS), ...p.decls]), run.join("\n"));
  const textWith = (head: string, tail: readonly string[]): string =>
    [
      "// Generated by @mark1russell7/vex-compiler from a Vex program. Do not edit.",
      ERROR_NOTE,
      "export class VexContractError extends Error {}",
      "/** The value of a key where the program gives an error of Vex. */",
      "export const VEX_ERROR = Object.freeze({ vexError: true });",
      "const E = {};",
      ...(p.constants.length > 0 ? ["const Z = {};"] : []),
      C,
      ...decls.values(),
      `${head}(records, vars) {`,
      ...run,
      ...tail,
      "",
    ].join("\n");
  const code = textWith("function", []);
  const inner = hasWord(code.replace(ERROR_NOTE, ""), name) ? innerName(name, namesOfCode(code)) : name;
  const source = inner === name ? textWith(`export function ${name}`, []) : textWith(`function ${inner}`, [`export { ${inner} as ${name} };`]);
  const fault = nameFault(source, () => [...p.copies].map((x) => p.decls.get(x) as string));
  if (fault !== undefined) throw new NotStandalone(fault);
  return source;
}
