// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * Send to: large faces three across, what you are sending named at the top, and a
 * bottom that is either everything else you can do or sending — never both.
 */

const rpc = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => toast }));
vi.mock("@/lib/useFocusTrap", () => ({ useFocusTrap: () => ({ current: null }) }));

const PEOPLE = ["Maya", "Leo", "Ada"].map((name, i) => ({
  id: `u${i + 2}`,
  display_name: name,
  username: name.toLowerCase(),
  avatar_hue: 100 + i,
  avatar_url: null,
}));

/** Answers a query by the table it was asked of, however it is chained. */
vi.mock("@/lib/supabase/client", () => {
  const answerFor = (table: string) => {
    switch (table) {
      case "follows":
        return PEOPLE.map((p) => ({ following_id: p.id, follower_id: p.id }));
      case "profiles":
        return PEOPLE;
      case "posts":
        return { caption: "the roof at golden hour", body: null, image_url: null, image_urls: [], profiles: { username: "maya" } };
      default:
        return [];
    }
  };
  const query = (table: string) => {
    const answer = Promise.resolve({ data: answerFor(table), error: null });
    const proxy: unknown = new Proxy(
      {},
      {
        get(_t, key: string) {
          if (key === "then") return answer.then.bind(answer);
          if (key === "catch") return answer.catch.bind(answer);
          if (key === "finally") return answer.finally.bind(answer);
          return () => proxy;
        },
      },
    );
    return proxy;
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => query(table),
    rpc,
  };
  return { createClient: () => client };
});

let root: Root;
let host: HTMLDivElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  rpc.mockReset();
  toast.mockReset();
  push.mockReset();
  rpc.mockImplementation(async (fn: string) =>
    fn === "get_or_create_dm" ? { data: "c1", error: null } : { data: null, error: null },
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const { ShareSheet } = await import("@/components/feed/ShareSheet");
  await act(async () =>
    root.render(createElement(ShareSheet, { open: true, onClose: () => {}, postId: "p1" })),
  );
  // Let the two loads land.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

const face = (name: string) =>
  [...document.querySelectorAll("[data-sheet] button[aria-pressed]")].find((b) =>
    b.textContent?.includes(name),
  ) as HTMLButtonElement;
const footer = () => document.querySelector("[data-sheet-footer]") as HTMLElement;
const tap = (el: HTMLElement) => act(async () => void el.click());

describe("Send to", () => {
  it("names what is being sent, and shows the people as faces", () => {
    const sheet = document.querySelector("[data-sheet]")!;
    expect(sheet.textContent).toContain("the roof at golden hour");
    expect(sheet.textContent).toContain("@maya");
    expect(face("Maya")).toBeTruthy();
    expect(face("Ada")).toBeTruthy();
  });

  it("offers everything else until someone is picked", () => {
    const text = footer().textContent ?? "";
    for (const label of ["Copy link", "Add to Show", "WhatsApp", "More"]) {
      expect(text).toContain(label);
    }
    // Rehype has its own button beside Share now; a second one in here
    // would be two ways to do the same thing, one of them hidden.
    expect(text).not.toContain("Repost");
    expect(footer().querySelector('[aria-label^="Send to"]')).toBeNull();
  });

  it("turns the bottom into sending as soon as anyone is picked, for as many as you like", async () => {
    await tap(face("Maya"));
    await tap(face("Ada"));
    expect(face("Maya").getAttribute("aria-pressed")).toBe("true");
    const text = footer().textContent ?? "";
    const send = footer().querySelector('[aria-label="Send to 2"]') as HTMLElement;
    expect(send).toBeTruthy();
    // The number is ON the button, not only in its label: it is the thing
    // you check before pressing it.
    expect(send.textContent).toBe("2");
    expect(send.querySelector("svg")).toBeTruthy();
    expect(text).toContain("Maya, Ada");
    // The options step aside rather than sharing the space.
    expect(text).not.toContain("Copy link");
  });

  it("sends the post to each, then the message after it", async () => {
    await tap(face("Maya"));
    await tap(face("Leo"));
    const input = footer().querySelector("input") as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "you have to see this");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const send = footer().querySelector('[aria-label^="Send to"]') as HTMLButtonElement;
    await tap(send);

    const sends = rpc.mock.calls.filter(([fn]) => fn === "send_message").map(([, args]) => args);
    const posts = sends.filter((a) => a.p_kind === "post");
    const notes = sends.filter((a) => a.p_kind === "text");
    expect(posts).toHaveLength(2);
    expect(posts[0]).toMatchObject({ p_post_id: "p1" });
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatchObject({ p_body: "you have to see this" });
  });

  it("keeps the bottom the same height when picking swaps options for sending", async () => {
    const before = footer().firstElementChild!.className;
    await tap(face("Maya"));
    const after = footer().firstElementChild!.className;
    // One height for both, so the grid above does not jump when you pick.
    const height = (c: string) => c.match(/h-\[\d+px\]/)?.[0];
    expect(height(before)).toBeTruthy();
    expect(height(after)).toBe(height(before));
  });

  it("sends no message when none was written", async () => {
    await tap(face("Maya"));
    const send = footer().querySelector('[aria-label^="Send to"]') as HTMLButtonElement;
    await tap(send);
    const kinds = rpc.mock.calls.filter(([fn]) => fn === "send_message").map(([, a]) => a.p_kind);
    expect(kinds).toEqual(["post"]);
  });
});

describe("Send to: what it says afterwards", () => {
  /** Opens the sheet again with a close of our own to watch. */
  async function openWatching(onClose: () => void) {
    const { ShareSheet } = await import("@/components/feed/ShareSheet");
    await act(async () => root.render(createElement(ShareSheet, { open: true, onClose, postId: "p1" })));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }

  it("closes the sheet and then names who got it, with a way into the chat", async () => {
    const onClose = vi.fn();
    await openWatching(onClose);
    await tap(face("Maya"));
    await tap(footer().querySelector('[aria-label^="Send to"]') as HTMLElement);
    // Nothing is said while the sheet is still up.
    expect(toast).not.toHaveBeenCalled();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700));
    });
    expect(onClose).toHaveBeenCalled();
    // The last one: a send from an earlier test can land its own toast while
    // this one is waiting out the close.
    const [message, kind, action] = toast.mock.calls.at(-1)!;
    expect(message).toBe("Sent to Maya");
    expect(kind).toBe("success");
    expect(action.label).toBe("See chat");
    expect(action.variant).toBe("offer");
    action.onClick();
    expect(push).toHaveBeenCalledWith("/messages/c1");
  });

  it("names who it missed, and offers to send to just those again", async () => {
    // Maya's chat is found; Leo's is not, so his is the one that missed.
    rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) =>
      fn === "get_or_create_dm"
        ? args.p_other === "u3"
          ? { data: null, error: { message: "no" } }
          : { data: "c1", error: null }
        : { data: null, error: null },
    );
    await openWatching(() => {});
    await tap(face("Maya"));
    await tap(face("Leo"));
    await tap(footer().querySelector('[aria-label^="Send to"]') as HTMLElement);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700));
    });
    const [message, kind, action] = toast.mock.calls.at(-1)!;
    expect(message).toBe("Didn't reach Leo");
    expect(kind).toBe("error");
    expect(action.detail).toBe("Maya got it");
    expect(action.label).toBe("Try again");

    // Try again sends to Leo alone, not to Maya a second time.
    rpc.mockClear();
    await act(async () => {
      action.onClick();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(rpc.mock.calls.filter(([fn]) => fn === "get_or_create_dm").map(([, a]) => a.p_other)).toEqual(["u3"]);
  });

  it("keeps whoever is picked at the front of a search", async () => {
    await tap(face("Ada"));
    const search = document.querySelector('[data-sheet] input[placeholder="Search"]') as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(search, "maya");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const names = [...document.querySelectorAll("[data-sheet] button[aria-pressed]")].map((b) => b.textContent);
    expect(names[0]).toContain("Ada");
    expect(names.some((n) => n?.includes("Maya"))).toBe(true);
  });
});

describe("Send to: Ghost Share", () => {
  const tile = () => footer().querySelector("[data-ghost-tile]") as HTMLElement | null;
  async function reopen(status: unknown) {
    rpc.mockImplementation(async (fn: string) =>
      fn === "ghost_share_status" ? { data: status, error: null } : { data: [], error: null },
    );
    const { ShareSheet } = await import("@/components/feed/ShareSheet");
    await act(async () => root.render(createElement(ShareSheet, { open: false, onClose: () => {}, postId: "p1" })));
    await act(async () =>
      root.render(createElement(ShareSheet, { open: true, onClose: () => {}, postId: "p1", targetType: "shot" })),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }

  it("is not offered until the database says it can be", () => {
    expect(tile()).toBeNull();
  });

  it("is not offered on your own, or while it is switched off", async () => {
    await reopen([{ can: false, used: 0, allowed: 2, resets_at: "2026-10-12T12:00:00Z" }]);
    expect(tile()).toBeNull();
  });

  it("is offered with how many are left, asking about this Shot", async () => {
    await reopen([{ can: true, used: 1, allowed: 2, resets_at: "2026-10-12T12:00:00Z" }]);
    expect(rpc).toHaveBeenCalledWith("ghost_share_status", { p_kind: "shot", p_content_id: "p1" });
    expect(tile()!.textContent).toContain("Ghost Share");
    expect(tile()!.querySelector('[aria-label="1 left this week"]')!.textContent).toBe("1");
  });

  it("opens the flow, and opens on the limit when none are left", async () => {
    await reopen([{ can: true, used: 2, allowed: 2, resets_at: "2026-10-12T12:00:00Z" }]);
    await tap(tile()!.querySelector("button")!);
    expect(document.querySelector('[aria-label="Ghost Share"]')!.getAttribute("data-ghost-step")).toBe("limit");
  });
});
