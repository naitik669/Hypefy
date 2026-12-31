// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { Postcard } from "@/components/auth/flow/Postcard";
import { POSTCARD_ROOM, POSTCARD_SMALL } from "@hypefy/core/signup-flow";

/**
 * The pictures on the sign-up and sign-in screens. They were taken off once
 * and the screens read as empty (his words, 31 Dec 2026), and the email's
 * picture sat where the keyboard covered it.
 */
const strip = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/^import [\s\S]*?;$/gm, "");
const CARDS = ["src/components/auth/AuthCard.tsx", "apps/mobile/src/auth/AuthCard.tsx"];
/** One screen's JSX: back from its title to where its FlowScreen opens. */
const screen = (src: string, title: string) => {
  const at = src.indexOf(`<Title>${title}</Title>`);
  expect(at, title).toBeGreaterThan(0);
  return src.slice(src.lastIndexOf("<FlowScreen", at), src.indexOf("</FlowScreen>", at));
};

describe("the photos", () => {
  it("are behind the name page and the sign-in page, on both clients", () => {
    for (const p of CARDS) for (const title of ["Claim your name.", "Welcome back."]) expect(screen(strip(p), title), `${p} ${title}`).toContain("top={<WallTop />}");
  });

  it("sign-in does not open the keyboard over them", () => {
    for (const p of CARDS) expect(screen(strip(p), "Welcome back."), p).not.toContain("autoFocus");
  });

  it("the password page is the person's own, on both clients", () => {
    for (const p of CARDS) {
      const page = screen(strip(p), "Your password.");
      expect(page, p).toMatch(/<PersonPhoto person=\{person\}/);
      expect(page, p).toMatch(/personPictures\(person\)|top=\{personBanner\(person\)\}/);
    }
  });
});

describe("the email's picture", () => {
  it("is above the code boxes on every screen that emails a code, so the keyboard can't cover it", () => {
    for (const p of ["src/components/auth/CodeScreen.tsx", "apps/mobile/app/check-email.tsx", "src/components/auth/Verify2faCard.tsx", "apps/mobile/app/verify-2fa.tsx"]) {
      const page = strip(p);
      const [picture, boxes] = [page.indexOf("<Postcard "), page.indexOf("<CodeBoxes")];
      expect(picture, p).toBeGreaterThan(0);
      expect(picture, p).toBeLessThan(boxes);
    }
  });

  it("belongs to the emailed code only, not an authenticator's", () => {
    for (const p of ["src/components/auth/Verify2faCard.tsx", "apps/mobile/app/verify-2fa.tsx"]) {
      expect(strip(p), p).toMatch(/\{mode === "email" \? \(\s*<\w+ [^>]*>\s*<Postcard /);
      expect(strip(p).split("<Postcard "), p).toHaveLength(2);
      expect(strip(p), p).toMatch(/pictured && person && <PersonPhoto /);
    }
  });

  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let root: Root | undefined;
  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    vi.unstubAllGlobals();
  });

  it("shrinks while the keyboard is up, and comes back", async () => {
    const view = Object.assign(new EventTarget(), { height: 892 });
    vi.stubGlobal("visualViewport", view);
    const host = document.createElement("div");
    root = createRoot(host);
    await act(async () => root!.render(createElement(Postcard, { name: "maya", digits: 0, done: false })));
    const small = () => host.querySelector("[data-postcard]")!.hasAttribute("data-small");
    const room = (height: number) => act(async () => {
      view.height = height;
      view.dispatchEvent(new Event("resize"));
    });
    expect(small()).toBe(false);
    await room(560);
    expect(small()).toBe(true);
    await room(892);
    expect(small()).toBe(false);
  });

  it("shrinks by the same share on both clients", () => {
    expect(POSTCARD_ROOM).toBe(640);
    expect(readFileSync("src/components/auth/flow/postcard.css", "utf8")).toMatch(new RegExp(`\\.postcard\\[data-small\\] \\{ zoom: ${String(POSTCARD_SMALL).replace(/^0/, "")}; \\}`));
    const phone = strip("apps/mobile/src/auth/flow/Postcard.tsx");
    expect(phone).toMatch(/\(typing \|\| height < POSTCARD_ROOM \? POSTCARD_SMALL : 1\)/);
    expect(phone).toMatch(/"keyboardDidShow", \(\) => setUp\(true\)/);
    expect(phone).toMatch(/"keyboardDidHide", \(\) => setUp\(false\)/);
  });
});
