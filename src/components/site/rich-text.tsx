import Link from "next/link";
import { Fragment } from "react";
import { parseRichText, type Inline } from "@/domain/rich-text";

function Inlines({ parts }: { parts: Inline[] }) {
  return parts.map((p, i) => {
    if (p.type !== "link") {
      const Tag = { bold: "strong", italic: "em", text: Fragment }[p.type] as "strong";
      return <Tag key={i}>{p.text}</Tag>;
    }
    const cls = "text-ember underline underline-offset-4 hover:text-ember-dark";
    return p.href.startsWith("/") ? <Link key={i} href={p.href} className={cls}>{p.text}</Link> : <a key={i} href={p.href} rel="noopener" className={cls}>{p.text}</a>;
  });
}

/** Renders a post. Output is React elements only, never raw HTML. */
export function RichText({ source }: { source: string }) {
  return (
    <div className="space-y-6 text-lg leading-relaxed">
      {parseRichText(source).map((b, i) => {
        switch (b.type) {
          case "h2": return <h2 key={i} className="pt-6 font-display text-3xl tracking-tight sm:text-4xl"><Inlines parts={b.content} /></h2>;
          case "h3": return <h3 key={i} className="pt-2 text-xl font-semibold"><Inlines parts={b.content} /></h3>;
          case "quote": return <blockquote key={i} className="border-l-2 border-ember pl-5 font-display text-2xl"><Inlines parts={b.content} /></blockquote>;
          case "p": return <p key={i}><Inlines parts={b.content} /></p>;
          default: {
            const List = b.type;
            return <List key={i} className={`space-y-2 pl-6 ${List === "ul" ? "list-disc" : "list-decimal"}`}>{b.items.map((it, j) => <li key={j}><Inlines parts={it} /></li>)}</List>;
          }
        }
      })}
    </div>
  );
}
