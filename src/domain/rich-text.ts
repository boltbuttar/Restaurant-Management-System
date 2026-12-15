/**
 * A small, safe subset of Markdown for blog posts. It produces plain data that
 * React renders as elements, so a post can never inject HTML or scripts.
 *
 *   ## Heading   ### Subheading   - list   1. list   > quote
 *   **bold**   *italic*   [text](https://… or /path)
 */
export type Inline = { type: "text" | "bold" | "italic"; text: string } | { type: "link"; text: string; href: string };
export type Block =
  | { type: "h2" | "h3" | "p" | "quote"; content: Inline[] }
  | { type: "ul" | "ol"; items: Inline[][] };

/** Links to this site, the web, email or phone. Anything else (javascript:, data:) stays plain text. */
export const isSafeHref = (href: string) => /^(https?:\/\/[^\s]+|\/(?!\/)[^\s]*|mailto:[^\s]+|tel:\+?[\d-]+)$/i.test(href);

const INLINE = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ type: "text", text: text.slice(at, m.index) });
    if (m[1]) out.push({ type: "bold", text: m[1] });
    else if (m[2]) out.push({ type: "italic", text: m[2] });
    else if (isSafeHref(m[4])) out.push({ type: "link", text: m[3], href: m[4] });
    else out.push({ type: "text", text: m[0] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ type: "text", text: text.slice(at) });
  return out;
}

export function parseRichText(source: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of source.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    // A heading may be followed by text without a blank line.
    let lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    while (lines.length) {
      const h = /^(#{2,3})\s+(.+)$/.exec(lines[0]);
      if (h) {
        blocks.push({ type: h[1].length === 2 ? "h2" : "h3", content: parseInline(h[2]) });
        lines = lines.slice(1);
        continue;
      }
      const marker = [["ul", /^[-*]\s+/], ["ol", /^\d{1,3}[.)]\s+/], ["quote", /^>\s?/]] as const;
      const kind = marker.find(([, re]) => re.test(lines[0]));
      const end = lines.findIndex((l) => (kind ? !kind[1].test(l) : /^#{2,3}\s/.test(l) || marker.some(([, re]) => re.test(l))));
      const mine = end === -1 ? lines : lines.slice(0, end);
      lines = end === -1 ? [] : lines.slice(end);
      const strip = (l: string) => (kind ? l.replace(kind[1], "") : l);
      if (kind?.[0] === "ul" || kind?.[0] === "ol") blocks.push({ type: kind[0], items: mine.map((l) => parseInline(strip(l))) });
      else blocks.push({ type: kind ? "quote" : "p", content: parseInline(mine.map(strip).join(" ")) });
    }
  }
  return blocks;
}

/** Rough reading time at 220 words a minute. */
export const readingMinutes = (source: string) => Math.max(1, Math.round(source.split(/\s+/).length / 220));
