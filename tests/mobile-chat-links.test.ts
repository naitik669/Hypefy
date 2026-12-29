// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearToast, currentToast } from "../apps/mobile/src/ui/toast";
import { begin, button, end, host, msg, open, put, rn, tap } from "./helpers/phone-chat";

/**
 * A link in a message on the phone opens when tapped. Before 25 Dec 2026 it
 * was plain words. The website's is tests/chat-links.test.ts.
 */
const LINK = "https://a.com/x";

beforeEach(() => {
  begin();
  rn.opened.length = 0;
});
afterEach(async () => {
  vi.restoreAllMocks();
  clearToast();
  await end();
});

describe("a link in a message on the phone", () => {
  it("opens, without the full stop after it", async () => {
    put(msg(1, { body: `see ${LINK}. or javascript:alert(1)` }));
    await open();
    expect(host.textContent).toContain(`see ${LINK}. or javascript:alert(1)`);
    await tap(LINK);
    expect(rn.opened).toEqual([LINK]);
    expect(button("javascript:alert(1)")).toBeUndefined();
  });

  it("held, opens the message's menu and not the link", async () => {
    put(msg(1, { body: LINK }));
    await open();
    const { act } = await import("react");
    await act(async () => void button(LINK)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })));
    expect(button("Reply")).toBeTruthy();
    expect(rn.opened).toEqual([]);
  });

  it("that nothing on the phone can open says so", async () => {
    vi.spyOn((rn.module as { Linking: { openURL(u: string): Promise<void> } }).Linking, "openURL").mockRejectedValue(new Error("No Activity found to handle Intent"));
    put(msg(1, { body: LINK }));
    await open();
    await tap(LINK);
    expect(currentToast()?.text).toBe("Couldn't open that link.");
  });
});
