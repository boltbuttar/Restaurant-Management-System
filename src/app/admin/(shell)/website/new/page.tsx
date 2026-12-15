import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/server/auth";
import { getToday } from "@/server/queries/reports";
import { PostForm } from "../post-form";

export const metadata: Metadata = { title: "New post" };

async function NewPostPage() {
  const staff = await requireStaff("owner", "manager");
  const { today } = await getToday(staff.locationId);
  return (
    <>
      <PageHeader title="New post" back={{ href: "/admin/website", label: "Blog" }} />
      <PostForm id={null} locationId={staff.locationId} initial={{ title: "", slug: "", excerpt: "", body: "", author: "", coverPath: null, coverAlt: "", isPublished: false, date: today, time: "00:00" }} />
    </>
  );
}

export default streamed(NewPostPage);
