import type { ModuleForm } from "@mark1russell7/vex";
import { PLANE, PLANE_IDENTITIES, planeSamples, type XY } from "./plane.ts";

/**
 * The form of `Vec2Domain` in a standalone module (COMPILE.MODULE.FORM). A module has no import, and a copy of the class
 * is another class. Thus a vector in a module is plain data, the data of `toJSON` of a `Vec2`. Each op has the arithmetic
 * of the method with its name, so it has the same bits. The test accepts a `Vec2` too, so a host can give its vectors. It
 * refuses each other object that `Vec2Domain` and `XYDomain` refuse: an object of another class, and an object with one
 * field more.
 */
export const VEC2_FORM: ModuleForm = {
  // The mark of the class is the mark of `markOf` (DOMAIN.COPIES). A module copies this text, so the text has the name of the mark.
  is: (u: unknown): boolean => typeof u === "object" && u !== null && typeof (u as XY).x === "number" && typeof (u as XY).y === "number" && (Symbol.for("@mark1russell7/vex-domains/Vec2") in u || ([Object.prototype, null].includes(Object.getPrototypeOf(u) as object | null) && Object.keys(u).length === 2)),
  fromScalar: (n: number): XY => ({ x: n, y: n }),
  samples: planeSamples,
  ops: {
    ...Object.fromEntries(Object.entries(PLANE).map(([name, fn]) => [name, { fn }])),
    add: { fn: PLANE.add, identity: PLANE_IDENTITIES.add },
    multiply: { fn: PLANE.multiply, identity: PLANE_IDENTITIES.multiply },
    // EQ.NAME: the earlier name of `eq`.
    equals: { fn: PLANE.eq },
  },
};
