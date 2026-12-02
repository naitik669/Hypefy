import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Picking several messages at once.
 *
 * Forwarding five used to be five hold-menus. The mode is entered from
 * the menu that was already there, which is where somebody looking for
 * it would look.
 */

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) =>
  s.replace(/^\s*\/\*[\s\S]*?\*\//gm, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const chat = read("src/components/messages/RealChatView.tsx");
const fwd = read("src/components/messages/ForwardSheet.tsx");

describe("being in the mode, or not", () => {
  it("not selecting and selecting nothing are different states", () => {
    // An empty set is still the mode. Unticking the last one should not
    // drop you out of what you are standing in.
    expect(chat).toContain("useState<ReadonlySet<string> | null>(null)");
    expect(chat).toContain("const selecting = picked !== null;");
  });

  it("the way in is the menu that already exists", () => {
    expect(chat).toContain('label="Select"');
    expect(chat).toContain("startSelecting(menu.msg)");
  });

  it("and the message you held is already picked", () => {
    // Entering the mode with nothing picked wastes the press that got
    // you here.
    expect(chat).toContain("setPicked(new Set([m.id]));");
  });

  it("while picking, a press ticks rather than opening the menu", () => {
    // A hold menu over a selection offers actions for one message in
    // the middle of choosing several.
    const fn = chat.slice(chat.indexOf("function onPressStart"));
    expect(fn.slice(0, 400)).toContain("if (selecting) {");
    expect(fn.slice(0, 400)).toContain("togglePicked(m.id);");
  });
});

describe("what you can do with them", () => {
  it("the bar takes the composer's place rather than sitting above it", () => {
    // There is nothing to type while picking, and a live box under a
    // selection invites typing into a thread that is not listening.
    expect(chat).toContain("{selecting && (");
    expect(chat).toContain("{picked.size} selected");
  });

  it("forwarding sends the run, in the order the thread shows it", () => {
    expect(chat).toContain("setForwardMany(pickedMessages())");
    expect(chat).toContain("messages.filter((m) => picked.has(m.id))");
  });

  it("one at a time, not all at once", () => {
    // Fired together, the server decides what order a conversation
    // happened in.
    expect(fwd).toContain("for (const one of sending) {");
    expect(fwd).toContain("await supabase.rpc(\"send_message\"");
  });

  it("and a failure half way names what stopped rather than counting", () => {
    // Changed with the picker (2 Dec): delivering to one person now
    // ANSWERS with the error instead of toasting it, because the sheet
    // sends to several people and the toast has to say which one it
    // stopped at. The error text is still what reaches the toast.
    const loop = fwd.slice(fwd.indexOf("for (const one of sending) {"));
    const failed = loop.slice(loop.indexOf("if (error) {"));
    expect(failed.slice(0, 300)).toContain("return { ok: false, error: error.message };");
    const send = fwd.slice(fwd.indexOf("async function send()"));
    expect(send).toContain("toast(`Couldn't send to ${name}: ${failed.error}`, \"error\");");
  });

  it("unsending asks first, and only about your own", () => {
    // Changed 2 Dec: the bar used to unsend each picked message at once
    // and stack an Undo toast per message. It now opens one confirmation
    // for the whole selection. Which messages count is tested by running
    // unsendable() in chat-unsend.test.ts; here, that the bar goes
    // through it and through the question rather than around them.
    const code = strip(chat);
    expect(code).toContain("onClick={() => askUnsend(pickedMessages())}");
    expect(code).toContain("disabled={unsendable(pickedMessages(), currentUserId).length === 0}");
    expect(code).not.toMatch(/\bunsend\(m\)/);
  });

  it("and forwarding nothing is not an error, it is nothing", () => {
    expect(fwd).toContain("const sending = msgs ?? (msg ? [msg] : []);");
    expect(fwd).toContain("if (!canSendForward(picked, busy) || sending.length === 0) return;");
  });
});

describe("the single-message path still works the simple way", () => {
  it("one message is still one prop", () => {
    // Every other caller forwards one thing and should not have to wrap
    // it in an array to do it.
    expect(chat).toContain("msg={forwardMsg}");
    expect(fwd).toContain("msg?: ForwardableMsg | null;");
    expect(fwd).toContain("msgs?: ForwardableMsg[];");
  });
});
