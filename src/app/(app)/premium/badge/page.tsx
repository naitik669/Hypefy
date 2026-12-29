import { BadgeWall } from "@/components/billing/BadgeWall";
import { loadWall } from "../load";

export const metadata = { title: "Verified Spark badge" };

export default async function BadgePage() {
  const { configured, hasPremium, hasVerified } = await loadWall();
  return <BadgeWall configured={configured} hasBadge={hasPremium || hasVerified} />;
}
