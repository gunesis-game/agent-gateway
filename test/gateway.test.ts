import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App } from '../src/app.ts';
import { CapabilityReference } from '../src/capability-reference.ts';
import { McpGateway } from '../src/mcp-gateway.ts';
import { McpNode } from '../src/mcp-node.ts';
import { ReferenceKey } from '../src/reference-key.ts';
import type { Context } from '../config/context.ts';
import type { JsonObject, RpcResponse, Tool } from '../src/mcp-types.ts';

const VERSION = '2026-07-28';
const REF = 'gunesis-game/agent-gateway/reference';
const META = {
  'io.modelcontextprotocol/protocolVersion': VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
};

test('tree discovery, invocation, enrichment and authorization', async () => {
  let seenContext: JsonObject | undefined;
  const mcp02 = new McpNode({
    name: 'my-mcp-02',
    description: 'Invoices',
    tools: [{
      tool: {
        name: 'get_invoice',
        description: 'Get invoice by id',
        inputSchema: {
          type: 'object', properties: { invoice_id: { type: 'string' } },
          required: ['invoice_id'], additionalProperties: false,
        },
      },
      async execute(args, context) {
        if (args.invoice_id === 'broken') throw new Error('internal detail');
        seenContext = context;
        return { invoice_id: args.invoice_id, status: 'paid' };
      },
    }],
  });
  const mcp01 = new McpNode({
    name: 'my-mcp-01',
    description: 'Accounts',
    tools: [],
    enrich: () => ({ tenant: 'server-added-tenant' }),
  }, [mcp02]);
  const root = new McpNode({ name: 'agent-gateway', description: 'Root', tools: [] }, [mcp01]);
  const key = randomBytes(32);
  const gateway = new McpGateway(root, new CapabilityReference(async () => key));

  let index = 0;
  async function request(method: string, params: JsonObject = {}, user = 'alice'): Promise<RpcResponse> {
    const parsed = McpGateway.parse({ jsonrpc: '2.0', id: ++index, method, params: { _meta: META, ...params } });
    assert('request' in parsed);
    return gateway.handle(parsed.request, user);
  }
  const call = (name: string, args: JsonObject = {}, user = 'alice') =>
    request('tools/call', { name, arguments: args }, user);
  const tools = (result: RpcResponse) => (result.result!.structuredContent as JsonObject).tools as Tool[];
  const ref = (list: Tool[], name: string) => list.find(tool => tool.name === name)!._meta![REF] as string;
  const isError = async (result: Promise<RpcResponse>) => (await result).result!.isError;

  const discovery = await request('server/discover');
  assert.deepEqual(discovery.result!.supportedVersions, [VERSION]);
  assert.deepEqual(((await request('tools/list')).result!.tools as Tool[]).map(tool => tool.name), ['discover', 'invoke']);
  assert.equal(await isError(call('discover', { reference: 'forged' })), true);

  const level1 = tools(await call('discover'));
  assert.deepEqual(level1.map(tool => tool.name), ['my-mcp-01']);
  assert.equal(await isError(call('discover', { reference: ref(level1, 'my-mcp-01') }, 'bob')), true);
  assert.equal(await isError(call('invoke', { reference: ref(level1, 'my-mcp-01'), arguments: {} })), true);

  const level2 = tools(await call('discover', { reference: ref(level1, 'my-mcp-01') }));
  assert.deepEqual(level2.map(tool => tool.name), ['my-mcp-02']);
  const level3 = tools(await call('discover', { reference: ref(level2, 'my-mcp-02') }));
  assert.deepEqual(level3.map(tool => tool.name), ['get_invoice']);
  const leaf = ref(level3, 'get_invoice');
  assert.equal(await isError(call('discover', { reference: leaf })), true);

  const executed = await call('invoke', { reference: leaf, arguments: { invoice_id: 'INV-1' } });
  assert.equal(executed.result!.isError, false);
  assert.deepEqual(executed.result!.structuredContent, { invoice_id: 'INV-1', status: 'paid' });
  // MCP 01 enriches what its descendants receive; the caller never sees it.
  assert.deepEqual(seenContext, { tenant: 'server-added-tenant' });
  assert(!JSON.stringify(executed).includes('server-added-tenant'));
  assert.equal(await isError(call('invoke', { reference: leaf, arguments: { invoice_id: 'INV-1' } }, 'bob')), true);

  const failed = await call('invoke', { reference: leaf, arguments: { invoice_id: 'broken' } });
  assert.equal(failed.result!.isError, true);
  assert(!JSON.stringify(failed).includes('internal detail'));
});

test('a level rejects invalid and duplicate names', () => {
  const server = (name: string) => new McpNode({ name, description: '', tools: [] });
  assert.throws(() => new McpNode({ name: 'root', description: '', tools: [] }, [server('a'), server('a')]));
  assert.throws(() => new McpNode({ name: 'root', description: '', tools: [] }, [server('bad name')]));
});

test('references reject tampering, wrong identity, and expiry', async () => {
  const key = randomBytes(32);
  let now = 100;
  const codec = new CapabilityReference(async () => key, () => now);
  const ref = await codec.issue('alice', { path: ['a'], tool: 't' });
  assert.deepEqual(await codec.resolve('alice', ref), { path: ['a'], tool: 't' });
  assert.equal(await codec.resolve('bob', ref), undefined);
  assert.equal(await codec.resolve('alice', ref.replace(/^./, ref[0] === 'A' ? 'B' : 'A')), undefined);
  now += 15 * 60_000;
  assert.equal(await codec.resolve('alice', ref), undefined);
});

test('the signing key survives instance replacement', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'gateway-key-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const first = await new ReferenceKey(folder).get();
  assert.deepEqual(await new ReferenceKey(folder).get(), first);
});

test('the app checks HTTP and MCP headers before the gateway', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'gateway-app-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const app = new App({ path: folder });
  const request = (method: string, params: JsonObject = {}, meta: JsonObject = META) => ({
    identity: { user: 'alice', email: 'alice@example.test' },
    request: new Request('https://app.invalid/agent-gateway/', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'MCP-Protocol-Version': VERSION, 'Mcp-Method': method,
        ...(method === 'tools/call' ? { 'Mcp-Name': String(params.name) } : {}) },
      body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params: { ...params, _meta: meta } }),
    }),
  } as Context);

  const list = await (await app.handle(request('tools/list'))).json();
  assert.deepEqual(list.result.tools.map((tool: Tool) => tool.name), ['discover', 'invoke']);
  const discovered = await (await app.handle(request('tools/call', { name: 'discover', arguments: {} }))).json();
  assert.equal(discovered.result.isError, false);

  const mismatch = request('tools/list');
  mismatch.request.headers.set('Mcp-Method', 'tools/call');
  const response = await app.handle(mismatch);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, -32020);

  const unsupported = await app.handle(request('tools/list', {}, { ...META, 'io.modelcontextprotocol/protocolVersion': '2020-01-01' }));
  assert.equal((await unsupported.json()).error.code, -32022);

  const crossOrigin = request('tools/list');
  crossOrigin.request.headers.set('Origin', 'https://untrusted.example.test');
  assert.equal((await app.handle(crossOrigin)).status, 403);
});
