export type JsonObject = Record<string, unknown>;
export type RequestId = string | number;
export type RpcRequest = {
  jsonrpc: '2.0';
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
  description?: string;
  inputSchema: JsonObject;
  _meta?: JsonObject;
};
export type LocalTool = {
  tool: Tool;
  execute(arguments_: JsonObject, context: JsonObject): Promise<JsonObject>;
};
export type ChildConnection = (
  request: RpcRequest,
) => Promise<RpcResponse | undefined>;
export type Route = { tool: string; childReference?: string };
