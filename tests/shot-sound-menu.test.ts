// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * The card the Shot's disc opens.
 *
 * The rail used to carry a three-dots button with the sound's disc directly
 * under it. They are one button now, and this is what it opens: the sound,
 * and the actions that need no confirming. The rest — block, and everything
 * an owner can do to their own Shot — is on the card's second page, which
 * its ⋯ turns to, with their full names and their confirmations.
 *
 * Driven rather than read: every dependency arrives as a prop, so a test can
 * press the buttons and see what was called.
 */

vi.mock("@/lib/music", () => ({ useIsPlaying: () => false }));

const TRACK = {
  id: "t1",
  title: "Nightcrawler",
  artist: "Moth Club",
  artwork: "https://example.test/a.jpg",
  preview: "https://example.test/a.mp3",
};

const spies = () => ({
  onClose: vi.fn(),
  onCopyLink: vi.fn(),
  onNotInterested: vi.fn(),
  onMute: vi.fn(),
  onReport: vi.fn(),
  onMore: vi.fn(),
  onToggleSave: vi.fn(),
});

/** What the reel puts on the second page; the card only shows it. */
const MORE = createElement("div", { "data-more-body": "" }, "Block Delete Archive");

let root: Root;
let host: HTMLDivElement;

async function mount(props: Record<string, unknown>) {
  const { ShotSoundMenu } = await import("@/components/shots/ShotSoundMenu");
  await act(async () =>
    root.render(
      createElement(ShotSoundMenu, {
        track: TRACK,
        open: true,
        isOwner: false,
        who: "@maya",
        more: MORE,
        ...spies(),
        ...props,
      } as never),
    ),
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const item = (name: string) => host.querySelector<HTMLElement>(`[aria-label="${name}"]`);
const card = () => host.querySelector<HTMLElement>("[data-shot-sound-menu]");

describe("the card the disc opens", () => {
  it("is not there at all until the disc is pressed", async () => {
    await mount({ open: false });
    expect(card()).toBeNull();
    // Not merely hidden: a menu left in the tree keeps taking taps meant for
    // the video under it, which is the bug the old caption block had.
    expect(host.textContent).toBe("");
  });

  it("names the sound, and carries it on to its own page", async () => {
    await mount({});
    expect(card()!.textContent).toContain("Nightcrawler");
    expect(card()!.textContent).toContain("Moth Club");
    const open = [...host.querySelectorAll("a")].find((a) => a.textContent === "Open sound");
    expect(open?.getAttribute("href")).toBe("/sound/t1");
  });

  it("gives every action a name a screen reader can say", async () => {
    await mount({});
    for (const name of ["Copy link", "Not interested", "Mute @maya", "Report Shot", "More options"])
      expect(item(name), name).toBeTruthy();
  });

  it("and writes the two that get confused on the glass itself", async () => {
    await mount({});
    // Mute and Report sit next to each other and are both one-shot decisions.
    // Told apart by an unlabelled glyph they are a coin flip.
    expect(item("Mute @maya")!.textContent).toContain("Mute");
    expect(item("Report Shot")!.textContent).toContain("Report");
  });

  it("runs the action it was asked for, and nothing else", async () => {
    const s = spies();
    await mount(s);
    await act(async () => item("Not interested")!.click());
    expect(s.onNotInterested).toHaveBeenCalledTimes(1);
    for (const [name, fn] of Object.entries(s))
      if (name !== "onNotInterested" && name !== "onClose")
        expect(fn, name).not.toHaveBeenCalled();
  });

  it("and takes itself away first, so the Shot is not left behind a card", async () => {
    const s = spies();
    await mount(s);
    for (const name of ["Copy link", "Not interested", "Mute @maya", "Report Shot"]) {
      s.onClose.mockClear();
      await act(async () => item(name)!.click());
      expect(s.onClose, name).toHaveBeenCalled();
    }
  });

  it("says Not interested in words that mean it, not Hide", async () => {
    await mount({});
    const b = item("Not interested")!;
    expect(b.textContent).toBe("Not for me");
    expect(card()!.textContent).not.toContain("Hide");
  });

  it("draws Mute as a person, not a speaker: in a card about a sound the speaker read as muting the sound", async () => {
    await mount({});
    const svg = item("Mute @maya")!.querySelector("svg")!;
    expect(svg.getAttribute("class")).toContain("lucide-user-minus");
    expect(svg.getAttribute("class")).not.toContain("volume");
  });

  it("puts Open sound in a grey squircle, not a lime pill", async () => {
    await mount({});
    const open = host.querySelector<HTMLElement>("[data-open-sound]")!;
    expect(open.className).toContain("rounded-[11px]");
    expect(open.className).toContain("bg-white/12");
    expect(open.className).not.toContain("rounded-full");
    expect(open.className).not.toContain("bg-accent");
  });

  it("draws no sound bookmark until it is known the sound may be kept", async () => {
    await mount({ saved: undefined });
    expect(host.querySelector("[data-save-sound]")).toBeNull();
  });

  it("and with one, says whether it is kept and keeps or drops it without closing", async () => {
    const s = spies();
    await mount({ ...s, saved: false });
    const b = host.querySelector<HTMLElement>("[data-save-sound]")!;
    expect(b.getAttribute("aria-checked")).toBe("false");
    await act(async () => b.click());
    expect(s.onToggleSave).toHaveBeenCalledTimes(1);
    expect(s.onClose).not.toHaveBeenCalled();
    await mount({ ...s, saved: true });
    expect(host.querySelector("[data-save-sound]")!.getAttribute("aria-checked")).toBe("true");
  });

  it("closes on a tap beside it", async () => {
    const s = spies();
    await mount(s);
    const scrim = [...host.querySelectorAll<HTMLElement>('[aria-label="Close"]')][0];
    await act(async () => scrim.click());
    expect(s.onClose).toHaveBeenCalled();
  });

  it("offers an owner nothing to do about themselves, but keeps their menu", async () => {
    await mount({ isOwner: true });
    for (const name of ["Not interested", "Mute @maya", "Report Shot"])
      expect(item(name), name).toBeNull();
    expect(item("Copy link")).toBeTruthy();
    expect(item("More options")).toBeTruthy();
  });

  it("turns to its second page on ⋯, in the same card, instead of closing", async () => {
    const s = spies();
    await mount(s);
    expect(host.querySelector("[data-more-body]")).toBeNull();
    await act(async () => item("More options")!.click());
    expect(s.onClose).not.toHaveBeenCalled();
    expect(s.onMore).toHaveBeenCalledTimes(1);
    expect(card()!.getAttribute("data-page")).toBe("more");
    expect(host.querySelector("[data-more-body]")).toBeTruthy();
    // The cross stays where the disc was on both pages.
    const cross = [...host.querySelectorAll<HTMLElement>('[aria-label="Close"]')].at(-1)!;
    expect(cross.parentElement).toBe(card());
  });

  it("and Back turns it back", async () => {
    await mount({});
    await act(async () => item("More options")!.click());
    const back = [...host.querySelectorAll("button")].find((b) => b.textContent === "Back")!;
    await act(async () => back.click());
    expect(card()!.getAttribute("data-page")).toBe("main");
    expect(host.querySelector("[data-more-body]")).toBeNull();
  });

  it("and opens on its first page every time, wherever it was left", async () => {
    vi.useFakeTimers();
    try {
      await mount({});
      await act(async () => item("More options")!.click());
      await mount({ open: false });
      await act(async () => {
        vi.advanceTimersByTime(400);
      });
      await mount({ open: true });
      expect(card()!.getAttribute("data-page")).toBe("main");
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds nothing that cannot be taken back", async () => {
    // Blocking, deleting, archiving: all behind ⋯, where they keep their
    // full names and their confirm step. An icon with no word on it is how
    // you delete your own Shot by accident.
    await mount({ isOwner: true });
    const owner = card()!.textContent ?? "";
    await mount({ isOwner: false });
    const viewer = card()!.textContent ?? "";
    for (const word of ["Block", "Delete", "Archive"]) {
      expect(owner, word).not.toContain(word);
      expect(viewer, word).not.toContain(word);
    }
  });
});

describe("where the reel wires it up", () => {
  const src = readFileSync("src/components/shots/ReelsFeed.tsx", "utf8").replace(/\r\n/g, "\n");
  /** Comments and imports strip first: both name the things asserted below. */
  const code = src.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/^import .*$/gm, "");

  it("the rail has no three-dots button of its own any more", () => {
    const rail = code.slice(
      code.indexOf('className="absolute bottom-3.5 right-2 z-30'),
      code.indexOf("{/* Author and caption"),
    );
    expect(rail.length).toBeGreaterThan(200);
    expect(rail).not.toContain("MoreHorizontal");
    expect(rail).toContain("<SoundBox");
  });

  /** The JSX the card's second page is given, owner's half and viewer's. */
  const more = code.slice(code.indexOf("more={"), code.indexOf("<ConfirmDialog"));
  const [owner, viewer] = more.split(") : (");

  it("the disc opens the card, and there are no separate sheets for ⋯ any more", () => {
    expect(code).toContain("onActivate={() => setSoundMenuOpen(true)}");
    expect(code).not.toContain("setViewerMenuOpen");
    expect(code).not.toContain("setOwnerMenuOpen");
    expect(owner.length).toBeGreaterThan(200);
    expect(viewer.length).toBeGreaterThan(200);
  });

  it("a viewer can still block, through its confirmation, and can report the account as well as the Shot", () => {
    expect(viewer).toContain("closeThen(() => setConfirmBlock(true))");
    expect(viewer).toContain("closeThen(() => setReportAccountOpen(true))");
    expect(code).toMatch(/reportAccountOpen && \(\s*<ReportSheet[\s\S]{0,80}targetType="profile"\s*targetId=\{reel\.user_id\}/);
  });

  it("an owner can still archive and delete, and Comments is a switch", () => {
    expect(owner).toContain("onClick={() => void archiveShot()}");
    expect(owner).toContain("onClick={deleteShot}");
    expect(owner).toMatch(/<MoreSwitch[\s\S]*?checked=\{!shotCommentsOff\}[\s\S]*?onChange=\{\(\) => void toggleShotComments\(\)\}/);
    expect(owner).not.toContain("setConfirmBlock");
  });

  it("flipping comments leaves the card open, since the switch has just moved", () => {
    const body = code.slice(code.indexOf("async function toggleShotComments"), code.indexOf("async function toggleShotShowcase"));
    expect(body).toContain("setShotCommentsOff(next)");
    expect(body).not.toContain("setSoundMenuOpen(false)");
  });
});

describe("a button in the rail", () => {
  /** Driven: it takes everything it needs as props. */
  async function rail(props: Record<string, unknown>) {
    const { RailButton } = await import("@/components/shots/ReelsFeed");
    await act(async () =>
      root.render(
        createElement(RailButton, {
          label: "Hype",
          onClick: () => {},
          children: createElement("svg"),
          ...props,
        } as never),
      ),
    );
    return host.querySelector("button")!;
  }

  it("writes the number and not the word", async () => {
    // The word used to sit under every icon — Hype, Comment, Share, Rehype,
    // Save, More — and six icon-and-word pairs were most of the right-hand
    // side of the video.
    const b = await rail({ count: "24.8K" });
    expect(b.textContent).toBe("24.8K");
    expect(b.textContent).not.toContain("Hype");
  });

  it("and writes nothing at all when there is no number", async () => {
    // A Shot nobody has hyped shows a star, not a zero and not the word.
    const b = await rail({});
    expect(b.textContent).toBe("");
  });

  it("but still says what it is, since there is no longer a word to read", async () => {
    expect((await rail({})).getAttribute("aria-label")).toBe("Hype");
    expect((await rail({ count: "3" })).getAttribute("aria-label")).toBe("Hype, 3");
  });

  it("and stays big enough to hit without one", async () => {
    // The word was padding as much as it was a label: losing it shrank the
    // button below the 44px a thumb needs.
    expect((await rail({})).className).toContain("min-h-11");
  });
});

describe("the card grows out of the disc, and goes back into it", () => {
  /** Must match EXIT_MS in the component and the CSS it names. */
  const EXIT_MS = 160;
  const DISC = 44;

  it("leaves a cross of exactly the disc's size, pinned to the card's own corner", async () => {
    // The card's bottom-right corner is the rail's bottom-right corner, so
    // a disc-sized button in that corner covers the disc's own box: you
    // press the disc and a cross is sitting where it was. In the row with
    // the other icons it drifted, because that row's contents change with
    // who is looking.
    await mount({});
    const cross = [...host.querySelectorAll<HTMLElement>('[aria-label="Close"]')].at(-1)!;
    expect(cross.style.width).toBe(`${DISC}px`);
    expect(cross.style.height).toBe(`${DISC}px`);
    expect(cross.className).toContain("absolute bottom-0 right-0");
    expect(cross.parentElement).toBe(card());
  });

  it("and scales from the middle of that cross", async () => {
    await mount({});
    expect(card()!.style.transformOrigin).toBe(
      `calc(100% - ${DISC / 2}px) calc(100% - ${DISC / 2}px)`,
    );
    expect(card()!.className).toContain("animate-sound-card-in");
  });

  it("stays on screen long enough to shrink back in", async () => {
    vi.useFakeTimers();
    try {
      const s = spies();
      await mount(s);
      await mount({ ...s, open: false });
      // Still there, playing the way out.
      expect(card()).not.toBeNull();
      expect(card()!.className).toContain("animate-sound-card-out");
      expect(card()!.className).not.toContain("animate-sound-card-in");
      // And taking no taps on the way: the Shot underneath is already back.
      const scrim = host.querySelector<HTMLButtonElement>('[aria-label="Close"]')!;
      expect(scrim.disabled).toBe(true);
      await act(async () => {
        vi.advanceTimersByTime(EXIT_MS);
      });
      expect(card()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("and is whole again if it is reopened mid-shrink", async () => {
    vi.useFakeTimers();
    try {
      const s = spies();
      await mount(s);
      await mount({ ...s, open: false });
      await act(async () => {
        vi.advanceTimersByTime(EXIT_MS / 2);
      });
      await mount({ ...s, open: true });
      expect(card()!.className).toContain("animate-sound-card-in");
      // The timer from the aborted exit must not take the card away.
      await act(async () => {
        vi.advanceTimersByTime(EXIT_MS * 2);
      });
      expect(card()).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds still for anyone who asked for less motion", () => {
    const css = readFileSync("src/app/globals.css", "utf8").replace(/\r\n/g, "\n");
    const at = css.indexOf(".animate-sound-card-in,");
    expect(at).toBeGreaterThan(0);
    // The rule above it is the reduced-motion query, and it turns both off.
    expect(css.slice(css.lastIndexOf("@media", at), css.indexOf("}", css.indexOf("animation: none", at))))
      .toContain("prefers-reduced-motion: reduce");
    expect(css).toContain(".animate-sound-card-out {\n  animation: sound-card-out 0.16s");
  });
});

describe("the second page's switch", () => {
  async function sw(props: Record<string, unknown>) {
    const { MoreSwitch } = await import("@/components/shots/ShotSoundMenu");
    const { MessageCircle } = await import("lucide-react");
    await act(async () =>
      root.render(createElement(MoreSwitch, { icon: MessageCircle, label: "Comments", onChange: () => {}, ...props } as never)),
    );
    return host.querySelector<HTMLElement>('[role="menuitemcheckbox"]')!;
  }

  it("says whether it is on, the way a switch does", async () => {
    expect((await sw({ checked: true })).getAttribute("aria-checked")).toBe("true");
    expect((await sw({ checked: false })).getAttribute("aria-checked")).toBe("false");
  });

  it("is drawn as a switch whose knob moves, in grey rather than lime", async () => {
    const on = (await sw({ checked: true })).querySelector<HTMLElement>("[data-switch]")!;
    expect(on.className).not.toContain("accent");
    const knobOn = on.firstElementChild!.className;
    const knobOff = (await sw({ checked: false })).querySelector("[data-switch]")!.firstElementChild!.className;
    expect(knobOn).toContain("left-[18px]");
    expect(knobOff).toContain("left-0.5");
  });

  it("flips on a tap", async () => {
    const onChange = vi.fn();
    const b = await sw({ checked: true, onChange });
    await act(async () => b.click());
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
