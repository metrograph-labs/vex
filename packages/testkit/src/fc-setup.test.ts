/**
 * The tests of the global settings of `fc-setup.ts`, the setup file of the property tests. The setup runs before this
 * file, as it runs before each file of tests of the packages that name it.
 */
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

/** This function starts the setup again with a value of `FC_END_ON_FAILURE`, and it gives the calls of a property that fails. */
async function failWith(value: string): Promise<{ readonly calls: number; readonly shrinks: number }> {
  vi.stubEnv("FC_END_ON_FAILURE", value);
  // A global plugin stays, so a second setup with a time budget writes a second record of each later property in the weekly.
  vi.stubEnv("FC_TIME_LIMIT_MS", undefined);
  vi.resetModules();
  await import("./fc-setup.ts");
  let calls = 0;
  let shrinks = -1;
  const keep = (): fc.PluginInstance<unknown> => ({
    onAllRunsComplete: (details) => {
      shrinks = details.numShrinks;
    },
  });
  const run = fc.assert(
    fc.property(fc.integer({ min: 1000, max: 9000 }), () => {
      calls += 1;
      return false;
    }),
    { seed: 7, plugins: [keep] },
  );
  await expect(run).rejects.toThrow("Property failed");
  return { calls, shrinks };
}

describe("the stop at the first failure", () => {
  const before = fc.readConfigureGlobal();
  afterEach(() => {
    vi.unstubAllEnvs();
    fc.configureGlobal(before);
  });

  it("LANE.FIRST: with FC_END_ON_FAILURE at 1, a property that fails does one run, and without it the property searches a smaller case", async () => {
    expect(await failWith("1")).toEqual({ calls: 1, shrinks: 0 });
    const search = await failWith("");
    expect(search.shrinks).toBeGreaterThan(0);
    expect(search.calls).toBeGreaterThan(1);
  });
});

describe("the global settings of fast-check", () => {
  it("V-095: the setup clears the records of each spy before each run of a property", async () => {
    const spy = vi.fn<(n: number) => number>((n) => n);
    let runs = 0;
    await fc.assert(
      fc.property(fc.nat(), (n) => {
        runs += 1;
        spy(n);
        spy(n + 1);
      }),
      { numRuns: 20 },
    );
    expect(runs).toBe(20);
    // Without the hook of the setup, the records hold the 2 calls of each of the 20 runs, so 40.
    expect(spy.mock.calls.length).toBe(2);
  });

  it("V-095: the hook of the setup also clears the records of a spy before each run of an async property", async () => {
    const spy = vi.fn<(n: number) => number>((n) => n);
    let runs = 0;
    await fc.assert(
      fc.property(fc.nat(), async (n) => {
        runs += 1;
        spy(await Promise.resolve(n));
      }),
      { numRuns: 20 },
    );
    expect(runs).toBe(20);
    expect(spy.mock.calls.length).toBe(1);
  });
});
