import type { HtmlText } from './html-text.ts';

const STYLE = `
:root {
  color-scheme: light dark;
  --page: light-dark(#eef1f0, #131817); --card: light-dark(#fff, #1c2321); --text: light-dark(#17211e, #e4ebe8);
  --quiet: light-dark(#56645f, #9aaaa4); --line: light-dark(#d5ddda, #313d39); --inset: light-dark(#f4f7f6, #161c1a);
  --accent: light-dark(#17685a, #6fcab6); --edit: light-dark(#8a4b00, #f0b45e);
}
* { box-sizing: border-box; }
html { scroll-padding-top: 1.5rem; }
body { margin: 0; background: var(--page); color: var(--text); font: 1rem/1.6 system-ui, sans-serif; overflow-wrap: break-word; }
h1, h2, h3, h4, p { margin: 0; }
h1, h2, h3 { line-height: 1.25; text-wrap: balance; }
a { color: var(--accent); text-underline-offset: .2em; }
a:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: .25rem; }
code, pre { font: .875em/1.5 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; }
.layout { display: grid; grid-template-columns: 17rem minmax(0, 1fr); gap: 3rem; max-width: 80rem; margin: 0 auto; padding: 0 2rem; }
.side { position: sticky; top: 0; align-self: start; max-height: 100vh; overflow-y: auto; padding: 2.5rem 0; }
.side h1 { font-size: 1.375rem; }
.side p { margin: .5rem 0 1.5rem; color: var(--quiet); font-size: .9375rem; }
nav { scroll-target-group: auto; }
nav ul { list-style: none; margin: 0; padding: 0; }
nav ul ul { margin-left: .75rem; border-left: 1px solid var(--line); padding-left: .5rem; }
nav a { display: flex; justify-content: space-between; gap: .75rem; padding: .375rem .625rem; border-radius: .375rem; color: inherit; font-size: .9375rem; line-height: 1.35; text-decoration: none; }
nav a:hover { background: var(--card); }
nav a:target-current { background: var(--card); color: var(--accent); font-weight: 600; }
.count { color: var(--quiet); font-weight: 400; font-variant-numeric: tabular-nums; }
main { padding: 2.5rem 0 6rem; }
article { container-type: inline-size; margin-bottom: 2rem; padding: 2rem 2.25rem; background: var(--card); border: 1px solid var(--line); border-radius: .75rem; }
article h2 { font-size: 1.625rem; letter-spacing: -.01em; }
.context { margin-bottom: .375rem; color: var(--quiet); font-size: .875rem; }
.lede { margin: .625rem 0 1.75rem; max-width: 68ch; color: var(--quiet); font-size: 1.0625rem; }
section { padding: 1.125rem 0; border-top: 1px solid var(--line); }
section h3 { font-size: 1.0625rem; }
section h3 a:not(.anchor) { color: inherit; text-decoration-color: var(--line); }
section h3 a:not(.anchor):hover { color: var(--accent); text-decoration-color: currentColor; }
section p { max-width: 68ch; margin-top: .375rem; }
section .more { margin-top: .375rem; font-size: .9375rem; }
section code, .detail :not(pre) > code, .contents code { padding: .1em .35em; background: var(--inset); border-radius: .25rem; }
section:target h3 { color: var(--accent); }
.anchor { margin-left: .25rem; color: var(--quiet); font-weight: 400; text-decoration: none; opacity: 0; }
section:hover .anchor, :is(h2, h3, h4, h5):hover > .anchor, .anchor:focus-visible { opacity: 1; }
.note { padding: 1.125rem 0; border-top: 1px solid var(--line); color: var(--quiet); }
.failed { color: var(--edit); }
@container (min-width: 42rem) {
  section { display: grid; grid-template-columns: 13rem minmax(0, 1fr); gap: 2rem; }
  section h3 { line-height: 1.5; }
  section p { margin: 0; }
  section p + p { margin-top: .375rem; }
}
.reading { grid-template: "side main contents" / 15rem minmax(0, 1fr) 14rem; gap: 2.5rem; max-width: 96rem; }
.reading .side { grid-area: side; }
.reading main { grid-area: main; }
.back { display: inline-block; margin-bottom: 1.25rem; font-size: .9375rem; }
.side h2, .contents h2 { margin-bottom: .625rem; font-size: .9375rem; }
nav a[aria-current] { background: var(--card); color: var(--accent); font-weight: 600; }
.contents { grid-area: contents; position: sticky; top: 0; align-self: start; max-height: 100vh; overflow-y: auto; padding: 2.5rem 0; }
.contents a { display: block; padding: .25rem .625rem; color: var(--quiet); font-size: .875rem; }
.contents .deeper { padding-left: 1.5rem; }
article h1 { font-size: 1.875rem; letter-spacing: -.015em; }
.detail { border-top: 1px solid var(--line); padding-top: 1.75rem; line-height: 1.65; }
.detail > * { margin: 0 0 1rem; }
.detail > :last-child { margin-bottom: 0; }
.detail > :is(p, ul, ol, blockquote) { max-width: 72ch; }
.detail h2 { margin-top: 2.75rem; font-size: 1.375rem; }
.detail h3 { margin-top: 2rem; font-size: 1.125rem; }
.detail :is(h4, h5) { margin-top: 1.5rem; font-size: 1rem; }
.detail > :is(h2, h3, h4, h5):first-child { margin-top: 0; }
.detail :is(h2, h3) + h3 { margin-top: 1rem; }
.detail :is(ul, ol) { padding-left: 1.375rem; }
.detail li { margin-top: .375rem; }
.detail li::marker { color: var(--quiet); }
.detail li > :is(p, ul, ol, pre, blockquote, .table) { margin: .5rem 0 0; }
.detail blockquote { padding-left: 1rem; border-left: 3px solid var(--line); color: var(--quiet); }
.detail blockquote > * + * { margin-top: .75rem; }
.detail pre { padding: .875rem 1rem; background: var(--inset); border: 1px solid var(--line); border-radius: .5rem; overflow-x: auto; white-space: pre; }
.detail hr { margin: 2rem 0; border: 0; border-top: 1px solid var(--line); }
.table { overflow-x: auto; border: 1px solid var(--line); border-radius: .5rem; }
table { width: 100%; border-collapse: collapse; font-size: .9375rem; line-height: 1.5; }
th, td { min-width: 8rem; padding: .5rem .875rem; text-align: left; vertical-align: top; overflow-wrap: break-word; }
th { background: var(--inset); font-weight: 600; }
td { border-top: 1px solid var(--line); }
.center { text-align: center; }
.right { text-align: right; }
.turn { display: flex; justify-content: space-between; gap: 1rem; }
.turn a { flex: 0 1 50%; padding: .75rem 1rem; background: var(--card); border: 1px solid var(--line); border-radius: .5rem; text-decoration: none; }
.turn a:hover { border-color: var(--accent); }
.turn span { display: block; color: var(--quiet); font-size: .8125rem; }
.turn .next { margin-left: auto; text-align: right; }
summary { cursor: pointer; }
.agents { border-top: 1px solid var(--line); padding-top: 1rem; font-size: .9375rem; }
.agents > summary { color: var(--quiet); }
.agents h3 { margin: 1.5rem 0 .5rem; font-size: 1rem; }
.tool { margin-top: .5rem; background: var(--inset); border: 1px solid var(--line); border-radius: .5rem; }
.tool summary { padding: .5rem .875rem; }
.tool h4 { display: inline; font-size: .9375rem; }
.tool code { margin: 0 .5rem; color: var(--quiet); }
.tool dl { margin: 0; padding: .875rem; border-top: 1px solid var(--line); }
.edit { color: var(--edit); font-size: .8125rem; }
dl { display: grid; grid-template-columns: 7rem minmax(0, 1fr); gap: .5rem 1rem; margin: 1rem 0 0; }
dt { color: var(--quiet); }
dd { margin: 0; max-width: 75ch; white-space: pre-wrap; overflow-wrap: anywhere; }
pre { margin: 0; white-space: pre-wrap; }
@media (max-width: 80rem) {
  .reading { grid-template: "side contents" auto "side main" 1fr / 15rem minmax(0, 1fr); row-gap: 0; }
  .contents { position: static; max-height: none; padding: 2.5rem 0 0; }
  .contents ul { columns: 16rem; }
  .contents .deeper { display: none; }
  .contents + main { padding-top: 1.5rem; }
}
@media (max-width: 56rem) {
  .layout { display: block; padding: 0 1rem; }
  .side { position: static; max-height: none; padding: 1.5rem 0 0; }
  main { padding: 1.5rem 0 3rem; }
  article { padding: 1.25rem; }
  .reading nav.sections, .reading .side h2 { display: none; }
  .back { margin: 0; }
  .contents { padding: 1.5rem 0 0; }
  dl { grid-template-columns: minmax(0, 1fr); gap: 0; }
  dd { margin-bottom: .5rem; }
}
`;

/** The shell of every page for people: its style, and headers that allow nothing but that style. */
export class HtmlDocument {
  readonly #text: HtmlText;

  constructor(text: HtmlText) {
    this.#text = text;
  }

  /** `title` is text, and `body` is HTML. */
  response(title: string, body: string, status = 200): Response {
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${this.#text.escape(title)}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
    return new Response(html, {
      status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      },
    });
  }
}
