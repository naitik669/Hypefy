// @vitest-environment jsdom
/**
 * "When sending messages it blinks twice" (9 Dec 2026).
 *
 * A sent message appears at once as a stand-in (`temp-…`) and is then
 * swapped for the server's row, by the send RPC's return or the realtime
 * echo, whichever lands first. The thread keyed each row by its id, and the
 * id is exactly what the swap changes, so React threw the stand-in's
 * element away and mounted a new one: the bubble's entrance animation
 * played a second time. That second play is the second blink.
 *
 * These tests render rows the way the thread does — keyed by `rowKey` —
 * and drive the real settle functions in both race orders, asserting the
 * bubble is the same DOM element before and after.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { rowKey, settleEcho, settleSent } from "@/lib/chat-settle";
import type { ChatMsg } from "@/lib/chat-thread";

const ME = "me-0000";
const THEM = "them-0000";

function msg(over: Partial<ChatMsg>): ChatMsg {
  return {
    id: "x", body: "hi", sender_id: ME, kind: "text", post_id: null,
    reply_to_id: null, is_unsent: false, created_at: "2026-12-09T10:00:00.000Z",
    ...over,
  };
}

function Rows({ list }: { list: ChatMsg[] }) {
  return createElement(
    "div",
    null,
    list.map((m) => createElement("div", { key: rowKey(m), "data-body": m.body, className: "animate-msg-in" }, m.body)),
  );
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(list: ChatMsg[]) {
  act(() => root.render(createElement(Rows, { list })));
}
const bubbles = () => Array.from(host.querySelectorAll("[data-body]"));

const earlier = msg({ id: "old-1", body: "earlier", sender_id: THEM });
const temp = msg({ id: "temp-1", body: "hello", _status: "pending" });
const real = msg({ id: "real-uuid-1", body: "hello", created_at: "2026-12-09T10:00:00.420Z" });

describe("a sent message settles without remounting its bubble", () => {
  it("the send RPC returns first", () => {
    let list = [earlier, temp];
    render(list);
    const before = bubbles()[1];

    list = settleSent(list, temp.id, real);
    render(list);

    expect(bubbles()).toHaveLength(2);
    expect(bubbles()[1]).toBe(before);
    expect(list[1].id).toBe("real-uuid-1");
    expect(list[1]._status).toBeUndefined();

    // The echo arriving afterwards changes nothing.
    const after = settleEcho(list, real, ME);
    expect(after).toBe(list);
  });

  it("the realtime echo lands first, then the RPC returns", () => {
    let list = [earlier, temp];
    render(list);
    const before = bubbles()[1];

    list = settleEcho(list, real, ME);
    render(list);
    expect(bubbles()).toHaveLength(2);
    expect(bubbles()[1]).toBe(before);

    list = settleSent(list, temp.id, real);
    render(list);
    expect(bubbles()).toHaveLength(2);
    expect(bubbles()[1]).toBe(before);
    expect(list[1].id).toBe("real-uuid-1");
  });

  it("an encrypted stand-in is matched by the envelope it sent", () => {
    const sealedTemp = msg({ id: "temp-2", body: "secret", _cipher: "hyp1:envelope", _status: "pending" });
    const sealedReal = msg({ id: "real-uuid-2", body: "hyp1:envelope" });
    let list = [earlier, sealedTemp];
    render(list);
    const before = bubbles()[1];
    list = settleEcho(list, sealedReal, ME);
    render(list);
    expect(bubbles()).toHaveLength(2);
    expect(bubbles()[1]).toBe(before);
  });

  it("a retried message keeps its bubble too", () => {
    const failed = msg({ id: "temp-3", body: "again", _status: "failed" });
    let list = [earlier, failed];
    render(list);
    const before = bubbles()[1];
    list = settleSent(list, failed.id, msg({ id: "real-uuid-3", body: "again" }));
    render(list);
    expect(bubbles()[1]).toBe(before);
  });

  it("someone else's message still arrives as a new row", () => {
    let list = [earlier];
    render(list);
    list = settleEcho(list, msg({ id: "theirs-1", body: "yo", sender_id: THEM }), ME);
    render(list);
    expect(bubbles()).toHaveLength(2);
    expect(rowKey(list[1])).toBe("theirs-1");
  });

  it("rows that were never stand-ins are keyed by their id", () => {
    expect(rowKey(earlier)).toBe("old-1");
  });
});

/** JSX cannot be run here, so this one reads the source — comments stripped. */
describe("the thread keys its rows by rowKey", () => {
  const src = readFileSync("src/components/messages/RealChatView.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("the message row's key is rowKey(m), not m.id", () => {
    // The row is wrapped in MemoRow (see chat-row-memo), which carries the key.
    const row = src.match(/messages\.map\(\(m, i\) => \(\s*<MemoRow key=\{([^}]+\)?)\}/);
    expect(row?.[1]).toBe("rowKey(m)");
  });
});

describe("settling twice is free", () => {
  it("the RPC returning after the echo already replaced the stand-in hands back the same list", () => {
    const afterEcho = settleEcho([earlier, temp], real, ME);
    expect(settleSent(afterEcho, temp.id, real)).toBe(afterEcho);
  });
});
