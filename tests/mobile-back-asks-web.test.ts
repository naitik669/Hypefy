// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { profileChanged, type EditForm } from "../apps/mobile/src/profile/edit";
import { hasWork } from "../apps/mobile/src/create/compose";
import { clearToast, currentToast } from "../apps/mobile/src/ui/toast";
import { button, drawsNothing, phone, type } from "./helpers/phone-screen";

/**
 * Android's own Back, on the four screens that hold work. Defect (audit,
 * 25 Dec 2026): one press threw a post, a Shot, a Show or profile edits away
 * unasked, from any step, and out from under a post still going up. Each
 * screen is run; the native pieces, the network and the clip editor are
 * stand-ins.
 */
const live = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  publishing: null as null | ((r: unknown) => void),
  published: 0,
  saving: null as null | ((r: unknown) => void),
  picked: { canceled: true, assets: [] as unknown[] },
}));
const publish = vi.hoisted(() => () => {
  live.published += 1;
  return new Promise((done) => (live.publishing = done));
});

vi.mock("react-native", async () => (await import("./helpers/phone-screen")).reactNative());
vi.mock("expo-router", async () => (await import("./helpers/phone-screen")).expoRouter(() => live.params));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock("react-native-svg", async () => {
  const none = () => null;
  return { default: none, Circle: none, Defs: none, G: none, LinearGradient: none, Path: none, Rect: none, Stop: none };
});
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: async () => live.picked }));
vi.mock("expo-image-manipulator", () => ({ ImageManipulator: {}, SaveFormat: {} }));
vi.mock("expo-video-thumbnails", () => ({ getThumbnailAsync: async () => null }));
vi.mock("expo-file-system/legacy", () => ({}));
vi.mock("expo-video", () => ({ VideoView: () => null, useVideoPlayer: () => ({ play() {}, pause() {}, currentTime: 0 }) }));
vi.mock("expo-constants", () => ({ default: {} }));
vi.mock("expo-haptics", () => ({ impactAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {} }));
vi.mock("lucide-react-native", async () =>
  (await import("./helpers/phone-screen")).icons(
    ..."AtSign BarChart2 CalendarClock CalendarDays Camera Check ChevronDown ChevronLeft ChevronRight CircleHelp Clock FileText Globe Hash IdCard Image ImageIcon ImagePlus Link Link2 ListChecks MapPin MessageCircle MessageCircleOff MessageCircleQuestion Music PenLine Play Plus Search Smile SlidersHorizontal Sparkles Timer Trash2 Undo2 Users Volume2 VolumeX X".split(" "),
  ),
);
vi.mock("../apps/mobile/node_modules/react/index.js", async () => await import("react"));
vi.mock("../apps/mobile/node_modules/react/jsx-runtime.js", () => import("react/jsx-runtime"));
vi.mock("../apps/mobile/node_modules/react/jsx-dev-runtime.js", () => import("react/jsx-dev-runtime"));

const FORM: EditForm = {
  displayName: "Ana", username: "ana", bio: "hi", tags: ["Artist"], pronouns: null, avatarHue: 200,
  avatarUrl: null, bannerUrl: null, accentId: null, interests: ["Music"],
};
const query: Record<string, unknown> = {};
for (const step of ["select", "eq"]) query[step] = () => query;
query.maybeSingle = async () => ({ data: null, error: null });
const passing = (name: string) => ({ [name]: drawsNothing });
const STUBS: Record<string, Record<string, unknown>> = {
  theme: { base: {}, palette: {}, type: {}, family: {}, radius: {} },
  supabase: {
    supabaseAnonKey: "",
    supabase: { auth: { getUser: async () => ({ data: { user: { id: "me" } }, error: null }) }, from: () => query, storage: { from: () => ({}) }, rpc: async () => ({ data: null, error: null }) },
  },
  "media/give-back": { giveBackUploads() {} },
  "create/topics": { loadTopics: async () => [] },
  "create/render": { cropWithManipulator: async (p: unknown) => p, renderWithManipulator: async () => new ArrayBuffer(0) },
  "music/preview": { preview: { stop() {}, claim: () => () => {} } },
  "music/TrackPicker": { TrackPicker: () => createElement("p", null, "songs open") },
  glyphs: { HypeIcon: drawsNothing },
  avatar: passing("Avatar"),
  "avatar-color": { hslToHex: () => "" },
  "onboarding/motion": passing("Gradient"),
  "profile/BannerArt": passing("BannerArt"),
  "profile/render-image": { render: null, renderWide: null },
  "shows/LayerStack": { LayerStack: drawsNothing, LayerBody: drawsNothing },
  "shows/plate": { Plate: (p: { children?: unknown }) => createElement("div", null, p.children as never), ink: () => ({}) },
  "shows/PollSticker": passing("PollFace"),
  "create/StyleCarousel": passing("StyleCarousel"),
  "create/ShowEmbeds": { EmbedEditor: drawsNothing, EmbedSheet: drawsNothing },
  "create/ShowMusicEditor": passing("ShowMusicEditor"),
  "create/ShowDraw": { DrawLayer: drawsNothing, DrawTools: () => createElement("p", null, "drawing") },
  "create/CountdownWhen": { CountdownWhen: () => createElement("p", null, "when open") },
  "auth/flow/Field": {
    Field: ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) =>
      createElement("input", { "aria-label": label, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
    LongField: drawsNothing,
  },
  "create/ShotEditor": {
    seek() {},
    Editor: (p: Record<string, (v?: unknown) => void>) =>
      createElement(
        "div",
        null,
        "the editor",
        p.tool ? createElement("p", null, "tool open") : null,
        ...([["editor back", () => p.onBack()], ["editor next", () => p.onNext()], ["trim", () => p.onTool("trim")], ["sound", () => p.onPickSound()]] as const).map(([label, onClick]) =>
          createElement("button", { key: label, onClick }, label),
        ),
      ),
  },
};
for (const [m, exports] of Object.entries(STUBS)) vi.doMock(`../apps/mobile/src/${m}`, () => exports);
vi.doMock("../apps/mobile/src/create/post", async (real) => ({ ...(await real<object>()), publishPost: publish }));
vi.doMock("../apps/mobile/src/create/shot", async (real) => ({ ...(await real<object>()), publishShot: publish, preparePoster: async () => null }));
vi.doMock("../apps/mobile/src/create/show", async (real) => ({ ...(await real<object>()), publishPhoneShow: publish }));
vi.doMock("../apps/mobile/src/create/photo-prep", async (real) => ({ ...(await real<object>()), hashOf: async () => null }));
vi.doMock("../apps/mobile/src/profile/avatar-upload", () => ({ uploadPhoneAvatar: publish, uploadPhoneBanner: publish }));
vi.doMock("../apps/mobile/src/profile/edit", async (real) => ({
  ...(await real<object>()),
  loadEditable: async () => ({ ok: true, form: FORM, isPremium: false }),
  saveProfileEdit: () => new Promise((done) => (live.saving = done)),
}));

const at = async (path: string) => (await import(/* @vite-ignore */ `../apps/mobile/app/${path}`)).default;
const NewPost = await at("create/post.tsx");
const CreateShot = await at("create-shot.tsx");
const CreateShow = await at("create-show.tsx");
const EditProfile = await at("settings/profile.tsx");

let host: HTMLDivElement;
let root: Root;
const draw = (screen: unknown) => act(async () => root.render(createElement(screen as never)));
const press = (name: string) => act(async () => button(host, name).click());
const back = () => act(async () => phone.back());
const write = (label: string, text: string) => act(async () => type(host, label, text));
const asking = () => host.querySelector('[role="dialog"]')?.textContent?.match(/Leave [^?]*\?/)?.[0] ?? null;
const says = (words: string) => (host.textContent ?? "").includes(words);
const stayed = () => expect([phone.left, phone.went]).toEqual([0, []]);

const CLIP = { uri: "file:///c.mp4", mime: "video/mp4", size: "1000", duration: "10", video: "1", width: "9", height: "16" };
const PHOTO = { uri: "file:///p.jpg", mime: "image/jpeg", size: "1000", duration: "0", video: "0", width: "9", height: "16" };

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(live, { params: {}, publishing: null, published: 0, saving: null, picked: { canceled: true, assets: [] } });
  phone.reset();
  clearToast();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  clearToast();
});

describe("what counts as something to lose", () => {
  it("a post: photos, words, or a poll with words in it", () => {
    expect(hasWork(0, " ", "", null)).toBe(false);
    expect(hasWork(0, "", "", ["", " "])).toBe(false);
    expect(hasWork(0, "", "", ["", "tea"])).toBe(true);
    expect(hasWork(1, "", "", null)).toBe(true);
    expect(hasWork(0, "", "more", null)).toBe(true);
  });

  it("a profile: every field Save writes, and not a change undone", () => {
    expect(profileChanged(FORM, { ...FORM })).toBe(false);
    expect(profileChanged(FORM, { ...FORM, displayName: "Ana ", bio: " hi" })).toBe(false);
    const two = { ...FORM, tags: ["A", "B"] };
    expect(profileChanged(two, { ...two, tags: ["B", "A"] })).toBe(false);
    const edits: Partial<EditForm>[] = [
      { displayName: "B" }, { username: "b" }, { bio: "" }, { tags: [] }, { tags: ["Writer"] }, { pronouns: "she/her" }, { avatarHue: 1 },
      { avatarUrl: "a" }, { bannerUrl: "b" }, { accentId: "x" }, { interests: [] },
    ];
    for (const e of edits) expect([e, profileChanged(FORM, { ...FORM, ...e })]).toEqual([e, true]);
    expect(new Set(edits.flatMap((e) => Object.keys(e)))).toEqual(new Set(Object.keys(FORM)));
  });
});

describe("a post", () => {
  const written = async () => {
    await draw(NewPost);
    await press("Next");
    await write("Caption", "roof at dusk");
  };

  it("with nothing in it leaves unasked", async () => {
    await draw(NewPost);
    await back();
    expect(asking()).toBeNull();
    expect(phone.went).toEqual([["back"]]);
  });

  it("goes back a page, then asks; Back again closes the question; Leave leaves", async () => {
    await written();
    await back();
    expect(says("Only words? Tap Next.")).toBe(true);
    expect(asking()).toBeNull();
    await back();
    expect(asking()).toBe("Leave this post?");
    await back();
    expect(asking()).toBeNull();
    stayed();
    await press("Next");
    expect((host.querySelector('[aria-label="Caption"]') as HTMLInputElement).value).toBe("roof at dusk");
    await back();
    await back();
    await press("Leave");
    expect(phone.went).toEqual([["back"]]);
  });

  it("asks about a poll that has only its answers", async () => {
    await draw(NewPost);
    await press("Next");
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Poll"))!.click());
    await write("Option 1", "tea");
    await back();
    await back();
    expect(asking()).toBe("Leave this post?");
  });

  it("going up: nothing leaves, nothing is asked, and it goes up once", async () => {
    await written();
    await press("Post");
    for (const how of [back, () => press("Back"), () => press("Back to photos")]) await how();
    expect(asking()).toBeNull();
    stayed();
    expect(says("Sharing…")).toBe(true);
    expect(currentToast()?.text).toMatch(/Still sharing/);
    await act(async () => live.publishing!({ error: "no" }));
    // It failed, and everything is still there to try again.
    expect((host.querySelector('[aria-label="Caption"]') as HTMLInputElement).value).toBe("roof at dusk");
    expect(live.published).toBe(1);
  });

  it("once shared it says so on Home, and View opens it", async () => {
    await written();
    await press("Post");
    await act(async () => live.publishing!({ ok: true, id: "p9" }));
    expect(phone.went).toEqual([["replace", "/home"]]);
    expect(currentToast()?.text).toBe("Post shared");
    expect(currentToast()?.action?.label).toBe("View");
    currentToast()!.action!.run();
    expect(phone.went.at(-1)).toEqual(["push", "/post/p9"]);
  });

  it("what breaks on the way is said in plain words, and nothing says shared", async () => {
    await written();
    await press("Post");
    await act(async () => live.publishing!(Promise.reject(new TypeError("Network request failed"))));
    expect(says("Couldn't reach Hypefy. Check your connection and try again.")).toBe(true);
    expect(says("Network request failed")).toBe(false);
    expect([currentToast(), phone.went]).toEqual([null, []]);
  });

  it("leaves Back alone while another screen is on top of it", async () => {
    await written();
    await act(async () => phone.setFocused(false));
    await back();
    expect(phone.left).toBe(1);
    expect(asking()).toBeNull();
  });
});

describe("a Shot", () => {
  it("in the editor: what is open closes, then it asks, by the arrow too", async () => {
    live.params = CLIP;
    await draw(CreateShot);
    await press("trim");
    await press("sound");
    await back();
    expect([says("songs open"), says("tool open")]).toEqual([false, true]);
    await back();
    expect(says("tool open")).toBe(false);
    expect(asking()).toBeNull();
    await back();
    expect(asking()).toBe("Leave this Shot?");
    await press("Keep editing");
    expect(asking()).toBeNull();
    stayed();
    await press("editor back");
    expect(asking()).toBe("Leave this Shot?");
    await press("Leave");
    expect(phone.went).toEqual([["back"]]);
  });

  it("from Details goes back to the edit step with the caption kept, as the arrow does", async () => {
    live.params = CLIP;
    await draw(CreateShot);
    await press("editor next");
    await write("Caption", "dusk");
    await back();
    expect(says("the editor")).toBe(true);
    expect(asking()).toBeNull();
    stayed();
    await press("editor next");
    expect((host.querySelector('[aria-label="Caption"]') as HTMLInputElement).value).toBe("dusk");
  });

  it("going up: stays put and goes up once", async () => {
    live.params = CLIP;
    await draw(CreateShot);
    await press("editor next");
    await press("Post Shot");
    await back();
    expect(says("Posting…")).toBe(true);
    expect(currentToast()?.text).toMatch(/Still sharing/);
    stayed();
    expect(live.published).toBe(1);
  });

  it("once posted it says so, and View opens that Shot; a break is said plainly", async () => {
    live.params = CLIP;
    await draw(CreateShot);
    await press("editor next");
    await press("Post Shot");
    await act(async () => live.publishing!(Promise.reject(new Error("Network request failed"))));
    expect(says("Couldn't reach Hypefy. Check your connection and try again.")).toBe(true);
    expect([currentToast(), phone.went]).toEqual([null, []]);
    await press("Post Shot");
    await act(async () => live.publishing!({ ok: true, id: "s9" }));
    expect(phone.went).toEqual([["replace", "/shots"]]);
    expect(currentToast()?.text).toBe("Shot posted");
    currentToast()!.action!.run();
    expect(phone.went.at(-1)).toEqual(["push", { pathname: "/shots", params: { start: "s9" } }]);
  });

  it("with no clip chosen yet leaves unasked", async () => {
    vi.useFakeTimers();
    await draw(CreateShot);
    await back();
    expect([phone.left, asking()]).toEqual([1, null]);
    vi.useRealTimers();
  });
});

describe("a Show", () => {
  it("a photo: each thing open closes first, then it asks", async () => {
    live.params = PHOTO;
    await draw(CreateShow);
    await press("Add something");
    expect(host.querySelector('[aria-label="Close stickers"]')).not.toBeNull();
    await back();
    expect(host.querySelector('[aria-label="Close stickers"]')).toBeNull();
    await press("Draw");
    await back();
    expect(says("drawing")).toBe(false);
    await press("Add music");
    await back();
    expect(says("songs open")).toBe(false);
    await press("Add text");
    expect(host.querySelector('[aria-label="What it says"]')).not.toBeNull();
    await back();
    expect(host.querySelector('[aria-label="What it says"]')).toBeNull();
    expect(asking()).toBeNull();
    await back();
    expect(asking()).toBe("Leave this Show?");
    await back();
    expect(asking()).toBeNull();
    stayed();
    await press("Close");
    expect(asking()).toBe("Leave this Show?");
    await press("Leave");
    expect(phone.went).toEqual([["back"]]);
  });

  it("from the caption goes back to the arranging, caption kept", async () => {
    live.params = PHOTO;
    await draw(CreateShow);
    await press("Next");
    await write("Caption", "dusk");
    await back();
    expect(host.querySelector('[aria-label="Add something"]')).not.toBeNull();
    expect(asking()).toBeNull();
    stayed();
    await press("Next");
    expect((host.querySelector('[aria-label="Caption"]') as HTMLInputElement).value).toBe("dusk");
  });

  it("a clip: caption, editor, its tool, then it asks", async () => {
    live.params = CLIP;
    await draw(CreateShow);
    await press("editor next");
    expect(says("the editor")).toBe(false);
    await back();
    expect(says("the editor")).toBe(true);
    await press("trim");
    await back();
    expect([says("tool open"), asking()]).toEqual([false, null]);
    await back();
    expect(asking()).toBe("Leave this Show?");
    await press("Keep editing");
    await press("editor back");
    expect(asking()).toBe("Leave this Show?");
    stayed();
  });

  it("a card being written: its clock closes, then the card, and one that is not finished stays open", async () => {
    live.params = PHOTO;
    await draw(CreateShow);
    await press("Add something");
    await press("Add countdown");
    await write("What's coming", "Goa");
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label^="Ends"], [aria-label="Pick a time"]')!.click());
    expect(says("when open")).toBe(true);
    await back();
    expect([says("when open"), says("Tap any line to change it")]).toEqual([false, true]);
    await back();
    expect(says("Tap any line to change it")).toBe(false);
    // The countdown is still picked: Back lets go of it before anything else.
    await back();
    expect(asking()).toBeNull();
    await press("Add something");
    await press("Add quiz");
    await write("Question", "Which one?");
    await back();
    expect(says("Tap any line to change it")).toBe(true);
    expect(asking()).toBeNull();
    stayed();
  });

  it("going up: stays put and goes up once", async () => {
    live.params = CLIP;
    await draw(CreateShow);
    await press("editor next");
    await press("Your Show");
    await back();
    expect(says("the editor")).toBe(false);
    expect(currentToast()?.text).toMatch(/Still sharing/);
    stayed();
    expect(live.published).toBe(1);
  });
});

describe("Edit profile", () => {
  it("nothing changed leaves unasked, by Back or the arrow", async () => {
    await draw(EditProfile);
    await write("Display name", "Anna");
    await write("Display name", "Ana");
    await back();
    await press("Back");
    expect(asking()).toBeNull();
    expect(phone.went).toEqual([["back"], ["back"]]);
  });

  it("an unsaved edit is asked about, by Back and by the arrow", async () => {
    await draw(EditProfile);
    await write("Display name", "Anna");
    await back();
    expect(asking()).toBe("Leave without saving?");
    await back();
    expect(asking()).toBeNull();
    stayed();
    await press("Back");
    expect(asking()).toBe("Leave without saving?");
    await press("Leave");
    expect(phone.went).toEqual([["back"]]);
  });

  it("a picture still going up counts as an edit", async () => {
    live.picked = { canceled: false, assets: [{ uri: "file:///me.jpg" }] };
    await draw(EditProfile);
    await press("Change profile picture");
    await back();
    expect(asking()).toBe("Leave without saving?");
    stayed();
  });

  it("while saving it stays, and once saved it leaves once, unasked", async () => {
    await draw(EditProfile);
    await write("Display name", "Anna");
    await press("Save changes");
    await back();
    expect(asking()).toBeNull();
    stayed();
    await act(async () => live.saving!({ ok: true }));
    expect(phone.went).toEqual([["back"]]);
    expect(asking()).toBeNull();
  });
});
