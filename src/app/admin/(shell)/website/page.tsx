import type { Metadata } from "next";
import Link from "next/link";
import { streamed } from "@/components/admin/page-skeleton";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { listPosts } from "@/server/queries/content";
import { getToday } from "@/server/queries/reports";

export const metadata: Metadata = { title: "Blog" };

async function BlogAdminPage() {
  const staff = await requireStaff("owner", "manager");
  const [posts, { timeZone }] = await Promise.all([listPosts(staff.locationId), getToday(staff.locationId)]);
  const now = new Date().toISOString();
  const when = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" });
  return (
    <>
      <PageHeader title="Blog" description="News, recipes and events. Posts help people find you on search engines." actions={<ButtonLink variant="primary" href="/admin/website/new">Write a post</ButtonLink>} />
      {posts.length === 0 ? (
        <EmptyState title="No posts yet">The Blog page stays out of the site menu until you publish one.</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
          {posts.map((p) => {
            const at = p.published_at;
            const scheduled = at !== null && new Date(at).toISOString() > now;
            return (
              <li key={p.id}>
                <Link href={`/admin/website/${p.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-mist">
                  <span>
                    <span className="block text-sm font-medium">{p.title}</span>
                    <span className="block text-sm text-smoke">{at ? when.format(new Date(at)) : `Edited ${when.format(new Date(p.updated_at))}`}</span>
                  </span>
                  <Badge tone={!at ? "neutral" : scheduled ? "warn" : "ok"}>{!at ? "Draft" : scheduled ? "Scheduled" : "Published"}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default streamed(BlogAdminPage);
