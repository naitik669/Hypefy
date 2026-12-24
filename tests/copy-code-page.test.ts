// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { isOpenPath } from "@/lib/invite-gate";

/** public/copy-code.html, which "Copy code" in our emails opens: its own script, run. */
const html = readFileSync("public/copy-code.html", "utf8");
const [, script] = html.match(/<script>([\s\S]*)<\/script>/)!;
const $ = (id: string) => document.getElementById(id)!;
let copied: string[];

function open(hash: string, allowed = true) {
  document.body.innerHTML = html.match(/<body>([\s\S]*)<script>/)![1];
  history.replaceState(null, "", "/copy-code.html" + hash);
  copied = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: (t: string) => (allowed ? (copied.push(t), Promise.resolve()) : Promise.reject(new Error("no"))) },
  });
  new Function(script)();
  return vi.waitFor(() => Promise.resolve());
}

beforeEach(() => vi.restoreAllMocks());

describe("Copy code, from the email", () => {
  it("copies the code, and leaves none of it in the address", async () => {
    await open("#482103");
    expect(copied).toEqual(["482103"]);
    expect($("title").textContent).toBe("Copied");
    expect(location.href).not.toContain("482103");
  });

  it("asks for a tap where the browser wants one", async () => {
    await open("#482103", false);
    expect($("title").textContent).toBe("Your code");
    expect($("copy").hidden).toBe(false);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void copied.push(t) } });
    $("copy").click();
    await vi.waitFor(() => expect($("title").textContent).toBe("Copied"));
    expect(copied).toEqual(["482103"]);
  });

  it.each(["", "#", "#hello", "#12345", "#<b>482103</b>"])("shows and copies nothing for %s", async (hash) => {
    await open(hash);
    expect(copied).toEqual([]);
    expect($("code").hidden).toBe(true);
    expect($("copy").hidden).toBe(true);
  });

  it("opens for someone with no invite pass, and loads nothing else", () => {
    expect(isOpenPath("/copy-code.html")).toBe(true);
    expect(html).not.toMatch(/\ssrc=|<link|fetch\(|@import|url\(/);
  });
});
