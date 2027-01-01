# @mark1russell7/vex-domains

[![npm](https://img.shields.io/npm/v/@mark1russell7/vex-domains)](https://www.npmjs.com/package/@mark1russell7/vex-domains) [![license](https://img.shields.io/npm/l/@mark1russell7/vex-domains)](https://github.com/metrograph-labs/vex/blob/main/LICENSE)

Domains for [Vex](https://metrograph-labs.github.io/vex/), the typed spreadsheet formulas over TypeScript objects. A domain tells Vex which values belong to it, which ops they have, and which laws the ops obey.

## Install

```sh
npm install @mark1russell7/vex @mark1russell7/vex-domains
```

## Domains

| Domain | Values | Example ops |
|---|---|---|
| `Vec2Domain` | `Vec2`: a 2D vector. In a standalone module, it is plain `{ x, y }` data. | `x`, `y`, `add`, `max`, `multiply`, `floor`, `length`, `dot`, `rotate` |
| `XYDomain` | `{ x, y }`: a 2D vector as plain data in each tier | `x`, `y`, `add`, `max`, `multiply`, `floor`, `dot`, `along`, `across`, `compose`, `select`, `length` |
| `InsetsDomain` | `{ startX, startY, endX, endY }`: the four sides of an inset as plain data. A number lifts to four sides | `startX`, `start`, `end`, `add`, `scale` |
| `NDVectorDomain` | `NDVector`: a vector with named components | `add`, `subtract`, `min`, `max`, `scale`, `dot`, `get` |
| `LiftedNDVectorDomain` | `NDVector`, as `NDVectorDomain`. A number argument `n` lifts to the vector `{ scalar: n }`. Use one of the two, because the first one in the list takes the value | `add`, `multiply`, `max` |
| `NumRecordDomain` | plain objects of finite numbers | `toNDVector` |
| `NumDomain` | numbers | `add`, `multiply`, `min`, `max`, `sqrt`, `floor`, `gt`, `vec2`, `xy`, `insets`, `date` |
| `BoolDomain` | booleans | `and`, `or`, `xor`, `not` |
| `TextDomain` | texts | `concat`, `length`, `codePoints`, `epochMillis`, `upper`, `lower`, `trim`, `contains`, `startsWith`, `slice` |
| `DigraphDomain` | `{ nodes, froms, tos, costs }`: a directed graph as plain data. Put it before `JsonDomain`. | `from`, `to`, `cost`, `depthFirst`, `aStar` |
| `JsonDomain` | JSON data: texts, numbers, booleans, arrays and plain objects. Put it last. | `kind`, `kinds`, `fields`, `field`, `leaves` |
| `ColorDomain` | `Color`: an RGB color | `mix`, `add`, `multiply`, `luminance`, `relativeLuminance`, `contrast` |
| `AngleDomain` | `Angle`: an angle | `add`, `normalize`, `sin`, `cos`, `degrees` |
| `DateDomain` | `LocalDate`: a day of the calendar, with no time and no time zone | `add`, `subtract`, `addMonths`, `endOfMonth`, `weekday`, `lte`, `max` |
| `QuantityDomain` | `{ value, unit }`: an amount in a unit of `@mark1russell7/quantity`. Import it from `@mark1russell7/vex-domains/quantity` | `add`, `lte`, `max`, `ratio`, `convert`, `valueIn` |
| `FnDomain`, `MaybeDomain` | Two example domains: function wrappers and `Maybe`. They are deprecated, and version 0.30.0 removes them. Use `Optional` of `@mark1russell7/optional` for an optional value | `invoke`, `map`, `chain`, `valueOr` |

## Example

The far corner of each box: its position plus its size.

```ts doctest
import { space, vex } from "@mark1russell7/vex";
import { Vec2, Vec2Domain } from "@mark1russell7/vex-domains";

const root = vex(Vec2Domain).over(space.record({ A: { position: new Vec2(2, 2), size: new Vec2(5, 4) } }));
root.from("position")._.add("size").at("A"); // => { tag: "some", value: new Vec2(7, 6) }
```

## Two dimensions in one value

When a program calculates the same value for x and y, use one `Vec2`, not two numbers. The op `vec2` of `NumDomain` makes a vector, and the ops `x` and `y` give its components. The ops `add`, `subtract`, `multiply`, `divide`, `min` and `max` work on each component, and they lift a number to a vector. A list of vectors needs `reduce("max")`, because the list op `max` takes only numbers.

```ts doctest
import { space, vex } from "@mark1russell7/vex";
import { NumDomain, Vec2, Vec2Domain } from "@mark1russell7/vex-domains";

const items = vex(NumDomain, Vec2Domain).over(space.array([{ w: 10, h: 20 }, { w: 30, h: 5 }]));
const cell = items.start(0).each((t) => t.from("w")._.vec2(t.from("h"))).reduce("max")._.max(1);
cell.at("0"); // => { tag: "some", value: new Vec2(30, 20) }
```

## Amounts in units

`QuantityDomain` of the entry `@mark1russell7/vex-domains/quantity` reads amounts in units, for example `{ value: 155, unit: "mm" }`. The package `@mark1russell7/quantity` converts each amount exactly. Thus a program compares 155 mm with 16 cm, and a sum of 0.1 m and 0.2 m is 0.3 m. Two amounts of different kinds give `#CALC!` with the reason.

```ts doctest
import { space, vex } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";
import { QuantityDomain } from "@mark1russell7/vex-domains/quantity";

const cases = space.record({ tower: { cooler: { value: 155, unit: "mm" }, room: { value: 16, unit: "cm" } } });
const fits = vex(NumDomain, QuantityDomain).over(cases).from("cooler")._.lte("room");

fits.at("tower"); // => { tag: "some", value: true }
```

The entry is apart from the main entry, so a bundle without amounts does not get the unit tables.

## The size and the copies

The package has one file for each module, and its import has no side effects. Thus a bundler keeps only the domains that you import. A bundle with `ColorDomain` alone has less than 3.2 KB after the minifier, without `@mark1russell7/vex`.

A program can load two copies of this package, for example one in a bundle and one from npm. Each class has a shared mark, so the domains of one copy accept the values of the other copy. `instanceof` does not. To test a value, use the domain, for example `ColorDomain.is(value)`.

## The structures of the domains

The entry `@mark1russell7/vex-domains/structure` gives the laws of each domain as data. `TYPES` tells which structures the ops of a domain are, for example a lattice of `min` and `max`. Each structure has the laws that hold. For some laws that a reader can expect, it has values that break them. No claim and no such values means that the entry tells nothing about the law. `WITHOUT_STRUCTURE` gives the domains with no structure, each with its reason.

A float add rounds, so `(0.1 + 0.2) + 0.3` and `0.1 + (0.2 + 0.3)` are different numbers. The field `tolerances` gives the bound of each law that only the rounding breaks. The bounds apply when no step overflows and no product underflows.

| Ops | Laws within a bound | Bound of the difference |
|---|---|---|
| `add` of numbers, vectors, insets, angles and colors | associative | `5 · 2^-53 · (\|a\| + \|b\| + \|c\|)` |
| `add` and then `normalize` of angles | associative | `2^-45` for the cosine and the sine |
| `multiply` of numbers and vectors | associative | `5 · 2^-53 · \|a · b · c\|` |
| `multiply` over `add` | distributive | `5 · 2^-53 · (\|a · b\| + \|a · c\|)` |
| `add`, `min` and `max` of amounts in different units | associative, commutative | `2^-50` times the sum of the sizes |

```ts doctest
import { TYPES } from "@mark1russell7/vex-domains/structure";

const num = TYPES.find((type) => type.name === "Num");
num?.structures.map((structure) => structure.level); // => ["unital-magma", "unital-magma", "lattice"]
num?.tolerances[0]?.tolerance; // => 5 * 2 ** -53
```

### Angles and colors

The parts of the angles and the colors also have names. `CIRCLE` is the group of the angles on the circle. It has 65536 directions, and its operation gives the nearest direction. `CIRCLE_TOLERANCE` is the largest distance of an angle from its direction: `π / 65536` radians.

`COLOR_MIXES` has the laws of `mix` for each color space: `srgb`, `srgb-linear` and `oklab`. A mix of a color with itself gives the same color. The weight 0 gives the first color, and the weight 1 gives the second color.

```ts doctest
import { Angle, Color } from "@mark1russell7/vex-domains";
import { CIRCLE } from "@mark1russell7/vex-domains/structure";

const half = new Angle(-Math.PI);
CIRCLE.op.apply(half, half).radians; // => 0

const red = new Color(255, 0, 0);
const blue = new Color(0, 0, 255);
red.mix(blue, 0.5).toHex(); // => "#800080"
red.mix(blue, 0.5, "oklab").toHex(); // => "#8c53a2"
```

The claims have the form of a type library of `@mark1russell7/structures`. The function `checkPackage` of that package tests them. The field `laws` of an op is a different claim: it lets a reduction change its order.

## The schema of JSON documents

`SCHEMA_PROGRAM` is a Vex program that finds the schema of a list of JSON documents. It reads the documents from the name `docs`, and `SCHEMA_DOMAINS` gives its domains. It gives one `JsonFieldSchema` record for each field path, in the order that the paths first occur. A record has the path, the distinct kinds and the count of the documents with the path.

The program goes into an object that is not empty at a depth under 3. It does not go into an array. `schemaProgram(depth)` gives the program for another depth. The kind of an array has the kinds of its items in the order of their texts. A path joins the keys with a point. A point or a backslash in a key gets a backslash before it, so the key `a.b` has the path `a\.b`. `schemaOf(docs)` evaluates the program, and it throws when the program gives an error.

The program skips a document that is not an object, and a document with a value that is not JSON. `schemaReport(docs)` gives the fields and the faults: the position of each such document, and the reason.

```ts doctest
import { schemaOf } from "@mark1russell7/vex-domains";

const docs = [{ id: 1, tags: ["a", 2], meta: { by: null } }, { id: "2", meta: {} }];
schemaOf(docs); // => [{ path: "id", kinds: ["number", "string"], count: 2 }, { path: "tags", kinds: ["array<number|string>"], count: 1 }, { path: "meta.by", kinds: ["null"], count: 1 }, { path: "meta", kinds: ["object"], count: 1 }]
```

The page [Vectors](https://metrograph-labs.github.io/vex/learn/vectors/) tells more. The [domains page](https://metrograph-labs.github.io/vex/reference/domains/) lists each op with its laws.

## License

MIT
