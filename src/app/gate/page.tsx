import type { Metadata } from "next";
import { GateCard } from "@/components/auth/GateCard";

export const metadata: Metadata = {
  title: "Enter your code",
  // Belt and braces alongside the X-Robots-Tag header in next.config.ts.
  robots: { index: false, follow: false },
};

/**
 * The invite wall for app.hypefy.chat. Outside the (auth) route group because
 * the proxy rewrites *every* ungated path here and a group would drag its own
 * segment layout along.
 */
export default async function GatePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Set by /i/<code> when an invite link could not let someone in.
  const { invite } = await searchParams;
  const notice = invite === "used" || invite === "slow" ? invite : undefined;

  return <GateCard notice={notice} />;
}
