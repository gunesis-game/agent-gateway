import { App } from '../src/app.ts';
import type { StopContext } from '../config/stop-context.ts';
import type { Context } from '../config/context.ts';
import type { UserFiles } from '../config/user-files.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestRoot } from '../node_modules/.pnpm-config/@gunesis-game/pnpm-plugin-cf-infra/pnpmfile.mjs';
import { HierarchyPage } from '../src/hierarchy-page.ts';
import { HtmlDocument } from '../src/html-document.ts';
import { HtmlText } from '../src/html-text.ts';
import { JsonMessage } from '../src/json-message.ts';
import { MarkdownHtml } from '../src/markdown-html.ts';
import { MarkdownSections } from '../src/markdown-sections.ts';
import { McpGateway } from '../src/mcp-gateway.ts';
import { McpNode } from '../src/mcp-node.ts';
import { McpServerContract } from '../src/mcp-server-contract.ts';
import { McpServerTree } from '../src/mcp-server-tree.ts';
import { ProjectSteeringAnalysis } from '../src/mcp-servers/project-steering-analysis/server.ts';
import type { JsonObject, McpServer, RpcResponse, Tool } from '../src/mcp-types.ts';
import type { StandardTools } from '../src/standard-tools.ts';
import { SectionPage } from '../src/section-page.ts';
import { ToolError } from '../src/tool-error.ts';

const context = { identity: { user: 'alice' } } as Context;
function userFiles(): UserFiles {
  const contents = new Map<string, string>();
  return {
    async read(_, name) { return contents.get(name); },
    async write(_, name, text) { contents.set(name, text); },
    async fetch() { throw new Error('The gateway only keeps text.'); },
    async save() { throw new Error('The gateway only keeps text.'); },
    async list() { return [...contents].map(([path, text]) => ({ path, size: Buffer.byteLength(text) })); },
    async remove(_, name) { contents.delete(name); },
  };
}

/** The servers the app wires, with their overview cache in `path`. */
function wired(path: string, files = userFiles()) {
  return new App({ path }, { async consume() { return undefined; } }, files).servers;
}

/** The overview and detail of each server. */
const FILES = {
  steering: ['project-steering/overview.md', 'project-steering/detail.md'],
  research: ['project-steering-research/overview.md', 'project-steering-research/detail.md'],
  analysis: ['project-steering-analysis/overview.md', 'project-steering-analysis/detail.md'],
  design: ['project-steering-design/overview.md', 'project-steering-design/detail.md'],
};

/** The name of a file's copy in the local cache. */
const cached = (path: string) => path.replaceAll('/', '-');

const TOOLS = ['overview', 'read_section', 'curate_overview', 'curate_section', 'remove_section'];
const TOOL_GUIDANCE = 'Every server has the same standard tools: overview, read_section, curate_overview, curate_section, remove_section. '
  + 'A tool\'s reference is its server\'s reference, a slash and the tool\'s name, so invoke them on any other server '
  + 'without listing its tools. List another server\'s tools only if its instructions mention additional ones.';

/** A server's tools by name, each called with its arguments. */
function calls(server: McpServer, request = context) {
  const call = (name: string) => (args: JsonObject = {}) =>
    server.tools.find(local => local.tool.name === name)!.execute(args, {}, request);
  return { overview: call('overview'), read: call('read_section'), summarize: call('curate_overview'), write: call('curate_section'), remove: call('remove_section') };
}

/** The standard tools of a wired server, to construct another one with. */
function standardTools(server: McpServer): StandardTools {
  const [overview, readSection, curateOverview, curateSection, removeSection] = server.tools;
  return { overview, readSection, curateOverview, curateSection, removeSection } as StandardTools;
}

const VERSION = '2026-07-28';
const REF = 'gunesis-game/agent-gateway/reference';
const IMPACT_GUIDANCE = 'If information within this server\'s context is added, changed, corrected or invalidated, discover its child MCP servers and assess the potential downstream impact.';
const META = {
  'io.modelcontextprotocol/protocolVersion': VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
};

test('tree discovery, invocation, enrichment and references', async () => {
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
  const gateway = new McpGateway(root);

  let index = 0;
  async function request(method: string, params: JsonObject = {}): Promise<RpcResponse> {
    const parsed = gateway.parse({ jsonrpc: '2.0', id: ++index, method, params: { _meta: META, ...params } });
    assert('request' in parsed);
    return gateway.handle(parsed.request, context);
  }
  const call = (name: string, args: JsonObject = {}) =>
    request('tools/call', { name, arguments: args });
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
  for (const parent of ['unknown', '', '/', 'my-mcp-01/', 'my-mcp-01/unknown', 'constructor', 1, null]) {
    assert.equal(await isError(call('discover', { parent })), true);
    assert.equal(await isError(call('discover', { child: parent })), true);
    assert.equal(await isError(call('invoke', { reference: parent, arguments: {} })), true);
  }

  // discover(): the servers below the gateway, described by their MCP serverInfo.
  const top = servers(await call('discover'));
  assert.deepEqual(top.map(server => server.serverInfo), [mcp01.server.info]);
  assert.equal(top[0].instructions, IMPACT_GUIDANCE);
  assert.equal(mcp01.server.instructions, undefined);
  assert(!JSON.stringify(top).includes('my-mcp-02'));
  assert(!JSON.stringify(top).includes(mcp02.server.info.description));
  assert(!JSON.stringify(top).includes('get_invoice'));
  const ref01 = serverRef(top, 'my-mcp-01');
  assert.equal(ref01, 'my-mcp-01');
  assert.equal(await isError(call('invoke', { reference: ref01, arguments: {} })), true);

  // discover(child): a top-level server's tools. discover(parent): its child servers.
  assert.deepEqual(tools(await call('discover', { child: ref01 })), []);
  const below01 = servers(await call('discover', { parent: ref01 }));
  assert.deepEqual(below01.map(server => server.serverInfo), [mcp02.server.info]);
  assert.equal(below01[0].instructions, 'Use get_invoice with an invoice id such as INV-1.');
  const ref02 = serverRef(below01, 'my-mcp-02');
  assert.deepEqual(servers(await call('discover', { parent: ref02 })), []);
  // A child must sit directly below the parent it is listed with.
  const refusal = async (args: JsonObject) => {
    const { isError, content } = (await call('discover', args)).result as { isError: boolean; content: { text: string }[] };
    assert.equal(isError, true);
    return content[0].text;
  };
  // The refusal says which parent to pass, unless the child is no server at all.
  assert.equal(await refusal({ child: ref02 }), 'child is not below that parent; its parent is my-mcp-01');
  assert.equal(await refusal({ parent: ref02, child: ref02 }), 'child is not below that parent; its parent is my-mcp-01');
  assert.equal(await refusal({ parent: ref02, child: ref01 }), 'child is directly below the gateway; omit parent');
  assert.equal(await refusal({ parent: ref01, child: 'my-mcp-01/unknown' }), 'child is not the reference of a server; discover again');

  const level = tools(await call('discover', { parent: ref01, child: ref02 }));
  assert.deepEqual(level.map(tool => tool.name), ['get_invoice']);
  const leaf = ref(level, 'get_invoice');
  assert.equal(leaf, 'my-mcp-01/my-mcp-02/get_invoice');
  assert.equal(await isError(call('discover', { parent: leaf })), true);
  assert.equal(await isError(call('discover', { reference: ref01 })), true);

  const executed = await call('invoke', { reference: leaf, arguments: { invoice_id: 'INV-1' } });
  assert.equal(executed.result!.isError, false);
  assert.deepEqual(executed.result!.structuredContent, { invoice_id: 'INV-1', status: 'paid' });
  // MCP 01 enriches what its descendants receive; the caller never sees it.
  assert.deepEqual(seenContext, { tenant: 'server-added-tenant' });
  assert(!JSON.stringify(executed).includes('server-added-tenant'));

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

test('each server sits below the parent it received, or below the gateway', () => {
  const server = (name: string, parent?: McpServer): McpServer =>
    ({ info: { name, version: '1.0.0', description: 'A server' }, parent, tools: [] });
  const root = server('agent-gateway');
  const shape = (node: McpNode): unknown => [node.server.info.name, node.children.map(shape)];
  const a = server('a');
  const c = server('c', a);
  const tree = new McpServerTree().build(root, [c, server('b'), a, server('d', c)]);
  assert.deepEqual(shape(tree), ['agent-gateway', [['a', [['c', [['d', []]]]]], ['b', []]]]);
  const build = (servers: McpServer[]) => () => new McpServerTree().build(root, servers);
  assert.throws(build([c]), /parent is not in the tree: c/);
  assert.throws(build([root]), /root cannot also be one of its servers/);
  const loop = { ...server('x'), parent: undefined as McpServer | undefined };
  loop.parent = server('y', loop);
  assert.throws(build([loop, loop.parent]), /parent is not in the tree: x, y/);
  assert.throws(build([a, a]), /duplicate child server name/);
});

test('every server folder is wired into the app, with the standard tools over its own files', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-servers-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = userFiles();
  const servers = wired(directory, files);
  const folders = (await readdir(new URL('../src/mcp-servers/', import.meta.url), { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  assert.equal(servers.length, folders.length);
  for (const server of servers) {
    const { overview, read, summarize, write } = calls(server);
    const before = await files.list(context);
    assert.deepEqual(server.tools.map(local => local.tool.name), TOOLS);
    assert.deepEqual(server.tools.map(local => (local.tool.annotations as JsonObject).readOnlyHint), [true, true, false, false, false]);
    // Nothing is bundled: a server starts with neither file, and reading creates none.
    assert.deepEqual(await overview(), { markdown: 'Nothing has been recorded yet.' });
    await assert.rejects(overview({ path: '/etc/passwd' }), /overview takes no arguments/);
    await assert.rejects(read({ heading: 'Topic' }), /It has no sections yet/);
    assert.deepEqual(await files.list(context), before);
    await summarize({ heading: 'Topic', summary: server.info.name });
    await write({ heading: 'Topic', subheading: 'Part', markdown: server.info.name });
  }
  // No two files share a name, and no name has changed, which would disconnect a server from what is recorded.
  assert.deepEqual((await files.list(context)).map(file => file.path).toSorted(), Object.values(FILES).flat().toSorted());
  for (const server of servers) {
    assert.deepEqual(await calls(server).overview(), { markdown: `## Topic\n\n${server.info.name}\n` });
    assert.equal((await calls(server).read({ heading: 'Topic' })).markdown, `### Part\n\n${server.info.name}`);
  }

  class Extended extends McpServerContract {
    metadata = { name: 'extended', version: '1.0.0', description: 'Extended server' };
    override additionalTools = [{
      tool: { name: 'reference', inputSchema: { type: 'object' } },
      async execute() { return {}; },
    }];
  }
  const extended = new Extended(standardTools(servers[0]));
  assert.equal(extended.parent, undefined);
  assert.deepEqual(extended.tools.map(local => local.tool.name), [...TOOLS, 'reference']);

  const duplicate = { ...servers[0].tools[0].tool };
  assert.throws(() => new McpNode({
    info: servers[0].info,
    tools: [servers[0].tools[0], { tool: duplicate, async execute() { return {}; } }],
  }), /duplicate tool name/);
});

test('metadata text reveals nothing about the servers below it', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-below-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const server of wired(directory)) {
    // The last word of a server's name says what it adds to its parent, such as "analysis".
    const topic = new RegExp(`\\b${server.info.name.split('-').at(-1)}\\b`, 'i');
    for (let above = server.parent; above; above = above.parent) {
      assert.doesNotMatch(`${JSON.stringify(above.info)} ${above.instructions ?? ''}`, topic);
    }
  }
});

test('metadata text refers to the parent only through placeholders filled from the injected parent', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-parent-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const servers = wired(directory);
  type Written = { metadata: { name: string; title?: string; description: string; instructions?: string } };
  const written = (server: McpServerContract) => (server as unknown as Written).metadata;
  for (const server of servers.filter(server => server.parent)) {
    const parent = server.parent!;
    assert(servers.includes(parent));
    // The parent is never written into the text by hand.
    // Its own name and title may extend the parent's, so the text that explains the relationship is checked.
    const { description, instructions } = written(server);
    const text = description + ' ' + (instructions ?? '');
    for (const value of [parent.info.name, parent.info.title!, parent.info.description]) assert(!text.includes(value));
    assert(!JSON.stringify(server.info).includes('{parent.') && !server.instructions?.includes('{parent.'));
  }
  const [research, analysis] = servers.slice(1);
  assert.equal(analysis.parent, research);
  assert(analysis.instructions!.startsWith(
    `Read overview in the context of the parent server, ${research.info.title}: ${research.info.description} `));
  assert.match(analysis.info.description, new RegExp(`^Project analysis in the context of ${research.info.title}\\.`));

  // A parent's changed metadata reaches its children with no edit of their own.
  const standard = standardTools(analysis);
  class Parent extends McpServerContract {
    metadata = { name: 'renamed', title: 'Renamed research', version: '2.0.0', description: 'Changed purpose.', instructions: 'Parent steps.' };
  }
  const child = new ProjectSteeringAnalysis(new Parent(standard) as never, standard);
  assert.match(child.info.description, /^Project analysis in the context of Renamed research\./);
  assert.match(child.instructions!, /^Read overview in the context of the parent server, Renamed research: Changed purpose\. /);

  // Every field can be referenced; anything else, or a placeholder without a parent, stops the gateway.
  class Child extends McpServerContract {
    metadata = { name: 'child', version: '1.0.0', description: 'Child of {parent.name} {parent.version}.', instructions: 'After: {parent.instructions}' };
  }
  const below = new Child(standard, new Parent(standard));
  assert.equal(below.info.description, 'Child of renamed 2.0.0.');
  assert.equal(below.instructions, 'After: Parent steps.');
  class Orphan extends McpServerContract {
    metadata = { name: 'orphan', version: '1.0.0', description: 'Below {parent.title}.' };
  }
  assert.throws(() => new McpNode(new Orphan(standard)), /orphan has no parent for \{parent\.title\}/);
  class Unknown extends McpServerContract {
    metadata = { name: 'unknown', version: '1.0.0', description: 'A server', instructions: 'See {parent.websiteUrl}.' };
  }
  assert.throws(() => new McpNode(new Unknown(standard, new Parent(standard))), /unknown \{parent\.websiteUrl\}/);
});

test('sections are split at headings outside code fences, and only the written one changes', () => {
  const source = '# Title\r\n\r\nIntro\r\n\r\n## One \r\n\r\n~~~\r\n## Fenced\r\n~~~\r\n### Deeper\r\n## Two\r\nold\r\n';
  const sections = new MarkdownSections(source, 2);
  assert.deepEqual(sections.titles, ['One', 'Two']);
  assert.equal(sections.read('One'), '~~~\r\n## Fenced\r\n~~~\r\n### Deeper');
  assert.equal(sections.read('Fenced'), undefined);
  assert.equal(sections.write('Two', 'new\nlines'),
    '# Title\r\n\r\nIntro\r\n\r\n## One \r\n\r\n~~~\r\n## Fenced\r\n~~~\r\n### Deeper\r\n\r\n## Two\r\n\r\nnew\r\nlines\r\n');
  assert.equal(new MarkdownSections('', 2).write('One', 'text'), '## One\n\ntext\n');
  assert.throws(() => new MarkdownSections('```\nopen', 2), /Unclosed code fence/);
  assert.throws(() => new MarkdownSections('## A\n## A', 2).read('A'), /More than one heading is named "A"/);
});

test('curate_overview creates the overview, adds headings and replaces only their summaries', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-overview-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = userFiles();
  const { overview, summarize } = calls(wired(directory, files)[0]);
  await overview();
  assert.deepEqual(await summarize({ heading: 'Godot', summary: 'The engine.' }),
    { heading: 'Godot', created: true, headings: ['Godot'] });
  assert.deepEqual(await overview(), { markdown: '## Godot\n\nThe engine.\n' });
  // Concurrent edits run one after the other, so neither is lost.
  await Promise.all([
    summarize({ heading: ' C++ ', summary: ' The language. ' }),
    summarize({ heading: 'Godot', summary: 'The game engine.' }),
  ]);
  assert.deepEqual(await summarize({ heading: 'C++', summary: 'x'.repeat(300) }),
    { heading: 'C++', created: false, headings: ['Godot', 'C++'] });
  const saved = await overview();
  assert.deepEqual(saved, { markdown: `## Godot\n\nThe game engine.\n\n## C++\n\n${'x'.repeat(300)}\n` });
  for (const [args, message] of [
    [{}, /takes only non-empty strings: heading, summary/],
    [{ heading: 'Godot', summary: ' ' }, /non-empty strings/],
    [{ heading: 'Godot', summary: 'x', path: '../other' }, /non-empty strings/],
    [{ heading: 'Godot', summary: 'x'.repeat(301) }, /has 301 characters; the most is 300/],
    [{ heading: 'Godot', summary: 'one\ntwo' }, /one paragraph/],
    [{ heading: 'Godot', summary: '### Notes' }, /one paragraph/],
    [{ heading: 'Godot', summary: '~~~' }, /Unclosed code fence/],
    [{ heading: '## Godot', summary: 'x' }, /without ##/],
    [{ heading: 'Godot\n## C', summary: 'x' }, /one line/],
    [{ heading: 'x'.repeat(101), summary: 'x' }, /at most 100 characters/],
    [{ heading: 'Godot', summary: '\ud800' }, /valid Unicode/],
  ] as [JsonObject, RegExp][]) await assert.rejects(summarize(args), message);
  assert.deepEqual(await overview(), saved);
  await files.write(context, FILES.steering[0], 'x'.repeat(40 * 1024));
  await assert.rejects(summarize({ heading: 'New', summary: 'x' }), /text would be \d+ bytes; the most is 40960/);
});

test('sections are read and curated one subheading at a time, and stale edits are refused', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-section-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = userFiles();
  const server = calls(wired(directory, files)[0]);
  // Another instance of the app, over the same files.
  const elsewhere = await mkdtemp(join(tmpdir(), 'gateway-elsewhere-'));
  t.after(() => rm(elsewhere, { recursive: true, force: true }));
  const other = calls(wired(elsewhere, files)[0]);
  await assert.rejects(server.write({ heading: 'Godot', subheading: 'Notes', markdown: 'x' }), /no section "Godot"\. It has no sections yet/);
  assert.deepEqual(await other.overview(), { markdown: 'Nothing has been recorded yet.' });
  await server.summarize({ heading: 'Godot', summary: 'The engine.' });
  await server.summarize({ heading: 'C++', summary: 'The language.' });
  await assert.rejects(server.read({ heading: 'Gdot' }), /no section "Gdot"\. Its sections are: Godot; C\+\+\./);
  const { version: empty, ...unwritten } = await server.read({ heading: 'Godot' });
  assert.deepEqual(unwritten, { heading: 'Godot', summary: 'The engine.', markdown: '', subheadings: [] });

  // A section that another instance just added is found, although its own overview is cached.
  const added = await other.write({ heading: 'Godot', subheading: 'Notes', markdown: '\n#### Fenced\n~~~\n## C++\n### Notes\n~~~\n' });
  assert.equal(added.created, true);
  await server.write({ heading: 'C++', subheading: 'Notes', markdown: 'Separate' });
  const releases = await server.write({ heading: 'Godot', subheading: 'Releases', markdown: 'First' });
  const { version: whole, ...section } = await server.read({ heading: 'Godot' });
  assert.notEqual(whole, empty);
  const godot = {
    heading: 'Godot',
    summary: 'The engine.',
    markdown: '### Notes\n\n#### Fenced\n~~~\n## C++\n### Notes\n~~~\n\n### Releases\n\nFirst',
    subheadings: [{ subheading: 'Notes', version: added.version }, { subheading: 'Releases', version: releases.version }],
  };
  assert.deepEqual(section, godot);
  assert(!(await server.overview()).markdown!.toString().includes('Notes'));

  const release = { heading: 'Godot', subheading: 'Releases', markdown: 'Second' };
  await assert.rejects(server.write(release), /already exists\. Read it with read_section/);
  const second = await other.write({ ...release, version: releases.version });
  assert.equal(second.created, false);
  assert.notEqual(second.version, releases.version);
  await assert.rejects(server.write({ ...release, markdown: 'Lost', version: releases.version }), /has changed since that version/);
  await assert.rejects(server.write({ ...release, subheading: 'New', version: 'x' }), /does not exist in this section/);
  // A change to one subheading leaves the version of another valid.
  await server.write({ heading: 'Godot', subheading: 'Notes', markdown: 'Short', version: added.version });
  assert.equal((await server.read({ heading: 'Godot' })).markdown, '### Notes\n\nShort\n\n### Releases\n\nSecond');
  assert.equal((await server.read({ heading: 'C++' })).markdown, '### Notes\n\nSeparate');

  for (const [markdown, message] of [
    ['### Other', /Use #### or deeper/], ['## Other', /Use #### or deeper/], ['~~~', /Unclosed code fence/],
    ['x'.repeat(40 * 1024), /section would be \d+ bytes; the most is 40960/],
  ] as [string, RegExp][]) {
    await assert.rejects(server.write({ heading: 'Godot', subheading: 'Large', markdown }), message);
  }
  assert.deepEqual((await server.read({ heading: 'Godot' })).subheadings, [
    { subheading: 'Notes', version: (await server.read({ heading: 'Godot' }) as typeof godot).subheadings[0].version },
    { subheading: 'Releases', version: second.version },
  ]);
});

function captureWarnings(warnings: string[]): Context {
  const warn = { enqueue(error: Error) { warnings.push(error.message); } };
  return { ...context, logger: { warn } } as Context;
}

test('remove_section removes one subheading or a whole section, and only the version that was read', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-remove-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = userFiles();
  const { overview, read, summarize, write, remove } = calls(wired(directory, files)[0]);
  type Section = { version: string; markdown: string; subheadings: { version: string }[] };
  const section = async (heading: string) => await read({ heading }) as Section;
  await summarize({ heading: 'Godot', summary: 'The engine.' });
  await summarize({ heading: 'C++', summary: 'The language.' });
  await write({ heading: 'Godot', subheading: 'Notes', markdown: 'One' });
  await write({ heading: 'Godot', subheading: 'Releases', markdown: 'Two' });
  await write({ heading: 'C++', subheading: 'Notes', markdown: 'Three' });

  const { version, subheadings: [notes, releases] } = await section('Godot');
  for (const [args, message] of [
    [{ heading: 'Godot' }, /takes only non-empty strings: heading, subheading \(optional\), version/],
    [{ heading: 'Missing', version }, /no section "Missing"/],
    [{ heading: 'Godot', subheading: 'Missing', version }, /does not exist in this section/],
    // The version of one thing does not remove another.
    [{ heading: 'Godot', subheading: 'Notes', version }, /has changed since that version/],
    [{ heading: 'Godot', version: notes.version }, /has changed since that version/],
  ] as [JsonObject, RegExp][]) await assert.rejects(remove(args), message);

  assert.deepEqual(await remove({ heading: 'Godot', subheading: 'Notes', version: notes.version }),
    { heading: 'Godot', subheading: 'Notes', removed: true });
  assert.equal((await section('Godot')).markdown, '### Releases\n\nTwo');
  await assert.rejects(remove({ heading: 'Godot', version }), /has changed since that version/);
  // A changed summary also makes the version of the whole section old.
  const stale = (await section('Godot')).version;
  await summarize({ heading: 'Godot', summary: 'The game engine.' });
  await assert.rejects(remove({ heading: 'Godot', version: stale }), /has changed since that version/);
  await remove({ heading: 'Godot', subheading: 'Releases', version: releases.version });
  assert.equal(await files.read(context, FILES.steering[1]), '## C++\n\n### Notes\n\nThree\n');

  // A section without detail, and then the last one, after which no file is left.
  assert.deepEqual(await remove({ heading: 'Godot', version: (await section('Godot')).version }), { heading: 'Godot', removed: true });
  assert.deepEqual(await overview(), { markdown: '## C++\n\nThe language.\n' });
  await remove({ heading: 'C++', version: (await section('C++')).version });
  assert.deepEqual(await overview(), { markdown: 'Nothing has been recorded yet.' });
  assert.deepEqual(await files.list(context), []);
});

test('startup reports a failed UserFiles read once and restores the other nodes', async t => {
  const path = await mkdtemp(join(tmpdir(), 'gateway-restore-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  const warnings: string[] = [];
  const request = captureWarnings(warnings);
  const files = userFiles();
  const read = files.read;
  files.read = async (ctx, name) => {
    if (name === FILES.steering[0]) throw Object.assign(new Error('private'), { reason: 'not-allowed' });
    return read(ctx, name);
  };
  const state = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } });
  const app = new App({ path }, { async consume() { return state; } }, files);
  assert.equal((await app.handle(request)).status, 200);
  assert.deepEqual((await readdir(path)).toSorted(), [FILES.research, FILES.analysis, FILES.design].map(([overview]) => cached(overview)).toSorted());
  assert.deepEqual(warnings, [`${FILES.steering[0]} failed during UserFiles.read (not-allowed)`]);
});

test('overview hits disk, curate_overview preserves remote changes and invalidates only its own cache', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'gateway-cache-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const files = userFiles();
  const servers = wired(folder, files);
  const root = servers.find(s => s.info.name === 'gunesis-project-steering')!;
  const other = servers.find(s => s !== root)!;
  const [name] = FILES.steering;
  const path = join(folder, cached(name));
  const original = '## Direction\n\nOld\n\n## Purpose\n\nOld\n';
  await files.write(context, name, original);
  const read = files.read;
  let reads = 0;
  files.read = async (ctx, key) => {
    reads++;
    return read(ctx, key);
  };
  assert.equal(await root.overview.read(context), original);
  await other.overview.read(context);
  await files.write(context, name, original.replace(/Old\n$/, 'External change\n'));
  assert.equal(await root.overview.read(context), original);
  assert.equal(reads, 2);
  await calls(root).summarize({ heading: 'Direction', summary: 'New direction' });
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
  // An edit that another instance already made still refreshes what this one shows.
  const changed = updated.replace('New direction', 'Changed elsewhere');
  await files.write(context, name, changed);
  await calls(root).summarize({ heading: 'Direction', summary: 'Changed elsewhere' });
  assert.equal(await root.overview.read(context), changed);
});

test('failed writes leave no cached edits, and a restart ignores leftover caches', async t => {
  const warnings: string[] = [];
  const context = captureWarnings(warnings);
  const folder = await mkdtemp(join(tmpdir(), 'gateway-staging-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const files = userFiles();
  const create = (path: string) => wired(path, files).find(s => s.info.name === 'gunesis-project-steering')!;
  const { overview, summarize } = calls(create(folder), context);
  const [name] = FILES.steering;
  const cache = join(folder, cached(name));
  await overview();
  assert.equal(await readFile(cache, 'utf8'), '');
  const write = files.write;
  files.write = async () => { throw Object.assign(new Error('offline'), { reason: 'unavailable' }); };
  await assert.rejects(summarize({ heading: 'Direction', summary: 'lost' }), /storage .* is unavailable/);
  assert.deepEqual(warnings, [`${name} failed during UserFiles.write (unavailable)`]);
  assert.equal(await files.read(context, name), undefined);
  assert.deepEqual(await readdir(folder), []);
  await writeFile(cache, 'interrupted');
  await write(context, name, 'Remote revision');
  assert.equal(await create(folder).overview.read(context), 'Remote revision');
  assert.equal(await readFile(cache, 'utf8'), 'Remote revision');
  await assert.rejects(create(join(folder, 'missing')).overview.read(context), { code: 'ENOENT' });
  assert.equal(warnings.at(-1), `${name} failed during local cache write (ENOENT)`);
});

test('callers are told why storage failed and what to do, without internal detail', async t => {
  const path = await mkdtemp(join(tmpdir(), 'gateway-reasons-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  const request = captureWarnings([]);
  const files = userFiles();
  let failure: object = {};
  files.read = async () => { throw Object.assign(new Error('private detail'), failure); };
  let state = '';
  const app = new App({ path }, { async consume() { return state; } }, files);
  const call = async (name: string, args: JsonObject) => {
    state = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args, _meta: META } });
    return (await (await app.handle(request)).json()).result;
  };
  const [server] = (await call('discover', {})).structuredContent.servers;
  const { tools } = (await call('discover', { child: server._meta[REF] })).structuredContent;
  for (const [thrown, expected] of [
    [{ reason: 'not-allowed' }, /must allow file storage where they signed in/],
    [{ reason: 'full' }, /is full\. Free some space/],
    [{ reason: 'unavailable' }, /is unavailable\. Try again later/],
    [{ reason: 'other' }, /^Capability unavailable or request could not be completed$/],
    [{ code: 'EACCES' }, /^Capability unavailable or request could not be completed$/],
  ] as [object, RegExp][]) {
    failure = thrown;
    for (const [tool, args] of [
      [tools[0], {}], [tools[1], { heading: 'Direction' }], [tools[2], { heading: 'Direction', summary: 'x' }],
      [tools[3], { heading: 'Direction', subheading: 'Notes', markdown: 'x' }], [tools[4], { heading: 'Direction', version: 'x' }],
    ]) {
      const result = await call('invoke', { reference: tool._meta[REF], arguments: args });
      assert.equal(result.isError, true);
      assert.match(result.content[0].text, expected);
      assert(!result.content[0].text.includes('private detail'));
    }
  }
});

test('planned stop drains in-flight startup reads for every server', async t => {
  const path = await mkdtemp(join(tmpdir(), 'gateway-stop-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  const files = userFiles();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let reads = 0;
  files.read = async request => {
    assert.equal(request, context);
    started.resolve();
    await release.promise;
    reads++;
    return undefined;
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
  assert.equal(reads, 4);
  assert.deepEqual(await readdir(path), []);
});

test('the page shows each overview in tree order, keeps text safe and survives a failed one', async () => {
  const server = (name: string, description: string, read: () => Promise<string>) =>
    ({ info: { name, version: '1.0.0', description }, instructions: `Use ${name}.`, tools: [], overview: { read } });
  const leaf = new McpNode(server('leaf', '<script>alert("x")</script>', async () => ''));
  const hidden = new McpNode(server('hidden', 'Hidden', async () => { throw new Error('private detail'); }));
  const told = new McpNode(server('told', 'Told', async () => { throw new ToolError('Storage is full.'); }));
  const branch = new McpNode(server('branch', 'Branch', async () => '## What "it" is\n\nUses `a<b>` & **more**.\n\n## <img src=x>\n\n<img src=x>\n'), [leaf]);
  const root = new McpNode({ info: { name: 'root', version: '1.0.0', description: 'Root' }, tools: [] }, [branch, hidden, told]);
  const text = new HtmlText();
  const html = await (await new HierarchyPage(root, [], text, new HtmlDocument(text)).response(context)).text();
  assert(!/<script|<img|private detail/.test(html));
  assert(html.includes('&#60;script&#62;'));
  assert.match(html, /<a href="#branch">[^]*?<ul><li><a href="#branch\/leaf">/);
  assert.match(html, /<article id="branch">[^]*<article id="branch\/leaf">[^]*In the context of <a href="#branch">[^]*Nothing has been recorded yet\.[^]*<article id="hidden">[^]*This overview could not be read\.[^]*<article id="told">[^]*Storage is full\./);
  assert(html.includes('<section id="branch/What%20%22it%22%20is">'));
  assert(html.includes('<h3><a href="?server=branch&#38;section=What+%22it%22+is">What &#34;it&#34; is</a>'));
  assert(html.includes('<p>Uses <code>a&#60;b&#62;</code> &#38; <strong>more</strong>.</p>'));
  // The published instructions include the guidance that the gateway adds for servers with children.
  assert.equal(html.split('assess the potential downstream impact.').length - 1, 2);
});

test('inline Markdown becomes HTML, and nothing else does', () => {
  const text = new HtmlText();
  for (const [markdown, html] of [
    ['`*a*` and ``b`c``', '<code>*a*</code> and <code>b`c</code>'],
    ['**bold `code`** *it* _it_', '<strong>bold <code>code</code></strong> <em>it</em> <em>it</em>'],
    ['snake_case_name, 2 * 3 * 4, C++', 'snake_case_name, 2 * 3 * 4, C++'],
    ['[Docs](https://a.test/x_(y)?a=1&b=2)', '<a href="https://a.test/x_(y)?a=1&#38;b=2" rel="noreferrer">Docs</a>'],
    ['See https://a.test/b.', 'See <a href="https://a.test/b" rel="noreferrer">https://a.test/b</a>.'],
    ['[x](javascript:alert(1))', '[x](javascript:alert(1))'],
    ['[x](https://a.test/"onclick="y)', '<a href="https://a.test/&#34;onclick=&#34;y" rel="noreferrer">x</a>'],
    ['\\*plain\\*', '*plain*'],
  ]) assert.equal(text.markdown(markdown), html);
  // A link cannot hold another one.
  assert.equal(text.label('**[Docs](https://a.test/)** at https://b.test/'), '<strong>Docs</strong> at https://b.test/');
});

test('a section has a page with its detail, its headings and the sections around it', async () => {
  const text = new HtmlText();
  const sections: Record<string, () => string> = {
    'First & <b>': () => '### One\n\n<script>alert(1)</script>\n\n#### Two\n\nText',
    Empty: () => '',
    Full: () => { throw new ToolError('Storage is full.'); },
    Broken: () => { throw new Error('private detail'); },
  };
  const child = new McpNode({
    info: { name: 'child', title: 'Child', version: '1.0.0', description: 'Child' }, tools: [],
    overview: { read: async () => Object.keys(sections).map(heading => `## ${heading}\n\nSummary\n`).join('\n') },
    section: { read: async heading => ({ summary: 'A **summary**.', markdown: sections[heading]() }) },
  });
  const parent = new McpNode({ info: { name: 'parent', version: '1.0.0', description: 'Parent' }, tools: [] }, [child]);
  const root = new McpNode({ info: { name: 'root', version: '1.0.0', description: 'Root' }, tools: [] }, [parent]);
  const page = new SectionPage(root, text, new MarkdownHtml(text), new HtmlDocument(text));
  const read = async (server: string, heading: string) => {
    const response = await page.response(server, heading, context);
    return { status: response.status, html: await response.text() };
  };
  const { status, html } = await read('parent/child', 'First & <b>');
  assert.equal(status, 200);
  assert(!/<script|<b>/.test(html));
  assert(html.includes('<title>First &#38; &#60;b&#62;</title>'));
  assert(html.includes('<p class="lede">A <strong>summary</strong>.</p>'));
  assert.match(html, /<a href="\?server=parent%2Fchild&#38;section=First\+%26\+%3Cb%3E" aria-current="page">/);
  assert.match(html, /On this page<\/h2><ul><li><a href="#One">One<\/a><\/li><li class="deeper"><a href="#Two">/);
  assert.match(html, /<h2 id="One">[^]*<h3 id="Two">/);
  assert.match(html, /class="next" href="[^"]*section=Empty"/);
  assert(!html.includes('class="previous"'));
  assert.match((await read('parent/child', 'Empty')).html, /No detail has been recorded yet\./);
  assert.match((await read('parent/child', 'Full')).html, /Storage is full\./);
  const broken = (await read('parent/child', 'Broken')).html;
  assert(broken.includes('This section could not be read.') && !broken.includes('private detail'));
  for (const unknown of ['child', '', 'parent/child/']) assert.equal((await read(unknown, 'Empty')).status, 404);
});

test('the Markdown of a section becomes headings, lists, tables, quotes and code', () => {
  const markdown = new MarkdownHtml(new HtmlText());
  const flat = (source: string) => markdown.render(source).html.replaceAll('\n', '').replaceAll(' tabindex="0"', '');
  for (const [source, html] of [
    ['one\ntwo  \nthree\n\nfour', '<p>onetwo<br>three</p><p>four</p>'],
    ['- a\n- b\n  - c\n  - d\n- e', '<ul><li>a</li><li>b<ul><li>c</li><li>d</li></ul></li><li>e</li></ul>'],
    ['1. a\n   - b\n2. c\n\ntext', '<ol><li>a<ul><li>b</li></ul></li><li>c</li></ol><p>text</p>'],
    ['3. a\nwrapped', '<ol start="3"><li>awrapped</li></ol>'],
    ['- a\n\n- b', '<ul><li><p>a</p></li><li><p>b</p></li></ul>'],
    ['Text:\n- a\n1990. was a year', '<p>Text:</p><ul><li>a</li></ul><ol start="1990"><li>was a year</li></ol>'],
    ['In\n1990. A year', '<p>In1990. A year</p>'],
    ['|a|b|\n|:-:|--:|\n|`x\\|y`|\n\nafter', '<div class="table"><table><thead><tr><th class="center">a</th><th class="right">b</th></tr></thead>'
      + '<tbody><tr><td class="center"><code>x|y</code></td><td class="right"></td></tr></tbody></table></div><p>after</p>'],
    ['a | b\nnot a table', '<p>a | bnot a table</p>'],
    ['> a\n> - b', '<blockquote><p>a</p><ul><li>b</li></ul></blockquote>'],
    ['```cpp\n# <x>\n- y\n```\nafter', '<pre><code># &#60;x&#62;- y</code></pre><p>after</p>'],
    ['a\n\n---\n\n<img src=x>', '<p>a</p><hr><p>&#60;img src=x&#62;</p>'],
  ]) assert.equal(flat(source), html);
  assert.deepEqual(markdown.render('### Same `x`\n#### Same `x`').headings,
    [{ id: 'Same%20%60x%60', level: 3, text: 'Same `x`' }, { id: 'Same%20%60x%60-2', level: 4, text: 'Same `x`' }]);
  // Nesting has an end, so that no text can exhaust the stack.
  assert(markdown.render('>'.repeat(40_000)).html.length < 300_000);
  assert(markdown.render('- '.repeat(20_000) + 'a').html.length < 300_000);
});

test('the app answers MCP messages on its hub channel, and only the page at its address', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'gateway-root-'));
  const root = await startTestRoot({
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

  const loaded = wired(dataDir);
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
  const invoke = (tool: Tool, args: JsonObject) => call('invoke', { reference: tool._meta![REF], arguments: args });
  const toolsOf = async (args: JsonObject): Promise<Tool[]> => {
    const { tools, guidance } = (await call('discover', args)).structuredContent;
    assert.equal(guidance, TOOL_GUIDANCE);
    assert.deepEqual(tools.map((tool: Tool) => tool.name), TOOLS);
    const read = await invoke(tools[0], {});
    assert.equal(read.isError, false);
    assert.deepEqual(read.structuredContent, { markdown: 'Nothing has been recorded yet.' });
    assert.equal((await invoke(tools[0], { unexpected: true })).isError, true);
    return tools;
  };
  const steeringTools = await toolsOf({ child: steering });
  const [overview, readSection, curateOverview, curateSection, removeSection] = steeringTools;
  const missing = await invoke(readSection, { heading: 'Direction' });
  assert.equal(missing.isError, true);
  assert.equal(missing.content[0].text, 'The overview has no section "Direction". It has no sections yet.');
  const update = await invoke(curateOverview, { heading: 'Direction', summary: 'Where it is going.' });
  assert.deepEqual(update.structuredContent, { heading: 'Direction', created: true, headings: ['Direction'], guidance: IMPACT_GUIDANCE });
  assert.deepEqual(JSON.parse(update.content[0].text), update.structuredContent);
  const { version, ...written } = (await invoke(curateSection, { heading: 'Direction', subheading: 'Now', markdown: 'The detail.' })).structuredContent;
  assert.deepEqual(written, { heading: 'Direction', subheading: 'Now', created: true, guidance: IMPACT_GUIDANCE });
  assert.deepEqual((await invoke(overview, {})).structuredContent, { markdown: '## Direction\n\nWhere it is going.\n' });
  const { version: whole, ...read } = (await invoke(readSection, { heading: 'Direction' })).structuredContent;
  assert.deepEqual(read, {
    heading: 'Direction', summary: 'Where it is going.', markdown: '### Now\n\nThe detail.', subheadings: [{ subheading: 'Now', version }],
  });
  assert.deepEqual((await invoke(removeSection, { heading: 'Direction', version: whole })).structuredContent,
    { heading: 'Direction', removed: true, guidance: IMPACT_GUIDANCE });
  assert.deepEqual((await invoke(overview, {})).structuredContent, { markdown: 'Nothing has been recorded yet.' });
  // Research receives project steering as its parent, so it is listed below it.
  const below = (await call('discover', { parent: steering })).structuredContent.servers;
  assert.deepEqual(below.map((server: JsonObject) => server.serverInfo), [researchServer.info]);
  assert.equal(below[0].instructions, `${researchServer.instructions}\n\n${IMPACT_GUIDANCE}`);
  assert(!JSON.stringify(below).includes(analysisServer.info.name));
  await toolsOf({ parent: steering, child: below[0]._meta[REF] });

  // Analysis is in the context of research and can only be discovered as its direct child.
  const researchRef = below[0]._meta[REF];
  const analyses = (await call('discover', { parent: researchRef })).structuredContent.servers;
  assert.deepEqual(analyses.map((server: JsonObject) => server.serverInfo), [analysisServer.info]);
  assert.equal(analyses[0].instructions, `${analysisServer.instructions}\n\n${IMPACT_GUIDANCE}`);
  assert(!JSON.stringify(analyses).includes(designServer.info.name));
  const analysisRef = analyses[0]._meta[REF];
  assert.equal((await call('discover', { parent: steering, child: analysisRef })).isError, true);
  const analysisTools = await toolsOf({ parent: researchRef, child: analysisRef });
  // As the guidance says, only the references of a server's standard tools differ from another's.
  const standard = (tools: Tool[], server: string) =>
    tools.map(tool => ({ ...tool, _meta: { ...tool._meta, [REF]: `${server}/${tool.name}` } }));
  assert.deepEqual(standard(steeringTools, analysisRef), analysisTools);

  // Design is in the context of analysis, not a direct child of research.
  const designs = (await call('discover', { parent: analysisRef })).structuredContent.servers;
  assert.deepEqual(designs.map((server: JsonObject) => server.serverInfo), [designServer.info]);
  assert.equal(designs[0].instructions, designServer.instructions);
  const designRef = designs[0]._meta[REF];
  assert.equal((await call('discover', { parent: researchRef, child: designRef })).isError, true);
  // Design has no children, so its edits have no downstream impact to assess.
  const designTools = await toolsOf({ parent: analysisRef, child: designRef });
  const designUpdate = await invoke(designTools[2], { heading: 'Decisions', summary: 'What was decided.' });
  assert.deepEqual(designUpdate.structuredContent, { heading: 'Decisions', created: true, headings: ['Decisions'] });

  const unsupported = await send(rpc('tools/list', {}, { ...META, 'io.modelcontextprotocol/protocolVersion': '2020-01-01' }));
  assert.equal(unsupported.error.code, -32022);
  assert.equal((await send('{')).error.code, -32700);
  assert.equal((await send(' '.repeat(new JsonMessage().maxBytes + 1))).error.code, -32600);

  const page = await fetch(new URL('/', root.origin));
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type')!, /^text\/html/);
  const html = await page.text();
  // Each server is on the page once, below its parent.
  const positions = [steeringServer, researchServer, analysisServer, designServer]
    .map(server => html.indexOf(`<h2>${server.info.title}</h2>`));
  assert(positions.every((position, index) => position > (positions[index - 1] ?? 0)));
  assert.equal(html.split('<h2>').length - 1, 4);
  assert.match(html, /<h3><a [^>]+>Decisions<\/a><a [^>]+>#<\/a><\/h3>\s*<div><p>What was decided\.<\/p>/);
  await invoke(designTools[3], { heading: 'Decisions', subheading: 'First', markdown: '- **Done**' });
  const link = /<h3><a href="([^"]+)">Decisions/.exec(html)![1].replaceAll('&#38;', '&');
  const section = await fetch(new URL(link, root.origin));
  assert.equal(section.status, 200);
  assert.match(await section.text(), /<h1>Decisions<\/h1>[^]*What was decided\.[^]*<h2 id="First">[^]*<li><strong>Done<\/strong><\/li>/);
  for (const name of ['discover', 'invoke', ...TOOLS]) assert(html.includes(`<code>${name}</code>`));
  assert.equal((await fetch(new URL('/', root.origin), { method: 'POST', body: rpc('tools/list') })).status, 404);
  assert.equal((await fetch(new URL('/agent-gateway/', root.origin))).status, 404);
});
