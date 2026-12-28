/**
 * The order effect of the module cost gate: how much the turn of an arm in its round moves the time ratio of a pair. The
 * size comes from `orderSize` of `@mark1russell7/rigor-bench`, the home of the bench harness. The gate has 7 rounds, so no
 * pair has equal counts of the two orders. The gate prints one line for each pair, so a reader sees if the order can move a limit.
 */
import { orderSize, type OrderSize, type PairedTime } from "@mark1russell7/rigor-bench";

/** The order effect of the cases of one pair of arms. */
export interface OrderEffect extends OrderSize {
  /** The case where unequal counts of the two orders can move the mean the most, or `undefined` with no case in both orders. */
  readonly largest: { readonly case: string; readonly size: number } | undefined;
}

/** This function gives the order effect of paired records, and the case with the largest size. */
export function orderEffect(records: readonly PairedTime[]): OrderEffect {
  let largest: OrderEffect["largest"];
  for (const name of new Set(records.map((r) => r.case))) {
    const { size } = orderSize(records.filter((r) => r.case === name));
    if (size !== null && (largest === undefined || size > largest.size)) largest = { case: name, size };
  }
  return { ...orderSize(records), largest };
}

/** This function gives the line that a gate prints for the pair `pair`. The values are on the scale of a logarithm, so 0.01 is 1 %. */
export function orderEffectLine(pair: string, records: readonly PairedTime[]): string {
  const { aFirst, bFirst, effect, largest } = orderEffect(records);
  const head = `order effect ${pair}: ${String(aFirst)} rounds with the base first, ${String(bFirst)} with the arm first`;
  if (effect === null || largest === undefined) return `${head}, no case in both orders`;
  return `${head}, median effect ${effect.toFixed(4)}, unequal counts move a mean by at most ${largest.size.toFixed(4)} (${largest.case})`;
}
