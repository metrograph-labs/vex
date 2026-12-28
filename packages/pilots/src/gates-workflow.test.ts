import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TABLE } from "../../../scripts/gate-plan.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const IDS = TABLE.gates.map(({ id }) => id);
/** The gates with a job in `gates.yml`. The gate `catch` is an input of the job `speed`. */
const CALLED = TABLE.gates.filter(({ id }) => id !== "catch");

const read = (path: string): string => readFileSync(`${ROOT}${path}`, "utf8").replaceAll("\r\n", "\n");
const gates = (): string => read(".github/workflows/gates.yml");

/** This function gives the text of one job of `gates.yml`. */
function job(id: string): string {
  return new RegExp(`^  ${id}:\\n(?:(?: {3}.*)?\\n)*`, "mu").exec(gates())?.[0] ?? "";
}

describe("gates.yml", () => {
  it("calls each gate of the plan, and no other", () => {
    const called = [...gates().matchAll(/uses: \.\/(\.github\/workflows\/[\w-]+\.yml)/gu)].map((match) => match[1]);
    expect(called.toSorted()).toEqual(CALLED.map(({ workflow }) => workflow).toSorted());
    for (const { id, workflow } of CALLED) {
      expect(job(id)).toContain(`    needs: changes\n    if: contains(needs.changes.outputs.gates, '${id}')\n`);
      expect(job(id)).toContain(`uses: ./${workflow}`);
    }
  });

  it("gives the plan of the catch to the speed gate, and each gate of the catch starts the speed gate", () => {
    expect(job("speed")).toContain("catch: ${{ contains(needs.changes.outputs.gates, 'catch') }}");
    expect(TABLE.gates.find(({ id }) => id === "catch")?.workflow).toBe(TABLE.gates.find(({ id }) => id === "speed")?.workflow);
  });

  it("finds an id in the output only for its own gate, because no id is a part of another id", () => {
    for (const id of IDS) expect(IDS.filter((other) => other.includes(id))).toEqual([id]);
  });

  it("starts nothing on a draft, and a draft has no check with the required name", () => {
    expect(gates()).toContain("types: [opened, synchronize, reopened, ready_for_review]");
    expect(job("changes")).toContain("if: ${{ !github.event.pull_request.draft }}");
    expect(job("speed-gate-ok")).toContain("if: ${{ !cancelled() && !github.event.pull_request.draft }}");
    expect(job("speed-gate-ok")).toContain("name: ${{ github.event.pull_request.draft && 'The gates wait for ready' || 'Speed gate OK' }}");
  });

  it("keeps the gate-run/1 record of each job that runs a speed gate, also when the gate blocks", () => {
    const jobs = [".github/workflows/speed-gate.yml", ".github/workflows/nightly.yml"].flatMap((path) => read(path).split(/^(?= {2}[\w-]+:\n)/mu)).filter((text) => /run (?:bench:gate|bench:growth|module-cost) /u.test(text));
    expect(jobs).toHaveLength(3);
    for (const text of jobs) {
      const steps = text.split(/^ {6}(?=- )/mu);
      const place = (mode: string): number => steps.findIndex((step) => step.includes("/actions/gate-record@") && step.includes(`mode: ${mode}\n`));
      const benches = steps.flatMap((step, i) => (/run (?:bench:gate|bench:growth|module-cost) /u.test(step) ? [i] : []));
      expect(place("start")).toBeGreaterThan(0);
      expect(place("start")).toBeLessThan(Math.min(...benches));
      expect(place("upload")).toBeGreaterThan(Math.max(...benches));
      expect(steps[place("upload")]).toMatch(/^- if: always\(\)\n/u);
    }
  });

  it("holds the required check until each gate ends", () => {
    const needs = /needs: \[(.*)\]/u.exec(job("speed-gate-ok"))?.[1]?.split(", ") ?? [];
    expect(needs.toSorted()).toEqual(["changes", ...CALLED.map(({ id }) => id)].toSorted());
  });

  it("is the only workflow that starts these gates on a pull request, and each gate has its own concurrency group", () => {
    for (const { workflow } of CALLED) {
      const name = workflow.replace(/^.*\/|\.yml$/gu, "");
      expect(read(workflow)).toMatch(/^ {2}workflow_call:/mu);
      expect(read(workflow)).not.toMatch(/^ {2}pull_request:/mu);
      // In a called workflow, github.workflow is the name of the caller, thus two gates with it cancel each other.
      expect(read(workflow)).toContain(`\n  group: ${name}-\${{ `);
    }
  });
});
