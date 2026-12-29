// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  cleanCode,
  cleanUsername,
  codeBoxes,
  helloName,
  pastedCode,
  countdown,
  matchOptions,
  profileMissing,
  signupLink,
  SIGNUP_STEPS,
  stepNumber,
  togglePick,
  usernameIdeas,
  inboxFor,
} from "@hypefy/core/signup-flow";

/** The new sign-up (23 Dec 2026): its rules, then its pages, driven. */

const live = vi.hoisted(() => ({
  calls: [] as [string, unknown][],
  taken: new Set<string>(),
  checkFails: false,
  sendError: null as { message: string } | null,
  codeError: null as { code?: string; message: string } | null,
  sessionEmail: null as string | null,
  followError: null as { message: string } | null,
  linkError: null as { message: string } | null,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: (to: string) => live.calls.push(["push", to]), replace() {}, refresh() {}, back() {} }),
  redirect: (to: string) => live.calls.push(["redirect", to]),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/native", () => ({ isNative: () => false }));
vi.mock("@/lib/native-auth", () => ({ startNativeGoogleSignIn: async () => null }));
vi.mock("@/lib/haptics", () => ({ haptics: { tap() {}, select() {}, success() {} } }));
vi.mock("@/lib/e2ee/vault", () => ({ confirmRecovery: async () => true, ensureEncryption: async () => ({ state: "none" }) }));
vi.mock("@/components/e2ee/RecoveryCodeScreen", () => ({ RecoveryCodeScreen: () => null }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => (m: string) => live.calls.push(["toast", m]) }));

const client = () => ({
  from: (table: string) => ({
    select: () => ({
      in: async (_c: string, names: string[]) =>
        live.checkFails
          ? { data: null, error: { message: "offline" } }
          : { data: names.filter((n) => live.taken.has(n)).map((n) => ({ id: "other", username: n })), error: null },
    }),
    update: (row: unknown) => {
      live.calls.push([`update ${table}`, row]);
      return { eq: async () => ({ error: null }) };
    },
    insert: async (row: unknown) => {
      live.calls.push([`insert ${table}`, row]);
      return { error: live.linkError };
    },
  }),
  rpc: async (name: string, args: unknown) => {
    live.calls.push([name, args]);
    return { data: null, error: live.followError };
  },
  auth: {
    getUser: async () => ({ data: { user: { id: "me" } } }),
    getSession: async () => ({ data: { session: live.sessionEmail ? { user: { email: live.sessionEmail } } : null } }),
    verifyOtp: async (a: unknown) => {
      live.calls.push(["verify", a]);
      return { error: live.codeError };
    },
    resend: async (a: { type: string; email: string }) => {
      live.calls.push(["resend", { type: a.type, email: a.email }]);
      return { error: live.sendError };
    },
    signInWithOtp: async (a: unknown) => {
      live.calls.push(["otp", a]);
      return { error: live.sendError };
    },
  },
});
vi.mock("@/lib/supabase/client", () => ({ createClient: () => client() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client() }));

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.scrollTo = () => {};
  localStorage.clear();
  Object.assign(live, { checkFails: false, codeError: null, sendError: null, sessionEmail: null, followError: null, linkError: null });
  live.calls.length = 0;
  live.taken.clear();
  window.history.replaceState(null, "", "/signup");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const button = (words: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === words || b.getAttribute("aria-label") === words)!;
const press = (words: string) => act(async () => button(words).click());
async function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const text = () => host.textContent ?? "";

describe("the rules", () => {
  it("counts six steps, in the order he set", () => {
    expect([...SIGNUP_STEPS]).toEqual(["claim", "account", "verify", "profile", "about", "people"]);
    expect(stepNumber("claim")).toBe(1);
    expect(stepNumber("people")).toBe(6);
  });

  it("keeps only what a username may hold", () => {
    expect(cleanUsername("@Maya Rao!")).toBe("mayarao");
    expect(cleanUsername("a".repeat(30))).toHaveLength(20);
  });

  it("offers names near the one typed, and only ones that are allowed", () => {
    expect(usernameIdeas("maya").slice(0, 3)).toEqual(["maya.x", "heymaya", "itsmaya"]);
    expect(usernameIdeas("m")).toEqual([]);
    for (const idea of usernameIdeas("a".repeat(20))) expect(idea.length).toBeLessThanOrEqual(20);
  });

  it("draws six boxes and stops at six digits, however many are typed", () => {
    expect(codeBoxes("12")).toEqual(["1", "2", "", "", "", ""]);
    let typed = "";
    for (const key of "3255552554") typed = cleanCode(typed + key);
    expect(typed).toBe("325555");
    expect(codeBoxes(typed)).toHaveLength(6);
    expect(cleanCode(" 123-456 ")).toBe("123456");
    expect(countdown(24)).toBe("0:24");
    expect(countdown(5)).toBe("0:05");
  });

  it("finds the code in whatever was copied", () => {
    for (const copied of ["482103", " 482 103 ", "4\n8\n2\n1\n0\n3", "482103 is your Hypefy code. It runs out in 10 minutes.", "482-103"]) {
      expect(pastedCode(copied), copied).toBe("482103");
    }
    // Longer than a code is not a code: a phone number, say.
    for (const other of ["", "hello", "7", "https://hypefy.chat", "15337932", "98765 43210"]) expect(pastedCode(other), other).toBeNull();
  });

  it("says hello with a short name whole and a long one's first word", () => {
    expect(helloName("Maya Rao")).toBe("Maya Rao");
    expect(helloName("Naitik Kushwaha")).toBe("Naitik");
    expect(helloName("Dr Venkataramanan")).toBe("Dr Venkataramanan");
  });

  it("needs a name and a username, and nothing else", () => {
    expect(profileMissing({ displayName: " ", usernameReady: true })).toBe("Add your name");
    expect(profileMissing({ displayName: "Maya", usernameReady: false })).toBe("Pick a username");
    expect(profileMissing({ displayName: "Maya", usernameReady: true })).toBeNull();
  });

  it("takes a web address as a link and refuses anything else", () => {
    expect(signupLink("  ")).toEqual({ ok: true, link: null });
    expect(signupLink("www.maya.com/art")).toEqual({ ok: true, link: { label: "maya.com", url: "https://www.maya.com/art" } });
    expect(signupLink("maya")).toEqual({ ok: false });
    expect(signupLink("javascript:alert(1)")).toEqual({ ok: false });
  });

  it("searches a dropdown, stops at its limit, and swaps when only one fits", () => {
    expect(matchOptions(["Photographer", "Artist"], " PHO")).toEqual(["Photographer"]);
    expect(togglePick(["a", "b", "c"], "d", 3)).toEqual(["a", "b", "c"]);
    expect(togglePick(["a", "b"], "a", 3)).toEqual(["b"]);
    expect(togglePick(["she/her"], "they/them", 1)).toEqual(["they/them"]);
  });
});

describe("claiming a name", () => {
  async function open() {
    const { AuthCard } = await import("@/components/auth/AuthCard");
    await act(async () => root.render(createElement(AuthCard, { mode: "signup" } as never)));
  }
  const name = () => host.querySelector("input") as HTMLInputElement;

  it("does not go on with a taken name, and offers free ones that work", async () => {
    live.taken.add("maya");
    live.taken.add("maya.x");
    await open();
    await type(name(), "maya");
    await vi.waitFor(() => expect(text()).toContain("@maya is taken."));
    expect(button("Next").disabled).toBe(true);
    // One of the ideas is taken as well, so it is not offered.
    expect(button("@maya.x")).toBeUndefined();
    await press("@heymaya");
    await vi.waitFor(() => expect(button("Next").disabled).toBe(false));
  });

  it("does not call a name free when the check could not be made", async () => {
    live.checkFails = true;
    await open();
    await type(name(), "maya");
    await vi.waitFor(() => expect(text()).toContain("Couldn't check that name."));
    expect(text()).not.toContain("is free");
    live.checkFails = false;
    await press("Check again");
    await vi.waitFor(() => expect(button("Next").disabled).toBe(false));
    expect(text()).toContain("Claim your name.");
  });

  it("Phone says it is not open, and leads back to the name, not past it", async () => {
    await open();
    await type(name(), "maya");
    await vi.waitFor(() => expect(button("Next").disabled).toBe(false));
    await press("PhoneSoon");
    expect(text()).toContain("Phone numbers are coming soon");
    const back = button("Use a username");
    await press("Use a username");
    expect(text()).toContain("Claim your name.");
    // Reused as Next, the button became a submit during its own tap and a real
    // browser sent the form. act() hides that, so hold the cause instead.
    expect(button("Next")).not.toBe(back);
  });

  it("the browser's Back returns to the name, still filled in", async () => {
    await open();
    await type(name(), "maya");
    await vi.waitFor(() => expect(button("Next").disabled).toBe(false));
    await press("Next");
    expect(text()).toContain("Now your account");
    const { readClaimedName } = await import("@/lib/claimed-name");
    expect(readClaimedName()).toBe("maya");
    await act(async () => window.history.back());
    await vi.waitFor(() => expect(text()).toContain("Claim your name."));
    expect(name().value).toBe("@maya");
  });

  it("a claimed name is forgotten after a day", async () => {
    const { keepClaimedName, readClaimedName } = await import("@/lib/claimed-name");
    keepClaimedName("maya");
    vi.useFakeTimers({ now: Date.now() + 25 * 60 * 60 * 1000 });
    expect(readClaimedName()).toBe("");
  });
});

describe("the code page", () => {
  async function open(kind: "signup" | "signin" = "signup") {
    const { CodeScreen } = await import("@/components/auth/CodeScreen");
    await act(async () => root.render(createElement(CodeScreen, { email: "maya@example.test", kind })));
  }
  const field = () => host.querySelector("input") as HTMLInputElement;
  const submit = () => act(async () => field().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

  it("sends the digits, and says so when they are wrong", async () => {
    live.codeError = { code: "otp_expired", message: "Token has expired or is invalid" };
    await open();
    expect(button("Verify")).toBeUndefined();
    // Nothing to press: the sixth digit sends them.
    await type(field(), "123 456");
    expect([...host.querySelectorAll("[data-code-box]")].map((b) => b.textContent).join("")).toBe("123456");
    expect(live.calls).toEqual([["verify", { email: "maya@example.test", token: "123456", type: "email" }]]);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("That code isn't right. Try the newest email.");
  });

  it("a refused code can be sent again from the button", async () => {
    live.codeError = { message: "Failed to fetch" };
    await open();
    await type(field(), "123456");
    await press("Verify");
    expect(live.calls.map((c) => c[0])).toEqual(["verify", "verify"]);
  });

  it("a right code in sign-up is stamped, once, before going on", async () => {
    await open();
    expect(host.querySelectorAll(".postcard-tick")).toHaveLength(0);
    await type(field(), "123456");
    expect(host.querySelectorAll(".postcard-tick")).toHaveLength(6);
    expect(text()).toContain("That's it. Email confirmed.");
    expect(button("Make your profile")).toBeTruthy();
    await type(field(), "654321");
    expect(live.calls).toHaveLength(1);
  });

  it("offers the inbox of the big mail services only", () => {
    expect(inboxFor("a@Gmail.com")).toBe("https://mail.google.com/mail/");
    expect(inboxFor("a@hotmail.co.uk")).toBe("https://outlook.live.com/mail/");
    expect(inboxFor("a@yahoo.co.in")).toBe("https://mail.yahoo.com/");
    for (const other of ["a@school.edu", "a@notgmail.com", "a@gmail.com.evil.test", "gmail.com", ""]) expect(inboxFor(other), other).toBeNull();
  });

  it("does not send half a code", async () => {
    await open();
    await type(field(), "123");
    await submit();
    expect(live.calls).toEqual([]);
  });

  it("waits half a minute between emails, and sends the right kind", async () => {
    vi.useFakeTimers();
    await open();
    expect(button("Send again in 0:30").disabled).toBe(true);
    for (let i = 0; i < 30; i++) await act(async () => vi.advanceTimersByTimeAsync(1000));
    await press("Send again");
    expect(live.calls).toEqual([["resend", { type: "signup", email: "maya@example.test" }]]);
    expect(button("Send again in 0:30").disabled).toBe(true);
  });

  it("one that just went out is not an error: use it, and wait what is left", async () => {
    vi.useFakeTimers();
    await open();
    for (let i = 0; i < 30; i++) await act(async () => vi.advanceTimersByTimeAsync(1000));
    live.sendError = { message: "For security purposes, you can only request this after 12 seconds." };
    await press("Send again");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(text()).toContain("We just sent one. Use the newest email.");
    expect(button("Send again in 0:12").disabled).toBe(true);
  });

  it("tells everyone the same thing, registered or not", async () => {
    await open();
    expect(text()).toContain("Been here before? Sign in");
    expect(text()).not.toMatch(/already/i);
  });
});

describe("saving the profile", () => {
  const FORM = {
    displayName: " Maya ",
    username: "Maya",
    bio: "",
    profileTags: ["Artist"],
    avatarHue: 10,
    avatarUrl: null,
    bannerUrl: "https://x.test/banner.jpg",
    pronouns: "she/her",
    interests: [],
    link: "maya.com",
  };

  it("stores everything the two pages asked for, then goes to people", async () => {
    const { saveProfile } = await import("@/app/setup-profile/actions");
    await saveProfile(FORM as never);
    expect(live.calls.map((c) => c[0])).toEqual(["update profiles", "insert profile_links", "redirect"]);
    expect(live.calls[0][1]).toMatchObject({
      username: "maya",
      display_name: "Maya",
      bio: null,
      profile_tags: ["Artist"],
      pronouns: "she/her",
      banner_url: "https://x.test/banner.jpg",
      profile_completed: true,
    });
    expect(live.calls[1][1]).toEqual({ user_id: "me", label: "maya.com", url: "https://maya.com/", position: 0 });
    expect(live.calls[2][1]).toBe("/onboarding/follow");
  });

  it("refuses a bad link before saving anything, and adds none when it is empty", async () => {
    const { saveProfile } = await import("@/app/setup-profile/actions");
    expect((await saveProfile({ ...FORM, link: "maya" } as never))?.error).toMatch(/web address/);
    expect(live.calls).toEqual([]);
    await saveProfile({ ...FORM, link: "" } as never);
    expect(live.calls.map((c) => c[0])).toEqual(["update profiles", "redirect"]);
  });

  it("says when the link was not saved", async () => {
    live.linkError = { message: "no" };
    const { saveProfile } = await import("@/app/setup-profile/actions");
    expect((await saveProfile(FORM as never))?.error).toContain("the link isn't");
    expect(live.calls.map((c) => c[0])).not.toContain("redirect");
  });
});

describe("finding people", () => {
  const person = (id: string, name: string) => ({
    id, display_name: name, username: id, avatar_hue: 1, avatar_url: null, bio: null, profile_tags: null, photos: [],
  });
  async function open() {
    const { FollowSuggestions } = await import("@/components/onboarding/FollowSuggestions");
    await act(async () => root.render(createElement(FollowSuggestions, { people: [person("a", "Maya"), person("b", "Jay")] })));
  }
  const shown = () => host.querySelector("[data-person]")!.getAttribute("data-person");

  it("shows one at a time and follows the one shown", async () => {
    await open();
    expect(shown()).toBe("a");
    await press("Next person");
    expect(shown()).toBe("b");
    await press("Follow");
    expect(live.calls).toEqual([["follow_user", { p_target: "b" }]]);
    expect(button("Following")).toBeTruthy();
    expect(button("Next")).toBeTruthy();
    await press("Next person");
    expect(shown()).toBe("a");
  });

  it("takes the follow back when it did not go through", async () => {
    live.followError = { message: "no" };
    await open();
    await press("Follow");
    expect(button("Following")).toBeUndefined();
    expect(live.calls).toContainEqual(["toast", "Couldn't follow. Try again."]);
  });

  it("can be skipped", async () => {
    await open();
    await press("Skip for now");
    expect(live.calls).toEqual([["push", "/onboarding/arrive"]]);
  });
});
