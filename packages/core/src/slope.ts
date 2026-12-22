/**
 * The slope of a program (SLOPE.RESULT): a transform of a program into a second program. The second program gives the
 * derivative of the first program in one direction. It is a Vex program, so each tier, `emitModule` and `explain` take it.
 *
 * The direction is data: the options give the slope of each variable and of each field that moves. A part that moves
 * has a slope. A part with the slope zero stays the same near the point, for example a comparison. An op states
 * its partial derivatives as data (SLOPE.OPS). A part that the rules do not cover ends the transform with a reason.
 */
import type { AnyDomain, OpSpec, PartialSlope } from "./domain.ts";
import { MAX_NESTING, nestingError, type FreeFn } from "./evaluate.ts";
import { addrExprs, app, children, each, let_, listOf, lit, ref, toPath, v, type Axis, type Expr, type ExprOf, type Names } from "./ir.ts";
import { isListOp } from "./list.ts";

/**
 * The slope of an input: a number, or a name. The name is a variable for the slope of a variable, and a field path for
 * the slope of a field. Thus the host can give a value and the slope of that value (SLOPE.SEED).
 */
export type SlopeSeed = number | string;

/** The options of `slopeOf`: the inputs that move, and the domains and the functions of the host. */
export interface SlopeOptions {
  /** The slope of each variable that moves. For the derivative against the variable `d`, this is `{ d: 1 }`. */
  readonly vars?: Readonly<Record<string, SlopeSeed>>;
  /** The slope of each field that moves, by its dotted path. It applies at each address and in each table. */
  readonly fields?: Readonly<Record<string, SlopeSeed>>;
  /** The domains of the program. The domain of numbers has the ops of the slopes, for example `NumDomain`. */
  readonly domains?: readonly AnyDomain[];
  /** The functions of the host. A function states its partial derivatives in the property `slopes`. */
  readonly fns?: Readonly<Record<string, FreeFn>>;
}

/** The result of `slopeOf`: the program of the slope, or the reason that the rules do not give one. */
export type SlopeResult = { readonly ok: true; readonly program: Expr } | { readonly ok: false; readonly reason: string };

/** The slope of a part: an expression, or `undefined` for the slope zero. */
type Slope = Expr | undefined;

/** The slopes of the bound names around a part. A name that the map does not have is an input of the host. */
type Env = ReadonlyMap<string, Slope>;

/** The parts of an op that the transform reads, for an op of a domain and for a function of the host. */
type OpFacts = Pick<OpSpec<unknown>, "slopes" | "returns">;

/** The end of a transform. The methods of `Transform` throw it, and `slopeOf` gives its reason. */
class Refusal {
  readonly reason: string;

  constructor(reason: string) {
    this.reason = reason;
  }
}

const refuse = (reason: string): never => {
  throw new Refusal(reason);
};

const ZERO: Expr = lit(0);
const STRICT: Expr = lit({ strict: true });

/** The ops that the transform writes into a slope, with the domain of numbers (SLOPE.OPS). */
const WRITTEN = ["add", "multiply", "divide", "eq"] as const;

/** The list ops whose result is a count, a position or a boolean. The slope of such a result is zero. */
const DISCRETE: ReadonlySet<string> = new Set(["count", "any", "all", "none", "indexOf", "includes"]);

const isNumber = (e: Expr, n: number): boolean => e.tag === "lit" && e.value === n;

/** This function adds two slopes. */
function plus(a: Slope, b: Slope): Slope {
  if (a === undefined) return b;
  return b === undefined ? a : app("add", a, b);
}

/**
 * This function multiplies a partial derivative and a slope. When a branch of the partial
 * derivative is zero, the slope moves into the other branch. Thus a branch that the data does not select does not
 * evaluate (SLOPE.BRANCH).
 */
function times(partial: Expr, slope: Expr): Slope {
  if (isNumber(partial, 0)) return undefined;
  if (isNumber(partial, 1)) return slope;
  if (partial.tag === "app" && partial.op === "if") {
    const [test, yes, no] = partial.args as readonly [Expr, Expr, Expr];
    if (isNumber(no, 0)) return app("if", test, times(yes, slope) ?? ZERO, ZERO);
    if (isNumber(yes, 0)) return app("if", test, ZERO, times(no, slope) ?? ZERO);
  }
  return isNumber(slope, 1) ? partial : app("multiply", partial, slope);
}

/** This function gives an expression with the value `slope`, and with the error of `value` when `value` is not a number. */
const guarded = (value: Expr, slope: Expr): Expr => app("add", app("multiply", ZERO, value), slope);

/** This function gives the slope of an item. An item with an error gives zero, because a list op skips it (LIST.LENIENT). */
const ofItem = (value: Expr, slope: Expr): Expr => app("if", app("ifError", app("eq", app("multiply", ZERO, value), ZERO), lit(false)), slope, ZERO);

/** This function gives an axis without the targets whose test has an error (LIST.LENIENT). */
const withoutErrors = (a: Axis): Axis => (a.t === "where" ? { ...a, axis: withoutErrors(a.axis), test: app("ifError", a.test, lit(false)) } : a);

/** This function gives each name that a program binds or reads. It uses a stack, not recursion. */
function namesOf(e: Expr): { readonly bound: Set<string>; readonly read: Set<string> } {
  const bound = new Set<string>();
  const read = new Set<string>();
  const todo: Expr[] = [e];
  for (let x = todo.pop(); x !== undefined; x = todo.pop()) {
    todo.push(...children(x));
    const names = x.tag === "let" ? Object.keys(x.bind) : x.tag === "fn" ? x.params : x.tag === "each" ? (x.as ?? []) : x.tag === "fold" ? [...Object.keys(x.init), ...(x.as ?? [])] : x.tag === "iterate" ? Object.keys(x.init) : [];
    for (const name of names) bound.add(name);
    if (x.tag === "var") read.add(x.name);
  }
  return { bound, read };
}

/** This function tells if a domain accepts a number. The transform finds the op of a part that moves with it. */
function takesNumbers(d: AnyDomain): boolean {
  try {
    return d.is(1);
  } catch {
    return false;
  }
}

/** The transform of one program. */
class Transform {
  readonly #domains: readonly AnyDomain[];
  readonly #fns: Readonly<Record<string, FreeFn>>;
  readonly #vars: ReadonlyMap<string, SlopeSeed>;
  readonly #fields: readonly (readonly [path: readonly string[], seed: SlopeSeed])[];
  readonly #used: Set<string>;
  readonly #names = new Map<string, string>();

  constructor(e: Expr, opts: SlopeOptions) {
    this.#domains = opts.domains ?? [];
    this.#fns = opts.fns ?? {};
    this.#vars = new Map(Object.entries(opts.vars ?? {}));
    this.#fields = Object.entries(opts.fields ?? {}).map(([path, seed]) => [toPath(path), seed]);
    const { bound, read } = namesOf(e);
    const slopes = [...this.#vars.values()].filter((s) => typeof s === "string");
    for (const name of slopes) if (bound.has(name)) refuse(`the program binds the name "${name}", and the host gives a slope with that name`);
    this.#used = new Set([...bound, ...read, ...slopes]);
  }

  /** This method gives the program of the slope. The program has an error where the first program has an error (SLOPE.ERROR). */
  program(e: Expr): Expr {
    for (const op of WRITTEN) if (this.#ofNumber(op) === undefined) refuse(`no domain has the op "${op}" for numbers, and a slope needs it`);
    return guarded(e, this.#slope(e, new Map()) ?? ZERO);
  }

  /** This method gives the name of the slope of a bound name. No other name of the program is the same. */
  #nameOf(name: string): string {
    const known = this.#names.get(name);
    if (known !== undefined) return known;
    let next = `d_${name}`;
    while (this.#used.has(next)) next += "_";
    this.#used.add(next);
    this.#names.set(name, next);
    return next;
  }

  #slope(e: Expr, env: Env): Slope {
    switch (e.tag) {
      // The value of the last round belongs to a fix, and the case "fix" refuses each fix that moves.
      case "lit":
      case "last":
        return undefined;
      case "var":
        return env.has(e.name) ? env.get(e.name) : this.#seed(this.#vars.get(e.name), v);
      case "ref":
        return this.#ref(e, env);
      case "let":
        return this.#let(e, env);
      case "app":
        return this.#app(e, env);
      case "fold":
      case "iterate":
        return this.#loop(e, env);
      case "each":
        if (this.#body(e, env) !== undefined) refuse("a list with items that move has a slope only in the list ops sum and mean. Write another reduction as a fold");
        return undefined;
      case "call":
        if (env.get(e.fn) !== undefined) refuse(`the function "${e.fn}" reads an input that moves. Write its body in the place of the call`);
        return this.#still(e.args, env, `an argument of the function "${e.fn}"`);
      case "fn":
        return this.#slope(e.body, this.#hide(env, e.params));
      case "rec":
      case "fix":
        return this.#still(children(e), env, `a part of a node "${e.tag}"`);
      case "ext":
        return refuse(`the extension "${e.kind}" has no slope`);
    }
  }

  /** This method refuses a part that moves, in a place with no rule. */
  #still(parts: readonly Expr[], env: Env, what: string): undefined {
    for (const x of parts) if (this.#slope(x, env) !== undefined) refuse(`${what} moves, and it has no slope`);
    return undefined;
  }

  #seed(seed: SlopeSeed | undefined, read: (name: string) => Expr): Slope {
    if (typeof seed === "string") return read(seed);
    if (seed === undefined || seed === 0) return undefined;
    return Number.isFinite(seed) ? lit(seed) : refuse("the slope of an input is a finite number or a name");
  }

  #hide(env: Env, names: readonly string[]): Env {
    return new Map([...env, ...names.map((name) => [name, undefined] as const)]);
  }

  #ref(e: ExprOf<"ref">, env: Env): Slope {
    this.#still(addrExprs(e.at), env, "a move of an address");
    let slope: Slope;
    for (const [path, seed] of this.#fields) {
      if (!e.path.every((name, i) => name === path[i])) continue;
      if (e.path.length < path.length) refuse(`the record "${e.path.join(".")}" holds the field "${path.join(".")}", which moves. Read the field with its full path`);
      slope = this.#seed(seed, (name) => ref(name, e.at));
    }
    return slope;
  }

  /** This method adds a binding for the slope of each binding that moves. A let evaluates its bindings at one time. */
  #let(e: ExprOf<"let">, env: Env): Slope {
    const bound = new Map(env);
    const bind: Record<string, Expr> = { ...e.bind };
    for (const [name, x] of Object.entries(e.bind)) {
      const slope = this.#slope(x, env);
      const own = this.#nameOf(name);
      bound.set(name, slope === undefined ? undefined : v(own));
      if (slope !== undefined && x.tag !== "fn") bind[own] = slope;
    }
    const body = this.#slope(e.body, bound);
    return body === undefined ? undefined : let_(bind, body);
  }

  /**
   * This method adds a name to a loop for the slope of each name that moves (SLOPE.LOOP). A name moves when its first
   * value or its next value moves. Thus the method repeats the walk of the steps until no other name moves.
   */
  #loop(e: ExprOf<"fold" | "iterate">, env: Env): Slope {
    const items = e.tag === "fold" ? (e.as ?? []) : [];
    if (e.tag === "fold") this.#targets(e.axis, e.at, env);
    const names = Object.keys(e.init);
    const init = new Map(names.map((name) => [name, this.#slope(e.init[name] as Expr, env)]));
    const moving = new Set(names.filter((name) => init.get(name) !== undefined));
    const step = new Map<string, Slope>();
    const inner = (): Env => new Map([...env, ...names.map((name) => [name, moving.has(name) ? v(this.#nameOf(name)) : undefined] as const)]);
    for (let before = -1; before !== moving.size; ) {
      before = moving.size;
      const scope = this.#hide(inner(), items);
      for (const [name, x] of Object.entries(e.step)) step.set(name, this.#slope(x, scope));
      for (const [name, slope] of step) if (slope !== undefined) moving.add(name);
    }
    const result = this.#slope(e.result, inner());
    if (result === undefined) return undefined;
    const add = (own: Names, slopes: ReadonlyMap<string, Slope>): Names => ({
      ...own,
      ...Object.fromEntries([...moving].filter((name) => slopes.has(name)).map((name) => [this.#nameOf(name), slopes.get(name) ?? ZERO])),
    });
    return { ...e, init: add(e.init, init), step: add(e.step, step), result };
  }

  /** This method refuses a loop whose list or start moves. A test of `where` selects the targets, so it has the slope zero. */
  #targets(axis: Axis, at: ExprOf<"each">["at"], env: Env): void {
    const list = listOf(axis);
    this.#still([...(list === undefined ? [] : [list]), ...addrExprs(at)], env, "the list or the start of an axis");
  }

  /** This method gives the slope of the body of an `each`. */
  #body(e: ExprOf<"each">, env: Env): Slope {
    this.#targets(e.axis, e.at, env);
    return this.#slope(e.body, this.#hide(env, e.as ?? []));
  }

  #app(e: ExprOf<"app">, env: Env): Slope {
    const [head, ...rest] = e.args;
    if (e.op === "if") return this.#if(e.args, env);
    if (e.op === "ifError") return this.#ifError(e.args, env);
    if (e.op === "and" || e.op === "or" || this.#isTest(e.op)) return undefined;
    if (head?.tag === "each" && isListOp(e.op)) return DISCRETE.has(e.op) ? undefined : this.#reduce(e.op, head, rest, env);
    const slopes = e.args.map((x) => this.#slope(x, env));
    if (slopes.every((s) => s === undefined)) return undefined;
    const facts = this.#ofNumber(e.op);
    if (facts?.returns === "boolean") return undefined;
    if (facts?.slopes === undefined) {
      return facts === undefined && DISCRETE.has(e.op) && this.#all(e.op).length === 0 ? undefined : refuse(`the op "${e.op}" has no slope`);
    }
    const partials: readonly PartialSlope[] = facts.slopes;
    const slope = slopes.reduce<Slope>((sum, s, i) => {
      if (s === undefined) return sum;
      const partial = partials[i] ?? refuse(`the argument ${String(i + 1)} of the op "${e.op}" has no slope`);
      return plus(sum, times(partial(...e.args), s));
    }, undefined);
    return slope === undefined || slopes[0] !== undefined || this.#isKnown(head as Expr, e.op) ? slope : guarded(head as Expr, slope);
  }

  /** This method gives the slope of the branch that the test selects (SLOPE.BRANCH). */
  #if(args: readonly Expr[], env: Env): Slope {
    const [test, yes, no] = args;
    if (test === undefined || yes === undefined || no === undefined) return refuse('the form "if" needs three arguments');
    const slopes = [this.#slope(yes, env), this.#slope(no, env)] as const;
    return slopes.every((s) => s === undefined) ? undefined : app("if", test, slopes[0] ?? ZERO, slopes[1] ?? ZERO);
  }

  /** This method gives the slope of the argument that gives the value of `ifError`. An error of a slope stays an error. */
  #ifError(args: readonly Expr[], env: Env): Slope {
    const [first, second] = args;
    if (first === undefined || second === undefined) return refuse('the form "ifError" needs two arguments');
    const slopes = [this.#slope(first, env), this.#slope(second, env)] as const;
    if (slopes.every((s) => s === undefined)) return undefined;
    const chosen = ofItem(first, slopes[0] ?? ZERO) as ExprOf<"app">;
    return app("if", chosen.args[0] as Expr, chosen.args[1] as Expr, slopes[1] ?? ZERO);
  }

  /** This method gives the slope of `sum` and of `mean` over the bodies of an axis (SLOPE.LIST). */
  #reduce(op: string, list: ExprOf<"each">, rest: readonly Expr[], env: Env): Slope {
    const body = this.#body(list, env);
    this.#still(rest, env, `an option of the list op "${op}"`);
    if (body === undefined) return undefined;
    if (op !== "sum" && op !== "mean") return refuse(`the list op "${op}" has no slope. Write it as a fold`);
    const sum = app("sum", each(withoutErrors(list.axis), ofItem(list.body, body), list.at, list.as), STRICT);
    return op === "sum" ? sum : app("divide", sum, app("count", list));
  }

  /** This method gives each op with a name: of each domain, and of the functions of the host. */
  #all(op: string): readonly OpFacts[] {
    const own = this.#domains.flatMap((d) => (Object.hasOwn(d.ops, op) ? [d.ops[op] as OpFacts] : []));
    return Object.hasOwn(this.#fns, op) ? [...own, this.#fns[op] as OpFacts] : own;
  }

  /** This method tells if each op with a name gives a boolean. */
  #isTest(op: string): boolean {
    const all = this.#all(op);
    return all.length > 0 && all.every((x) => x.returns === "boolean");
  }

  /** This method gives the op that the interpreter finds for a number, in the order of the interpreter. */
  #ofNumber(op: string): OpFacts | undefined {
    const domain = this.#domains.find((d) => takesNumbers(d) && Object.hasOwn(d.ops, op));
    if (domain !== undefined) return domain.ops[op] as OpFacts;
    return Object.hasOwn(this.#fns, op) ? this.#fns[op] : undefined;
  }

  /**
   * This method tells if the first argument of an op surely selects the op of numbers. Without another domain with the op,
   * each other value gives an error in the first program. A slope with an unsure argument gets a check (SLOPE.RECEIVER).
   */
  #isKnown(head: Expr, op: string): boolean {
    if (head.tag === "lit" && typeof head.value === "number") return true;
    return this.#domains.every((d) => takesNumbers(d) || !(d.methods === "all" || Object.hasOwn(d.ops, op)));
  }
}

/**
 * This function gives the program of the slope of a program (SLOPE.RESULT). The options give the inputs that move. The
 * result has the reason when a part that moves has no rule (SLOPE.REFUSE).
 */
export function slopeOf(e: Expr, options: SlopeOptions): SlopeResult {
  const deep = nestingError(e);
  if (deep !== undefined) return { ok: false, reason: deep };
  try {
    const program = new Transform(e, options).program(e);
    // EVAL.NESTING: the slope is deeper than the program.
    return nestingError(program) === undefined ? { ok: true, program } : { ok: false, reason: `the slope has more than ${String(MAX_NESTING)} levels` };
  } catch (thrown) {
    if (thrown instanceof Refusal) return { ok: false, reason: thrown.reason };
    throw thrown;
  }
}
