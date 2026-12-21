import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { carryLayer, takeCarried } from "../apps/mobile/src/shows/carry";
import { joinAddYours, newestAdded } from "../apps/mobile/src/shows/stickers";
import { AMBIENT_LOOK, type ShowLayer } from "../packages/core/src/show-layers";

/**
 * Add yours on the phone (16 Dec 2026): answering one lets you into the
 * prompt's shared Show and opens the Show creator with the sticker carried
 * onto your picture, as the web's ShowAddYours, lib/show-carry and
 * CreateScreen do. The calls and the carry are driven; the screens are read.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "{}")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

const COLLAB = "22222222-2222-2222-2222-222222222222";
const sticker = (over: Partial<ShowLayer> = {}): ShowLayer =>
  ({
    id: "ay",
    type: "addyours",
    x: 0.3,
    y: 0.7,
    scale: 1.1,
    rotation: 12,
    look: 1,
    tint: "#123456",
    payload: { prompt: "Show your desk", collabId: COLLAB },
    ...over,
  }) as ShowLayer;

describe("the sticker carried across", () => {
  it("arrives where it was, at its angle, in its look, without the old picture's tint", () => {
    carryLayer(COLLAB, sticker());
    const [got] = takeCarried(COLLAB);
    expect(got).toMatchObject({ id: "ay", type: "addyours", x: 0.3, y: 0.7, scale: 1.1, rotation: 12, look: 1 });
    expect(got.payload).toEqual({ prompt: "Show your desk", collabId: COLLAB });
    expect(got.tint).toBeUndefined();
  });

  it("belongs to one Show: taken once, then gone", () => {
    carryLayer(COLLAB, sticker());
    expect(takeCarried(COLLAB)).toHaveLength(1);
    expect(takeCarried(COLLAB)).toEqual([]);
  });

  it("is kept by collab, so another collab's is not this one's", () => {
    carryLayer(COLLAB, sticker());
    expect(takeCarried("33333333-3333-3333-3333-333333333333")).toEqual([]);
    expect(takeCarried(COLLAB)).toHaveLength(1);
  });

  it("is only ever an Add yours, validated on the way out", () => {
    carryLayer(COLLAB, { ...sticker(), type: "text", payload: { text: "hi" } } as ShowLayer);
    expect(takeCarried(COLLAB)).toEqual([]);
    carryLayer(COLLAB, sticker({ payload: { prompt: "" } as never }));
    expect(takeCarried(COLLAB)).toEqual([]);
  });

  it("an Ambient one leaves its colour to the new picture", () => {
    carryLayer(COLLAB, sticker({ look: AMBIENT_LOOK }));
    const [got] = takeCarried(COLLAB);
    expect(got.look).toBe(AMBIENT_LOOK);
    expect(got.tint).toBeUndefined();
  });
});

function fake(reply: { data: unknown; error: unknown }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve(reply);
    },
  };
  return { client: client as never, calls };
}

describe("joining", () => {
  it("asks join_add_yours for this Show's prompt and hands back the shared Show", async () => {
    const f = fake({ data: COLLAB, error: null });
    expect(await joinAddYours(f.client, "show-1", "ay")).toEqual({ ok: true, collabId: COLLAB });
    expect(f.calls).toEqual([{ fn: "join_add_yours", args: { p_show_id: "show-1", p_layer_id: "ay" } }]);
  });

  it("a full prompt says so, in the web's words", async () => {
    const f = fake({ data: null, error: { message: "This prompt is full" } });
    expect(await joinAddYours(f.client, "show-1", "ay")).toEqual({ ok: false, problem: "This one is full" });
  });

  it("anything else, or no answer, cannot open it", async () => {
    expect(await joinAddYours(fake({ data: null, error: { message: "No such prompt" } }).client, "s", "ay")).toEqual({
      ok: false,
      problem: "Couldn't open it",
    });
    expect(await joinAddYours(fake({ data: null, error: null }).client, "s", "ay")).toEqual({
      ok: false,
      problem: "Couldn't open it",
    });
  });
});

describe("what people added, for the author", () => {
  function shows(reply: { data: unknown; error: unknown }) {
    const steps: string[] = [];
    const chain = {
      select: (c: string) => (steps.push(`select ${c}`), chain),
      eq: (c: string, v: string) => (steps.push(`${c}=${v}`), chain),
      order: (c: string, o: { ascending: boolean }) => (steps.push(`order ${c} ${o.ascending}`), chain),
      limit: (n: number) => (steps.push(`limit ${n}`), chain),
      maybeSingle: () => Promise.resolve(reply),
    };
    const client = { from: (t: string) => (steps.push(t), chain) };
    return { client: client as never, steps };
  }

  it("is the newest Show in the shared one", async () => {
    const f = shows({ data: { id: "s9" }, error: null });
    expect(await newestAdded(f.client, COLLAB)).toBe("s9");
    expect(f.steps).toEqual(["shows", "select id", `collab_id=${COLLAB}`, "order created_at false", "limit 1"]);
  });

  it("none yet, or a failed read, is nothing to open", async () => {
    expect(await newestAdded(shows({ data: null, error: null }).client, COLLAB)).toBeNull();
    expect(await newestAdded(shows({ data: { id: "s9" }, error: { message: "x" } }).client, COLLAB)).toBeNull();
  });
});

describe("the sticker, as the web draws it", () => {
  const phone = code("apps/mobile/src/shows/LiveSticker.tsx");
  const body = phone.slice(phone.indexOf("export function ShowAddYours"), phone.indexOf("const styles = StyleSheet.create"));
  const web = readFileSync("src/components/shows/ShowStickers.tsx", "utf8");
  const webBody = web.slice(web.indexOf("export function ShowAddYours"));

  it("is 210 wide, as the web's", () => {
    expect(webBody).toMatch(/width: 210/);
    expect(body).toMatch(/<Plate css=\{look\.box\} style=\{\{ gap: 8, width: 210 \}\}>/);
  });

  it("in the web's words", () => {
    expect(webBody).toMatch(/>ADD YOURS</);
    expect(body).toMatch(/>ADD YOURS</);
    expect(body).toMatch(/\{problem \?\? \(isAuthor \? "See what people added" : "\+ Add yours"\)\}/);
    expect(body).toMatch(/\{added > 0 && <Text[^>]*>\{added\} added<\/Text>\}/);
  });

  it("a viewer's tap joins, carries the sticker, then opens the Show camera with the collab", () => {
    const go = body.slice(body.indexOf("async function go()"), body.indexOf("return (\n    <Plate"));
    expect(go).toMatch(/if \(preview \|\| !showId \|\| busy \|\| !addYours\.collabId\) return;/);
    const join = go.indexOf("await joinAddYours(supabase as never, showId, layer.id)");
    const carry = go.indexOf("carryLayer(result.collabId, layer);");
    const push = go.indexOf('router.push({ pathname: "/create", params: { mode: "show", collab: result.collabId } });');
    expect(join).toBeGreaterThan(-1);
    expect(carry).toBeGreaterThan(join);
    expect(push).toBeGreaterThan(carry);
    expect(go.slice(join, carry)).toMatch(/if \(!result\.ok\) \{\s*setProblem\(result\.problem\);\s*return;\s*\}/);
  });

  it("the author's tap opens the shared Show's page, as the web's", () => {
    // Changed 21 Dec 2026: it played the newest added Show while the phone
    // had no Shared Show page; app/shows/collab/[collabId] is that page now.
    const author = body.slice(body.indexOf("if (isAuthor) {"), body.indexOf("setBusy(true);\n    const result"));
    expect(author).toMatch(/router\.push\(\{ pathname: "\/shows\/collab\/\[collabId\]", params: \{ collabId: addYours\.collabId \} \}\);\s*return;/);
    expect(author).not.toContain("newestAdded");
    // Not a link to the web's page: that sits behind the invite wall.
    expect(body).not.toMatch(/Linking|siteOrigin/);
    expect(webBody).toMatch(/router\.push\(`\/shows\/collab\/\$\{addYours\.collabId\}`\)/);
  });

  it("the stack draws it with its count from show_sticker_state", () => {
    const stack = code("apps/mobile/src/shows/LayerStack.tsx");
    const branch = stack.slice(stack.indexOf('case "addyours":'), stack.indexOf("default:", stack.indexOf('case "addyours":')));
    expect(branch).toMatch(/<ShowAddYours/);
    expect(branch).toMatch(/added=\{live\.stickers\.added\[layer\.id\] \?\? 0\}/);
    expect(branch).toMatch(/preview=\{live\.preview\}/);
  });
});

describe("the Show creator, answering", () => {
  const create = code("apps/mobile/app/create/index.tsx");
  const show = code("apps/mobile/app/create-show.tsx");

  it("the Create screen opens on Show and passes the collab on", () => {
    expect(create).toMatch(/useState<Mode>\(\(\) => \(params\.mode === "show" \? "show" : "shot"\)\)/);
    expect(create).toMatch(/params: \{ \.\.\.toParams\(h\), \.\.\.\(collab \? \{ collab \} : \{\}\) \}/);
  });

  it("takes the carried sticker once, for this collab", () => {
    expect(show).toMatch(/const \[carried\] = useState<ShowLayer\[\]>\(\(\) => \(collabId \? takeCarried\(collabId\) : \[\]\)\);/);
  });

  it("draws it on the picture, not answerable", () => {
    // 17 Dec 2026: the carried sticker now starts the arranging step, as the
    // web's ShowArrange takes it, and the preview draws what was arranged.
    expect(show).toContain("initial={kept ?? carried}");
    expect(show).toMatch(/\{!picked\.isVideo && arranged && arranged\.length > 0 && <LayerStack layers=\{arranged\} frame=\{frame\} live=\{PREVIEW\} \/>\}/);
    expect(show).toMatch(/const PREVIEW: LiveState = \{[\s\S]*?preview: true,\s*\};/);
  });

  it("publishes into the shared Show, the sticker on a photo only (the web lays layers out on a still)", () => {
    const call = show.slice(show.indexOf("await publishPhoneShow("), show.indexOf("if (!result.ok)"));
    expect(call).toMatch(/collabId,/);
    // 17 Dec 2026: what was arranged, which starts from the carried sticker.
    expect(call).toMatch(/layers: picked\.isVideo \? \[\] : \(arranged \?\? \[\]\),/);
  });

  it("one button, the web's, when answering", () => {
    expect(show).toMatch(/\{collabId \? \(\s*<Pressable[\s\S]*?accessibilityLabel="Add to the shared Show"[\s\S]*?onPress=\{\(\) => void publish\("everyone"\)\}/);
    expect(show).toMatch(/\{busy \? "Posting…" : "Add to the shared Show"\}/);
    expect(readFileSync("src/components/create/ShotPreview.tsx", "utf8")).toMatch(/"Add to the shared Show"/);
  });
});
