---
"@mark1russell7/vex-mcp": patch
---

The MCP server has telemetry. Each call of a tool is a span of the kind `SERVER`, in the trace of the caller. The command `vex-mcp` starts the context of `@mark1russell7/otel-ts` through the runner of `@mark1russell7/service` 0.13. It sends the telemetry only when `OTEL_EXPORTER_OTLP_ENDPOINT` has an address. `createHost` has a second parameter `modules`, which adds procedures under the name `vex`.

PATCH: the version is below 1.0.0, the new parameter is optional, and the six tools and their results are the same.
