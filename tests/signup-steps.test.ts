// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { likeYou } from "@hypefy/core/first-people";
import { INTERESTS, PROFILE_TAGS } from "@hypefy/core/profile";
import {
  FIRST_INTERESTS,
  FIRST_TAGS,
  cleanCode,
  cleanUsername,
  codeBoxes,
  helloName,
  pastedCode,
  countdown,
  chipsToShow,
  followedWords,
  nextPerson,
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

  it("shows a few chips and whatever is picked, until all are asked for", () => {
    expect(chipsToShow(["a", "b", "c", "d"], ["c", "a"], [], false)).toEqual(["c", "a"]);
    expect(chipsToShow(["a", "b", "c", "d"], ["c", "a"], ["a", "d"], false)).toEqual(["c", "a", "d"]);
    expect(chipsToShow(["a", "b", "c", "d"], ["c", "a"], ["d"], true)).toEqual(["c", "a", "b", "d"]);
    // The ones it opens with are real answers, spelled as the database takes them.
    for (const t of FIRST_TAGS) expect(PROFILE_TAGS).toContain(t);
    for (const t of FIRST_INTERESTS) expect(INTERESTS).toContain(t);
  });

  it("says how many are followed, and whose card is next", () => {
    expect(followedWords(0)).toBe("Follow a few so Home isn't empty.");
    expect(followedWords(2)).toBe("2 followed. Three makes a good Home.");
    expect(followedWords(3)).toBe("3 followed. Keep going, or head Home.");
    expect(nextPerson(["a", "b", "c"], 0, new Set())).toBe(1);
    expect(nextPerson(["a", "b", "c"], 0, new Set(["b"]))).toBe(2);
    expect(nextPerson(["a", "b", "c"], 2, new Set(["b"]))).toBe(-1);
  });

  it("a reason to follow comes only from what both profiles show", () => {
    expect(likeYou(["Creator"], ["Artist", "Creator"])).toBe("A creator, like you");
    expect(likeYou(["Artist"], ["Artist"])).toBe("An artist, like you");
    expect(likeYou(["Artist"], ["Creator"])).toBeNull();
    expect(likeYou(["Artist"], null)).toBeNull();
  });

  it("stops at its limit, and swaps when only one fits", () => {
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

  it("does not offer names near the last one typed", async () => {
    live.taken.add("maya");
    await open();
    await type(name(), "maya");
    await vi.waitFor(() => expect(button("@heymaya")).toBeTruthy());
    await type(name(), "zq");
    expect(host.querySelector("[data-ideas]")).toBeNull();
  });

  it("says what a name can be when something typed was left out", async () => {
    await open();
    await type(name(), "@Maya");
    await vi.waitFor(() => expect(text()).toContain("It's yours if you want it."));
    await type(name(), "Maya Rao!");
    expect(name().value).toBe("@mayarao");
    expect(text()).toContain("Letters, numbers, dots and underscores.");
    // The next letter does not take the words away.
    await type(name(), "mayaraoo");
    expect(text()).toContain("Letters, numbers, dots and underscores.");
    await type(name(), "");
    expect(text()).not.toContain("Letters, numbers, dots and underscores.");
  });

  it("does not go on with a taken name, and offers free ones that work", async () => {
    live.taken.add("maya");
    live.taken.add("maya.x");
    await open();
    await type(name(), "maya");
    await vi.waitFor(() => expect(text()).toContain("Someone has @maya. Try one of these."));
    expect(button("Next").disabled).toBe(true);
    // Lime is for a name they can have.
    expect(host.querySelector("[data-claimed]")).toBeNull();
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
    expect(text()).not.toContain("yours if you want it");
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

  it("signs a member in, when the email had an account all along", async () => {
    vi.resetModules();
    const { mailMember, isMember } = await import("@hypefy/core/member-code");
    await mailMember({ signInWithOtp: async () => Promise.reject(new Error("offline")) }, " Maya@example.test ");
    expect(isMember("maya@example.test")).toBe(true);
    expect(isMember("else@example.test")).toBe(false);
    vi.useFakeTimers();
    await open();
    for (let i = 0; i <= 30; i++) await act(async () => vi.advanceTimersByTime(1000));
    await press("Send again");
    // The sign-up kind sends a member nothing.
    expect(live.calls).toEqual([["otp", { email: "maya@example.test", options: { shouldCreateUser: false } }]]);
    await type(field(), "123456");
    // Never offered a new profile over the one they have.
    expect(text()).not.toContain("Make your profile");
    expect(text()).toContain("This email already has an account. You're back in it.");
    expect(button("Go to Home")).toBeTruthy();
    // Not theirs, so the card stops saying it is saved for them.
    expect(text()).not.toContain("Saved for you");
    vi.resetModules();
  });

  it("sends the digits, and says so when they are wrong", async () => {
    live.codeError = { code: "otp_expired", message: "Token has expired or is invalid" };
    await open();
    expect(button("Verify")).toBeUndefined();
    // Nothing to press: the sixth digit sends them.
    await type(field(), "123 456");
    expect(live.calls).toEqual([["verify", { email: "maya@example.test", token: "123456", type: "email" }]]);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("That code isn't right. Try the newest email.");
    // Emptied: no ticks for a wrong code, and the right one can just be typed.
    expect(field().value).toBe("");
    expect(host.querySelectorAll(".postcard-tick")).toHaveLength(0);
    live.codeError = null;
    await type(field(), "654321");
    expect(live.calls[1]).toEqual(["verify", { email: "maya@example.test", token: "654321", type: "email" }]);
    expect(text()).toContain("Email confirmed.");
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

describe("making the profile on its card", () => {
  const BLANK = { displayName: "Maya", username: "maya", avatarHue: 280, avatarUrl: null, bannerUrl: null, bio: "", link: "", tags: [], interests: [], pronouns: null };
  async function open(over = {}) {
    const { SetupStepper } = await import("@/components/onboarding/SetupStepper");
    await act(async () => root.render(createElement(SetupStepper, { userId: "me", initial: { ...BLANK, ...over } })));
  }
  const field = (label: string) =>
    [...host.querySelectorAll("input, textarea")].find(
      (el) => el.getAttribute("aria-label") === label || host.querySelector(`label[for="${el.id}"]`)?.textContent === label,
    ) as HTMLInputElement;

  it("keeps what was typed through a reload, for the same account, until it is saved", async () => {
    await open({ displayName: "" });
    await type(field("Name"), "Maya Rao");
    await act(async () => root.unmount());
    root = createRoot(host);
    await open({ displayName: "" });
    expect(field("Name").value).toBe("Maya Rao");
    localStorage.setItem("hypefy_profile_draft", localStorage.getItem("hypefy_profile_draft")!.replace('"me"', '"else"'));
    await act(async () => root.unmount());
    root = createRoot(host);
    await open({ displayName: "" });
    expect(field("Name").value).toBe("");
  });

  it("changes the username in place, or keeps the one they had", async () => {
    await open();
    expect(field("Username")).toBeUndefined();
    await press("Change username");
    await type(field("New username"), "maya.film");
    await vi.waitFor(() => expect(button("Use @maya.film").disabled).toBe(false));
    await press("Keep @maya");
    expect(text()).toContain("@maya");
    expect(text()).not.toContain("maya.film");
    await press("Change username");
    await type(field("New username"), "maya.film");
    await vi.waitFor(() => expect(button("Use @maya.film").disabled).toBe(false));
    await press("Use @maya.film");
    expect(field("New username")).toBeUndefined();
    expect(text()).toContain("@maya.film");
    expect(button("Next").disabled).toBe(false);
  });

  it("opens the field by itself when their name went to someone else, with nothing to keep", async () => {
    live.taken.add("maya");
    await open();
    await vi.waitFor(() => expect(field("Username")).toBeTruthy());
    expect(button("Keep")).toBeUndefined();
    expect(button("Pick a username").disabled).toBe(true);
    await press("@heymaya");
    await vi.waitFor(() => expect(button("Next").disabled).toBe(false));
  });

  it("holds Next at a link that is not one, and says why", async () => {
    await open();
    await vi.waitFor(() => expect(button("Next").disabled).toBe(false));
    await press("Add a linkOptional");
    await type(field("Link"), "maya");
    await submitForm();
    expect(text()).toContain("web address");
    expect(text()).toContain("Make your profile.");
    await type(field("Link"), "maya.com");
    await submitForm();
    expect(text()).toContain("More about you.");
  });

  it("chips: three at most, one pronoun, and the button says when there is nothing to save", async () => {
    await open();
    await vi.waitFor(() => expect(button("Next").disabled).toBe(false));
    await submitForm();
    expect(button("Skip for now")).toBeTruthy();
    for (const c of ["Creator", "Artist", "Student"]) await press(c);
    expect(text()).toContain("3 of 3");
    await press("See all 14");
    await press("See all");
    expect(button("Writer").disabled).toBe(true);
    await press("Fitness");
    await press("Music");
    await press("Music");
    // A picked tile is filled with its own colour; one put back is plain again.
    expect(button("Fitness").getAttribute("aria-pressed")).toBe("true");
    expect(button("Fitness").style.background).toBe("rgb(156, 201, 255)");
    expect(button("Music").getAttribute("aria-pressed")).toBe("false");
    expect(button("Music").style.background).toBe("rgb(31, 31, 31)");
    await press("she/her");
    await press("they/them");
    expect(button("she/her").getAttribute("aria-pressed")).toBe("false");
    expect(button("they/them").getAttribute("aria-pressed")).toBe("true");
    expect(button("Next")).toBeTruthy();
  });
  const submitForm = () => act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
});

describe("finding people", () => {
  const person = (id: string, name: string) => ({
    id, display_name: name, username: id, avatar_hue: 1, avatar_url: null, bio: null, profile_tags: null, photos: [], why: null,
  });
  async function open(people = [person("a", "Maya"), person("b", "Jay")]) {
    const { FollowSuggestions } = await import("@/components/onboarding/FollowSuggestions");
    await act(async () => root.render(createElement(FollowSuggestions, { people })));
  }
  const shown = () => host.querySelector("[data-person]")!.getAttribute("data-person");

  it("either answer brings the next person, and only Follow follows", async () => {
    await open([person("a", "Maya"), person("b", "Jay"), person("c", "Nia")]);
    await press("Not now");
    expect(shown()).toBe("b");
    expect(live.calls).toEqual([]);
    await press("Follow");
    expect(shown()).toBe("c");
    expect(live.calls).toEqual([["follow_user", { p_target: "b" }]]);
    expect(text()).toContain("1 followed. Three makes a good Home.");
    expect(button("Done")).toBeTruthy();
  });

  it("someone with no photo is shown by their posts, and with neither, by name on paper", async () => {
    const maya = { ...person("a", "Maya Rao"), photos: ["https://x.co/1.jpg", "https://x.co/2.jpg"], why: "An artist, like you" };
    await open([maya, { ...person("b", "Jay Dsouza"), profile_tags: ["Musician"], bio: "loud" }, { ...person("c", "Nia"), avatar_url: "https://x.co/n.jpg", photos: ["https://x.co/3.jpg"] }] as never);
    const card = () => host.querySelector("[data-person]")!;
    const drawn = () => [card().querySelector("[data-picture]")!.getAttribute("data-picture"), [...card().querySelectorAll("img")].map((i) => i.getAttribute("src"))];
    expect(drawn()).toEqual(["posts", ["https://x.co/1.jpg", "https://x.co/2.jpg"]]);
    expect(card().textContent).toContain("An artist, like you");
    await press("Not now");
    expect(drawn()).toEqual(["paper", []]);
    for (const words of ["Jay", "Dsouza", "loud", "Musician"]) expect(card().textContent).toContain(words);
    // Their profile picture too: with no photo of them, the one Hypefy gives them.
    expect(card().querySelector("[data-pfp]")!.textContent).toBe("J");
    await press("Not now");
    expect(drawn()).toEqual(["photo", ["https://x.co/n.jpg", "https://x.co/3.jpg"]]);
  });

  it("Undo takes the follow back and shows them again", async () => {
    await open();
    await press("Follow");
    expect(text()).toContain("Following Maya");
    await press("Undo");
    expect(live.calls).toEqual([["follow_user", { p_target: "a" }], ["unfollow_user", { p_target: "a" }]]);
    expect(shown()).toBe("a");
    expect(button("Undo")).toBeUndefined();
    expect(button("Skip for now")).toBeTruthy();
  });

  it("a follow that did not go through brings them back and says so", async () => {
    live.followError = { message: "no" };
    await open();
    await press("Follow");
    expect(shown()).toBe("a");
    expect(button("Undo")).toBeUndefined();
    expect(button("Skip for now")).toBeTruthy();
    expect(live.calls).toContainEqual(["toast", "Couldn't follow Maya. Try again."]);
  });

  it("the last answer goes on, once that follow is in", async () => {
    await open([person("a", "Maya")]);
    await press("Follow");
    expect(live.calls).toEqual([["follow_user", { p_target: "a" }], ["push", "/onboarding/arrive"]]);
  });

  it("passing on the last one goes on too", async () => {
    await open([person("a", "Maya")]);
    await press("Not now");
    expect(live.calls).toEqual([["push", "/onboarding/arrive"]]);
  });

  it("a last follow that failed stays", async () => {
    live.followError = { message: "no" };
    await open([person("a", "Maya")]);
    await press("Follow");
    expect(live.calls.map((c) => c[0])).not.toContain("push");
    expect(button("Follow").disabled).toBe(false);
  });

  it("can be skipped", async () => {
    await open();
    await press("Skip for now");
    expect(live.calls).toEqual([["push", "/onboarding/arrive"]]);
  });
});
