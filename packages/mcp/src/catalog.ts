/**
 * The catalog of the domains, for the skill of Vex and for its MCP server. It gives each domain, and for each op its call,
 * its result, its lifting, its laws and its identity. The catalog comes from the domain objects, so the catalog and the
 * code cannot differ.
 *
 * The result of an op comes from its declaration `returns`. Without it, the catalog uses the op with a sample of each
 * argument, and it gives the kind of the value.
 */
import { domainOf, listItemKind, type AnyDomain, type OpSpec, type ParamKind } from "@mark1russell7/vex";
import { Angle, AngleDomain, BoolDomain, Color, ColorDomain, DateDomain, DigraphDomain, InsetsDomain, JsonDomain, LiftedNDVectorDomain, LocalDate, NDVector, NDVectorDomain, NumDomain, NumRecordDomain, TextDomain, Vec2, Vec2Domain, XYDomain } from "@mark1russell7/vex-domains";
import { QuantityDomain } from "@mark1russell7/vex-domains/quantity";

/** A domain of the catalog: its import name, the domain, the type of its values, a sample value and a short description. */
export interface Entry {
  readonly name: string;
  readonly d: AnyDomain;
  readonly type: string;
  readonly sample: unknown;
  readonly about: string;
}

/** The domains of the catalog, in the order of the catalog. */
export const CATALOG: readonly Entry[] = [
  { name: "NumDomain", d: NumDomain, type: "number", sample: 2, about: "Numbers. A result that is not finite gives `#NUM!`." },
  { name: "BoolDomain", d: BoolDomain, type: "boolean", sample: true, about: "Booleans." },
  { name: "TextDomain", d: TextDomain, type: "string", sample: "ab", about: "Texts. `epochMillis` reads an ISO 8601 time with `Z` or an offset, and cuts a fraction to milliseconds: it does not round it. `slice` takes a start and an optional end, and a negative position counts back from the end." },
  { name: "Vec2Domain", d: Vec2Domain, type: "Vec2", sample: new Vec2(3, 4), about: "2D vectors: `new Vec2(x, y)`, or `vec2` of `NumDomain`. A component that is not finite gives `#NUM!`." },
  { name: "XYDomain", d: XYDomain, type: "XY", sample: { x: 3, y: 4 }, about: "2D vectors as plain data: `{ x, y }`, or `xy` of `NumDomain`. Each op is a function, so a standalone module can copy the domain. No op lifts a number. Put it before `NumRecordDomain`." },
  { name: "InsetsDomain", d: InsetsDomain, type: "Insets", sample: { startX: 1, startY: 2, endX: 3, endY: 4 }, about: "The four sides of an inset as plain data: `{ startX, startY, endX, endY }`, or `insets` of `NumDomain`. `start` and `end` give `XY` values, and a module can copy them. `startVec2` and `endVec2` give `Vec2` values, and a module refuses them. A side that is not finite gives `#NUM!`." },
  { name: "NDVectorDomain", d: NDVectorDomain, type: "NDVector", sample: new NDVector({ width: 3, height: 4 }), about: "Vectors with named components. A component that one vector does not have counts as 0. No op lifts a number." },
  { name: "LiftedNDVectorDomain", d: LiftedNDVectorDomain, type: "NDVector", sample: new NDVector({ width: 3, height: 4 }), about: "The vectors of `NDVectorDomain`, but a number argument of `add`, `subtract`, `multiply` or `dot` becomes `{ scalar: n }`." },
  { name: "NumRecordDomain", d: NumRecordDomain, type: "record of numbers", sample: { width: 3, height: 4 }, about: "Plain records of finite numbers, for example from `rec`. `toNDVector` makes a vector." },
  { name: "ColorDomain", d: ColorDomain, type: "Color", sample: new Color(0.2, 0.4, 0.6), about: "RGB colors, with the WCAG ops of contrast." },
  { name: "AngleDomain", d: AngleDomain, type: "Angle", sample: Angle.fromDegrees(30), about: "Angles." },
  { name: "DateDomain", d: DateDomain, type: "LocalDate", sample: LocalDate.of(2026, 10, 16), about: "Days of the calendar, without a time. `date` of `NumDomain` makes a date." },
  { name: "QuantityDomain", d: QuantityDomain, type: "Quantity", sample: { value: 155, unit: "mm" }, about: "Amounts in units as plain data: `{ value, unit }`, from the entry `@mark1russell7/vex-domains/quantity`. `@mark1russell7/quantity` converts each amount exactly, so `lte` of 155 mm and 16 cm is `true`. `add`, `subtract`, `min` and `max` give the unit of the receiver. Two amounts of different kinds give `#CALC!`. No op lifts a number. Put it before `JsonDomain`." },
  { name: "DigraphDomain", d: DigraphDomain, type: "Digraph", sample: { nodes: 3, froms: [0, 1], tos: [1, 2], costs: [2, 1] }, about: "A directed graph as plain data: `{ nodes, froms, tos, costs }`, with arcs in arrays and nodes as numbers from 0. `depthFirst(part)` gives the part `order`, `finished`, `parents` or `back` of a depth-first search. `aStar(start, goal, estimates)` gives the arcs of the cheapest path. Use them in place of a search with `iterate`: a module can copy them. Wrong data and a goal with no path give `#CALC!`. Put it before `JsonDomain`." },
  { name: "JsonDomain", d: JsonDomain, type: "JSON value", sample: { a: 1, b: [true, null] }, about: "JSON data: texts, finite numbers, booleans, arrays and plain objects, for example the documents of a database. Each op is a function, so a standalone module can copy the domain. Put it last, so that `add`, `eq` and the other ops of `NumDomain`, `TextDomain` and `BoolDomain` come first. `kinds` gives `\"null\"` for a `null` item. `field` of a missing key or of a `null` field gives `#CALC!`." },
];

const ALL = CATALOG.map((x) => x.d);

/** This function gives the type of a value: the type of its domain, or its JavaScript type. */
function typeOf(u: unknown): string {
  // An array is a list for the list ops (LIST.ARRAY), also when JsonDomain accepts it.
  if (Array.isArray(u)) return "list";
  const d = domainOf(ALL, u);
  const entry = CATALOG.find((x) => x.d === d);
  if (entry !== undefined) return entry.type;
  return typeof u;
}

/** This function gives a sample of a parameter. */
function sampleOf(kind: ParamKind, self: Entry): unknown {
  if (kind === "domain") return self.sample;
  if (kind === "number") return 1;
  if (kind === "boolean") return true;
  if (kind === "string") return self.d === NDVectorDomain || self.d === LiftedNDVectorDomain ? "width" : "b";
  return self.sample;
}

/** This function gives the function of an op: its `fn`, or the method of the sample value. */
const functionOf = (self: Entry, name: string, spec: OpSpec<unknown>): ((...a: unknown[]) => unknown) | undefined =>
  (spec.fn as ((...a: unknown[]) => unknown) | undefined) ?? (self.sample as Readonly<Record<string, ((...a: unknown[]) => unknown) | undefined>>)[name];

/** This function gives the parameters of an op: its declaration, or none for a function without parameters. */
function paramsOf(self: Entry, name: string, spec: OpSpec<unknown>): readonly ParamKind[] | undefined {
  if (spec.params !== undefined) return spec.params;
  const f = functionOf(self, name, spec);
  const arity = f === undefined ? undefined : spec.fn === undefined ? f.length : f.length - 1;
  return arity === 0 ? [] : undefined;
}

/** This function gives the result of an op: its declaration, or the type of the value of a call with samples. */
function resultOf(self: Entry, name: string, spec: OpSpec<unknown>): string {
  if (spec.returns === "domain") return self.type;
  // A result of another domain has the type of that domain.
  if (spec.returns?.startsWith("domain:") === true) return CATALOG.find((x) => `domain:${x.d.name}` === spec.returns)?.type ?? spec.returns;
  if (spec.returns === "any") return "value";
  const item = listItemKind(spec.returns);
  if (item !== undefined) return `list of ${item}`;
  if (spec.returns !== undefined) return spec.returns;
  const params = paramsOf(self, name, spec);
  if (params === undefined) return "not declared";
  // The call omits the optional arguments: a sample of a text is not a color space, for example.
  const args = params.slice(0, params.length - (spec.optional ?? 0)).map((k) => sampleOf(k, self));
  try {
    const value = spec.fn === undefined ? (self.sample as Record<string, (...a: unknown[]) => unknown>)[name]?.(...args) : (spec.fn as (...a: unknown[]) => unknown)(self.sample, ...args);
    return value === undefined ? "not declared" : typeOf(value);
  } catch {
    return "not declared";
  }
}

/** This function gives the text of a parameter kind for a domain. */
const paramText = (kind: ParamKind, type: string): string => (kind === "domain" ? type : kind === "any" ? "value" : kind);

/** This function gives the section of the catalog of one domain. */
export function domainText(self: Entry): string {
  const { d, type } = self;
  const rows = Object.entries(d.ops).map(([name, raw]) => {
    const spec = raw as OpSpec<unknown>;
    const declared = paramsOf(self, name, spec);
    const params = declared === undefined ? `${type}, …` : [type, ...declared.map((k, i) => (i < declared.length - (spec.optional ?? 0) ? paramText(k, type) : `[${paramText(k, type)}]`))].join(", ");
    const lift = spec.liftScalar === true ? "yes" : Array.isArray(spec.liftScalar) ? "some" : "";
    const identity = spec.identity === undefined ? "" : d.show === undefined ? JSON.stringify(spec.identity()) : d.show(spec.identity());
    return `| \`${name}\` | \`${name}(${params})\` | ${resultOf(self, name, spec)} | ${lift} | ${(spec.laws ?? []).join(", ")} | ${identity} | ${(spec.monotone ?? []).join(", ")} |`;
  });
  return [
    `## \`${self.name}\``,
    "",
    `${self.about} The values are of the type \`${type}\`.${d.fromScalar === undefined ? "" : " A number lifts to a value of the domain."}`,
    "",
    "| Op | Call | Result | Lifts numbers | Laws | Identity | Moves |",
    "|---|---|---|---|---|---|---|",
    ...rows,
  ].join("\n");
}

const HEADER = `# The catalog of the domains

The function \`catalogText\` of \`packages/mcp\` makes this file from the domain objects of \`@mark1russell7/vex-domains\`, and its test writes it. The MCP tool \`vex_catalog\` gives the same text. Do not change it by hand.

- An op applies to a receiver, the first argument. The first domain in \`vex(...)\` whose \`is\` accepts the receiver gives the op.
- In the builder, write \`value._.op(...rest)\`. In the IR, write \`app("op", receiver, ...rest)\`.
- An argument in brackets is optional. Another count of arguments gives \`#VALUE!\`.
- "Lifts numbers" means that a number argument becomes a value of the domain, for example 2 becomes the vector (2, 2).
- "Laws" are the claims of the op. The law checker of \`@mark1russell7/vex-testkit\` tests them.
- "Identity" is the value of \`reduce\` over an empty list.
- "Moves" gives the direction of the result for each argument, with the receiver first. The check of \`fix\` reads it. An op with no directions cannot take a value that reads \`last\`.
- "not declared" means that the op does not declare the kinds of its result or of its parameters.

## The ops of the core

These ops apply to each value. They are not ops of a domain.

| Op | What it gives |
|---|---|
| \`if(test, then, otherwise)\` | \`then\` or \`otherwise\`. Only the selected branch evaluates. |
| \`and(...)\`, \`or(...)\` | A boolean. The evaluation stops at the first value that decides. |
| \`ifError(value, fallback)\` | \`fallback\` when \`value\` gives an error. It does not hide \`#DEPTH!\` or \`#WORK!\`. It gives the default of a missing field: \`ifError(ref("state"), "")\` is the empty text for a record without \`state\`. |
| \`count\`, \`values\`, \`keys\`, \`errors\`, \`first\` | A fact of a list, for each kind of item |
| \`sum\`, \`mean\`, \`min\`, \`max\` | A number from a list of numbers. Other items give an error. |
| \`any\`, \`all\`, \`none\` | A boolean from a list of booleans |
| \`reduce(list, op)\` | The left fold of the list with the op of the domain of the items, for example \`reduce(sizes, "max")\` |
| \`sortBy(list)\` | A list with the items in the order of their values, from the smallest. The values are numbers or texts. |
| \`sortBy(list, { by })\` | A list with the items in the order of the results of the op \`by\` on their values, for example \`sortBy(bands, { by: "from" })\`. The results are numbers or texts. |
| \`take(list, n)\` | A list of the first \`n\` items |
| \`nth(list, i)\` | The value of the item at the position \`i\`, from 0 |
| \`setNth(list, i, value)\` | A list with the new value at the position \`i\`, from 0, as \`nth\` counts. The item keeps its key. A position past the last item gives \`#N/A\`. |
| \`drop(list, n)\` | A list of the items after the first \`n\` items |
| \`append(list, other)\` | A list of the items of \`list\`, and then the items of \`other\` |
| \`without(list, other)\` | A list of the items of \`list\` whose key is not the key of an item of \`other\` |
| \`flat(list)\` | A list of the items of the lists that are the values of the items, in order |
| \`get(list, key)\` | The value of the first item with the key \`key\`. A key that no item has gives \`#N/A\`. |
| \`indexOf(list, value)\` | The position of the first item with the value, from 0, as \`nth\` counts. The value is a number, a text or a boolean. A value that no item has gives \`#N/A\`. |
| \`includes(list, value)\` | \`true\` when an item equals the value by the op \`eq\` of the domain of the value, and else \`false\`. For example, \`includes(["ask", "request"], ref("kind"))\` tests a field against some values. A value without \`eq\` gives \`#NAME?\`. |
| \`fill(n, value)\` | A list of \`n\` items with the value, from 0 to 100000 items. The keys are the positions. |
| \`distinct(list)\` | A list of the first item of each value, in order. The values are numbers, texts or booleans. |
| \`group(list, keys)\` | A list with one item for each text of \`keys\`, in order. Its value is the list of the items at the positions of that text. |
| \`join(list, sep)\` | The texts of the items, with the text \`sep\` between them |

A list op skips error items. The option \`{ strict: true }\` gives the first error. A literal can be a list, for example the empty list \`{ "kind": "vex.list", "items": [] }\`, and a name of a loop can hold a list.

An array of a field or of a name is a list where a list op or the axis \`list\` needs one. The keys are the positions, from \`"0"\`. Thus \`count(fr)\`, \`nth(fr, 1)\` and \`take(fr, 2)\` read the array \`fr\`. A domain or a function of the host with the op comes first.

## The fixed point

The node \`fix(name, join, init, step)\` gives a column: a value for each row of the space. Its \`step\` reads the last round with \`last(name)\`. The join \`or\` or \`max\` moves a row up, and \`and\` or \`min\` moves a row down.

- The check proves that the step does not fall when the last round rises. A step without a proof gives an error before a run.
- Over a list that reads \`last\`, these list ops have a direction: \`any\`, \`all\`, \`min\` and \`max\` move up, and \`none\` moves down.
- The first argument of an op that reads \`last\` must have a known kind, for example \`add(last("d"), ref("w"))\`.
- A column of \`n\` rows makes \`n + 1\` rounds at most. A column that still changes then gives \`#NUM!\`.

## The names of a loop over a list

Over the axis \`list\`, the field \`as: [item]\` or \`as: [item, index]\` of \`each\` and \`fold\` names the value of each item, and then its position from 0. The body of \`each\` and the steps of \`fold\` see these names. The test of \`where\`, \`init\` and \`result\` do not see them. For example, \`each(axes.list(v("sizes")), app("multiply", v("w"), v("i")), undefined, ["w", "i"])\` gives each size times its position. In the builder, the body of \`each\` of a list chain gets the item and the index after the chain of the target: \`sizes.each((c, w, i) => w._.multiply(i))\`. The step of \`fold\` gets the index after the item.
`;

/** This function gives the text of the catalog: the header and the section of each domain. */
export function catalogText(): string {
  return `${HEADER}\n${CATALOG.map(domainText).join("\n\n")}\n`;
}
