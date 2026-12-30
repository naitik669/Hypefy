import { useEffect, useState } from "react";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { optimistic, settle, type HypeState } from "@hypefy/core/hype";
import { setRehype } from "@hypefy/core/rehype";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { ShareSheet } from "@/share/ShareSheet";
import { supabase } from "@/supabase";
import { noteDone } from "./marks";
import { loadPeek, setPeekSaved, type PeekState, type PeekTarget } from "./peek";
import { PostPeek } from "./PostPeek";

/** A post's or a Shot's comments, on their own screen. */
export function openComments(kind: "post" | "shot", id: string, owner: string) {
  router.push({ pathname: "/post/[id]/comments", params: { id, owner, ...(kind === "shot" ? { kind } : {}) } });
}

/**
 * The peek for something that is not on screen as a full card: the web's
 * PeekFor. It opens with what the tile knew and reads the rest once. Until
 * that arrives its buttons do nothing, because a hype is a toggle and
 * pressing one before knowing would take back a hype you had given.
 *
 * `hype` is given by a card that already holds the star, so the star behind
 * the peek changes with it.
 */
export function PeekFor({
  target,
  hype: held,
  onClose,
}: {
  target: PeekTarget;
  hype?: { state: HypeState; pending: boolean; toggle: () => void };
  onClose: () => void;
}) {
  const [me, setMe] = useState<string | null>(null);
  const [read, setRead] = useState<PeekState | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [sharing, setSharing] = useState(false);
  const [notice, say] = useNotice();

  useEffect(() => {
    let live = true;
    void (async () => {
      const got = await supabase.auth.getSession();
      const id = got.data.session?.user.id;
      if (!id) return;
      const state = await loadPeek(supabase as never, target, id).catch(() => null);
      if (!live || !state) return;
      setMe(id);
      setRead(state);
    })();
    return () => {
      live = false;
    };
  }, [target]);

  const patch = (next: Partial<PeekState>) => setRead((r) => (r ? { ...r, ...next } : r));

  /** One write of each kind at a time. */
  async function once(what: string, run: (now: PeekState, me: string) => Promise<void>) {
    if (!read || !me || busy.has(what)) return;
    setBusy((b) => new Set(b).add(what));
    await run(read, me).catch(() => undefined);
    setBusy((b) => {
      const next = new Set(b);
      next.delete(what);
      return next;
    });
  }

  const toggleHype = () =>
    once("hype", async (now) => {
      const guess = optimistic(now.hype);
      patch({ hype: guess });
      try {
        const done = await supabase.rpc("toggle_hype", { p_target_type: target.kind, p_target_id: target.id, p_owner_id: now.ownerId });
        if (done.error) throw done.error;
        const said = settle(guess, done.data);
        patch({ hype: said });
        noteDone(target.kind, target.id, { hyped: said.hyped, hypes: said.count });
      } catch {
        patch({ hype: now.hype });
      }
    });

  const toggleSave = () =>
    once("save", async (now, uid) => {
      patch({ saved: !now.saved });
      void Haptics.selectionAsync();
      if (await setPeekSaved(supabase as never, uid, target, !now.saved).catch(() => false)) {
        noteDone(target.kind, target.id, { saved: !now.saved });
        return;
      }
      patch({ saved: now.saved });
      say("Couldn't save", "error");
    });

  const toggleRehype = () =>
    once("rehype", async (now, uid) => {
      const next = !now.rehyped;
      patch({ rehyped: next, rehypeCount: Math.max(0, now.rehypeCount + (next ? 1 : -1)) });
      void Haptics.selectionAsync();
      const res = await setRehype(supabase as never, uid, target.kind, target.id, next);
      if (res.ok) {
        patch({ rehyped: res.rehyped });
        noteDone(target.kind, target.id, { rehyped: res.rehyped, rehypes: Math.max(0, now.rehypeCount + (next ? 1 : -1)) });
        if (next) say("Rehyped to your followers", "success");
        return;
      }
      patch({ rehyped: now.rehyped, rehypeCount: now.rehypeCount });
      say(res.reason === "not-allowed" ? "Private accounts can't be rehyped." : "Couldn't rehype. Try again.", "error");
    });

  return (
    <PostPeek
      kind={target.kind}
      image={target.image}
      video={target.video}
      ratio={target.ratio}
      caption={target.caption}
      hype={held?.state ?? read?.hype ?? { hyped: false, count: target.hypeCount ?? 0 }}
      showHypes={read ? read.shows.hypes : target.kind === "post"}
      onHype={held?.toggle ?? (() => void toggleHype())}
      hypeBusy={held ? held.pending : !read || busy.has("hype")}
      commentCount={read?.commentCount ?? target.commentCount ?? 0}
      onComment={() => {
        const owner = read?.ownerId ?? target.ownerId;
        if (!owner) return;
        onClose();
        openComments(target.kind, target.id, owner);
      }}
      onShare={() => setSharing(true)}
      rehyped={read?.rehyped ?? false}
      rehypeCount={read?.rehypeCount ?? 0}
      onRehype={read && !read.shows.rehype ? undefined : () => void toggleRehype()}
      saved={read?.saved ?? false}
      onSave={() => void toggleSave()}
      onClose={onClose}
    >
      {sharing && <ShareSheet open onClose={() => setSharing(false)} kind={target.kind} id={target.id} imageUrls={target.kind === "post" && target.image ? [target.image] : []} />}
      <NoticeStrip text={notice} bottom={48} />
    </PostPeek>
  );
}

