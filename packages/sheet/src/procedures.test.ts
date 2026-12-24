import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { SpanStatusCode } from "@opentelemetry/api";
import { Client, createRegistry, LocalTransport, tracingInterceptor } from "@procedures/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sheetModule } from "./procedures.ts";

/** A text of the caller that no record of a call can hold. */
const PRIVATE = "zqPrivate";

describe("the procedure vex.sheet.text", () => {
  const capture = captureTelemetry();
  let unregister: (() => void) | undefined;
  const client = new Client({ transport: new LocalTransport({ registry: createRegistry(sheetModule) }), interceptors: [tracingInterceptor({ onSpan: () => undefined })] });
  const text = (input: unknown): Promise<unknown> => client.call({ service: "vex.sheet", operation: "text" }, input);

  beforeAll(() => {
    unregister = capture.register();
  });
  afterAll(async () => {
    unregister?.();
    await capture.shutdown();
  });

  it("gives the lines of a sheet, and one span that has no data of the sheet", async () => {
    const columns = [{ name: PRIVATE }, { name: "Twice", program: { tag: "app", op: "multiply", args: [{ tag: "ref", path: [PRIVATE] }, { tag: "lit", value: 2 }] }, total: "SUM(all.Twice)" }];
    const lines = await text({ props: { label: "Order", columns }, rows: [{ [PRIVATE]: 2 }, { [PRIVATE]: 5 }] });
    expect(lines).toEqual(["Order", `Columns: ${PRIVATE} (number), Twice = ${PRIVATE} * 2`, `Row 1. ${PRIVATE}: 2, Twice: 4`, `Row 2. ${PRIVATE}: 5, Twice: 10`, "Total. Twice: 14"]);
    const spans = await capture.spans();
    expect(spans.map((s) => [s.name, s.status.code])).toEqual([["vex.sheet.text", SpanStatusCode.UNSET]]);
    expect(JSON.stringify(spans.map((s) => [s.attributes, s.events]))).not.toContain(PRIVATE);
  });

  it("refuses the props that the record refuses, and the span has the error", async () => {
    await capture.reset();
    await expect(text({ props: { columns: [{ name: "a", type: "money" }] }, rows: [] })).rejects.toThrow("props.columns[0].type");
    await expect(text({ rows: Array.from({ length: 2001 }, () => ({})) })).rejects.toThrow("Input validation failed for vex.sheet.text: rows");
    expect((await capture.spans()).map((s) => s.status.code)).toEqual([SpanStatusCode.ERROR, SpanStatusCode.ERROR]);
  });
});
