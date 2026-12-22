/**
 * The context gate of the MCP server: the propagation gate of `@mark1russell7/rigor-testkit/propagation`.
 *
 * A caller sends one id of each common context key of otel-ts (`request.id`, `enduser.id`, `session.id` and the others)
 * in the `_meta` of a tool call. The gate then reads the records of the call:
 *
 * - the `SERVER` span of the tool and the span of the handler have the id,
 * - the log record of the handler has the id and the trace of the caller,
 * - no metric point has the id, because each common key has high cardinality.
 *
 * Each call runs in the root context, so only the `_meta` takes the context to the server. The gate also runs a broken
 * copy of the transport, which drops the context, and that copy must fail. The conventions check `context-gated` asks
 * for this test.
 */
import { appendFileSync } from "node:fs";
import { COMMON_CONTEXT_KEYS, contextValue, withContext, withInternalCall } from "@mark1russell7/otel-ts/context";
import { startNodeContext, type NodeLoggerProvider, type NodeMeterProvider } from "@mark1russell7/otel-ts/node/context";
import { exportLoggerProvider, exportMeterProvider } from "@mark1russell7/otel-ts/node/export";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { formatPropagationReport, propagationGate, type PropagationCapture, type PropagationMetricPoint, type PropagationTransport } from "@mark1russell7/rigor-testkit/propagation";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { context, propagation, ROOT_CONTEXT, SpanKind } from "@opentelemetry/api";
import { AggregationTemporality, InMemoryMetricExporter } from "@opentelemetry/sdk-metrics";
import { SimpleSpanProcessor } from "@opentelemetry/sdk-trace";
import { defineModule, defineProcedure } from "@procedures/client";
import type { McpHost } from "@procedures/mcp-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createHost } from "./server.ts";

/** The common context keys of otel-ts. Each one gets the gate, also a key that a new otel-ts adds. */
const KEYS = [...COMMON_CONTEXT_KEYS.rules.keys()];

/** The handler of the gate for the call in progress. The tool `vex_gate` starts it on the side of the server. */
let handler: (() => Promise<void>) | undefined;

/** The tool of the test: it runs the handler of the gate in the context of the call. */
const gateModule = defineModule("vex-gate", [
  defineProcedure({
    path: ["vex", "gate"],
    input: z.object({}),
    output: z.number(),
    metadata: { description: "One call of the context gate", effects: { reads: [], writes: [] } },
    handler: async () => {
      if (handler === undefined) throw new Error("no call of the gate is in progress");
      await handler();
      return 1;
    },
  }),
]);

/** The capture of rigor-testkit. The context of otel-ts exports the spans and the log records to it. */
const capture = captureTelemetry({ sdk: "external" });

/** The exporter of the metric points. The meter provider of `/node/export` has the views of a service. */
const metricExporter = new InMemoryMetricExporter(AggregationTemporality.DELTA);
let loggers: NodeLoggerProvider | undefined;
let meters: NodeMeterProvider | undefined;
let telemetry: ReturnType<typeof startNodeContext> | undefined;
let host: McpHost | undefined;
const client = new Client({ name: "context-gate", version: "0.0.0" });

/** The records of the test for the gate. The two providers export in batches, so each read flushes them first. */
const records: PropagationCapture = {
  spans: () => capture.spans(),
  logRecords: async () => {
    await loggers?.forceFlush();
    return capture.logRecords();
  },
  metricPoints: async () => {
    await meters?.forceFlush();
    return metricExporter
      .getMetrics()
      .flatMap((resource) => resource.scopeMetrics.flatMap((scope) => scope.metrics.flatMap((metric) => metric.dataPoints.map((point): PropagationMetricPoint => ({ name: metric.descriptor.name, attributes: point.attributes })))));
  },
  reset: async () => {
    await loggers?.forceFlush();
    await meters?.forceFlush();
    metricExporter.reset();
    capture.spanExporter.reset();
    capture.logExporter.reset();
  },
};

beforeAll(async () => {
  const loggerFactory = exportLoggerProvider({ env: {}, exporter: capture.logExporter });
  const meterFactory = exportMeterProvider({ env: {}, exporter: metricExporter });
  telemetry = startNodeContext({
    serviceName: "vex-mcp",
    env: {},
    spanProcessors: [new SimpleSpanProcessor({ exporter: capture.spanExporter })],
    ...(loggerFactory === undefined ? {} : { loggerProvider: (resource) => (loggers = loggerFactory(resource)) }),
    ...(meterFactory === undefined ? {} : { meterProvider: (resource) => (meters = meterFactory(resource)) }),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  host = createHost({ sdk: serverSide }, [gateModule]);
  await host.start();
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  await host?.stop();
  await telemetry?.shutdown();
});

/** This function calls the tool of the gate, with the context of the caller in the `_meta` only. */
async function callGate(): Promise<void> {
  const _meta: Record<string, string> = {};
  withInternalCall(() => propagation.inject(context.active(), _meta));
  const result = await context.with(ROOT_CONTEXT, () => client.callTool({ name: "vex_gate", arguments: {}, _meta }));
  if (result.isError === true) throw new Error(`the call of the gate failed: ${JSON.stringify(result.content)}`);
}

/** The transport of the gate: one call of `vex_gate`, then the check of the server span of the call. */
const viaMcp = (key: string): PropagationTransport => ({
  name: "mcp",
  call: async (run) => {
    const value = contextValue(key);
    handler = run;
    try {
      await callGate();
    } finally {
      handler = undefined;
    }
    const spans = (await capture.spans()).filter((span) => span.kind === SpanKind.SERVER && span.attributes["rpc.method"] === "vex.gate");
    if (spans.length !== 1) throw new Error(`${spans.length} SERVER spans of vex.gate, not 1`);
    if (spans[0]?.attributes[key] !== value) throw new Error(`the SERVER span of vex.gate has ${key}=${String(spans[0]?.attributes[key])}, not ${String(value)}`);
  },
});

describe("the context gate of the MCP server", () => {
  it("examines the common context keys of otel-ts", () => {
    expect(KEYS).toEqual(expect.arrayContaining(["enduser.id", "session.id", "request.id"]));
  });

  it.each(KEYS)("takes %s from the caller to the server span, the handler span and the log record, and to no metric point", async (key) => {
    const report = await propagationGate({
      key,
      transports: [viaMcp(key)],
      capture: records,
      withValue: (name, value, fn) => withContext({ [name]: value }, fn),
      readValue: (name) => contextValue(name),
    });
    const summary = process.env["GITHUB_STEP_SUMMARY"];
    if (summary) appendFileSync(summary, `${formatPropagationReport(report)}\n\n`);
    expect(report.lines.map((line) => [line.transport, line.verdict, line.faults])).toEqual([["mcp", "pass", []]]);
  });
});
