import { Tabs } from "@/components/admin/tabs";

export default function WebsiteLayout({ children }: LayoutProps<"/admin/website">) {
  return (
    <>
      <Tabs label="Website sections" tabs={[{ href: "/admin/website", label: "Blog" }, { href: "/admin/website/testimonials", label: "Testimonials" }]} />
      {children}
    </>
  );
}
