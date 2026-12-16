import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { QUICK_MS, createLiveUpdates, type UpdatesApi } from "../apps/mobile/src/updates/live";

/**
 * Updates reaching the installed app while it is in use (16 Dec 2026),
 * driven against a fake expo-updates and a fake clock.
 */

function fake(opts: { enabled?: boolean; available?: boolean; isNew?: boolean; fetchMs?: number; checkThrows?: boolean; reloadThrows?: boolean } = {}) {
  let t = 0;
  const calls: string[] = [];
  const api: UpdatesApi = {
    isEnabled: opts.enabled ?? true,
    async checkForUpdateAsync() {
      calls.push("check");
      if (opts.checkThrows) throw new Error("offline");
      return { isAvailable: opts.available ?? true };
    },
    async fetchUpdateAsync() {
      calls.push("fetch");
      t += opts.fetchMs ?? 1000;
      return { isNew: opts.isNew ?? true };
    },
    async reloadAsync() {
      calls.push("reload");
      if (opts.reloadThrows) throw new Error("no");
    },
  };
  return { api, calls, now: () => t, advance: (ms: number) => (t += ms) };
}

describe("an update published while the app is installed", () => {
  it("downloaded soon after waking: applied at once", async () => {
    const f = fake({ fetchMs: QUICK_MS });
    const live = createLiveUpdates(f.api, f.now);
    await live.onWake();
    expect(f.calls).toEqual(["check", "fetch", "reload"]);
  });

  it("downloaded later: held until the app goes to the background, never mid-use", async () => {
    const f = fake({ fetchMs: QUICK_MS + 1 });
    const live = createLiveUpdates(f.api, f.now);
    await live.onWake();
    expect(f.calls).toEqual(["check", "fetch"]);
    await live.onSleep();
    expect(f.calls).toEqual(["check", "fetch", "reload"]);
    // Applied once, not again on the next trip out.
    await live.onSleep();
    expect(f.calls.filter((c) => c === "reload")).toHaveLength(1);
  });

  it("or, if it was never backgrounded, on the next wake before asking again", async () => {
    const f = fake({ fetchMs: QUICK_MS + 1 });
    const live = createLiveUpdates(f.api, f.now);
    await live.onWake();
    await live.onWake();
    expect(f.calls).toEqual(["check", "fetch", "reload"]);
  });

  it("nothing new, nothing done", async () => {
    const none = fake({ available: false });
    await createLiveUpdates(none.api, none.now).onWake();
    expect(none.calls).toEqual(["check"]);
    const same = fake({ isNew: false });
    const live = createLiveUpdates(same.api, same.now);
    await live.onWake();
    await live.onSleep();
    expect(same.calls).toEqual(["check", "fetch"]);
  });

  it("not where updates are off (development)", async () => {
    const f = fake({ enabled: false });
    await createLiveUpdates(f.api, f.now).onWake();
    expect(f.calls).toEqual([]);
  });

  it("offline is not a crash, and the next wake asks again", async () => {
    const f = fake({ checkThrows: true });
    const live = createLiveUpdates(f.api, f.now);
    await expect(live.onWake()).resolves.toBeUndefined();
    await live.onWake();
    expect(f.calls).toEqual(["check", "check"]);
  });

  it("a refused reload is not a crash, now or on the way out", async () => {
    const f = fake({ reloadThrows: true });
    await expect(createLiveUpdates(f.api, f.now).onWake()).resolves.toBeUndefined();
    const later = fake({ reloadThrows: true, fetchMs: QUICK_MS + 1 });
    const live = createLiveUpdates(later.api, later.now);
    await live.onWake();
    await expect(live.onSleep()).resolves.toBeUndefined();
  });

  it("one check at a time, so a quick back-and-forth doesn't download twice", async () => {
    const f = fake();
    const live = createLiveUpdates(f.api, f.now);
    await Promise.all([live.onWake(), live.onWake()]);
    expect(f.calls.filter((c) => c === "fetch")).toHaveLength(1);
  });
});

describe("the app root", () => {
  const root = readFileSync("apps/mobile/app/_layout.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("wakes on launch and on coming back; sleeps on going to the background", () => {
    expect(root).toMatch(/const live = createLiveUpdates\(Updates\);/);
    expect(root).toMatch(/if \(__DEV__\) return;\s*void live\.onWake\(\);/);
    expect(root).toMatch(/if \(state === "active"\) void live\.onWake\(\);\s*else if \(state === "background"\) void live\.onSleep\(\);/);
    expect(root).toMatch(/useLiveUpdates\(\);/);
  });
});
