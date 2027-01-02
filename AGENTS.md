# Guide for AI agents

This file holds the working rules and code standards for AI agents in this repository. Project-specific documentation will be added as the new direction takes shape.

## Contract

This project is an app under the [cf-infra-app](https://github.com/gunesis-game/cf-infra-app) contract. **The contract overrides every other authority, including this file.** Its README says what an app must do and which files and settings it manages.

- The contract plugin applies and checks the contract on every pnpm command. Commit everything it writes, and never edit `config/` or the settings it manages.
- A problem in the contract is fixed in cf-infra-app, never worked around here.
- **Upgrade the contract only with pnpm:** `pnpm add --config "@gunesis-game/pnpm-plugin-cf-infra@<version>"`, then `pnpm install`. Commit what they write.
- **Never bypass pnpm.** Never write or script changes to `pnpm-lock.yaml` or the plugin version in `pnpm-workspace.yaml`, call the plugin's hooks yourself, or install a plugin you built or unpacked yourself. Matching checksums, a passing CI run or an earlier upgrade done that way do not permit it.
- **If a pnpm command fails, stop.** This includes a missing sign-in to GitHub Packages (401) and a blocked download. Undo what the attempt changed, report the command and its error, and ask the operator. Continue another way only if the operator approves that exact exception; it does not carry over to later work.
- **Report every deviation before asking for approval** to push or release, in the same message.

## Session start (Claude)

1. **Check gh.** Run `gh auth status`. The expected login is `gunesis-game-owner` (keyring) with `repo` and `workflow` scopes.
   - If an environment variable (`GITHUB_TOKEN`, `GH_TOKEN`, `GH_ENTERPRISE_TOKEN`) overrides the keyring login, clear it in every command: Git Bash `env -u GITHUB_TOKEN -u GH_TOKEN gh …`, or PowerShell `Remove-Item Env:GITHUB_TOKEN, Env:GH_TOKEN -ErrorAction SilentlyContinue` earlier in the same command.
   - In cloud sessions, where the proxy authenticates gh, `gh api user --jq .login` returning `gunesis-game-owner` is a valid login; use REST through `gh api` if GraphQL is blocked.
   - If gh has no valid login, stop and ask the operator to run `gh auth login -h github.com`.
2. **Sync `main`.** Run `git fetch origin` and `git status -sb`; if behind, `git pull --ff-only`.
3. **Read open work** with `gh issue list` before proposing work.
4. **Know the shell.** The operator's machine is Windows: Git Bash and Windows PowerShell 5.1. Python is not installed; write helper scripts in Node, outside the repository.
5. **Check doc anchors.** GitHub heading anchors drop en and em dashes, so `S1–S3` becomes `s1s3` and ` — ` becomes `--`.

## Engineering rules

- **GitHub tooling.** Claude uses the GitHub CLI (REST through `gh api` where GraphQL is unavailable). ChatGPT Codex may use local Git, the GitHub CLI and the GitHub API. Other agents use GitHub MCP. If your permitted tool fails, stop and report the failing call; never fall back to web pages or documentation.
- **Open work lives in GitHub issues.** Documentation lists issue numbers, not their content.
- **Work on `main`.** Commit directly to `main`; no feature, preparation or temporary branches, and no pull requests as the implementation workflow. Commit related changes atomically; never bypass security checks or force-push.
- **No scheduled jobs.** Never create scheduled workflows, cron triggers or other recurring jobs unless the operator explicitly asks. Use event-driven or manual triggers.
- **No speculation.** Never implement speculative features, persistence, compatibility modes or infrastructure. Every addition must satisfy an approved requirement or a demonstrated protocol, security or data-integrity requirement. Do not add configuration flags that merely assert an external condition without enforcing it.
- **Balance simplicity with completeness.** Simplicity means the least complexity needed to meet the requirements correctly, securely and reliably. Keep meaningful separation of responsibilities, validation, security controls, transactional integrity, resource bounds, error handling, diagnostics and tests. Before removing or consolidating anything, establish its purpose, check its callers and verify required behaviour stays intact. Remove accidental complexity, not essential complexity.
- **Clean up as you go.** After each change, and before reporting it as done, review the whole diff and the code it touches for anything redundant or dead, and remove it in the same change. Cleanup is never a later phase. Remove superseded implementations, unused imports, configuration, dependencies, tests and stale documentation, and update callers and tests in the same change. No parallel paths, redundant wrappers, compatibility flags or dead code. Keep an existing protection until its replacement is integrated and tested.
- **No blind retries.** Diagnose a failure before retrying it. Never weaken an acceptance requirement or invent acceptance evidence.
- **Secrets.** No secrets in Git, logs or chat. Never paste tokens into repository files.

## Code standards

- ESM modules and ES6+ classes and methods. Single responsibility, with exactly one exported implementation class per file; type-only files are permitted.
- Explicit composition and short, directed dependencies. No circular imports, service locators, re-export barrels or speculative layers. Keep call paths simple and reviewable.
- **Dependency injection (IoC).** A class receives every collaborator it uses through its constructor. It never creates its own services, imports a shared instance or looks one up. All services are created and wired in one composition root, the app entry point in `src/app.ts`. Value objects and standard-library types (`URL`, `Map`, `Error`) may be created where they are used.
- **No static members.** No static methods, static fields or classes made only of static members. Behaviour lives in instance methods of injected objects. Shared immutable values are module-level `const`s. Files the contract manages are exempt.
- TypeScript runs directly on Node.js native type stripping: no tsc, ts-node, tsx or transpilers. Use erasable syntax, explicit `.ts` imports and `import type` where needed. Native execution does not type-check; do not claim otherwise.
- The contract sets the Node.js and pnpm versions. Use pnpm exclusively; never npm, npx or yarn.
- One root `package.json`, one `pnpm-workspace.yaml`, one committed `pnpm-lock.yaml`. Modules are source directories, not separate packages.
- The contract sets the minimum age, build script and lockfile trust rules for dependencies, transitive ones included. Pin direct dependencies exactly.
- Tests use the native Node test runner through pnpm. Never report a full suite as passing from a partial local run.

## AI agent identity

- Commits are the agent's own: Claude commits as `Claude <noreply@anthropic.com>`; other agents use their own documented bot identity. Never set the author or committer to the operator's name, email or login. `Co-Authored-By` and session trailers identifying the agent are permitted.
- Pushes, issues, comments and CI checks go through the connected `gunesis-game-owner` account. This is approved.
- Use only the access the agent's GitHub integration already provides; never copy the operator's personal credentials into files, settings, workflows or other tools.

## MCP server context and tool contracts

- Every discoverable server extends `McpServerContract`, which exposes the reserved standard tools its constructor receives: `overview`, `read_section`, `curate_overview`, `curate_section` and `remove_section`. An agent starts with the overview, so it holds only `##` headings, each with a short summary; subheadings and detail belong to the sections. Recorded knowledge lives in the user's storage and is written only through these tools: never commit it or a template for it. Use MCP server metadata for purpose and usage guidance. Declare other tools in `additionalTools`, implementing `LocalTool`, only when they provide a distinct capability beyond the standard ones.
- A child MCP server is, by definition, in the context of its parent. That relationship is a constructor dependency, and only that: a child server's constructor receives its parent server, and a server whose constructor receives no parent sits below the gateway root. The tree is built from these dependencies alone, never from names, properties or settings that point to another server. At the protocol level, server descriptions and instructions may acknowledge the parent, explain the relationship and guide agents in using that context.
- A server writes its MCP metadata, `name`, `title`, `version`, `description` and `instructions`, in its `metadata` property. Any of that text may refer to the parent, usually in `instructions`, to explain the relationship and bring the parent's context into the child.
- Text refers to the parent only through the placeholders `{parent.name}`, `{parent.title}`, `{parent.version}`, `{parent.description}` and `{parent.instructions}`. `McpServerContract` fills them from the injected parent's published metadata. Never write the parent's metadata into the text by hand: when the parent's metadata changes, its children reflect the change with no edit of their own. A placeholder on a server without a parent, or for any other field, stops the gateway from starting.
- Context flows down only. A server's metadata never names, describes or hints at its child servers, or at the work they do as a next step; agents learn about children only through `discover`. The generic downstream impact guidance that `McpNode` adds is the one exception: it says that children exist, never which.
- Each tool has a contract scoped to its own server's responsibility. Tool definitions, implementations and returned content must not depend on, direct agents to, or cross-reference tools of another MCP server merely because the servers are related as parent and child.
- A Markdown document returned by a tool is contractual content at that server's level. It must stand on its own within that context: do not quote, duplicate, paraphrase, summarize or link to contractual Markdown belonging to another server's tool.
- Keep relationships between server contexts at the server protocol level, not in individual tool contracts or the documents they return. For example, a Design server below Research may acknowledge Research in its server description or instructions, but its design tool and Markdown must not reference the research tool or its Markdown.

## Documentation rules

- One home per fact: write a rule once and link to it where permitted. The MCP server context and tool contract rules above prohibit cross-references between tools of different servers and their contractual documents.
- Keep documents under about 40 KB.
- No history in living documents; Git keeps it.
- Open questions, defects and follow-up work go in GitHub issues, not in documentation prose.
