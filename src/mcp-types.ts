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
  execute(arguments_: JsonObject, context: JsonObject): Promise<JsonObject>;
};
/** What one MCP server in src/mcp-servers/ is and does. */
export type McpServer = {
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly tools: readonly LocalTool[];
  /** Adds context that this server's descendants receive. */
  enrich?(context: JsonObject): JsonObject;
};
/** A node in the tree, and the tool on it. Without a tool, the node's level is discovered. */
export type Route = { path: string[]; tool?: string };
