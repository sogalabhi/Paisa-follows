import type { Metadata } from "next";
import { BackLink } from "@/components/ui/page-header";
import { GroupForm } from "@/components/app/group-form";

export const metadata: Metadata = { title: "New group" };

export default function NewGroupPage() {
  return (
    <div className="max-w-md">
      <BackLink href="/" label="Groups" />
      <h1 className="mb-6 mt-2 text-2xl font-semibold">New group</h1>
      <GroupForm initial={{ name: "", groupType: "friends", description: "", startDate: "", endDate: "", photosAlbumUrl: "" }} />
    </div>
  );
}
