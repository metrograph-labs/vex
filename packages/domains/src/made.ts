/**
 * The sizes that the ops of the domains state for the limit of the work (WORK.OP). Each function measures a text or a
 * list before the op makes it. A record can hold one value in many places, so its text can be very much larger than the
 * record. The functions thus measure each object one time and add its size at each place.
 */

/** The number of the code units of a text of JSON for one code unit of a text: the longest escape is `\\u0000`. */
const ESCAPED = 6;

/** This function tells if a value is an object. */
const isObject = (u: unknown): u is object => typeof u === "object" && u !== null;

/**
 * This function adds sizes over a value and the objects in it. `partsOf` gives the values in an object, and `own` gives
 * the size of a value without them. The walk has its own stack, so a deep value does not fill the call stack. An object
 * that is in itself has no text, and the op gives an error for it. The walk adds nothing for its inner place.
 */
function total(root: unknown, own: (u: unknown) => number, partsOf: (u: object) => readonly unknown[]): number {
  if (!isObject(root)) return own(root);
  const done = new Map<object, number>();
  const frames = [{ at: root, parts: partsOf(root), next: 0, size: own(root) }];
  done.set(root, 0);
  for (;;) {
    const top = frames.at(-1) as (typeof frames)[number];
    if (top.next === top.parts.length) {
      done.set(top.at, top.size);
      frames.pop();
      const above = frames.at(-1);
      if (above === undefined) return top.size;
      above.size += top.size;
      continue;
    }
    const part = top.parts[top.next++];
    if (!isObject(part)) {
      top.size += own(part);
      continue;
    }
    const known = done.get(part);
    if (known !== undefined) {
      top.size += known;
      continue;
    }
    done.set(part, 0);
    frames.push({ at: part, parts: partsOf(part), next: 0, size: own(part) });
  }
}

/** The value that `JSON.stringify` writes for a value: the result of its method `toJSON`, if it has one. */
const written = (u: unknown): unknown => (isObject(u) && typeof (u as { readonly toJSON?: unknown }).toJSON === "function" ? (u as { toJSON: (key: string) => unknown }).toJSON("") : u);

/** This function gives a bound of the length of the JSON text of a value. It does not make the text. */
export const jsonUnits = (value: unknown): number =>
  total(
    written(value),
    (u) => {
      if (typeof u === "string") return ESCAPED * u.length + 2;
      if (!isObject(u)) return String(u).length;
      // The brackets, and the comma after each part. A field also has its name in quotes and a colon. The text of `NaN` is
      // `null`, which is one code unit longer than `String` gives, so each part has one more.
      return 2 + (Array.isArray(u) ? 2 * u.length : Object.keys(u).reduce((n, name) => n + ESCAPED * name.length + 5, 0));
    },
    (u) => (Array.isArray(u) ? (u as readonly unknown[]) : Object.values(u)).map(written),
  );

/**
 * This function gives a bound of the length of the text that `String` gives for a value. The text of an array joins the
 * texts of its items. An object of another kind writes its own text, and that text does not repeat a part.
 */
export const stringUnits = (value: unknown): number =>
  total(
    value,
    (u) => (Array.isArray(u) ? u.length : typeof u === "string" ? u.length : String(u).length),
    (u) => (Array.isArray(u) ? (u as readonly unknown[]) : []),
  );

/** This function gives the length of a key in a path: a point and a backslash get a backslash before them (JSON.LEAVES). */
const pathUnits = (key: string): number => key.length + key.split(/[.\\]/).length - 1;

/**
 * This function gives the number of the leaves of an object at a depth, and the number of the code units of their paths
 * (JSON.LEAVES). An object that is in many places of the value has one count for each depth.
 */
export function leavesSize(root: object, depth: number): { readonly items: number; readonly text: number } {
  const known = new Map<number, Map<object, { readonly items: number; readonly text: number }>>();
  // The depth is at most 100, so the recursion is short.
  const at = (o: object, left: number): { readonly items: number; readonly text: number } => {
    const level = known.get(left) ?? new Map<object, { readonly items: number; readonly text: number }>();
    known.set(left, level);
    const before = level.get(o);
    if (before !== undefined) return before;
    let items = 0;
    let text = 0;
    for (const [key, x] of Object.entries(o)) {
      const inner = left > 1 && isObject(x) && !Array.isArray(x) ? at(x, left - 1) : undefined;
      if (inner === undefined || inner.items === 0) {
        items++;
        text += pathUnits(key);
      } else {
        // The path of an inner leaf has the key and a point before it.
        items += inner.items;
        text += inner.text + inner.items * (pathUnits(key) + 1);
      }
    }
    const size = { items, text };
    level.set(o, size);
    return size;
  };
  return at(root, depth);
}
