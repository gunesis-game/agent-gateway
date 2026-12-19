import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App } from '../src/app.ts';
import { McpNode } from '../src/mcp-node.ts';
import { CapabilityReference } from '../src/capability-reference.ts';
import type { Context } from '../config/context.ts';
import type { ChildMcp } from '../src/child-mcp.ts';
import type { JsonObject, RpcRequest, RpcResponse, Tool } from '../src/mcp-types.ts';

const VERSION = '2026-07-28';
const REF = 'gunesis-game/agent-gateway/reference';
const PRIVATE = 'gunesis-game/agent-gateway/context';
const META = {
  'io.modelcontextprotocol/protocolVersion': VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
};

test('recursive discovery, delegated invocation, outage isolation and authorization', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'gateway-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const refs = () => {
    const key = randomBytes(32);
    return new CapabilityReference(async () => key);
  };
  const calls: string[] = [];
  let online = true;
  let privateValue: unknown;
  const mcp02 = new McpNode('MCP 02', refs(), [{
    tool: {
      name: 'get_invoice',
      description: 'Get invoice by id',
      inputSchema: {
        type: 'object', properties: { invoice_id: { type: 'string' } },
        required: ['invoice_id'], additionalProperties: false,
      },
    },
    async execute(args, context) {
      calls.push('MCP 02:get_invoice');
      if (typeof args.invoice_id !== 'string' || Object.keys(args).length !== 1) throw Error('Invalid arguments');
      privateValue = context.tenant;
      assert.equal(context.tenant, 'server-added-tenant');
      assert.equal(context.injected, undefined);
      return { invoice_id: args.invoice_id, status: 'paid' };
    },
  }]);
  const mcp01 = new McpNode('MCP 01', refs(), [], () => ({ tenant: 'server-added-tenant' }));
  const child: ChildMcp = {
    async produce(context, state) {
      const request = JSON.parse(String(state)) as RpcRequest;
      calls.push('MCP 01:' + request.method + ':' + (request.params.name ?? ''));
      const meta = request.params._meta as JsonObject;
      const result = await mcp01.handle(request, context.identity.user, async next => {
        calls.push('MCP 02:' + next.method + ':' + (next.params.name ?? ''));
        if (!online) return undefined;
        return mcp02.handle(next, context.identity.user, undefined,
          ((next.params._meta as JsonObject)[PRIVATE] as JsonObject) ?? {});
      }, (meta[PRIVATE] as JsonObject) ?? {});
      return Response.json(result);
    },
  };
  let app = new App(child, { path: folder });
  let index = 0;
  async function request(method: string, params: JsonObject = {}, user = 'alice'): Promise<RpcResponse> {
    const context = {
      identity: { user, email: user + '@example.test' },
      request: new Request('https://app.invalid/agent-gateway/', {
        method: 'POST',
        headers: {
          'content-type': 'application/json', 'accept': 'application/json, text/event-stream',
          'MCP-Protocol-Version': VERSION, 'Mcp-Method': method,
          ...(method === 'tools/call' ? { 'Mcp-Name': String(params.name) } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++index, method, params: { _meta: META, ...params } }),
      }),
    } as Context;
    const response = await app.handle(context);
    return await response.json() as RpcResponse;
  }
  const call = (name: string, args: JsonObject = {}, user = 'alice') =>
    request('tools/call', { name, arguments: args }, user);
  const tools = (result: RpcResponse) => (result.result!.structuredContent as JsonObject).tools as Tool[];
  const ref = (tool: Tool) => tool._meta![REF] as string;

  const discovery = await request('server/discover');
  assert.deepEqual(discovery.result!.supportedVersions, [VERSION]);
  const initial = await request('tools/list');
  assert.deepEqual((initial.result!.tools as Tool[]).map(tool => tool.name), ['discover', 'invoke']);
  assert.deepEqual(calls, []);
  assert.equal((await call('discover', { reference: 'forged' })).result!.isError, true);
  assert.deepEqual(calls, []);

  const first = await call('discover');
  const level1 = tools(first);
  assert.deepEqual(level1.map(tool => tool.name), ['discover']);
  assert.equal(ref(level1[0]).length > 0, true);
  assert.deepEqual(calls, ['MCP 01:tools/list:']);
  assert.equal((await call('discover', { reference: ref(level1[0]) }, 'bob')).result!.isError, true);
  assert.deepEqual(calls, ['MCP 01:tools/list:']);

  const second = await call('discover', { reference: ref(level1[0]) });
  const level2 = tools(second);
  assert.deepEqual(level2.map(tool => tool.name), ['discover', 'get_invoice']);
  assert.deepEqual(calls.slice(-2), ['MCP 01:tools/call:discover', 'MCP 02:tools/list:']);
  const leaf = level2.find(tool => tool.name === 'get_invoice')!;
  const leafDiscover = level2.find(tool => tool.name === 'discover')!;
  const terminal = await call('discover', { reference: ref(leafDiscover) });
  assert.deepEqual(tools(terminal), []);
  assert.equal((await call('invoke', { reference: ref(leafDiscover), arguments: {} })).result!.isError, true);

  // A root instance may be replaced between calls. Its Folder retains
  // the signing key, so the reference remains valid.
  app = new App(child, { path: folder });
  const executed = await request('tools/call', {
    name: 'invoke', arguments: { reference: ref(leaf), arguments: { invoice_id: 'INV-1' } },
    _meta: { ...META, [PRIVATE]: { tenant: 'client-forgery', injected: true } },
  });
  assert.equal(executed.result!.isError, false);
  assert.deepEqual(executed.result!.structuredContent, { invoice_id: 'INV-1', status: 'paid' });
  assert.equal(privateValue, 'server-added-tenant');
  assert.deepEqual(calls.slice(-3), ['MCP 01:tools/call:invoke', 'MCP 02:tools/call:get_invoice', 'MCP 02:get_invoice']);
  assert(!JSON.stringify(executed).includes('server-added-tenant'));

  online = false;
  assert.equal((await call('discover', { reference: ref(level1[0]) })).result!.isError, true);
  assert.equal((await call('invoke', { reference: ref(leaf), arguments: { invoice_id: 'INV-1' } })).result!.isError, true);
  assert.deepEqual((await request('tools/list')).result!.tools, initial.result!.tools);
  online = true;
  assert.equal((await call('invoke', { reference: ref(leaf), arguments: { invoice_id: 'INV-1' } })).result!.isError, false);
});

test('references reject tampering, wrong identity, and expiry', async () => {
  const key = randomBytes(32);
  let now = 100;
  const codec = new CapabilityReference(async () => key, () => now);
  const ref = await codec.issue('alice', { tool: 'discover' });
  assert.deepEqual(await codec.resolve('alice', ref), { tool: 'discover', childReference: undefined });
  assert.equal(await codec.resolve('bob', ref), undefined);
  assert.equal(await codec.resolve('alice', ref.replace(/^./, ref[0] === 'A' ? 'B' : 'A')), undefined);
  now += 15 * 60_000;
  assert.equal(await codec.resolve('alice', ref), undefined);
});

test('gateway serves its static catalogue even with no immediate child', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'gateway-offline-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const app = new App({ async produce() { return undefined; } }, { path: folder });
  const request = (method: string, params: JsonObject) => ({
    identity: { user: 'alice', email: 'alice@example.test' },
    request: new Request('https://app.invalid/agent-gateway/', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'MCP-Protocol-Version': VERSION, 'Mcp-Method': method,
        ...(method === 'tools/call' ? { 'Mcp-Name': String(params.name) } : {}) },
      body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params: { ...params, _meta: META } }),
    }),
  } as Context);
  const before = await (await app.handle(request('tools/list', {}))).json();
  const unavailable = await (await app.handle(request('tools/call', { name: 'discover', arguments: {} }))).json();
  assert.equal(unavailable.result.isError, true);
  const after = await (await app.handle(request('tools/list', {}))).json();
  assert.deepEqual(after, before);

  const mismatch = request('tools/list', {});
  mismatch.request.headers.set('Mcp-Method', 'tools/call');
  const response = await app.handle(mismatch);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, -32020);

  const crossOrigin = request('tools/list', {});
  crossOrigin.request.headers.set('Origin', 'https://untrusted.example.test');
  assert.equal((await app.handle(crossOrigin)).status, 403);
});
