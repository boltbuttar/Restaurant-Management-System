import { Shade } from "@/components/shade";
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
    <div className="relative isolate flex min-h-screen flex-col overflow-x-clip bg-bone">
      {/* Every page has the same leaf shadow at the top; the home page paints its own wall over it. */}
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-[34rem] overflow-hidden mask-b-from-60%">
        <Shade className="-top-[20%] left-[38%] w-[46rem] max-w-[90vw] sm:left-auto sm:right-0" />
      </div>
      <SiteHeader name={menu?.location.name ?? "Restaurant"} canReserve={menu?.location.reservations.enabled ?? false} />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter menu={menu} hasBlog={posts.length > 0} />
    </div>
  );
}
