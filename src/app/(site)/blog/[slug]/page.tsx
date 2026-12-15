import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { JsonLd } from "@/components/site/json-ld";
import { MenuImage } from "@/components/site/menu-image";
import { RichText } from "@/components/site/rich-text";
import { readingMinutes } from "@/domain/rich-text";
import { menuImageUrl } from "@/lib/images";
import { getPublicPosts } from "@/server/public-content";
import { getPublicMenu } from "@/server/public-menu";
import { breadcrumbJsonLd, pageMetadata, postJsonLd } from "@/server/seo";

type Props = PageProps<"/blog/[slug]">;
const find = async (params: Props["params"]) => {
  const { slug } = await params;
  return (await getPublicPosts()).find((p) => p.slug === slug);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await find(params);
  if (!p) return { title: "Not found" };
  return pageMetadata(`/blog/${p.slug}`, () => ({ title: p.title, description: p.excerpt }), {
    image: p.cover_path ? { url: menuImageUrl(p.cover_path, 1600), alt: p.cover_alt ?? p.title } : undefined,
    article: { publishedTime: p.published_at, modifiedTime: p.updated_at },
  });
}

export default function PostPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="mx-auto h-[70vh] max-w-3xl px-5 pt-14"><div className="h-32 animate-pulse rounded-2xl bg-ash/50" /></div>}>
      <Post params={params} />
    </Suspense>
  );
}

async function Post({ params }: { params: Props["params"] }) {
  const [p, menu] = await Promise.all([find(params), getPublicMenu()]);
  if (!p) notFound();
  const day = new Intl.DateTimeFormat("en-US", { timeZone: menu?.location.timezone ?? "America/New_York", dateStyle: "long" });
  return (
    <article className="mx-auto max-w-3xl px-5 pt-14 pb-24">
      <JsonLd data={postJsonLd(p, menu?.location.name ?? "Restaurant")} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }, { name: p.title, path: `/blog/${p.slug}` }])} />
      <Link href="/blog" className="text-sm text-smoke hover:text-ember">← Blog</Link>
      <h1 className="mt-4 font-display text-5xl leading-tight tracking-tight sm:text-7xl sm:leading-none">{p.title}</h1>
      <p className="mt-6 text-smoke">
        {p.author && <>By {p.author} · </>}<time dateTime={p.published_at}>{day.format(new Date(p.published_at))}</time> · {readingMinutes(p.body)} min read
      </p>
      {p.cover_path && <MenuImage path={p.cover_path} alt={p.cover_alt} name={p.title} sizes="(min-width: 768px) 768px, 100vw" priority className="mt-10 aspect-[16/10] w-full rounded-3xl" />}
      <div className="mt-12"><RichText source={p.body} /></div>
    </article>
  );
}
