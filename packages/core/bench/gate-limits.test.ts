import { cpuEntry, limitVerdict, type PairedTime } from "@mark1russell7/rigor-bench";
import { describe, expect, it } from "vitest";
import { aaOf, coreJob, deriveCoreLimits, readJobs } from "./derive-limits.ts";
import { CORE_CASES, CORE_LIMITS, coreReadLine, coreRecordCase, decide, isQuiet, noiseReason, type CoreLimits } from "./gate-limits.ts";
import { addJobs, jobsText, MINIMUM, modelKey, otherLimit, readLog } from "./limit-rows.ts";

/** This function gives one record for each ratio `b / a`, with `a` 1 ms and the first arm turning each round. */
const records = (ratios: readonly number[]): PairedTime[] => ratios.map((r, round) => ({ case: "one", round, first: round % 2 === 0 ? "a" : "b", a: 1, b: r }));

const ROUNDS = 16;
const PAIRS = records(Array.from({ length: ROUNDS }, (_, i) => 20 * (1 + (i % 2 === 0 ? 0.01 : -0.01))));
const QUIET = records(Array.from({ length: ROUNDS }, (_, i) => 1 + (i % 2 === 0 ? 0.01 : -0.01)));
const NOISY = records(Array.from({ length: ROUNDS }, (_, i) => 1 + (i % 2 === 0 ? 0.3 : -0.3)));
const BIASED = records(Array.from({ length: ROUNDS }, (_, i) => 1.2 + (i % 2 === 0 ? 0.001 : -0.001)));

/** This function gives the reason of `noiseReason` for the A/A records `aa` and the limits `limits`. */
const reasonOf = (aa: readonly PairedTime[], limits: CoreLimits): string | undefined => {
  const { noiseCap } = limits;
  const c = limitVerdict(PAIRS, aa, { limit: limits.limit, aaFrom: "rounds", ...(noiseCap === undefined ? {} : { noiseCap }) }).cases[0];
  return noiseReason(c, limits);
};

describe("gate-limits", () => {
  it("lets a case with no noise cap decide, also on a noisy run", () => {
    expect(reasonOf(NOISY, { limit: 23.4 })).toBeUndefined();
  });

  it("lets a quiet run decide under its noise cap", () => {
    expect(reasonOf(QUIET, { limit: 23.4, noiseCap: 0.05 })).toBeUndefined();
  });

  it("gives a reason for a run with an A/A spread above the noise cap", () => {
    expect(reasonOf(NOISY, { limit: 23.4, noiseCap: 0.05 })).toMatch(/^the A\/A rounds are out of the noise cap 0\.05: spread 0\.\d{4}, median ratio [01]\.\d{4}$/u);
  });

  it("gives a reason for a run with an A/A median out of the band of the noise cap", () => {
    expect(reasonOf(BIASED, { limit: 23.4, noiseCap: 0.05 })).toMatch(/^the A\/A rounds are out of the noise cap 0\.05: spread 0\.18\d{2}, median ratio 1\.2000$/u);
  });

  it("gives a reason for a verdict with no case", () => {
    expect(noiseReason(undefined, { limit: 23.4 })).toBe("the limit verdict has no case");
  });

  it("gives the read line as JSON at full precision", () => {
    const read = { case: "nearest", ratio: 14.812_345_6, aa: { case: "one", median: 0.001_234_5, spread: 0.023_456_7, rounds: 16 }, bound: 15.451_234, limits: { model: "7763", value: CORE_LIMITS.nearest["7763"] } } as const;
    expect(coreReadLine(read)).toBe(`read ${JSON.stringify(read)}`);
    expect(JSON.parse(coreReadLine(read).slice("read ".length))).toEqual(read);
  });
});

describe("the rows of the core gate", () => {
  const jobs = readJobs();

  it("come from the jobs of limit-jobs.json", () => {
    expect(CORE_LIMITS).toEqual(deriveCoreLimits(jobs));
  });

  it("have a row for each CPU model with 5 quiet jobs or more, and other for each other model", () => {
    for (const name of CORE_CASES) {
      const quiet = jobs.filter((j) => isQuiet(aaOf(name, j.cases[name]), CORE_LIMITS[name].other.noiseCap));
      for (const [cpu, group] of Map.groupBy(quiet, (j) => j.cpu)) {
        const { model } = cpuEntry<CoreLimits>(CORE_LIMITS[name], cpu);
        expect({ name, cpu, model }).toEqual({ name, cpu, model: group.length < MINIMUM ? "other" : modelKey(cpu) });
      }
    }
  });

  it("let each quiet job pass, and a noisy job over the old limit cannot decide", () => {
    const failed = jobs.flatMap((j) =>
      CORE_CASES.filter((name) => {
        const { limit, noiseCap } = cpuEntry<CoreLimits>(CORE_LIMITS[name], j.cpu).value;
        return isQuiet(aaOf(name, j.cases[name]), noiseCap ?? Infinity) && j.cases[name][0] > limit;
      }).map((name) => ({ name, job: j.job })),
    );
    expect(failed).toEqual([]);
    // The job 140468896396 read life at 49.3 on the 9V45, over the old limit 44.7. Its A/A spread was 0.34.
    const noisy = jobs.find((j) => j.job === "140468896396")?.cases.life;
    expect(noisy?.[0]).toBeGreaterThan(44.7);
    expect(isQuiet(aaOf("life", noisy ?? [0, 0, 0, 0]), CORE_LIMITS.life.other.noiseCap)).toBe(false);
  });

  it("fail each case at 4 times its cost, the fault of the flip test, on each model", () => {
    for (const j of jobs) for (const name of CORE_CASES) expect(j.cases[name][0] * 4).toBeGreaterThan(cpuEntry<CoreLimits>(CORE_LIMITS[name], j.cpu).value.limit);
  });
});

/** This function gives the values `low` and `high` with three values between them: one model with 5 jobs. */
const five = (low: number, high: number): number[] => [low, low, low, high, high];

describe("otherLimit", () => {
  it("adds the largest spread in one model to the worst value, and not the spread between the models", () => {
    expect(otherLimit([five(10, 10.25), five(20, 20.5)], 1)).toBe(21);
  });

  it("takes no spread from a model with few jobs, and takes its worst value", () => {
    expect(otherLimit([five(10, 10.25), [15, 25]], 2)).toBe(25.25);
  });

  it("refuses a set with no model of 5 jobs", () => {
    expect(() => otherLimit([[1, 2]], 1)).toThrow(/5 jobs or more/u);
  });
});

describe("decide", () => {
  it("takes the first quiet read, also when it is a failure", () => {
    const reads = [undefined, false, true];
    expect(decide(3, () => reads.shift())).toBe(false);
    expect(reads).toEqual([true]);
  });

  it("gives no decision after the most reads, and marks the last one", () => {
    const marks: boolean[] = [];
    const read = (last: boolean): undefined => {
      marks.push(last);
    };
    expect(decide(3, read)).toBeUndefined();
    expect(marks).toEqual([false, false, true]);
  });
});

/** This function gives the log of a job with two reads of nearest and one read of life. */
const log = (cpu: string): string =>
  [
    `2026-12-19T09:27:45.1234567Z runner: ${cpu} (4 cores), Node.js v26.15.0, linux/x64, mode process, ci`,
    `2026-12-19T09:27:46.1234567Z read {"case":"nearest","ratio":20.5,"aa":{"case":"one","median":0.01,"spread":0.5,"rounds":16},"bound":21,"limits":{}}`,
    `2026-12-19T09:27:47.1234567Z read {"case":"nearest","ratio":19.5,"aa":{"case":"one","median":0.01,"spread":0.05,"rounds":16},"bound":21,"limits":{}}`,
    `2026-12-19T09:27:48.1234567Z read {"case":"life","ratio":40.5,"aa":{"case":"one","median":0,"spread":0.02,"rounds":16},"bound":41,"limits":{}}`,
    "2026-12-19T09:27:49.1234567Z read of nothing",
  ].join("\n");

/** This function gives the facts of a job. */
const facts = (job: string, at: string) => ({ job, run: "1", at, cpu: "X", node: "v26" });

describe("the log of a job", () => {
  it("gives the facts of the job and the first read of each case", () => {
    expect(coreJob(readLog("logs/12-34.txt", log("AMD EPYC 9V74 80-Core Processor")))).toEqual({
      job: "34",
      run: "12",
      at: "2026-12-19T09:27:45Z",
      cpu: "AMD EPYC 9V74 80-Core Processor",
      node: "v26.15.0",
      cases: { nearest: [20.5, 0.01, 0.5, 16], life: [40.5, 0, 0.02, 16] },
    });
  });

  it("gives no record for a log with a missing case, and refuses a file with another name and a log with no runner", () => {
    expect(coreJob(readLog("1-2.txt", log("X").split("\n").slice(0, 3).join("\n")))).toBeUndefined();
    expect(() => readLog("log.txt", log("X"))).toThrow(/<run>-<job>\.txt/u);
    expect(() => readLog("1-2.txt", "2026-12-19T09:27:45.1Z hello")).toThrow(/no line of its runner/u);
  });

  it("adds a job one time, in the order of the times", () => {
    const jobs = addJobs([facts("2", "2026-12-02")], [facts("1", "2026-12-01"), facts("2", "2026-12-09")]);
    expect(jobs.map((j) => `${j.job} ${j.at}`)).toEqual(["1 2026-12-01", "2 2026-12-02"]);
    expect(JSON.parse(jobsText("text", jobs))).toEqual({ reads: "text", jobs });
  });

  it("gives the row of a read for the record of the run: a decision, or a read that cannot decide", () => {
    expect(coreRecordCase("life", 40, 41.8, true)).toEqual({ case: "life", outcome: "within", value: 40, limit: 41.8, unit: "ratio" });
    expect(coreRecordCase("life", 42, 41.8, false).outcome).toBe("beyond");
    expect(coreRecordCase("life", 40, 41.8, undefined).outcome).toBe("cannot decide");
  });

  it("gives the key of each CPU model", () => {
    const keys = ["AMD EPYC 7763 64-Core Processor", "AMD EPYC 9V45 96-Core Processor", "Intel(R) Xeon(R) 6975P-C", "INTEL(R) XEON(R) PLATINUM 8573C", "Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz"].map(modelKey);
    expect(keys).toEqual(["7763", "9V45", "6975P-C", "8573C", "8370C"]);
  });
});
