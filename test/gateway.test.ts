import { App } from '../src/app.ts';
import type { StopContext } from '../config/stop-context.ts';
import type { Context } from '../config/context.ts';
import type { GatewayMarkdown } from '../src/gateway-markdown.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { readdir, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '../node_modules/.pnpm-config/@gunesis-game/pnpm-plugin-cf-infra/pnpmfile.mjs';
import { CapabilityReference } from '../src/capability-reference.ts';
import { JsonMessage } from '../src/json-message.ts';
import { McpGateway } from '../src/mcp-gateway.ts';
import { McpNode } from '../src/mcp-node.ts';
import { McpServerTree } from '../src/mcp-server-tree.ts';
import { ReferenceKey } from '../src/reference-key.ts';
import type { JsonObject, RpcResponse, Tool } from '../src/mcp-types.ts';

const context = { identity: { user: 'alice' } } as Context;
function userFiles(): GatewayMarkdown {
  const contents = new Map<string, string>();
  return {
    async read(_, name) { return contents.get(name); },
    async write(_, name, text) { contents.set(name, text); },
    async list() { return [...contents.keys()]; },
    async remove(_, name) { contents.delete(name); },
  };
}

const VERSION = '2026-07-28';
const REF = 'gunesis-game/agent-gateway/reference';
const IMPACT_GUIDANCE = 'If information within this server\'s context is added, changed, corrected or invalidated, discover its child MCP servers and assess the potential downstream impact.';
const META = {
  'io.modelcontextprotocol/protocolVersion': VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
};

test('tree discovery, invocation, enrichment and authorization', async () => {
  let seenContext: JsonObject | undefined;
  const info = (name: string, description: string) => ({ name, version: '1.0.0', description });
  const mcp02 = new McpNode({
    info: info('my-mcp-02', 'Looks up invoices and their payment status.'),
    instructions: 'Use get_invoice with an invoice id such as INV-1.',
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
    info: info('my-mcp-01', 'Customer accounts and billing.'),
    tools: [],
    enrich: () => ({ tenant: 'server-added-tenant' }),
  }, [mcp02]);
  const root = new McpNode({ info: info('agent-gateway', 'Root'), instructions: 'Start with discover.', tools: [] }, [mcp01]);
  const key = randomBytes(32);
  const gateway = new McpGateway(root, new CapabilityReference(async () => key));

  let index = 0;
  async function request(method: string, params: JsonObject = {}, user = 'alice'): Promise<RpcResponse> {
    const parsed = McpGateway.parse({ jsonrpc: '2.0', id: ++index, method, params: { _meta: META, ...params } });
    assert('request' in parsed);
    return gateway.handle(parsed.request, { identity: { user } } as Context);
  }
  const call = (name: string, args: JsonObject = {}, user = 'alice') =>
    request('tools/call', { name, arguments: args }, user);
  const tools = (result: RpcResponse) => (result.result!.structuredContent as JsonObject).tools as Tool[];
  const ref = (list: Tool[], name: string) => list.find(tool => tool.name === name)!._meta![REF] as string;
  type Listed = { serverInfo: JsonObject; instructions?: string; _meta: JsonObject };
  const servers = (result: RpcResponse) => (result.result!.structuredContent as JsonObject).servers as Listed[];
  const serverRef = (list: Listed[], name: string) => list.find(server => server.serverInfo.name === name)!._meta[REF] as string;
  const isError = async (result: Promise<RpcResponse>) => (await result).result!.isError;

  const discovery = await request('server/discover');
  assert.deepEqual(discovery.result!.supportedVersions, [VERSION]);
  assert.equal(discovery.result!.instructions, `Start with discover.\n\n${IMPACT_GUIDANCE}`);
  assert.equal((discovery.result!._meta as JsonObject)['io.modelcontextprotocol/serverInfo'], root.server.info);
  assert.deepEqual(((await request('tools/list')).result!.tools as Tool[]).map(tool => tool.name), ['discover', 'invoke']);
  assert.equal(await isError(call('discover', { parent: 'forged' })), true);

  // discover(): the servers below the gateway, described by their MCP serverInfo.
  const top = servers(await call('discover'));
  assert.deepEqual(top.map(server => server.serverInfo), [mcp01.server.info]);
  assert.equal(top[0].instructions, IMPACT_GUIDANCE);
  assert.equal(mcp01.server.instructions, undefined);
  assert(!JSON.stringify(top).includes('my-mcp-02'));
  assert(!JSON.stringify(top).includes(mcp02.server.info.description));
  assert(!JSON.stringify(top).includes('get_invoice'));
  const ref01 = serverRef(top, 'my-mcp-01');
  assert.equal(await isError(call('discover', { parent: ref01 }, 'bob')), true);
  assert.equal(await isError(call('invoke', { reference: ref01, arguments: {} })), true);

  // discover(child): a top-level server's tools. discover(parent): its child servers.
  assert.deepEqual(tools(await call('discover', { child: ref01 })), []);
  const below01 = servers(await call('discover', { parent: ref01 }));
  assert.deepEqual(below01.map(server => server.serverInfo), [mcp02.server.info]);
  assert.equal(below01[0].instructions, 'Use get_invoice with an invoice id such as INV-1.');
  const ref02 = serverRef(below01, 'my-mcp-02');
  assert.deepEqual(servers(await call('discover', { parent: ref02 })), []);
  // A child must sit directly below the parent it is listed with.
  assert.equal(await isError(call('discover', { child: ref02 })), true);
  assert.equal(await isError(call('discover', { parent: ref02, child: ref01 })), true);

  const level = tools(await call('discover', { parent: ref01, child: ref02 }));
  assert.deepEqual(level.map(tool => tool.name), ['get_invoice']);
  const leaf = ref(level, 'get_invoice');
  assert.equal(await isError(call('discover', { parent: leaf })), true);
  assert.equal(await isError(call('discover', { reference: ref01 })), true);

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

test('only nodes with children add downstream impact guidance', () => {
  const server = (name: string) => ({ info: { name, version: '1.0.0', description: 'A server' }, tools: [] });
  const leaf = new McpNode(server('leaf'));
  assert.equal(leaf.instructions, undefined);
  const branch = new McpNode({ ...server('branch'), instructions: 'Existing instructions.' }, [leaf]);
  assert.equal(branch.instructions, `Existing instructions.\n\n${IMPACT_GUIDANCE}`);
  assert.equal(branch.server.instructions, 'Existing instructions.');
  const root = new McpNode(server('root'), [branch]);
  assert.equal(root.instructions, IMPACT_GUIDANCE);
});

test('servers need a description and unique, valid child names', () => {
  const info = (name: string, description = 'A server') => ({ name, version: '1.0.0', description });
  const server = (name: string) => new McpNode({ info: info(name), tools: [] });
  assert.throws(() => new McpNode({ info: info('root'), tools: [] }, [server('a'), server('a')]));
  assert.throws(() => new McpNode({ info: info('root'), tools: [] }, [server('bad name')]));
  assert.throws(() => new McpNode({ info: info('root', ' '), tools: [] }));
});

test('each server sits below the parent it names, or below the gateway', () => {
  const server = (name: string, parent?: string) =>
    ({ info: { name, version: '1.0.0', description: 'A server' }, parent, tools: [] });
  const root = server('agent-gateway');
  const shape = (node: McpNode): unknown => [node.server.info.name, node.children.map(shape)];
  const tree = McpServerTree.build(root, [server('c', 'a'), server('b'), server('a'), server('d', 'c')]);
  assert.deepEqual(shape(tree), ['agent-gateway', [['a', [['c', [['d', []]]]]], ['b', []]]]);
  assert.throws(() => McpServerTree.build(root, [server('a', 'missing')]), /unknown parent/);
  assert.throws(() => McpServerTree.build(root, [server('a', 'agent-gateway')]), /unknown parent/);
  assert.throws(() => McpServerTree.build(root, [server('a', 'b'), server('b', 'a')]), /cycle/);
  assert.throws(() => McpServerTree.build(root, [server('a'), server('b', 'a'), server('a', 'b')]), /Duplicate/);
  assert.throws(() => McpServerTree.build(root, [server('agent-gateway')]), /Duplicate/);
});

test('every server folder extends the contract and has an overview', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-servers-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const url = pathToFileURL(directory + '/');
  const contract = new URL('../src/mcp-server-contract.ts', import.meta.url).href;
  const folder = async (name: string, source?: string, overview?: string) => {
    await mkdir(join(directory, name));
    if (source !== undefined) await writeFile(join(directory, name, 'server.ts'), source);
    if (overview !== undefined) await writeFile(join(directory, name, 'overview.md'), overview);
  };
  const server = (name: string, parent?: string) =>
    `import { McpServerContract } from ${JSON.stringify(contract)};
    export default class extends McpServerContract {
      info = { name: ${JSON.stringify(name)}, version: '1.0.0', description: 'A server' };
      parent = ${JSON.stringify(parent)};
    }`;
  await folder('child', server('child', 'top'), '# Child overview');
  await folder('top', server('top'), '# Top overview');
  await writeFile(join(directory, 'notes.md'), 'Not a folder, so not a server.');
  const create = await McpServerTree.load(url);
  const files = userFiles();
  const servers = create(directory, files);
  assert.deepEqual(servers.map(server => [server.info.name, server.parent]), [['child', 'top'], ['top', undefined]]);

  for (const [index, name] of ['Child', 'Top'].entries()) {
    const [overview] = servers[index].tools;
    assert.equal(servers[index].tools.length, 2);
    assert.equal(overview.tool.name, 'overview');
    assert.deepEqual(overview.tool.inputSchema, { type: 'object', properties: {}, additionalProperties: false });
    assert.deepEqual(overview.tool.annotations, { readOnlyHint: true, openWorldHint: false });
    assert.deepEqual(await overview.execute({}, {}, context), { markdown: `# ${name} overview` });
    await assert.rejects(overview.execute({ path: '/etc/passwd' }, {}, context), /take no arguments/);
  }

  const markdownTool = new URL('../src/markdown-tool.ts', import.meta.url).href;
  await folder('extended', `import { McpServerContract } from ${JSON.stringify(contract)};
    import { MarkdownTool } from ${JSON.stringify(markdownTool)};
    class ReferenceTool extends MarkdownTool {
      tool = ReferenceTool.readOnly({
        name: 'reference', title: 'Reference', description: 'Returns a separate reference document.',
      });
    }
    export default class extends McpServerContract {
      info = { name: 'extended', version: '1.0.0', description: 'Extended server' };
      additionalTools = [new ReferenceTool(new URL('./reference.md', import.meta.url))];
    }`, '# Extended overview');
  await writeFile(join(directory, 'extended', 'reference.md'), '# Reference document');
  const extended = (await McpServerTree.load(url))(directory, files).find(server => server.info.name === 'extended')!;
  assert.deepEqual(extended.tools.map(local => local.tool.name), ['overview', 'curator', 'reference']);
  assert.deepEqual(await extended.tools[2].execute({}, {}, context), { markdown: '# Reference document' });
  await rm(join(directory, 'extended'), { recursive: true });

  const duplicate = { ...servers[0].tools[0].tool };
  assert.throws(() => new McpNode({
    info: servers[0].info,
    tools: [servers[0].tools[0], { tool: duplicate, async execute() { return {}; } }],
  }), /duplicate tool name/);

  await folder('missing-overview', server('missing-overview'));
  await assert.rejects(McpServerTree.load(url), /missing-overview needs a non-empty overview.md/);
  await writeFile(join(directory, 'missing-overview', 'overview.md'), '  ');
  await assert.rejects(McpServerTree.load(url), /missing-overview needs a non-empty overview.md/);
  await rm(join(directory, 'missing-overview'), { recursive: true });

  await folder('not-a-contract', 'export default class {}', '# Overview');
  await assert.rejects(McpServerTree.load(url), /must extend McpServerContract/);
  await rm(join(directory, 'not-a-contract'), { recursive: true });

  await folder('empty');
  await assert.rejects(McpServerTree.load(url), /empty needs a loadable server\.ts/);
  await rm(join(directory, 'empty'), { recursive: true });
  await folder('named', `export class Named {}`);
  await assert.rejects(McpServerTree.load(url), /must export only a default class/);
  await writeFile(join(directory, 'named', 'server.ts'), `export default class {}\nexport const extra = 1;`);
  await assert.rejects(McpServerTree.load(url), /must export only a default class/);
});

test('curator preserves adjacent sections, isolates servers and persists concurrent edits', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-curator-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const create = await McpServerTree.load(new URL('../src/mcp-servers/', import.meta.url));
  const files = userFiles();
  const servers = create(directory, files);
  const research = servers.find(server => server.info.name === 'gunesis-project-steering-research')!;
  const [overview, curator] = research.tools;
  const edit = (args: JsonObject) => curator.execute(args, {}, context);
  const original = await overview.execute({}, {}, context);
  for (const args of [
    {}, { heading: 'Missing', markdown: 'x' }, { heading: 'Godot', markdown: ' ' },
    { heading: 'Godot', markdown: 'x', path: '../other' }, { heading: 'Godot', markdown: '## C++' },
    { heading: 'Godot', markdown: '~~~' }, { heading: 'Godot', markdown: 'x'.repeat(40960) },
  ]) await assert.rejects(edit(args));
  assert.deepEqual(await overview.execute({}, {}, context), original);
  await Promise.all([
    edit({ heading: 'Godot', markdown: '### Notes\n~~~\n## C++\n~~~' }),
    edit({ heading: 'C++', markdown: 'New findings' }),
  ]);
  assert.equal((await files.list(context)).length, 1);
  const fresh = await mkdtemp(join(tmpdir(), 'gateway-fresh-'));
  t.after(() => rm(fresh, { recursive: true, force: true }));
  const restored = create(fresh, files);
  for (const server of restored) {
    const [read] = server.tools;
    const { markdown } = await read.execute({}, {}, context);
    if (server.info.name === research.info.name) {
      assert.equal(String(markdown).replaceAll('\r\n', '\n'),
        '# Gunesis tech stack research\n\n## Godot\n\n### Notes\n~~~\n## C++\n~~~\n\n## C++\n\nNew findings\n');
    } else {
      assert(!String(markdown).includes('New findings'));
    }
  }
});

function captureWarnings(warnings: string[]): Context {
  const warn = { enqueue(error: Error) { warnings.push(error.message); } };
  return { ...context, logger: { warn } } as Context;
}

test('startup reports a failed UserFiles read once and restores the other nodes', async t => {
  const path = await mkdtemp(join(tmpdir(), 'gateway-restore-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  const warnings: string[] = [];
  const request = captureWarnings(warnings);
  const files = userFiles();
  const read = files.read;
  files.read = async (ctx, name) => {
    if (name === 'project-steering.md') throw Object.assign(new Error('private'), { reason: 'not-allowed' });
    return read(ctx, name);
  };
  const state = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } });
  const app = new App({ path }, { async consume() { return state; } }, files);
  assert.equal((await app.handle(request)).status, 200);
  assert.equal((await files.list(request)).length, 3);
  assert.deepEqual(warnings, ['project-steering.md failed during UserFiles.read (not-allowed)']);
});

test('overview hits disk, curator preserves remote changes and invalidates only its own cache', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'gateway-cache-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const files = userFiles();
  const create = await McpServerTree.load(new URL('../src/mcp-servers/', import.meta.url));
  const servers = create(folder, files);
  const root = servers.find(s => s.info.name === 'gunesis-project-steering')!;
  const other = servers.find(s => s !== root)!;
  const name = 'project-steering.md';
  const path = join(folder, name);
  const read = files.read;
  let reads = 0;
  files.read = async (ctx, key) => {
    reads++;
    return read(ctx, key);
  };
  const original = await root.overview.read(context);
  await other.overview.read(context);
  await files.write(context, name, original.replace('ToDo', 'External change'));
  assert.equal(await root.overview.read(context), original);
  assert.equal(reads, 2);
  await root.tools[1].execute({ heading: 'Current direction', markdown: 'New direction' }, {}, context);
  await assert.rejects(readFile(path), { code: 'ENOENT' });
  await other.overview.read(context);
  assert.equal(reads, 3);
  const updated = await root.overview.read(context);
  assert.match(updated, /External change/);
  assert.match(updated, /New direction/);
  assert.equal(await root.overview.read(context), updated);
  assert.equal(reads, 4);
  await rm(path);
  assert.equal(await root.overview.read(context), updated);
  assert.equal(reads, 5);
});

test('missing overviews use bundled Markdown and failed writes leave no cached edits', async t => {
  const warnings: string[] = [];
  const context = captureWarnings(warnings);
  const folder = await mkdtemp(join(tmpdir(), 'gateway-staging-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const files = userFiles();
  const create = await McpServerTree.load(new URL('../src/mcp-servers/', import.meta.url));
  const [overview, curator] = create(folder, files).find(s => s.info.name === 'gunesis-project-steering')!.tools;
  const name = 'project-steering.md';
  const original = await readFile(new URL('../src/mcp-servers/project-steering/overview.md', import.meta.url), 'utf8');
  const write = files.write;
  files.write = async () => { throw Object.assign(new Error('full'), { reason: 'full' }); };
  await assert.rejects(overview.execute({}, {}, context), /full/);
  assert.equal(await files.read(context, name), undefined);
  files.write = write;
  assert.deepEqual(await overview.execute({}, {}, context), { markdown: original });
  assert.equal(await files.read(context, name), original);
  assert.equal(await readFile(join(folder, name), 'utf8'), original);
  files.write = async () => { throw Object.assign(new Error('offline'), { reason: 'unavailable' }); };
  await assert.rejects(curator.execute({ heading: 'Current direction', markdown: 'lost' }, {}, context), /offline/);
  await assert.rejects(curator.execute({ heading: 'Missing', markdown: 'lost' }, {}, context), /Section not found/);
  assert.deepEqual(warnings, [
    'project-steering.md failed during UserFiles.write (initial overview) (full)',
    'project-steering.md failed during UserFiles.write (curator update) (unavailable)',
  ]);
  assert.equal(await files.read(context, name), original);
  assert.deepEqual(await readdir(folder), []);
  await writeFile(join(folder, name), 'interrupted');
  await write(context, name, 'Remote revision');
  const restarted = create(folder, files).find(s => s.info.name === 'gunesis-project-steering')!;
  assert.equal(await restarted.overview.read(context), 'Remote revision');
  assert.equal(await readFile(join(folder, name), 'utf8'), 'Remote revision');
  const missing = create(join(folder, 'missing'), files).find(s => s.info.name === 'gunesis-project-steering')!;
  await assert.rejects(missing.overview.read(context), { code: 'ENOENT' });
  assert.equal(warnings.at(-1), 'project-steering.md failed during local cache write (ENOENT)');
});

test('planned stop drains in-flight startup uploads for every server', async t => {
  const path = await mkdtemp(join(tmpdir(), 'gateway-stop-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  const files = userFiles();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const write = files.write;
  files.write = async (request, name, text) => {
    assert.equal(request, context);
    started.resolve();
    await release.promise;
    await write(request, name, text);
  };
  const state = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } });
  const app = new App({ path }, { async consume() { return state; } }, files);
  const response = app.handle(context);
  await started.promise;
  let stopped = false;
  const stop = app.beforeStop({} as StopContext).then(() => { stopped = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stopped, false);
  release.resolve();
  await Promise.all([response, stop]);
  assert.equal((await files.list(context)).length, 4);
  assert.deepEqual(await readdir(path), []);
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

test('the app answers MCP messages on its hub channel, and nothing at its address', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'gateway-root-'));
  const root = await serve({
    projects: ['.'], port: 0, identity: { user: 'alice', email: 'alice@example.test' },
    dataDir, clear: true, freshInstances: true, gracePeriod: 1000,
  });
  t.after(async () => {
    await root.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  const send = async (state: string) => {
    const answer: Response | undefined = await root.send('agent-gateway', state);
    assert(answer);
    return answer.json();
  };
  const rpc = (method: string, params: JsonObject = {}, meta: JsonObject = META) =>
    JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: meta } });

  const loaded = (await McpServerTree.load(new URL('../src/mcp-servers/', import.meta.url)))(dataDir, userFiles());
  const findServer = (name: string) => loaded.find(server => server.info.name === name)!;
  const steeringServer = findServer('gunesis-project-steering');
  const researchServer = findServer('gunesis-project-steering-research');
  const analysisServer = findServer('gunesis-project-steering-analysis');
  const designServer = findServer('gunesis-project-steering-design');
  const list = await send(rpc('tools/list'));
  assert.deepEqual(list.result.tools.map((tool: Tool) => tool.name), ['discover', 'invoke']);
  const discovered = await send(rpc('tools/call', { name: 'discover', arguments: {} }));
  assert.deepEqual(discovered.result.structuredContent.servers.map((server: JsonObject) => server.serverInfo), [steeringServer.info]);
  const call = async (name: string, args: JsonObject) => (await send(rpc('tools/call', { name, arguments: args }))).result;
  const steeringEntry = discovered.result.structuredContent.servers[0];
  assert.equal(steeringEntry.instructions, `${steeringServer.instructions}\n\n${IMPACT_GUIDANCE}`);
  const steering = steeringEntry._meta[REF];
  const readOverview = async (args: JsonObject, folder: string) => {
    const tools = (await call('discover', args)).structuredContent.tools;
    assert.deepEqual(tools.map((tool: Tool) => tool.name), ['overview', 'curator']);
    const [overview] = tools;
    assert.deepEqual(overview.inputSchema, { type: 'object', properties: {}, additionalProperties: false });
    assert.deepEqual(overview.annotations, { readOnlyHint: true, openWorldHint: false });
    const read = await call('invoke', { reference: overview._meta[REF], arguments: {} });
    assert.equal(read.isError, false);
    assert.deepEqual(read.structuredContent, {
      markdown: await readFile(new URL(`../src/mcp-servers/${folder}/overview.md`, import.meta.url), 'utf8'),
    });
    assert.equal((await call('invoke', { reference: overview._meta[REF], arguments: { unexpected: true } })).isError, true);
  };
  await readOverview({ child: steering }, 'project-steering');
  const [reader, curator] = (await call('discover', { child: steering })).structuredContent.tools;
  assert.equal(curator.annotations.readOnlyHint, false);
  const missing = await call('invoke', {
    reference: curator._meta[REF], arguments: { heading: 'Missing section', markdown: 'Rejected' },
  });
  assert.equal(missing.isError, true);
  assert.equal(missing.content[0].text, 'Section not found. Use the exact heading text without ##.');
  const update = await call('invoke', {
    reference: curator._meta[REF], arguments: { heading: 'Current direction', markdown: 'Revised direction' },
  });
  assert.deepEqual(update.structuredContent, { heading: 'Current direction', updated: true });
  const revised = await call('invoke', { reference: reader._meta[REF], arguments: {} });
  assert.match(revised.structuredContent.markdown, /## Current direction\s+Revised direction/);
  // Research names project steering as its parent, so it is listed below it.
  const below = (await call('discover', { parent: steering })).structuredContent.servers;
  assert.deepEqual(below.map((server: JsonObject) => server.serverInfo), [researchServer.info]);
  assert.equal(below[0].instructions, `${researchServer.instructions}\n\n${IMPACT_GUIDANCE}`);
  assert(!JSON.stringify(below).includes(analysisServer.info.name));
  await readOverview({ parent: steering, child: below[0]._meta[REF] }, 'project-steering-research');

  // Analysis is in the context of research and can only be discovered as its direct child.
  const researchRef = below[0]._meta[REF];
  const analyses = (await call('discover', { parent: researchRef })).structuredContent.servers;
  assert.deepEqual(analyses.map((server: JsonObject) => server.serverInfo), [analysisServer.info]);
  assert.equal(analyses[0].instructions, `${analysisServer.instructions}\n\n${IMPACT_GUIDANCE}`);
  assert(!JSON.stringify(analyses).includes(designServer.info.name));
  const analysisRef = analyses[0]._meta[REF];
  assert.equal((await call('discover', { parent: steering, child: analysisRef })).isError, true);
  await readOverview({ parent: researchRef, child: analysisRef }, 'project-steering-analysis');

  // Design is in the context of analysis, not a direct child of research.
  const designs = (await call('discover', { parent: analysisRef })).structuredContent.servers;
  assert.deepEqual(designs.map((server: JsonObject) => server.serverInfo), [designServer.info]);
  assert.equal(designs[0].instructions, designServer.instructions);
  const designRef = designs[0]._meta[REF];
  assert.equal((await call('discover', { parent: researchRef, child: designRef })).isError, true);
  await readOverview({ parent: analysisRef, child: designRef }, 'project-steering-design');

  const unsupported = await send(rpc('tools/list', {}, { ...META, 'io.modelcontextprotocol/protocolVersion': '2020-01-01' }));
  assert.equal(unsupported.error.code, -32022);
  assert.equal((await send('{')).error.code, -32700);
  assert.equal((await send(' '.repeat(JsonMessage.maxBytes + 1))).error.code, -32600);

  const page = await fetch(new URL('/agent-gateway/', root.origin), { method: 'POST', body: rpc('tools/list') });
  assert.equal(page.status, 404);
});
