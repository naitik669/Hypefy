// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import type { DiaryEntry } from "@/lib/diary";

/**
 * Today's UpDates, laid out under the filter row.
 *
 * The same rows the Spotlight deck shuffles — read through the same helpers,
 * so the two surfaces can never disagree about who is new.
 */

// The row is what these mount; the composer it can open has its own
// dependencies (a Supabase client, toasts) that say nothing about the row.
vi.mock("@/components/notes/NoteEditorSheet", () => ({ NoteEditorSheet: () => null }));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
    createElement("a", { href, ...rest }, children),
}));

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const src = read("src/components/diary/PagesStrip.tsx");
const inbox = read("src/components/messages/MessagesInbox.tsx");
/** The shape itself lives in one place now, used by the row and the composer. */
const shape = read("src/components/diary/ThoughtBubble.tsx");

const page = (userId: string, over: Partial<DiaryEntry> = {}): DiaryEntry => ({
  userId,
  text: `${userId} wrote something`,
  audience: "mutual",
  createdAt: "2026-10-08T10:00:00Z",
  isSelf: false,
  name: userId,
  username: userId,
  hue: 200,
  avatarUrl: null,
  track: null,
  color: null,
  imageUrl: null,
  ...over,
});

describe("the strip", () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    localStorage.clear();
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
    localStorage.clear();
  });

  async function mount(pages: DiaryEntry[]) {
    const { PagesStrip } = await import("@/components/diary/PagesStrip");
    await act(async () => root.render(createElement(PagesStrip, { pages })));
  }

  const links = () => [...host.querySelectorAll("a")];

  it("yours comes first, then everyone else", async () => {
    await mount([page("me", { isSelf: true, name: "Me" }), page("a", { name: "Aman" })]);
    // Only theirs is a link; yours opens the composer.
    expect(links()).toHaveLength(1);
    expect(links()[0].getAttribute("href")).toBe("/messages/spotlight?page=a");
    expect(
      [...host.querySelectorAll("button")].some((b) => /Your UpDate/.test(b.getAttribute("aria-label") ?? "")),
    ).toBe(true);
  });

  it("someone else's face opens Spotlight on their page", async () => {
    await mount([page("a")]);
    expect(links()[0].getAttribute("href")).toBe("/messages/spotlight?page=a");
  });

  it("with none of your own the slot invites you to write one, in place", async () => {
    await mount([page("a")]);
    expect(host.textContent).toContain("add yours…");
    // A button, not a link: writing yours must not leave for Spotlight.
    expect(links().every((l) => l.getAttribute("href") !== "/messages/spotlight")).toBe(true);
    expect(
      [...host.querySelectorAll("button")].some((b) => b.getAttribute("aria-label") === "Write your UpDate"),
    ).toBe(true);
  });

  it("a page of only a photo still says something", async () => {
    await mount([page("a", { text: "" })]);
    expect(host.textContent).toContain("Photo");
  });

  it("what they wrote is read out with whose it is", async () => {
    await mount([page("a", { name: "Aman", text: "gym at 7" })]);
    expect(links()[0].getAttribute("aria-label")).toBe("Aman's UpDate: gym at 7");
  });

  it("no face wears a ring", async () => {
    await mount([page("a"), page("b")]);
    expect(host.querySelectorAll(".ring-accent")).toHaveLength(0);
    // What is new is still said, by the number on the arrow and by the
    // order — unseen pages sort to the front.
    expect(src).toContain("storyOrder(pages, fresh)");
  });

  it("with no page of your own the slot is your own face, not an empty tile", async () => {
    const { PagesStrip } = await import("@/components/diary/PagesStrip");
    await act(async () =>
      root.render(
        createElement(PagesStrip, {
          pages: [page("a")],
          me: { name: "Crazie", hue: 90, avatarUrl: null },
        }),
      ),
    );
    // The initial of your name, where the dashed square used to be. On
    // the button that opens the composer, since yours is no longer a link.
    const own = [...host.querySelectorAll("button")].find(
      (x) => x.getAttribute("aria-label") === "Write your UpDate",
    );
    expect(own?.textContent).toContain("C");
  });
});

describe("writing your own", () => {
  it("opens a popup here rather than sending you to Spotlight", () => {
    // Leaving for another screen to write one is what made UpDates and
    // Spotlight pages feel like the same feature.
    expect(src).toContain("<NoteEditorSheet");
    expect(src).toContain("const [composing, setComposing] = useState(false);");
    expect(src).toContain("onClick={() => setComposing(true)}");
  });

  it("is the bubble and the face themselves, with words, emoji and a song", () => {
    const editor = read("src/components/notes/NoteEditorSheet.tsx");
    expect(editor).toContain("Pick emoji");
    expect(editor).toContain("TrackPicker");
    expect(editor).toContain('supabase.rpc("set_note"');
    // The row's own slab, not a bordered box with a speech corner.
    expect(editor).toContain("THOUGHT_SHELL");
    expect(editor).toContain('<ThoughtDots where="stage" />');
    expect(editor).not.toContain("rounded-bl-md");
  });

  it("nothing writes the words for you", () => {
    const editor = read("src/components/notes/NoteEditorSheet.tsx");
    // The preset chips and the dice both filled the field in, so you then
    // had to delete someone else's words to write your own.
    expect(editor).not.toContain("NOTE_PRESETS");
    expect(editor).not.toContain("DICE_POOL");
    expect(editor).not.toContain("Dices");
  });

  it("the empty bubble asks a different thing every few seconds", () => {
    const editor = read("src/components/notes/NoteEditorSheet.tsx");
    expect(editor).toContain("const PROMPTS = [");
    for (const p of ["share your thought…", "bored today?", "are you hyped up?"]) {
      expect(editor).toContain(p);
    }
    expect(editor).toContain("placeholder={PROMPTS[promptAt]}");
    // It stops once there are words, and never starts for someone who has
    // asked for less motion.
    expect(editor).toContain("if (!open || !empty) return;");
    expect(editor).toContain('matchMedia?.("(prefers-reduced-motion: reduce)")');
  });

  it("says UpDate on its buttons, not note", () => {
    expect(src).toContain('noun="UpDate"');
    const editor = read("src/components/notes/NoteEditorSheet.tsx");
    expect(editor).toContain("`Share ${noun}`");
    expect(editor).not.toContain('"Share note"');
  });

  it("the row shows the save before the server has caught up", () => {
    // null is a real value — a cleared UpDate — so it cannot double as
    // "nothing written this session".
    expect(src).toContain("const [justSaved, setJustSaved] = useState<MyNote | undefined>(undefined);");
    expect(src).toContain("justSaved !== undefined");
  });
});

describe("the thought over the face", () => {
  it("is a thought, not speech: dots rather than a point", () => {
    expect(shape).toContain("export function ThoughtDots(");
    expect(shape).toContain("rounded-full");
    // No tail of any kind left over from the speech-bubble version.
    expect(shape).not.toContain("rotate-45");
    expect(src).not.toContain("function Dots(");
  });

  it("the row and the composer draw the same shape, from one definition", () => {
    // They were two hand-built bubbles, which is why the popup never
    // looked like the row.
    expect(src).toContain('from "@/components/diary/ThoughtBubble"');
    expect(read("src/components/notes/NoteEditorSheet.tsx")).toContain(
      'from "@/components/diary/ThoughtBubble"',
    );
    expect(shape).toContain('where?: "row" | "stage"');
  });

  it("the dots shrink as they near the face", () => {
    const big = shape.indexOf("h-[10px] w-[10px]");
    const small = shape.indexOf("h-[6px] w-[6px]");
    expect(big).toBeGreaterThan(-1);
    expect(small).toBeGreaterThan(big);
  });

  it("they are a chain out of the face, not two dots in the air", () => {
    // The large one tucks under the bubble's bottom corner (which sits
    // OVERLAP = 9 below the top of the picture) and the small one overlaps
    // it and rests on the picture's rim. Spaced apart, they stop reading as
    // a thought coming out of anyone.
    expect(shape).toContain('top-[8px] h-[10px] w-[10px]');
    expect(shape).toContain('top-[17px] h-[6px] w-[6px]');
  });

  it("they are the bubble's own colour, so the three read as one thing", () => {
    expect(shape).toContain('const fill = faint ? "bg-surface" : "bg-elevated";');
  });

  it("sits over the picture, with its words kept out of that band", () => {
    expect(src).toContain("const OVERLAP = 11;");
    expect(src).toContain("marginBottom: -OVERLAP, paddingBottom: OVERLAP + 3");
  });

  it("the dots get a margin of their own to fall down", () => {
    // At the face's own width they were squeezed between the bubble and
    // the face and came out as two specks. The bubble now starts with the
    // face and overhangs it to the right, so the dots fall down that side.
    expect(src).toContain("const CELL = 90;");
    expect(src).toContain("const BUBBLE = 78;");
    expect(src.match(/<ThoughtDots[^>]*side="right"/g)).toHaveLength(2);
    expect(shape).toContain('side === "right" ? "-right-[7px]" : "-left-[7px]"');
    expect(shape).toContain('side === "right" ? "-right-[1px]" : "-left-[1px]"');
  });

  it("no face wears a ring, so none needs room kept for one", () => {
    expect(src).not.toContain("ring-accent");
    expect(src).not.toContain("p-[2px] ring-[1.5px]");
  });

  it("is always two lines tall, so every name in the row sits level", () => {
    expect(src).toContain('style={{ minHeight: "2.5em" }}');
    expect(src).toContain("line-clamp-2");
  });

  it("a song is marked without costing a line or landing on a word", () => {
    expect(src).toContain('track ? "pr-4" : "pr-2"');
    expect(src).toContain('className="absolute right-1.5 top-2 text-accent"');
  });

  it("the bubble is wider than the face it sits on", () => {
    expect(src).toContain("const FACE = 64;");
    expect(src).toContain("const BUBBLE = 78;");
  });
});

describe("the toggle on the tab row", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });

  async function mount(open: boolean, pages: DiaryEntry[], me?: { name: string; hue: number; avatarUrl: string | null }) {
    const { PagesTrigger } = await import("@/components/diary/PagesStrip");
    const onToggle = vi.fn();
    await act(async () => root.render(createElement(PagesTrigger, { open, pages, me, onToggle })));
    return { button: host.querySelector("button")!, onToggle };
  }

  it("is a chip that is grey when open and plain surface when shut, never lime", async () => {
    const shown = await mount(true, [page("a")]);
    expect(shown.button.className).toContain("bg-white/[0.10]");
    expect(shown.button.className).not.toContain("bg-surface");
    expect(shown.button.getAttribute("aria-expanded")).toBe("true");
    expect(shown.button.outerHTML).not.toMatch(/accent/);

    const hidden = await mount(false, [page("a")]);
    expect(hidden.button.className).toContain("bg-surface");
    expect(hidden.button.className).not.toContain("bg-white/[0.10]");
    expect(hidden.button.getAttribute("aria-expanded")).toBe("false");
    expect(hidden.button.outerHTML).not.toMatch(/accent/);
  });

  it("is the tabs' height and corner", async () => {
    const { button } = await mount(true, []);
    expect(button.className).toContain("h-8");
    expect(button.className).toContain("rounded-[14px]");
  });

  it("names itself and the count for a screen reader, since it shows no word", async () => {
    const { button } = await mount(false, [page("a"), page("b"), page("c")]);
    expect(button.getAttribute("aria-label")).toBe("UpDates, 3 today. Show");
  });

  it("pressing it toggles", async () => {
    const { button, onToggle } = await mount(true, []);
    await act(async () => button.click());
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("draws the faces it picked", async () => {
    await mount(true, [page("a"), page("b"), page("c")]);
    expect(host.querySelectorAll("[data-trigger-face]")).toHaveLength(2);
  });
});

describe("which faces ride the toggle", () => {
  const me = { name: "Me", hue: 1, avatarUrl: null };
  it("the first two other people, in the server's order", async () => {
    const { triggerFaces } = await import("@/components/diary/PagesStrip");
    const faces = triggerFaces([page("self", { isSelf: true }), page("a"), page("b"), page("c")], me);
    expect(faces.map((f) => f.key)).toEqual(["a", "b"]);
  });
  it("your own page when nobody else has written", async () => {
    const { triggerFaces } = await import("@/components/diary/PagesStrip");
    expect(triggerFaces([page("self", { isSelf: true })], me).map((f) => f.key)).toEqual(["self"]);
  });
  it("you when nobody has, so it is never an empty chip", async () => {
    const { triggerFaces } = await import("@/components/diary/PagesStrip");
    expect(triggerFaces([], me).map((f) => f.key)).toEqual(["me"]);
    expect(triggerFaces([], undefined)).toEqual([]);
  });
});

describe("what they are called here", () => {
  it("UpDates in Messages, though Spotlight still calls them pages", () => {
    // Same rows, same 24 hours. Spotlight is somewhere you go to read; this
    // is a line across the top of your chats, and is named for that.
    expect(src).toContain("UpDates");
    expect(src).toContain('aria-label="Write your UpDate"');
    expect(read("src/components/diary/FloatingPages.tsx")).not.toContain("UpDate");
  });
});

describe("the row under the tabs", () => {
  it("can be folded away, from the arrow where the filter used to be", () => {
    // Always-on is a row of faces you cannot put away. The arrow is back
    // in the slot the filter vacated when it moved to the search bar.
    expect(src).toContain("export function PagesTrigger");
    expect(inbox).toContain("<PagesTrigger open={pagesOpen} pages={pages} me={me} onToggle={togglePages} />");
    // On the inbox, not the Vault or the locked list — neither is passed any
    // pages, so the strip was drawing a bare "add yours…" row on both.
    expect(inbox).toContain('{level === "normal" && pagesOpen && <PagesStrip pages={pages} me={me} />}');
  });

  it("opens open, and stays shut once you shut it", () => {
    // A collapse that starts collapsed hides something nobody asked to
    // hide; one that forgets is one you use again every visit.
    expect(inbox).toContain("useState(true)");
    expect(inbox).toContain("setPagesOpen(readPagesOpen())");
    expect(inbox).toContain("writePagesOpen(!v)");
    expect(src).toContain("export function readPagesOpen");
    expect(src).toContain("export function writePagesOpen");
  });

  it("and a disk that refuses leaves it open rather than breaking the inbox", () => {
    const fn = src.slice(src.indexOf("export function readPagesOpen"));
    expect(fn.slice(0, 260)).toContain("catch");
    expect(fn.slice(0, 260)).toContain("return true");
  });

  it("the toggle is given the pages themselves, not an unread count", () => {
    // Unread is read from this device's storage inside the strip. A second
    // read out here is a second answer waiting to disagree with the first.
    expect(inbox).toContain("<PagesTrigger open={pagesOpen} pages={pages} me={me} onToggle={togglePages} />");
  });

  it("its faces start on the gutter, in the column every chat avatar sits in", () => {
    // The faces sat at the right of their 90px cells, so the bubble lined
    // up with the search field and the face sat 11px in from every avatar
    // underneath it. Measured in a browser: faces at 27px, avatars at 16px.
    expect(src).toContain("const GUTTER = 16;");
    expect(src).toContain("style={{ paddingLeft: GUTTER }}");
    expect(src).not.toContain("items-end");
    expect(src).not.toContain("mr-[3px]");
    expect(src).not.toMatch(/relative z-10 ml-auto/);
  });

  it("still agrees with the deck about who is new", () => {
    expect(src).toContain("unseen(pages, loadSeen())");
    expect(read("src/components/diary/FloatingPages.tsx")).toContain("unseen(pages, loadSeen())");
  });
});

/**
 * Filters narrow what the three tabs leave. They are deliberately all
 * "show me fewer": any combination is a subset of the tab, so there is no
 * pair that means something surprising.
 */
describe("the filters beside the tabs", () => {
  it("each one only ever narrows, and they stack", () => {
    expect(inbox).toContain("for (const f of filters) list = list.filter(ROW_FILTERS[f].keep);");
    expect(inbox).toContain('groups: { label: "Groups only", keep: (r) => r.isGroup }');
    expect(inbox).toContain('pinned: { label: "Pinned", keep: (r) => r.pinned }');
    expect(inbox).toContain('muted: { label: "Muted", keep: (r) => r.muted }');
  });

  it("the list is recomputed when they change", () => {
    const deps = inbox.slice(inbox.indexOf("}, [rows, tab, q, readIds"));
    expect(deps.slice(0, 120)).toContain("filters");
  });

  it("sits beside the search field, as an icon, the way Discover's does", () => {
    // It was a labelled pill on the tab row. Every other list in the app
    // keeps its filter next to the search field; this one now does too,
    // and the tab row got its slot back for the UpDates arrow.
    const search = inbox.indexOf('placeholder="Search messages"');
    const filter = inbox.indexOf("<SlidersHorizontal");
    expect(search).toBeGreaterThan(-1);
    expect(filter).toBeGreaterThan(search);
    expect(inbox).toContain("flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border bg-surface");
  });

  it("and shows a dot rather than a number, since the icon has no room for one", () => {
    expect(inbox).toContain('className="absolute right-[7px] top-[7px] h-2 w-2 rounded-full bg-accent ring-2 ring-surface"');
    expect(inbox).toContain('aria-label={filters.size > 0 ? `Filters, ${filters.size} on` : "Filters"}');
  });

  it("each is a checkbox a screen reader can read the state of", () => {
    expect(inbox).toContain('role="menuitemcheckbox"');
    expect(inbox).toContain("aria-checked={on}");
  });

  it("they can all be dropped at once, and that is only offered when some are on", () => {
    expect(inbox).toContain("{filters.size > 0 && (");
    expect(inbox).toContain("Clear filters");
  });
});
