// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { GateCard } from "@/components/auth/GateCard";

/** The invite wall as a ticket: what a right code, a wrong one and no code get (29 Dec 2026). */
let host: HTMLElement;
let root: Root;
let answer: { ok: boolean; error?: string };
let asked: string[];
beforeEach(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  asked = [];
  vi.stubGlobal("fetch", async (url: string, init: { body?: string }) => {
    if (url !== "/api/gate") return { ok: false };
    asked.push(JSON.parse(init.body!).code);
    return { ok: answer.ok, json: async () => ({ error: answer.error }) };
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(GateCard)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const ticket = () => host.querySelector("[data-ticket]")!;
const next = () => host.querySelector('button[type="submit"]') as HTMLButtonElement;
async function type(value: string) {
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const send = () => act(async () => next().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

describe("the invite ticket", () => {
  it("a wrong code says so on the ticket, until it is typed again", async () => {
    answer = { ok: false, error: "We don't know that code. Check the spelling." };
    await type("hypetset");
    await send();
    expect(ticket().getAttribute("data-ticket")).toBe("bad");
    expect(ticket().querySelector('[role="alert"]')!.textContent).toBe(answer.error);
    await type("hypetes");
    expect(ticket().getAttribute("data-ticket")).toBe("");
    expect(next().disabled).toBe(false);
  });

  it("a right one says welcome, and is sent once however often it is pressed", async () => {
    vi.useFakeTimers();
    answer = { ok: true };
    await type("HYPETEST");
    await send();
    expect(ticket().textContent).toContain("You're in. Welcome.");
    await send();
    expect(asked).toEqual(["HYPETEST"]);
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("without a code there is the waitlist, and sign-in for a member", async () => {
    expect(next().disabled).toBe(true);
    const links = [...host.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toContainEqual(["Join the waitlist", "https://hypefy.chat"]);
    expect(links).toContainEqual(["I'm a member", "/signin"]);
  });
});
