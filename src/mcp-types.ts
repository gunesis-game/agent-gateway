import type { Context } from '../config/context.ts';
export type JsonObject = Record<string, unknown>;
export type RequestId = string | number;
export type McpRequest = {
  id: RequestId;
  method: string;
  params: JsonObject;
};
export type RpcResponse = {
  jsonrpc: '2.0';
  id: RequestId | null;
  result?: JsonObject;
  error?: { code: number; message: string; data?: JsonObject };
};
export type Tool = JsonObject & {
  name: string;
  title?: string;
  description?: string;
  inputSchema: JsonObject;
  _meta?: JsonObject;
};
export type LocalTool = {
  tool: Tool;
  execute(arguments_: JsonObject, context: JsonObject, request: Context): Promise<JsonObject>;
};
/** MCP `Implementation`; `description` is required here so an agent can choose a server. */
export type Implementation = {
  name: string;
  title?: string;
  version: string;
  description: string;
  websiteUrl?: string;
  icons?: JsonObject[];
};
/** A server's MCP metadata as its author writes it: its `Implementation` and its `instructions`. */
export type ServerMetadata = Implementation & { instructions?: string };
/** Runtime shape of a tree node, including the gateway root. Discoverable servers extend McpServerContract. */
export type McpServer = {
  readonly info: Implementation;
  /** The server this one sits below, received through its constructor; omitted, it sits directly below the gateway. */
  readonly parent?: McpServer;
  /** MCP `instructions`: guidance for using this server's tools. */
  readonly instructions?: string;
  readonly tools: readonly LocalTool[];
  /** The recorded overview, which people read on the gateway's page. The gateway root has none. */
  readonly overview?: { read(request: Context): Promise<string> };
  /** The summary and detail recorded under one heading of the overview, for the same page. */
  readonly section?: { read(heading: string, request: Context): Promise<{ summary: string; markdown: string }> };
  /** Guidance returned with the list of this server's tools. */
  readonly toolGuidance?: string;
  /** Adds context that this server's descendants receive. */
  enrich?(context: JsonObject): JsonObject;
};
