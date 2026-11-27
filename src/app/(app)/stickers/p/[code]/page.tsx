import type { Metadata } from "next";
import { normalisePackCode } from "@hypefy/core/sticker-packs";
import { currentUser } from "@/lib/auth-user";
import { PackPage } from "@/components/stickers/PackPage";

/**
 * Where a pack's link and its QR land (board g5). Opens signed in or out.
 *
 * Says nothing about the pack until sticker_pack_by_code has agreed this
 * viewer may open it: a pack only for the people its maker sent it to
 * reads the same as no pack at all, so the page, its title and its preview
 * never tell a stranger a private pack exists.
 */
export const metadata: Metadata = {
  title: "A sticker pack on Hypefy",
  description: "Open it to see the stickers and add the pack.",
  robots: { index: false, follow: false },
};

export default async function StickerPackPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const user = await currentUser();
  return <PackPage code={normalisePackCode(decodeURIComponent(code))} viewerId={user?.id ?? null} />;
}
