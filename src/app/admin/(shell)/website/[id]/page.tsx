import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { streamed } from "@/components/admin/page-skeleton";
import { ButtonLink, PageHeader } from "@/components/ui";
import { localDateKey } from "@/domain/hours";
import { localClock } from "@/domain/schedule";
import { requireStaff } from "@/server/auth";
import { getPostForEdit } from "@/server/queries/content";
import { getToday } from "@/server/queries/reports";
import { PostForm } from "../post-form";

export const metadata: Metadata = { title: "Edit post" };

async function EditPostPage({ params }: PageProps<"/admin/website/[id]">) {
  const staff = await requireStaff("owner", "manager");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [p, { timeZone, today }] = await Promise.all([getPostForEdit(staff.locationId, id), getToday(staff.locationId)]);
  if (!p) notFound();
  const at = p.published_at ? new Date(p.published_at) : null;
  const minutes = at ? localClock(at, timeZone).minutes : 0;
  const live = at !== null && at <= new Date();
  return (
    <>
      <PageHeader title={p.title} back={{ href: "/admin/website", label: "Blog" }} actions={live && <ButtonLink href={`/blog/${p.slug}`} target="_blank">View on the site</ButtonLink>} />
      <PostForm
        key={p.updated_at}
        id={p.id}
        locationId={staff.locationId}
        initial={{
          title: p.title, slug: p.slug, excerpt: p.excerpt, body: p.body, author: p.author ?? "", coverPath: p.cover_path, coverAlt: p.cover_alt ?? "",
          isPublished: at !== null, date: at ? localDateKey(at, timeZone) : today,
          time: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`,
        }}
      />
    </>
  );
}

export default streamed(EditPostPage);
