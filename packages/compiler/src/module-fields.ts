/**
 * The rule of the printer that keeps the fields of a record state in names (`COMPILER.md` §4.4, COMPILE.MODULE.FIELDS).
 * A fold that makes a new record at each item makes one object for each item. V8 can not remove that object, because the
 * state lives from one item to the next. The names hold the same fields with no object.
 *
 * The rule reads the lines of a printed run, as `module-tidy.ts` does. A line that the rule does not know stops it. A word
 * in a text also counts as a use of the state, so a text can stop the rule. No text changes.
 */
import { type Expression, parseExpressionAt } from "acorn";
import { codeOf, indentOf, inWord, wordAt } from "./module-lines.ts";

/** The start of the declaration of a loop state. */
const LET = "let l";

/** The declaration of a check of a domain. The groups are its name and its test of `x` in brackets. */
const CHECK = (): RegExp => /^const (\w+) = \(x\) => \((\(.+\)) \? x : F\(\)\);$/;

/** The name of a field that can be a part of a printed name. */
const FIELD = (): RegExp => /^[A-Za-z]\w*$/;

/** A field that a state reads or sets, with the name that holds it. */
type Names = (field: string) => string;

/** This function gives the field after each read of the name in a line. The value `undefined` is a read of the whole value. */
function readsOf(line: string, name: string): readonly (string | undefined)[] {
  const fields: (string | undefined)[] = [];
  for (let at = wordAt(line, name, 0); at >= 0; at = wordAt(line, name, at + 1)) if (!isField(line, at)) fields.push(fieldAfter(line, at + name.length));
  return fields;
}

/** This function tells if the word at a place is the field of a value. The word after `...` is not a field. */
const isField = (code: string, at: number): boolean => code[at - 1] === "." && code[at - 2] !== ".";

/** This function gives the field in the form `.field` at a place, or `undefined`. */
function fieldAfter(code: string, at: number): string | undefined {
  if (code[at] !== ".") return undefined;
  let end = at + 1;
  while (inWord(code, end)) end++;
  return code.slice(at + 1, end);
}

/** This function writes the name of a field at each read `name.field` in the code of a line. A text keeps its characters. */
function named(line: string, name: string, to: Names): string {
  if (wordAt(line, name, 0) < 0) return line;
  const code = codeOf(line);
  let out = "";
  let done = 0;
  for (let at = wordAt(code, name, 0); at >= 0; at = wordAt(code, name, at + 1)) {
    if (isField(code, at)) continue;
    const field = fieldAfter(code, at + name.length) as string;
    out += line.slice(done, at) + to(field);
    done = at + name.length + 1 + field.length;
  }
  return out + line.slice(done);
}

/** A leaf of a step: a new record, or a name that holds a record. Each leaf has the checks around it, the inner check first. */
type Leaf = { readonly fields: ReadonlyMap<string, string>; readonly checks: readonly string[] } | { readonly from: string; readonly checks: readonly string[] };
/** A step: a leaf, or a choice between two steps. */
type Step = Leaf | { readonly test: string; readonly yes: Step; readonly no: Step };

/** This function gives the fields of a new record, or `undefined` for a record with another form of a field. */
function fieldsOf(code: string, node: Expression & { type: "ObjectExpression" }): ReadonlyMap<string, string> | undefined {
  const fields = new Map<string, string>();
  for (const p of node.properties) {
    if (p.type !== "Property" || p.computed || p.method || p.kind !== "init" || p.key.type !== "Identifier" || !FIELD().test(p.key.name) || fields.has(p.key.name)) return undefined;
    fields.set(p.key.name, code.slice(p.value.start, p.value.end));
  }
  return fields;
}

/** This function reads the value of a step. The result is `undefined` for a form that the rule does not know. */
function stepOf(code: string, node: Expression, checks: readonly string[]): Step | undefined {
  if (node.type === "Identifier") return { from: node.name, checks };
  if (node.type === "ConditionalExpression") {
    const yes = stepOf(code, node.consequent, checks);
    const no = stepOf(code, node.alternate, checks);
    return yes === undefined || no === undefined ? undefined : { test: code.slice(node.test.start, node.test.end), yes, no };
  }
  if (node.type === "ObjectExpression") {
    const fields = fieldsOf(code, node);
    return fields === undefined ? undefined : { fields, checks };
  }
  // A call of a check has one argument. An op has another name, so it stops the rule.
  if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || !node.callee.name.startsWith("k_") || node.arguments.length !== 1) return undefined;
  return stepOf(code, node.arguments[0] as Expression, [node.callee.name, ...checks]);
}

/** This function gives the leaves of a step. */
const leavesOf = (step: Step): readonly Leaf[] => ("test" in step ? [...leavesOf(step.yes), ...leavesOf(step.no)] : [step]);

/** The check that finds a result that is not a value. It passes each record. */
const ANY_VALUE = "k_value";

/** This function gives the test of each check of a domain that reads only the fields of a record. */
function testsOf(decls: ReadonlyMap<string, string>, names: ReadonlySet<string>, fields: ReadonlySet<string>): ReadonlyMap<string, string> | undefined {
  const tests = new Map<string, string>();
  for (const name of names) {
    const test = CHECK().exec(decls.get(name) ?? "")?.[2];
    if (test === undefined || test.includes("=>")) return undefined;
    const reads = readsOf(test, "x");
    if (reads.length === 0 || !reads.every((f) => f !== undefined && fields.has(f))) return undefined;
    tests.set(name, test);
  }
  return tests;
}

/** This function tells if a statement starts with a text. A print reads each line here, so a line without the text makes no object (COMPILE.MODULE.COST). */
// Stryker disable next-line ConditionalExpression: a line without the text does not start with it, so the first test only saves an object.
const opens = (line: string, start: string): boolean => line.includes(start) && line.startsWith(start, indentOf(line));

/** This function gives the spaces at the start of a line. */
const padOf = (line: string): string => " ".repeat(indentOf(line));

/** The checks of a state: the test of each one, and the checks that each value of the state passed before. */
interface Checks {
  readonly tests: ReadonlyMap<string, string>;
  readonly held: ReadonlySet<string>;
}

/**
 * This function gives the checks that a value passed. The code is a call of a check, the read `G(c1)` of a constant with
 * such a call, or a name of such a constant. Each other code gives no check, so its state keeps each test.
 */
function passedBy(lines: readonly string[], code: string): readonly string[] {
  const node = parseExpressionAt(code, 0, { ecmaVersion: "latest" });
  if (node.type === "Identifier") {
    const start = `const ${node.name} = `;
    const line = lines.find((x) => opens(x, start));
    return line === undefined || !line.endsWith(";") ? [] : passedBy(lines, line.slice(indentOf(line) + start.length, -1));
  }
  if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || node.arguments.length !== 1) return [];
  const [arg] = node.arguments as [Expression];
  const inner = (x: Expression): readonly string[] => passedBy(lines, code.slice(x.start, x.end));
  if (node.callee.name.startsWith("k_")) return [node.callee.name, ...inner(arg)];
  if (node.callee.name === "G") return inner(arg);
  // The constant of a run is `T(() => value)`. It holds the value or the error sentinel, and `G` stops at the sentinel.
  return node.callee.name === "T" && arg.type === "ArrowFunctionExpression" && arg.body.type !== "BlockStatement" ? inner(arg.body) : [];
}

/** This function gives the parts of a test that `&&` joins. A part in parentheses keeps them, so `&&` can join the parts again. */
function partsOf(test: string): readonly string[] {
  const parts = (x: Expression): readonly Expression[] => {
    const bare = x.type === "ParenthesizedExpression" ? x.expression : x;
    return bare.type === "LogicalExpression" && bare.operator === "&&" ? [...parts(bare.left), ...parts(bare.right)] : [x];
  };
  return parts(parseExpressionAt(test, 0, { ecmaVersion: "latest", preserveParens: true })).map((x) => test.slice(x.start, x.end));
}

/** This function gives the statements of a step on the names of the fields. A failed check leaves each name as it was. */
function printed(step: Step, state: string, fields: readonly string[], checks: Checks, pad: string): readonly string[] {
  const own: Names = (f) => `${state}_${f}`;
  if ("test" in step) {
    const [yes, no] = [step.yes, step.no].map((x) => printed(x, state, fields, checks, `${pad}  `)) as [readonly string[], readonly string[]];
    return [`${pad}if (${named(step.test, state, own)}) {`, ...yes, `${pad}} else {`, ...no, `${pad}}`];
  }
  // The state passed a held check, so only the parts of its test that read a changed field can fail now.
  const checksOn = (names: Names, changed: readonly string[]): readonly string[] =>
    step.checks.flatMap((k) => {
      if (k === ANY_VALUE) return [];
      const test = checks.tests.get(k) as string;
      const all = partsOf(test);
      const open = checks.held.has(k) ? all.filter((x) => readsOf(x, "x").some((f) => changed.includes(f as string))) : all;
      const left = open.length === all.length ? test : `(${open.join(" && ")})`;
      return open.length === 0 ? [] : [`${pad}if (!${named(left, "x", names)}) F();`];
    });
  if ("from" in step) {
    if (step.from === state) return checksOn(own, []);
    return [...step.checks.map((k) => `${pad}${k}(${step.from});`), ...fields.map((f) => `${pad}${own(f)} = ${step.from}.${f};`)];
  }
  const next: Names = (f) => `n${state.slice(1)}_${f}`;
  const changed = fields.filter((f) => step.fields.get(f) !== `${state}.${f}`);
  const now: Names = (f) => (changed.includes(f) ? next(f) : own(f));
  // The fields run in the order of the record, because the first failure ends the step.
  const values = [...step.fields].filter(([f]) => changed.includes(f)).map(([f, code]) => `${pad}const ${next(f)} = ${named(code, state, own)};`);
  return [...values, ...checksOn(now, changed), ...changed.map((f) => `${pad}${own(f)} = ${next(f)};`)];
}

/** This function gives the code of each choice of a step. */
const choicesOf = (step: Step): readonly string[] => ("test" in step ? [step.test, ...choicesOf(step.yes), ...choicesOf(step.no)] : []);

/**
 * This function gives the lines with the fields of the state in names. The state is the declaration at the line `at`. The
 * result is `undefined` when a use of the state stops the rule.
 */
function split(lines: readonly string[], at: number, state: string, init: string, decls: ReadonlyMap<string, string>): readonly string[] | undefined {
  const indent = indentOf(lines[at] as string);
  const sets = `${state} = `;
  const reads: string[] = [];
  let set: string | undefined;
  let end = at + 1;
  // Most states are numbers, so the walk ends at the first read of the whole value.
  for (; end < lines.length && indentOf(lines[end] as string) >= indent; end++) {
    const line = lines[end] as string;
    if (opens(line, sets)) {
      if (set !== undefined || !line.endsWith(";")) return undefined;
      set = line;
      continue;
    }
    for (const field of readsOf(line, state)) {
      if (field === undefined) return undefined;
      reads.push(field);
    }
  }
  if (set === undefined) return undefined;
  const code = set.slice(indentOf(set) + sets.length, -1);
  const value = parseExpressionAt(code, 0, { ecmaVersion: "latest" });
  // The parse ends at the first statement, so a line with a second one stops the rule. Only the end of brackets can follow.
  const step = code.slice(value.end).replaceAll(")", "") === "" ? stepOf(code, value, []) : undefined;
  if (step === undefined) return undefined;
  const leaves = leavesOf(step);
  const made = leaves.flatMap((x) => ("fields" in x ? [x] : []));
  const [first] = made;
  if (first === undefined) return undefined;
  const fields = [...first.fields.keys()];
  const has = new Set(fields);
  // Each new record has the same fields and a check of its domain, so each value of the state is a record with them.
  if (!made.every((x) => x.fields.size === has.size && [...x.fields.keys()].every((f) => has.has(f)) && x.checks.some((k) => k !== ANY_VALUE))) return undefined;
  const codes = [...made.flatMap((x) => [...x.fields.values()]), ...choicesOf(step)];
  if (![...reads, ...codes.flatMap((x) => readsOf(x, state))].every((f) => f !== undefined && has.has(f))) return undefined;
  const tests = testsOf(decls, new Set(leaves.flatMap((x) => x.checks.filter((k) => k !== ANY_VALUE))), has);
  if (tests === undefined) return undefined;
  const own: Names = (f) => `${state}_${f}`;
  // Each other leaf sets the state, so a check is held when the first value and each other leaf passed it.
  const from = leaves.filter((x) => !("from" in x && x.from === state));
  const held = new Set(passedBy(lines, init).filter((k) => from.every((x) => x.checks.includes(k))));
  return [
    ...lines.slice(0, at),
    `${padOf(lines[at] as string)}let { ${fields.map((f) => `${f}: ${own(f)}`).join(", ")} } = ${init};`,
    ...lines.slice(at + 1, end).flatMap((x) => (opens(x, sets) ? printed(step, state, fields, { tests, held }, padOf(x)) : [named(x, state, own)])),
    ...lines.slice(end),
  ];
}

/**
 * This function keeps the fields of each record state of a fold in names (COMPILE.MODULE.FIELDS). The state must have one
 * step that makes a new record, and each other use of the state must read one field.
 */
export function fieldStates(decls: ReadonlyMap<string, string>, lines: readonly string[]): readonly string[] {
  let out = lines;
  // The rule only changes the lines from the line `at`, so the walk goes on at the next line.
  for (let at = 0; at < out.length; at++) {
    const line = out[at] as string;
    if (!opens(line, LET) || !line.includes(" = ") || !line.endsWith(";")) continue;
    const init = line.indexOf(" = ");
    out = split(out, at, line.slice(indentOf(line) + "let ".length, init), line.slice(init + " = ".length, -1), decls) ?? out;
  }
  return out;
}
