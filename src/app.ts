import type { StopContext } from '../config/stop-context.ts';
import type { Context } from '../config/context.ts';
import type { HubChannel } from '../config/hub-channel.ts';
import type { GatewayData } from './gateway-data.ts';
import type { GatewayMarkdown } from './gateway-markdown.ts';
import type { GatewayMessages } from './gateway-messages.ts';
import { CurateOverviewTool } from './curate-overview-tool.ts';
import { CurateSectionTool } from './curate-section-tool.ts';
import { HierarchyPage } from './hierarchy-page.ts';
import { HtmlDocument } from './html-document.ts';
import { HtmlText } from './html-text.ts';
import { JsonMessage } from './json-message.ts';
import { MarkdownHtml } from './markdown-html.ts';
import { MarkdownStorage } from './markdown-storage.ts';
import { McpGateway } from './mcp-gateway.ts';
import type { McpServerContract } from './mcp-server-contract.ts';
import { McpServerTree } from './mcp-server-tree.ts';
import { OverviewTool } from './overview-tool.ts';
import { ReadSectionTool } from './read-section-tool.ts';
import { RemoveSectionTool } from './remove-section-tool.ts';
import { SectionPage } from './section-page.ts';
import { SectionVersion } from './section-version.ts';
import type { StandardTools } from './standard-tools.ts';
import { ProjectSteering } from './mcp-servers/project-steering/server.ts';
import { ProjectSteeringAnalysis } from './mcp-servers/project-steering-analysis/server.ts';
import { ProjectSteeringDesign } from './mcp-servers/project-steering-design/server.ts';
import { ProjectSteeringResearch } from './mcp-servers/project-steering-research/server.ts';

// An overview is read as a whole. Details are read by section, so only the contract's UserFiles limit applies.
const MAX_OVERVIEW = 40 * 1024;
const MAX_DETAIL = 10_000_000;

const ROOT = {
  info: {
    name: 'agent-gateway',
    title: 'Agent gateway',
    version: '0.2.0',
    description: 'One entry point to a tree of MCP servers.',
  },
  instructions: 'Tools are grouped by MCP server. Call discover with no arguments to list the servers below '
    + 'the gateway, each with a description of what it is for, and choose the one that fits the task. Call '
    + 'discover with parent set to a server\'s reference to list its own child servers, or with parent and '
    + 'child set to list the child\'s tools. Call invoke with a tool\'s reference and its arguments.',
  tools: [],
};

/**
 * MCP over the 'agent-gateway' hub channel: each message is one JSON-RPC request, and the answer its response.
 * The app's own address serves people a page of the servers and their overviews, and one for each section.
 * The composition root: it creates every service and wires each MCP server to its parent.
 */
export class App implements HubChannel<'agent-gateway'> {
  readonly servers: readonly McpServerContract[];
  readonly #gateway: McpGateway;
  readonly #hierarchyPage: HierarchyPage;
  readonly #sectionPage: SectionPage;
  readonly #messages: GatewayMessages;
  readonly #json = new JsonMessage();
  readonly #active = new Set<Promise<Response>>();
  #startup?: Promise<void>;

  constructor(data: GatewayData, messages: GatewayMessages, markdown: GatewayMarkdown) {
    this.#messages = messages;
    const version = new SectionVersion();
    // A server's tools share its two files, in a folder that must keep its name: under another one, the server starts empty.
    const standard = (folder: string): StandardTools => {
      const overview = new MarkdownStorage(`${folder}/overview.md`, data.path, markdown, MAX_OVERVIEW);
      const detail = new MarkdownStorage(`${folder}/detail.md`, data.path, markdown, MAX_DETAIL);
      return {
        overview: new OverviewTool(overview),
        readSection: new ReadSectionTool(overview, detail, version),
        curateOverview: new CurateOverviewTool(overview),
        curateSection: new CurateSectionTool(overview, detail, version),
        removeSection: new RemoveSectionTool(overview, detail, version),
      };
    };
    const steering = new ProjectSteering(standard('project-steering'));
    const research = new ProjectSteeringResearch(steering, standard('project-steering-research'));
    const analysis = new ProjectSteeringAnalysis(research, standard('project-steering-analysis'));
    const design = new ProjectSteeringDesign(analysis, standard('project-steering-design'));
    this.servers = [steering, research, analysis, design];
    const tree = new McpServerTree().build(ROOT, this.servers);
    this.#gateway = new McpGateway(tree);
    const text = new HtmlText();
    const document = new HtmlDocument(text);
    this.#hierarchyPage = new HierarchyPage(tree, this.#gateway.tools, text, document);
    this.#sectionPage = new SectionPage(tree, text, new MarkdownHtml(text), document);
  }

  async handle(context: Context): Promise<Response> {
    const response = this.#respond(context);
    this.#active.add(response);
    try {
      return await response;
    } finally {
      this.#active.delete(response);
    }
  }

  async beforeStop(context: StopContext): Promise<void> {
    await Promise.allSettled(this.#active);
    await Promise.all(this.servers.map(async server => {
      try {
        await server.overview.clearCache();
      } catch {
        context.logger.warn.enqueue(new Error('Could not clear overview cache for ' + server.info.name));
      }
    }));
  }

  async #respond(context: Context): Promise<Response> {
    const state = await this.#messages.consume(context);
    // The channel is the only way in for MCP: the app's own address serves only the pages.
    if (state === undefined) {
      const { method, url } = context.request;
      const { pathname, searchParams } = new URL(url);
      if (method !== 'GET' || pathname !== '/') return new Response(null, { status: 404 });
      const section = searchParams.get('section');
      return section === null ? this.#hierarchyPage.response(context)
        : this.#sectionPage.response(searchParams.get('server') ?? '', section, context);
    }
    const message = this.#json.parse(state);
    if (message.status === 'too_large') return Response.json(this.#gateway.error(null, -32600, 'Message too large'));
    if (message.status !== 'ok') return Response.json(this.#gateway.error(null, -32700, 'Parse error'));
    const parsed = this.#gateway.parse(message.value);
    if ('response' in parsed) return Response.json(parsed.response);
    // UserFiles requires a live request context, unavailable in the constructor.
    this.#startup ??= this.#restore(context);
    await this.#startup;
    return Response.json(await this.#gateway.handle(parsed.request, context));
  }

  // A storage failure on one node must not disable discovery or unrelated nodes.
  async #restore(context: Context): Promise<void> {
    // MarkdownStorage logs failures at the operation that failed.
    await Promise.allSettled(this.servers.map(server => server.overview.read(context)));
  }
}
