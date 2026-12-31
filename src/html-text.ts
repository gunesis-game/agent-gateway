// Code spans, links, bold, italics, bare addresses and escaped punctuation: what fits in the one paragraph of a summary.
const INLINE = new RegExp([
  /(?<ticks>`+)(?<code>.+?)(?<!`)\k<ticks>(?!`)/,
  /\[(?<label>[^\[\]]+)\]\((?<target>https?:\/\/[^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)*)\)/,
  /\*\*(?<bold>\S(?:.*?\S)?)\*\*/,
  /(?<![\w*])(?<mark>[*_])(?<italic>[^\s*_](?:[^*_]*[^\s*_])?)\k<mark>(?![\w*])/,
  /(?<address>https?:\/\/[^\s<>()\[\]"'`*]*[^\s<>()\[\]"'`*.,;:!?])/,
  /\\(?<escaped>[!-\/:-@\[-`{-~])/,
].map(part => part.source).join('|'), 'gs');

/** Turns text into HTML that is safe inside an element or a quoted attribute. */
export class HtmlText {
  escape(text: string): string {
    return text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);
  }

  /** The inline Markdown of one paragraph. Anything else, HTML included, stays visible as text. */
  markdown(text: string): string {
    let html = '';
    let end = 0;
    for (const match of text.matchAll(INLINE)) {
      html += this.escape(text.slice(end, match.index)) + this.#element(match.groups!);
      end = match.index + match[0].length;
    }
    return html + this.escape(text.slice(end));
  }

  #element({ code, label, target, bold, italic, address, escaped }: Record<string, string | undefined>): string {
    if (code !== undefined) return `<code>${this.escape(code.replace(/^ (.*\S.*) $/s, '$1'))}</code>`;
    // A label is never Markdown, so that no link ends up inside another.
    if (target !== undefined) return this.#link(target, label!);
    if (address !== undefined) return this.#link(address, address);
    if (bold !== undefined) return `<strong>${this.markdown(bold)}</strong>`;
    if (italic !== undefined) return `<em>${this.markdown(italic)}</em>`;
    return this.escape(escaped!);
  }

  #link(target: string, label: string): string {
    return `<a href="${this.escape(target)}" rel="noreferrer">${this.escape(label)}</a>`;
  }
}
