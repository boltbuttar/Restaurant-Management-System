import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { formatUsPhone } from "@/lib/format";
import { readWebsite } from "@/domain/website";
import { requireStaff } from "@/server/auth";
import { getLocation } from "@/server/queries/settings";
import { GeneralForm } from "./general-form";

export const metadata: Metadata = { title: "Settings" };

async function GeneralSettingsPage() {
  const staff = await requireStaff("owner", "manager");
  if (staff.role !== "owner") redirect("/admin/settings/hours");
  const l = await getLocation(staff.locationId);
  const w = readWebsite(l.settings);
  return (
    <>
      <PageHeader title="General" description="Name, address and phone appear on the website, in emails and in search results. Keep them identical to your Google Business Profile." />
      <GeneralForm
        initial={{
          name: l.name, phone: formatUsPhone(l.phone), email: l.email ?? "", addressLine1: l.address_line1 ?? "", addressLine2: l.address_line2 ?? "",
          city: l.city ?? "", region: l.region ?? "", postalCode: l.postal_code ?? "",
          latitude: l.latitude === null ? "" : String(l.latitude), longitude: l.longitude === null ? "" : String(l.longitude), timeZone: l.timezone,
          headline: w.headline, intro: w.intro, about: w.about, cuisines: w.cuisines.join(", "), priceRange: w.priceRange, googleUrl: w.googleUrl, instagramUrl: w.instagramUrl, facebookUrl: w.facebookUrl,
        }}
      />
    </>
  );
}

export default streamed(GeneralSettingsPage);
