import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { listTestimonials } from "@/server/queries/content";
import { Testimonials } from "./testimonials";

export const metadata: Metadata = { title: "Testimonials" };

async function TestimonialsPage() {
  const staff = await requireStaff("owner", "manager");
  const rows = await listTestimonials(staff.locationId);
  return (
    <>
      <PageHeader title="Testimonials" description="Shown on the home page. Only add real quotes, with the guest's permission: US rules ban made-up or paid-for reviews that aren't labeled." />
      <Testimonials rows={rows.map((r) => ({ id: r.id, quote: r.quote, author: r.author, source: r.source ?? "", isPublished: r.is_published }))} />
    </>
  );
}

export default streamed(TestimonialsPage);
