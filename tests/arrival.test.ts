// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LAND_AT, RING, STAR, STARS } from "@hypefy/core/arrival-landing";
import { ARRIVAL_MS, arrivalTiles } from "@hypefy/core/signup-flow";
import { wordDifferences } from "./helpers/screen-words";

/** The last screen of sign-up (src/components/onboarding/Arrival.tsx, apps/mobile/src/onboarding/Arrival.tsx). */

const live = vi.hoisted(() => ({ calls: [] as unknown[][], user: null as null | { id: string }, profile: null as unknown }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: (to: string) => live.calls.push(["replace", to]) }),
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/components/growth/InviteButton", () => ({
  shareProfile: async (name: string) => (live.calls.push(["share", name]), "copied"),
}));
vi.mock("@/lib/auth-user", () => ({ currentUser: async () => live.user }));
vi.mock("@/lib/profile", () => ({ getProfile: async () => live.profile }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const q: Record<string, unknown> = {};
    q.from = q.select = q.eq = () => q;
    q.limit = async () => ({ data: [{ following_id: "a" }, { following_id: "b" }], error: null });
    return q;
  },
}));

const ME = { name: "Maya Rao", username: "maya", avatarUrl: null, hue: 10, bannerUrl: null, bio: null };
let host: HTMLElement;
let root: Root;
beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  live.calls = [];
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const press = (label: string) =>
  act(async () => {
    [...host.querySelectorAll("button")].find((b) => b.textContent === label)!.click();
  });
async function open(followed = 2) {
  const { Arrival } = await import("@/components/onboarding/Arrival");
  await act(async () => root.render(createElement(Arrival, { me: ME, followed })));
}
const still = () => host.querySelector("main")!.classList.contains("arrival-still");

describe("the arrival", () => {
  it("claims only what they did", () => {
    expect(arrivalTiles(0)).toEqual(["Name claimed", "Profile made"]);
    expect(arrivalTiles(1)).toEqual(["Name claimed", "Profile made", "1 followed"]);
    expect(arrivalTiles(3)[2]).toBe("3 followed");
  });

  it("a tap while it plays goes to the end, and never presses a button nobody can see yet", async () => {
    await open();
    expect(still()).toBe(false);
    await press("Go to Home");
    expect(live.calls).toEqual([]);
    expect(still()).toBe(true);
    await press("Go to Home");
    expect(live.calls).toEqual([["replace", "/home"]]);
  });

  it("left alone, the buttons work once it has played", async () => {
    await open();
    await act(async () => vi.advanceTimersByTimeAsync(ARRIVAL_MS - 10));
    expect(still()).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(20));
    await press("Share my profile");
    expect(live.calls).toEqual([["share", "maya"]]);
    expect(host.textContent).toContain("Link copied");
  });

  it("shows their own card, with their initial when there is no photo", async () => {
    await open(0);
    const card = host.querySelector("[data-arrival-card]")!;
    expect(card.textContent).toBe("MMaya Rao@maya");
    expect(host.querySelectorAll("li")).toHaveLength(2);
  });

  it("is for signed-in people with a finished profile", async () => {
    const page = (await import("@/app/onboarding/arrive/page")).default;
    live.user = null;
    await expect(page()).rejects.toThrow("redirect /signin");
    live.user = { id: "u" };
    live.profile = { username: "maya", profileCompleted: false };
    await expect(page()).rejects.toThrow("redirect /setup-profile");
    live.profile = { username: "maya", displayName: "", profileCompleted: true, avatarHue: null, avatarUrl: null, bannerUrl: null, bio: null };
    expect((await page()).props).toMatchObject({ followed: 2, me: { name: "maya", hue: 280 } });
  });

  it("the website plays nothing for someone who asked for less movement", () => {
    for (const [file, scope] of [["src/components/onboarding/arrival.css", "arrival"], ["src/components/auth/flow/postcard.css", "postcard"]]) {
      const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css, file).toContain(`@media (prefers-reduced-motion: reduce) { .${scope}, .${scope} * { animation: none !important; } }`);
    }
  });

  it("the card's landing sends out rings, then stars, and all are gone before the last button", async () => {
    await open();
    const css = readFileSync("src/components/onboarding/arrival.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    // The card's turn: 850ms from 2640, touching down at 80%.
    expect(css).toContain("animation: arrival-flip .85s 2.64s");
    expect(LAND_AT).toBe(2640 + 850 * 0.8);
    const delays = (cls: string) => [...host.querySelectorAll<HTMLElement>(`.arrival-impact > .${cls}`)].map((e) => Math.round(parseFloat(e.style.animationDelay) * 1000));
    expect(delays("arrival-ring")).toEqual([3320, 3480, 3640]);
    expect(delays("arrival-star")).toEqual(STARS.map((s) => 3540 + s.lagMs));
    expect(Math.max(...delays("arrival-ring")) + RING.ms).toBeLessThan(ARRIVAL_MS);
    expect(Math.max(...delays("arrival-star")) + STAR.ms).toBeLessThan(ARRIVAL_MS);
    for (const last of [RING.opacity, STAR.opacity].map((o) => o.at(-1))) expect(last).toEqual([1, 0]);
    // Behind their card, never over it.
    expect(host.querySelector(".arrival-impact")!.nextElementSibling!.hasAttribute("data-arrival-card")).toBe(true);
    expect(css).toMatch(/\.arrival-ring, \.arrival-star \{[^}]*opacity: 0;/);
  });

  it("the website's landing has the phone's numbers", () => {
    const css = readFileSync("src/components/onboarding/arrival.css", "utf8").replace(/\s+/g, " ").replace(/([ (,:-])\.(\d)/g, "$10.$2");
    const at = (stops: typeof RING.scale, k: number) => stops[k][1];
    expect(css).toContain(`animation: arrival-ring ${RING.ms / 1000}s cubic-bezier(${RING.curve.join(", ")}) both`);
    expect(css).toContain(`@keyframes arrival-ring { 0% { opacity: 0; transform: scale(${at(RING.scale, 0)}); } ${RING.opacity[1][0] * 100}% { opacity: ${at(RING.opacity, 1)}; } 100% { opacity: 0; transform: scale(${at(RING.scale, 1)}); } }`);
    expect(css).toContain(`animation: arrival-star ${STAR.ms / 1000}s cubic-bezier(${STAR.curve.join(", ")}) both`);
    expect(css).toContain(`rotate(0deg) scale(${at(STAR.scale, 0)}); } 14% { opacity: 1; } 55% { opacity: 1;`);
    expect(css).toContain(`calc(var(--y) + ${STAR.sink}px)) rotate(calc(var(--turn) * 1.8)) scale(${at(STAR.scale, 2)}); }`);
  });

  it("the line under their name stays with it until the card turns over", () => {
    const css = readFileSync("src/components/onboarding/arrival.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const line = css.split(".arrival-name i {")[1].split("}")[0];
    expect(line).toContain("animation: arrival-line .4s .95s ease-out both;");
    expect(line).not.toContain("opacity");
    const phone = readFileSync("apps/mobile/src/onboarding/Arrival.tsx", "utf8").split("styles.under,")[1].split("/>")[0];
    expect(phone).toContain("scaleX: during(clock, 950, 400");
    expect(phone).not.toContain("opacity");
  });

  it("the phone says the same words", () => {
    const diff = wordDifferences(["src/components/onboarding/Arrival.tsx"], ["apps/mobile/src/onboarding/Arrival.tsx"]);
    // The website copies the link where a browser has no share sheet.
    expect(diff.web).toEqual(["Link copied", "Opening Home"]);
    expect(diff.phone).toEqual([]);
  });
});
