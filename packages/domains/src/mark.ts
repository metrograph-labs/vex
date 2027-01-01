/**
 * This function puts the shared mark of a class on its prototype, and it gives the test for the mark (DOMAIN.COPIES).
 *
 * A program can load two copies of this package, for example from two versions or from a bundle. Each copy has its own
 * class, so `instanceof` refuses the values of the other copy. The mark is a symbol of the registry of the run, so each
 * copy has the same one. A class that changes the meaning of its fields needs a new name for its mark.
 */
export function markOf<T extends object>(type: { readonly prototype: T }, name: string): (u: unknown) => u is T {
  const mark = Symbol.for(`@mark1russell7/vex-domains/${name}`);
  Object.defineProperty(type.prototype, mark, { value: true });
  return (u: unknown): u is T => (u as Readonly<Record<symbol, unknown>> | null | undefined)?.[mark] === true;
}
