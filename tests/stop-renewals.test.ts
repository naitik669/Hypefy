import { describe, expect, it } from "vitest";
import { stopOrAlreadyOver, stopRenewals } from "@/lib/billing/stop-renewals";

/**
 * Deleting an account deleted our row for its plan and told nobody, so the
 * provider would have gone on charging. The route's own order is driven in
 * tests/mobile-settings.test.ts; which plans are stopped is driven here.
 */

describe("stopping what somebody is charged for", () => {
  const plans = (rows: object[]) =>
    ({ from: () => ({ select: () => ({ eq: async () => ({ data: rows, error: null }) }) }) }) as never;
  const row = (over: object) => ({ provider: "google", provider_ref: "g", status: "active", cancel_at_period_end: false, ...over });

  it("stops every live plan and leaves the rest", async () => {
    const stopped: string[] = [];
    const stop = { google: async (r: string) => stopped.push(r), razorpay: async (r: string) => stopped.push(r) };
    await stopRenewals(
      plans([
        row({}),
        row({ provider: "razorpay", provider_ref: "r", status: "past_due" }),
        row({ provider_ref: "done", status: "expired" }),
        row({ provider_ref: "cancelled", cancel_at_period_end: true }),
        row({ provider: "manual", provider_ref: null }),
      ]),
      "u",
      stop,
    );
    expect(stopped).toEqual(["g", "r"]);
  });

  it("a provider that is not set up is a failure, not a pass", async () => {
    await expect(stopRenewals(plans([row({})]), "u", { google: null, razorpay: null })).rejects.toThrow(/google/);
  });

  it("a refusal counts only while the plan is really running", async () => {
    const refuse = async () => { throw new Error("no"); };
    await expect(stopOrAlreadyOver(refuse, async () => true)).resolves.toBeUndefined();
    await expect(stopOrAlreadyOver(refuse, async () => false)).rejects.toThrow("no");
    await expect(stopOrAlreadyOver(refuse, refuse)).rejects.toThrow("no");
  });
});
