import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/PageHeader";
import { AvatarBackfillButton } from "@/components/admin/AvatarBackfillButton";
import { oldAvatarPath } from "@/lib/avatar-backfill";
import { must } from "@hypefy/core/query";

/** Staff-only. Everyone else gets a 404, not a hint (as /admin/reports). */
export const dynamic = "force-dynamic";

/**
 * Small copies for profile photos uploaded before PR 129, which every screen
 * still draws at their full 1080px (src/lib/avatar-backfill.ts). One button,
 * run once; the count says how many are left.
 */
export default async function AdminAvatarsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin");
  const { data: isAdmin, error: meErr } = await supabase.rpc("is_admin");
  if (meErr || isAdmin !== true) notFound();

  const data = must(
    await createAdminClient().from("profiles").select("id, avatar_url").not("avatar_url", "is", null),
    "profiles with a photo",
  );
  const pending = (data ?? []).filter((p) => "path" in oldAvatarPath(p.id, p.avatar_url)).length;

  return (
    <>
      <PageHeader title="Profile photo sizes" showBack />
      <div className="flex flex-col gap-4 px-4 pb-10 pt-4">
        <p className="text-sm text-muted">
          {pending === 0
            ? "Every profile photo has its small copy."
            : `${pending} profile photo${pending === 1 ? " is" : "s are"} still loaded at full size (1080px) on every screen. This makes the 384px copy new uploads already get, and leaves the full photo for the profile viewer.`}
        </p>
        <AvatarBackfillButton pending={pending} />
      </div>
    </>
  );
}
