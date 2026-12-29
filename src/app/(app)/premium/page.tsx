import { PremiumPlans } from "@/components/billing/PremiumPlans";
import { loadWall } from "./load";

export const metadata = { title: "Hypefy Premium" };

export default async function PremiumPage() {
  return <PremiumPlans {...await loadWall()} />;
}
