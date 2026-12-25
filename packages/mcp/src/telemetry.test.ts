/**
 * The telemetry of the MCP server. Each call of a tool is one span of the kind `SERVER`, and the program of the
 * caller is not in it. The command `vex-mcp` sends its spans to the address in `OTEL_EXPORTER_OTLP_ENDPOINT`.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import type { McpHost } from "@procedures/mcp-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHost } from "./server.ts";

/** A field name of the caller that no record of a good call can hold */
const PRIVATE = "zqPrivate";
const program = { tag: "ref", path: [PRIVATE] };

describe("the telemetry of a call of a tool", () => {
  const capture = captureTelemetry();
  const client = new Client({ name: "test", version: "0.0.0" });
  let host: McpHost | undefined;
  let unregister: (() => void) | undefined;

  beforeAll(async () => {
    unregister = capture.register();
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    host = createHost({ sdk: serverSide });
    await host.start();
    await client.connect(clientSide);
  });

  afterAll(async () => {
    await client.close();
    await host?.stop();
    unregister?.();
    await capture.shutdown();
  });

  /** This function calls a tool, and gives its server spans. */
  async function serverSpansOf(name: string, input: Record<string, unknown>) {
    await capture.reset();
    await client.callTool({ name, arguments: input });
    return (await capture.spans()).filter((span) => span.kind === SpanKind.SERVER);
  }

  it("is one server span for a good call, and the span does not have the program", async () => {
    const spans = await serverSpansOf("vex_evaluate", { program, space: { kind: "array", records: [{ [PRIVATE]: 1 }] } });
    expect(spans.map((span) => [span.name, span.attributes["rpc.method"], span.status.code])).toEqual([["vex.evaluate", "vex.evaluate", SpanStatusCode.UNSET]]);
    expect(JSON.stringify(spans.map((span) => [span.name, span.attributes, span.events, span.status]))).not.toContain(PRIVATE);
  });

  it("is one server span for a call of vex_table, and the span does not have the columns or the rows", async () => {
    const spans = await serverSpansOf("vex_table", { columns: [{ name: PRIVATE, type: "number" }, { name: "x", type: "formula", program }], rows: [{ [PRIVATE]: 1 }] });
    expect(spans.map((span) => [span.name, span.attributes["rpc.method"], span.status.code])).toEqual([["vex.table", "vex.table", SpanStatusCode.UNSET]]);
    expect(JSON.stringify(spans.map((span) => [span.name, span.attributes, span.events, span.status]))).not.toContain(PRIVATE);
  });

  it("has the error on the span of a call that a tool refuses", async () => {
    const spans = await serverSpansOf("vex_check", { program: { tag: "loop" } });
    expect(spans.map((span) => [span.name, span.status.code])).toEqual([["vex.check", SpanStatusCode.ERROR]]);
    expect(spans[0]?.attributes["error.type"]).toEqual(expect.any(String));
  });
});

describe("the command vex-mcp", () => {
  /** The requests of the receiver: the path and the bytes of each one */
  const received: { readonly path: string; readonly body: string }[] = [];
  const receiver = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({ path: request.url ?? "", body: Buffer.concat(chunks).toString("latin1") });
      response.writeHead(200, { "content-type": "application/json" }).end("{}");
    });
  });
  beforeAll(() => new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve)));
  afterAll(() => new Promise<void>((resolve) => receiver.close(() => resolve())));

  it("sends the span of a call to the receiver of OTEL_EXPORTER_OTLP_ENDPOINT before it exits", { timeout: 60_000 }, async () => {
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", fileURLToPath(new URL("./main.ts", import.meta.url))],
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        env: { ...getDefaultEnvironment(), OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${(receiver.address() as AddressInfo).port}` },
        stderr: "ignore",
      }),
    );
    expect((await client.callTool({ name: "vex_check", arguments: { program } })).isError).not.toBe(true);
    // The end of the standard input stops the service, and its last stage flushes the telemetry
    await client.close();
    await expect.poll(() => received.filter((one) => one.path === "/v1/traces").map((one) => one.body).join("\n"), { timeout: 10_000 }).toMatch(/vex-mcp[^]*vex\.check/);
    expect(received.map((one) => one.body).join("\n")).not.toContain(PRIVATE);
  });
});
