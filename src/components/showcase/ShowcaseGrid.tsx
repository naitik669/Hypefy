"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ImagePlus, Loader2, Minus, MoreHorizontal, Play, Plus } from "lucide-react";
import { Television } from "@phosphor-icons/react";
import { createClient } from "@/lib/supabase/client";
import { tolerate } from "@hypefy/core/query";
import { PageHeader } from "@/components/ui/PageHeader";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/ToastProvider";
import { ShareIcon } from "@/components/ui/ShareIcon";
import { haptics } from "@/lib/haptics";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { isVideoUrl } from "@/lib/video-mime";
import { shrinkForUpload } from "@/lib/post-image";
import { hashImageFile } from "@/lib/media-hash-client";
import { uploadContentType } from "@/lib/video-mime";
import { releaseMedia } from "@/lib/media-release-client";
import {
  coverChoices,
  moveItem,
  removalMayDelete,
  STRIP_HOLD_MS,
  type BoardEntry,
} from "@/lib/showcase-board";
import {
  addBoardItems,
  deleteBoard,
  removeBoardItem,
  renameBoard,
  saveBoardOrder,
  setBoardCover,
  setBoardStyle,
} from "@/lib/showcase-edit";
import { SHOWCASE_COLORS, SHOWCASE_EMOJI, cleanEmoji } from "@/lib/showcase-style";

type Board = {
  id: string;
  userId: string;
  title: string;
  coverUrl: string | null;
  username: string | null;
  color: string | null;
  emoji: string | null;
};

type Addable = { kind: "show" | "shot"; id: string; media: string; poster: string | null };

type Sheet = null | "menu" | "rename" | "cover" | "add";

/**
 * A Showcase's own page (decision 3B, 3 Dec 2026).
 *
 * Editing follows what Naitik asked for in words: hold a tile and the grid
 * goes into edit mode (drag to reorder, minus to remove, plus to add); ⋯
 * opens a menu of the rest (cover, rename, delete); "Edit cover" is an
 * image picker. Colour and emoji join the cover sheet with their migration.
 *
 * Nothing here pops up to explain itself. The edit mode is announced by
 * the header changing to "Done" and every tile showing its minus.
 */
export function ShowcaseGrid({
  board,
  entries: initial,
  isOwner,
  addable,
  styling,
}: {
  board: Board;
  entries: BoardEntry[];
  isOwner: boolean;
  addable: Addable[];
  /** Whether colour and emoji can be saved: false until 0229 is run. */
  styling: boolean;
}) {
  const supabase = createClient();
  const router = useRouter();
  const toast = useToast();

  const [entries, setEntries] = useState(initial);
  const [title, setTitle] = useState(board.title);
  const [coverUrl, setCoverUrl] = useState(board.coverUrl);
  const [style, setStyle] = useState({ color: board.color, emoji: board.emoji });
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<BoardEntry | null>(null);
  const [busy, setBusy] = useState(false);

  // The positions as stored, so a save writes only what moved.
  const stored = useRef(new Map(initial.map((e, i) => [e.itemId, i])));

  // Fresh server data (after an add, say) replaces the local list, except
  // mid-edit, where it would undo a drag the person is still making. Done
  // during render, React's pattern for state that follows a prop.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial && !editing) {
    setSeen(initial);
    setEntries(initial);
  }
  useEffect(() => {
    stored.current = new Map(initial.map((e, i) => [e.itemId, i]));
  }, [initial]);

  const hero = coverUrl
    ? { src: coverUrl, isVideo: false }
    : entries[0]
      ? { src: entries[0].thumb, isVideo: entries[0].thumbIsVideo }
      : null;
  const allShows = entries.every((e) => e.kind === "show");
  const countLabel = `${entries.length} ${allShows ? (entries.length === 1 ? "Show" : "Shows") : entries.length === 1 ? "item" : "items"}`;

  // ── Hold a tile to edit ──
  const hold = useRef<number | null>(null);
  function startHold() {
    if (!isOwner || editing) return;
    hold.current = window.setTimeout(() => {
      haptics.select();
      setEditing(true);
    }, STRIP_HOLD_MS);
  }
  function endHold() {
    if (hold.current) window.clearTimeout(hold.current);
    hold.current = null;
  }

  // ── Drag to reorder, while editing ──
  const drag = useRef<number | null>(null);
  function onDragStart(e: React.PointerEvent, i: number) {
    if (!editing) return;
    drag.current = i;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function onDragMove(e: React.PointerEvent) {
    const from = drag.current;
    if (from === null) return;
    const under = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>("[data-tile]");
    const to = under ? Number(under.dataset.tile) : NaN;
    if (!Number.isFinite(to) || to === from) return;
    setEntries((list) => moveItem(list, from, to));
    drag.current = to;
  }
  function onDragEnd() {
    drag.current = null;
  }

  async function finishEditing() {
    setEditing(false);
    const order = entries.map((e) => e.itemId);
    setBusy(true);
    const problem = await saveBoardOrder(supabase, order, stored.current);
    setBusy(false);
    if (problem) {
      toast(problem, "error");
      // Back to the order that is really stored.
      setEntries((list) => [...list].sort((a, b) => (stored.current.get(a.itemId) ?? 0) - (stored.current.get(b.itemId) ?? 0)));
      return;
    }
    stored.current = new Map(order.map((id, i) => [id, i]));
    router.refresh();
  }

  async function remove(entry: BoardEntry) {
    setConfirmRemove(null);
    const problem = await removeBoardItem(supabase, releaseMedia, entry.itemId, entry.ownFile);
    if (problem) {
      toast(problem, "error");
      return;
    }
    haptics.select();
    setEntries((list) => list.filter((e) => e.itemId !== entry.itemId));
    stored.current.delete(entry.itemId);
    router.refresh();
  }

  function askRemove(entry: BoardEntry) {
    if (removalMayDelete(entry)) setConfirmRemove(entry);
    else void remove(entry);
  }

  async function share() {
    const url = `${window.location.origin}/showcase/${board.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    } catch {
      // A cancelled share sheet is not a failure worth a toast.
    }
  }

  async function onDelete() {
    const ownFiles = [
      ...entries.map((e) => e.ownFile),
      // An uploaded cover is this board's own file; a cover picked from an
      // item is that item's, and the release endpoint refuses it while the
      // item still uses it.
      coverUrl,
    ];
    const problem = await deleteBoard(supabase, releaseMedia, board.id, ownFiles);
    setConfirmDelete(false);
    if (problem) {
      toast(problem, "error");
      return;
    }
    toast("Showcase deleted");
    router.replace("/profile");
    router.refresh();
  }

  return (
    <div className="pb-24">
      <PageHeader
        title="Showcase"
        showBack
        right={
          isOwner ? (
            editing ? (
              <button
                type="button"
                onClick={finishEditing}
                disabled={busy}
                className="rounded-[12px] bg-foreground px-3.5 py-1.5 text-sm font-bold text-background disabled:opacity-60"
              >
                Done
              </button>
            ) : (
              <button
                type="button"
                aria-label="Showcase options"
                onClick={() => setSheet("menu")}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-elevated text-foreground"
              >
                <MoreHorizontal size={20} />
              </button>
            )
          ) : undefined
        }
      />

      {/* ── Cover ── */}
      <div className="relative mx-3 mt-2 h-44 overflow-hidden rounded-[22px] bg-surface">
        {hero ? (
          <Still src={hero.src} isVideo={hero.isVideo} />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-faint">
            <Television size={40} weight="fill" />
          </span>
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/80" />
        <div className="absolute inset-x-4 bottom-3">
          <h1 className="truncate text-xl font-extrabold text-white">
            {style.emoji ? `${style.emoji} ` : ""}
            {title}
          </h1>
          <p className="text-xs text-white/75">
            {board.username ? `@${board.username} · ` : ""}
            {countLabel}
          </p>
        </div>
      </div>

      {/* ── Play all, Share ── */}
      {!editing && entries.length > 0 && (
        <div className="mx-3 mt-3 flex gap-2">
          <Link
            href={`/showcase/${board.id}`}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-[14px] bg-foreground py-2.5 text-sm font-bold text-background active:scale-[0.99]"
          >
            <Play size={16} fill="currentColor" /> Play all
          </Link>
          <button
            type="button"
            onClick={share}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-[14px] border border-border bg-elevated py-2.5 text-sm font-bold text-foreground active:scale-[0.99]"
          >
            <ShareIcon size={16} /> Share
          </button>
        </div>
      )}

      {/* ── The grid ── */}
      <div
        className="mt-3 grid grid-cols-3 gap-1 px-1"
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        style={editing ? { touchAction: "none" } : undefined}
      >
        {entries.map((e, i) =>
          editing ? (
            <div
              key={e.itemId}
              data-tile={i}
              onPointerDown={(ev) => onDragStart(ev, i)}
              className="relative aspect-[3/4] cursor-grab select-none overflow-hidden rounded-[10px] bg-surface motion-safe:animate-[showcase-jiggle_.28s_ease-in-out_infinite_alternate]"
            >
              <Still src={e.thumb} isVideo={e.thumbIsVideo} />
              <button
                type="button"
                aria-label="Remove from this Showcase"
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={() => askRemove(e)}
                className="absolute left-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-[10px] bg-black/70 text-white"
              >
                <Minus size={16} strokeWidth={3} />
              </button>
            </div>
          ) : (
            <Link
              key={e.itemId}
              href={`/showcase/${board.id}?at=${i}`}
              onPointerDown={startHold}
              onPointerUp={endHold}
              onPointerLeave={endHold}
              onPointerCancel={endHold}
              onContextMenu={(ev) => isOwner && ev.preventDefault()}
              onClick={(ev) => editing && ev.preventDefault()}
              className="relative aspect-[3/4] select-none overflow-hidden rounded-[10px] bg-surface"
            >
              <Still src={e.thumb} isVideo={e.thumbIsVideo} />
            </Link>
          ),
        )}
        {isOwner && editing && (
          <button
            type="button"
            aria-label="Add to this Showcase"
            onClick={() => setSheet("add")}
            className="flex aspect-[3/4] items-center justify-center rounded-[10px] border-2 border-dashed border-border text-accent"
          >
            <Plus size={26} />
          </button>
        )}
      </div>

      {entries.length === 0 && (
        <p className="px-6 pt-8 text-center text-sm text-muted">
          {isOwner ? "Nothing here yet. Use ⋯ to add Shows." : "Nothing here yet."}
        </p>
      )}

      {/* ── ⋯ menu ── */}
      <BottomSheet open={sheet === "menu"} onClose={() => setSheet(null)} title={title} size="content">
        <div className="flex flex-col pb-4">
          <MenuRow onClick={() => setSheet("cover")}>Edit cover</MenuRow>
          <MenuRow onClick={() => setSheet("rename")}>Rename</MenuRow>
          <MenuRow
            onClick={() => {
              setSheet(null);
              setEditing(true);
            }}
          >
            Rearrange or remove
          </MenuRow>
          <MenuRow onClick={() => setSheet("add")}>Add Shows</MenuRow>
          <MenuRow
            danger
            onClick={() => {
              setSheet(null);
              setConfirmDelete(true);
            }}
          >
            Delete Showcase
          </MenuRow>
        </div>
      </BottomSheet>

      <RenameSheet
        open={sheet === "rename"}
        initial={title}
        onClose={() => setSheet(null)}
        onSave={async (next) => {
          const problem = await renameBoard(supabase, board.id, next);
          if (problem) return problem;
          setTitle(next.trim());
          setSheet(null);
          router.refresh();
          return null;
        }}
      />

      <CoverSheet
        open={sheet === "cover"}
        onClose={() => setSheet(null)}
        userId={board.userId}
        current={coverUrl}
        choices={coverChoices(entries)}
        style={styling ? style : null}
        onStyle={async (next) => {
          const problem = await setBoardStyle(supabase, board.id, next);
          if (problem) return problem;
          setStyle(next);
          router.refresh();
          return null;
        }}
        onPick={async (url) => {
          const problem = await setBoardCover(supabase, releaseMedia, board.id, url, coverUrl);
          if (problem) return problem;
          setCoverUrl(url);
          setSheet(null);
          router.refresh();
          return null;
        }}
      />

      <AddSheet
        open={sheet === "add"}
        onClose={() => setSheet(null)}
        options={addable.filter(
          (a) =>
            !entries.some((e) => e.kind === a.kind && e.playId === a.id) &&
            // A Shot's item plays under its item id; match it by media instead.
            !(a.kind === "shot" && entries.some((e) => e.kind === "shot" && e.media === a.media)),
        )}
        onAdd={async (picks) => {
          // After everything already here, whatever positions it holds.
          const next = Math.max(entries.length - 1, ...Array.from(stored.current.values())) + 1;
          const problem = await addBoardItems(supabase, board.id, picks, next);
          if (problem) return problem;
          setSheet(null);
          setEditing(false);
          router.refresh();
          return null;
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={onDelete}
        title={`Delete ${title}?`}
        body="The Showcase goes. Shows and Shots in it stay where they are. Shows that have ended go back to Your Shows, and leave 30 days after they ended unless another Showcase holds them."
        confirmLabel="Delete"
      />

      <ConfirmDialog
        open={confirmRemove !== null}
        onClose={() => setConfirmRemove(null)}
        onConfirm={() => (confirmRemove ? remove(confirmRemove) : undefined)}
        title="Remove this Show?"
        body="It ended more than 30 days ago, so unless another Showcase holds it, it will be deleted for good."
        confirmLabel="Remove"
      />

      <style>{`@keyframes showcase-jiggle{from{transform:rotate(-1.2deg)}to{transform:rotate(1.2deg)}}`}</style>
    </div>
  );
}

/** A picture, or a video's first frame when there is no still. A photo is never a video. */
function Still({ src, isVideo }: { src: string; isVideo: boolean }) {
  return isVideo ? (
    <video
      poster={BLANK_POSTER}
      src={`${src}#t=0.1`}
      muted
      playsInline
      preload="metadata"
      className="pointer-events-none h-full w-full object-cover"
    />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" draggable={false} className="pointer-events-none h-full w-full object-cover" />
  );
}

function MenuRow({
  children,
  onClick,
  danger = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-5 py-3.5 text-left text-[15px] font-semibold active:bg-white/10 ${danger ? "text-danger" : "text-foreground"}`}
    >
      {children}
    </button>
  );
}

function RenameSheet({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: string;
  onClose: () => void;
  onSave: (next: string) => Promise<string | null>;
}) {
  const [value, setValue] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <BottomSheet open={open} onClose={onClose} title="Rename" size="content">
      <form
        className="flex flex-col gap-3 px-5 pb-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setProblem(await onSave(value));
          setSaving(false);
        }}
      >
        <input
          id="showcase-title"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={40}
          autoFocus
          className="h-12 rounded-[14px] border border-border bg-surface px-4 text-[15px] text-foreground outline-none focus:border-white/30"
        />
        {problem && <p className="text-sm text-danger">{problem}</p>}
        <button
          type="submit"
          disabled={saving || !value.trim()}
          className="h-12 rounded-[14px] bg-foreground text-[15px] font-bold text-background disabled:opacity-50"
        >
          {saving ? <Loader2 size={18} className="mx-auto animate-spin" /> : "Save"}
        </button>
      </form>
    </BottomSheet>
  );
}

/**
 * Edit cover: an image picker. A still from this Showcase, a photo from the
 * device, or back to "the first item". Colour and emoji join this sheet
 * once their migration is applied.
 */
function CoverSheet({
  open,
  onClose,
  userId,
  current,
  choices,
  onPick,
  style,
  onStyle,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  current: string | null;
  choices: BoardEntry[];
  onPick: (url: string | null) => Promise<string | null>;
  /** The board's colour and emoji, or null when they cannot be saved yet (0229). */
  style: { color: string | null; emoji: string | null } | null;
  onStyle: (next: { color: string | null; emoji: string | null }) => Promise<string | null>;
}) {
  const supabase = createClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function pick(url: string | null) {
    setBusy(true);
    setProblem(await onPick(url));
    setBusy(false);
  }

  async function upload(file: File) {
    if (!file.type.startsWith("image/") || isVideoUrl(file.name)) {
      setProblem("Pick a photo for the cover");
      return;
    }
    setBusy(true);
    setProblem(null);
    // The blocklist, as every other upload checks it (0214).
    const hash = await hashImageFile(file);
    if (hash) {
      // Optional, as everywhere else: a failed check lets the upload through,
      // but says so in the log.
      const blocked = tolerate(await supabase.rpc("check_media", { p_hash: hash }), "check_media");
      if (blocked) {
        setBusy(false);
        setProblem("That image can't be used");
        return;
      }
    }
    const small = await shrinkForUpload(file, 1080);
    const ext = (small.type.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
    const path = `${userId}/showcase-cover-${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from("show-media")
      .upload(path, small, { contentType: uploadContentType(small) });
    if (error) {
      setBusy(false);
      setProblem("The upload failed, try again");
      return;
    }
    const url = supabase.storage.from("show-media").getPublicUrl(path).data.publicUrl;
    const failed = await onPick(url);
    if (failed) {
      // The board did not take it, so the file is nobody's.
      void releaseMedia({ files: [{ bucket: "show-media", path }] });
    }
    setProblem(failed);
    setBusy(false);
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Edit cover" size={style ? "tall" : "half"}>
      <div className="flex flex-col gap-4 px-4 pb-6">
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="flex aspect-[3/4] flex-col items-center justify-center gap-1 rounded-[12px] border-2 border-dashed border-border text-[11px] font-semibold text-muted"
          >
            {busy ? <Loader2 size={20} className="animate-spin" /> : <ImagePlus size={20} className="text-accent" />}
            Photo
          </button>
          {choices.map((c) => {
            const on = current === c.thumb;
            return (
              <button
                key={c.itemId}
                type="button"
                disabled={busy}
                aria-pressed={on}
                onClick={() => pick(c.thumb)}
                className="relative aspect-[3/4] overflow-hidden rounded-[12px] bg-surface"
              >
                <Still src={c.thumb} isVideo={false} />
                {on && (
                  <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-[7px] bg-accent text-accent-ink">
                    <Check size={13} strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {current && (
          <button
            type="button"
            disabled={busy}
            onClick={() => pick(null)}
            className="h-11 rounded-[14px] border border-border bg-elevated text-sm font-semibold text-foreground"
          >
            Use the first item instead
          </button>
        )}
        {style && (
          <>
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-widest text-faint">Colour</p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  aria-label="No colour"
                  aria-pressed={!style.color}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setProblem(await onStyle({ ...style, color: null }));
                    setBusy(false);
                  }}
                  className={`h-8 w-8 rounded-[11px] border-2 border-dashed border-border ${!style.color ? "ring-2 ring-white ring-offset-2 ring-offset-elevated" : ""}`}
                />
                {SHOWCASE_COLORS.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    aria-label={c.key}
                    aria-pressed={style.color === c.key}
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setProblem(await onStyle({ ...style, color: c.key }));
                      setBusy(false);
                    }}
                    style={{ background: c.hex }}
                    className={`h-8 w-8 rounded-[11px] ${style.color === c.key ? "ring-2 ring-white ring-offset-2 ring-offset-elevated" : ""}`}
                  />
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-widest text-faint">Emoji</p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={!style.emoji}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setProblem(await onStyle({ ...style, emoji: null }));
                    setBusy(false);
                  }}
                  className={`h-10 rounded-[12px] px-3 text-xs font-semibold text-muted ${!style.emoji ? "bg-white/10" : "bg-surface"}`}
                >
                  None
                </button>
                {SHOWCASE_EMOJI.map((e) => (
                  <button
                    key={e}
                    type="button"
                    aria-pressed={style.emoji === e}
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setProblem(await onStyle({ ...style, emoji: cleanEmoji(e) }));
                      setBusy(false);
                    }}
                    className={`h-10 w-10 rounded-[12px] text-lg ${style.emoji === e ? "bg-white/10" : "bg-surface"}`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {problem && <p className="text-sm text-danger">{problem}</p>}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
        />
      </div>
    </BottomSheet>
  );
}

function AddSheet({
  open,
  onClose,
  options,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  options: Addable[];
  onAdd: (picks: { kind: "show" | "shot"; id: string }[]) => Promise<string | null>;
}) {
  const [picks, setPicks] = useState<{ kind: "show" | "shot"; id: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const order = useMemo(() => new Map(picks.map((p, i) => [`${p.kind}:${p.id}`, i + 1])), [picks]);

  function toggle(o: Addable) {
    haptics.select();
    setPicks((prev) => {
      const at = prev.findIndex((p) => p.kind === o.kind && p.id === o.id);
      return at === -1 ? [...prev, { kind: o.kind, id: o.id }] : prev.filter((_, i) => i !== at);
    });
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Add to Showcase"
      size="tall"
      footer={
        <div className="px-4 pb-4 pt-2">
          {problem && <p className="mb-2 text-sm text-danger">{problem}</p>}
          <button
            type="button"
            disabled={busy || picks.length === 0}
            onClick={async () => {
              setBusy(true);
              const failed = await onAdd(picks);
              setProblem(failed);
              setBusy(false);
              if (!failed) setPicks([]);
            }}
            className="h-12 w-full rounded-[14px] bg-accent text-[15px] font-bold text-accent-ink disabled:opacity-40"
          >
            {busy ? <Loader2 size={18} className="mx-auto animate-spin" /> : picks.length ? `Add ${picks.length}` : "Add"}
          </button>
        </div>
      }
    >
      {options.length === 0 ? (
        <p className="px-6 py-8 text-center text-sm text-muted">
          Everything you can add is already here. Post a Show and it can join.
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-1 px-1 pb-4">
          {options.map((o) => {
            const n = order.get(`${o.kind}:${o.id}`);
            const still = o.poster ?? o.media;
            return (
              <button
                key={`${o.kind}:${o.id}`}
                type="button"
                aria-pressed={!!n}
                onClick={() => toggle(o)}
                className={`relative aspect-[3/4] overflow-hidden rounded-[10px] bg-surface ${n ? "ring-2 ring-white" : ""}`}
              >
                <Still src={still} isVideo={!o.poster && isVideoUrl(o.media)} />
                <span className="absolute left-1.5 top-1.5 rounded-[6px] bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {o.kind === "show" ? "Show" : "Shot"}
                </span>
                {n && (
                  <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-[8px] bg-accent text-xs font-bold text-accent-ink">
                    {n}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </BottomSheet>
  );
}
