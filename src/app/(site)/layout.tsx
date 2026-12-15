import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { getPublicPosts } from "@/server/public-content";
import { getPublicMenu } from "@/server/public-menu";

/**
 * Public site frame. getPublicMenu() is cached ("use cache" + tag "menu"),
 * so this layout is part of the static shell and costs no database call
 * per visit.
 */
export default async function SiteLayout({ children }: LayoutProps<"/">) {
  const [menu, posts] = await Promise.all([getPublicMenu(), getPublicPosts()]);
  return (
    <div className="flex min-h-screen flex-col bg-bone">
      <SiteHeader name={menu?.location.name ?? "Restaurant"} canReserve={menu?.location.reservations.enabled ?? false} />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter menu={menu} hasBlog={posts.length > 0} />
    </div>
  );
}
