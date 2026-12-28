# @mark1russell7/vex-mcp

The MCP server of [Vex](https://metrograph-labs.github.io/vex/). Its tools give the catalog of the domains, and they check, evaluate, explain and compile a program as JSON. One tool calculates a table with formula columns. An agent can test a program with these tools before it writes the program into the code of a project.

## The tools

| Tool | What it gives |
|---|---|
| `vex_catalog` | Each domain and each op: its call, its result, its lifting, its laws and its identity. The input `domain` gives one domain. |
| `vex_check` | The step of the program with the reason, the number of nodes, the nesting, the fields that the program reads, and if the compiler gives it generated code |
| `vex_evaluate` | The value or the error at each key of a space of records |
| `vex_explain` | The step of the program, and the trace at one key: each node, with its focus, its reads and its result |
| `vex_slope` | The program of the derivative of a program against its variables or fields, or the reason that a part has no slope |
| `vex_module` | The source of a standalone ES module and the text of its types, or the reason that the program cannot be one. The records can have positions or names, and `optional` of the schema names the fields that a record can be without. The field `compiler` gives the version of the compiler. A working copy adds `(working copy)`. |
| `vex_table` | The cell of each formula column of a table at each row, and the total of each column that has one. The total of a rate is the rate of the sums. |

Each tool that takes a program also takes `maxStep`, the highest step that it accepts. The default is B. A program above it is not valid.

A program is the JSON form of the IR, as `serialize` gives it, or a document of [coeval](https://github.com/mark1russell7/coeval), as `toDocument` gives it. A value of a domain in a program, in the records or in the variables has the form `{ "$vex": "domain", "domain": "Vec2", "value": [1, 2] }`. A result has the same form.

## Start the server

The plugin of Vex for Claude Code starts the server with `plugins/vex/mcp.mjs`. The one procedures server of `@procedures/mcp-dev-tools` with the [module entry](#the-module-entry) of this package and the command `vex-mcp` give the same tools, results and instructions.

In a working copy of this repository, the plugin starts the one server, and the one server loads the module entry from its source. Thus its tools have the features of the copy. In another install, npx gets the command `vex-mcp` from npm. The one server from npm installs all its developer tools, and its first start takes more time than Claude Code permits for an MCP server.

To add the server to Claude Code without the plugin:

```sh
claude mcp add vex -- npx -y @mark1russell7/vex-mcp
```

To start it from the source of this repository:

```sh
cd packages/mcp
npx tsx src/main.ts
```

## The host

Each tool is a procedure of [`@procedures/client`](https://www.npmjs.com/package/@procedures/client) in the module `vex` (`vexModule`). The function `createHost` serves the module with `createMcpHost` of [`@procedures/mcp-server`](https://www.npmjs.com/package/@procedures/mcp-server), as the other procedure servers of the family do. The path `["vex", "check"]` gives the tool `vex_check`.

Each tool reads and writes nothing outside its input, so it has the effects `{ reads: [], writes: [], idempotent: true }`. The client sees each tool as read-only, idempotent and closed.

The command `vex-mcp` gives the host to the runner of [`@mark1russell7/service`](https://www.npmjs.com/package/@mark1russell7/service). The runner starts the host and owns the signals. The end of the standard input, SIGINT and SIGTERM stop the host in stages, and then the process exits.

```ts
import { ephemeral, service } from "@mark1russell7/service";
import { createHost } from "@mark1russell7/vex-mcp";

// The default face is the standard input and output.
await createHost().declare(service("vex-mcp").profile(ephemeral)).run();
```

A test or another program can start the host without the runner. Then the host stops when its client closes the standard input.

```ts
const host = createHost();
await host.start();
await host.closed;
```

## The telemetry

Each call of a tool is a span of the kind `SERVER`, in the trace of the caller. The span has the name of the tool, and it does not have the program or the records.

The command `vex-mcp` sends its telemetry only when you give it an address:

- Set `OTEL_EXPORTER_OTLP_ENDPOINT` to the address of a receiver of OTLP over HTTP, for example `http://127.0.0.1:4318`.
- Without the variable, no telemetry leaves the process.
- The message of an error is in the status of its span. That message can name a part of the program.

## The module entry

The entry `@mark1russell7/vex-mcp/module` gives the seven tools to a procedures server that loads modules. Then the tools of Vex need no second MCP server. The dev-tools server of [`@procedures/mcp-dev-tools`](https://www.npmjs.com/package/@procedures/mcp-dev-tools) loads the entry when `MCP_BUNDLES` names it:

```json
"env": { "MCP_BUNDLES": "@procedures/bundle-mcp,@mark1russell7/vex-mcp" }
```

- The default export is `vexModule`.
- `mcpNamespaces` is `["vex"]`, so the server exposes the seven tools and no other procedure.
- `mcpInstructions` is the text of the instructions of the own server of Vex.
- An import of the entry registers nothing and starts nothing.

The one server names a tool by its path with dots, for example `vex.check`. Claude Code permits only letters, digits, `_` and `-` in a tool name, so it shows the name `vex_check`, as for the own server.

The test `src/one-server.test.ts` starts the dev-tools server with the module entry. It compares the list of the tools and the result of each tool with the own server of Vex.
