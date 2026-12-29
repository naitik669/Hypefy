"use client";

import { useRef, useState } from "react";
import { Camera, Link2, Loader2, Plus } from "lucide-react";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { LINK_PROBLEM, SIGNUP_BIO_MAX, SIGNUP_NAME_MAX, signupLink } from "@hypefy/core/signup-flow";
import { Field, LongField } from "@/components/auth/flow/Field";
import { NameIdeas } from "@/components/auth/flow/NameIdeas";
import { Avatar } from "@/components/ui/Avatar";
import type { useUsernameCheck } from "@/lib/useUsernameCheck";
import { usernameFromName } from "@/lib/username-seed";

export type ProfileForm = {
  displayName: string;
  avatarHue: number;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string;
  link: string;
  tags: string[]; // stored as profile_tags
  interests: string[];
  pronouns: string | null;
};
export type PictureKind = "avatar" | "banner";
type Name = ReturnType<typeof useUsernameCheck>;
type Pictures = { form: ProfileForm; uploading: PictureKind | null; onPick: (kind: PictureKind, file: File) => void };
type Set = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => void;

/** Their banner, or their colour until there is one. */
function Banner({ form }: { form: ProfileForm }) {
  const hue = form.avatarHue;
  return (
    <div className="h-full w-full" style={{ background: `linear-gradient(145deg, hsl(${hue} 45% 46%), hsl(${(hue + 36) % 360} 45% 34%))` }}>
      {form.bannerUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={form.bannerUrl} alt="" className="h-full w-full object-cover" />
      )}
    </div>
  );
}

function Face({ form, username, size, big }: { form: ProfileForm; username: string; size: number; big?: boolean }) {
  const src = big ? avatarFullUrl(form.avatarUrl) : form.avatarUrl;
  return <Avatar name={form.displayName.trim() || username} hue={form.avatarHue} src={src ?? undefined} size={size} />;
}

/** The banner and photo, each with the button that changes it. `on` is the colour behind them. */
function PicturesRow({ form, username, uploading, onPick, big, on }: Pictures & { username: string; big?: boolean; on: string }) {
  const files = useRef<HTMLInputElement>(null);
  const kind = useRef<PictureKind>("avatar");
  function choose(k: PictureKind) {
    kind.current = k;
    files.current?.click();
  }
  const icon = (k: PictureKind) => (uploading === k ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} strokeWidth={2.2} />);
  return (
    <div>
      <input
        ref={files}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(kind.current, f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        aria-label={form.bannerUrl ? "Change banner" : "Add a banner"}
        onClick={() => choose("banner")}
        disabled={!!uploading}
        className={`relative block w-full overflow-hidden ${big ? "aspect-[3/1] rounded-[28px]" : "h-[132px]"}`}
      >
        <Banner form={form} />
        <span className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#0a0a0aa6]">{icon("banner")}</span>
      </button>
      <button
        type="button"
        aria-label={form.avatarUrl ? "Change photo" : "Add a photo"}
        onClick={() => choose("avatar")}
        disabled={!!uploading}
        className={`relative ml-4 block w-fit rounded-[34%] p-[5px] ${big ? "-mt-[72px]" : "-mt-[54px]"} ${on}`}
      >
        <Face form={form} username={username} size={big ? 150 : 100} big={big} />
        <span className={`absolute -bottom-1.5 -right-2.5 rounded-[18px] p-1 ${on}`}>
          <span className="flex h-9 w-9 items-center justify-center rounded-[14px] bg-accent text-accent-ink">{icon("avatar")}</span>
        </span>
      </button>
    </div>
  );
}

/** The profile as people will see it: the desktop's left panel, where there is room to show it whole. */
export function BigProfile({ username, ...pictures }: Pictures & { username: string }) {
  const { form } = pictures;
  return (
    <div>
      <PicturesRow {...pictures} username={username} big on="bg-background" />
      <div className="px-4 pt-3">
        <p className={`truncate pb-1 text-[44px] font-extrabold leading-[1.15] tracking-[-0.035em] ${form.displayName ? "" : "text-[#8f8f8f]"}`}>{form.displayName || "Your name"}</p>
        <p className="truncate text-[17px] text-[#b4b4b4]">{[`@${username || "username"}`, form.pronouns].filter(Boolean).join(" · ")}</p>
        {form.bio && <p className="mt-2 line-clamp-3 text-[17px] leading-snug text-[#e4e4e4] [overflow-wrap:anywhere]">{form.bio}</p>}
        {form.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {form.tags.map((t) => (
              <span key={t} className="rounded-[10px] bg-[#2a2a2a] px-2.5 py-1 text-[13px] font-bold">{t}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The card so far, small: the top of "More about you" on a phone. */
export function SmallProfile({ form, username }: { form: ProfileForm; username: string }) {
  return (
    <div className="overflow-hidden rounded-[22px] bg-[#161616] lg:hidden">
      <div className="h-16"><Banner form={form} /></div>
      <div className="flex items-center gap-3 px-3.5 pb-3">
        <div className="-mt-6 shrink-0 rounded-[34%] bg-[#161616] p-1"><Face form={form} username={username} size={56} /></div>
        <div className="min-w-0 pt-2">
          <p className="truncate text-[17px] font-extrabold leading-[22px]">{form.displayName}</p>
          <p className="text-[13px] font-semibold leading-[18px] text-[#cfcfcf]">{[`@${username}`, form.pronouns, ...form.tags].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
    </div>
  );
}

/** The profile, changed right where it shows. On the desktop the pictures are on the left. */
export function EditCard({
  name,
  set,
  linkBad,
  onLinkBad,
  onNameEdit,
  ...pictures
}: Pictures & { name: Name; set: Set; linkBad: boolean; onLinkBad: (bad: boolean) => void; onNameEdit: () => void }) {
  const { form } = pictures;
  return (
    <div className="overflow-hidden rounded-[28px] bg-[#161616]">
      <div className="lg:hidden"><PicturesRow {...pictures} username={name.username} on="bg-[#161616]" /></div>
      <div className="flex flex-col gap-2 p-3">
        <input
          aria-label="Name"
          placeholder="Your name"
          autoComplete="name"
          maxLength={SIGNUP_NAME_MAX}
          value={form.displayName}
          onChange={(e) => set("displayName", e.target.value.slice(0, SIGNUP_NAME_MAX))}
          // Nobody who came straight through Google has claimed a name
          // yet, so offer one made from this.
          onBlur={() => {
            const guess = name.username ? "" : usernameFromName(form.displayName);
            if (guess) name.change(guess, 0);
          }}
          className="h-14 w-full rounded-2xl border-2 border-transparent bg-[#2a2a2a] px-3 text-[28px] font-extrabold tracking-[-0.03em] caret-accent outline-none placeholder:text-[#a0a0a0] focus:border-white"
        />
        <UsernameRow name={name} onEdit={onNameEdit} />
        <Optional icon={<Plus size={18} />} prompt="Add a line about you" filled={!!form.bio}>
          {(autoFocus) => <LongField label="Bio" placeholder="What are you about?" autoFocus={autoFocus} max={SIGNUP_BIO_MAX} value={form.bio} onChange={(v) => set("bio", v)} />}
        </Optional>
        <Optional icon={<Link2 size={18} />} prompt="Add a link" filled={!!form.link}>
          {(autoFocus) => (
            <Field
              label="Link"
              placeholder="yoursite.com"
              inputMode="url"
              autoComplete="url"
              autoCapitalize="none"
              autoCorrect="off"
              autoFocus={autoFocus}
              value={form.link}
              onChange={(v) => {
                set("link", v);
                onLinkBad(false);
              }}
              onBlur={() => onLinkBad(!signupLink(form.link).ok)}
              error={linkBad ? LINK_PROBLEM : null}
            />
          )}
        </Optional>
      </div>
    </div>
  );
}

/** A line that can be left out: a row that says what it is for, and the field itself once it is tapped. */
function Optional({ icon, prompt, filled, children }: { icon: React.ReactNode; prompt: string; filled: boolean; children: (autoFocus: boolean) => React.ReactNode }) {
  const [tapped, setTapped] = useState(false);
  // Open for good once it has something in it: folding it away on blur would
  // move the row below out from under the finger that is tapping it.
  const [open] = useState(filled);
  if (open || tapped) return children(tapped);
  return (
    <button type="button" onClick={() => setTapped(true)} className="flex h-[52px] w-full items-center gap-2.5 rounded-[14px] bg-[#272727] px-3.5 text-left text-[15px] font-semibold text-[#cfcfcf]">
      {icon}
      <span className="flex-1">{prompt}</span>
      <span className="text-[13px] text-[#b4b4b4]">Optional</span>
    </button>
  );
}

/** "@maya" with a way to change it. The field is there from the start only while there is no name to show. */
function UsernameRow({ name, onEdit }: { name: Name; onEdit: () => void }) {
  const [editing, setEditing] = useState(false);
  /** The good name being changed, to go back to. */
  const [kept, setKept] = useState<string | null>(null);
  const settled = name.ready || name.status === "checking";

  if (!editing && settled) {
    return (
      <div className="flex min-h-11 items-center justify-between gap-3 pl-3">
        <span className="min-w-0 truncate text-[15px] font-semibold text-[#cfcfcf]">@{name.username}</span>
        <button
          type="button"
          onClick={() => {
            setKept(name.username);
            setEditing(true);
          }}
          className="h-11 shrink-0 rounded-[14px] bg-[#272727] px-4 text-sm font-bold"
        >
          Change username
        </button>
      </div>
    );
  }

  const changed = name.username !== kept;
  return (
    <div className="flex flex-col gap-2.5">
      <Field
        label={kept ? "New username" : "Username"}
        prefix="@"
        placeholder="@yourname"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoFocus={editing && !!kept}
        value={name.username}
        onChange={(v) => {
          setEditing(true);
          name.change(v);
          onEdit();
        }}
        error={name.problem}
        ok={name.ready && changed}
        note={name.ready && changed ? "It's yours if you want it." : null}
      />
      <NameIdeas name={name} />
      {editing && (
        <div className="flex gap-2">
          {changed && !name.problem && (
            <button type="button" disabled={!name.ready} onClick={() => setEditing(false)} className="h-11 min-w-0 flex-1 truncate rounded-[14px] bg-accent px-3 text-sm font-bold text-accent-ink disabled:bg-[#2a2a2a] disabled:text-[#a6a6a6]">
              {name.username ? `Use @${name.username}` : "Use this name"}
            </button>
          )}
          {kept && (
            <button
              type="button"
              onClick={() => {
                if (changed) name.change(kept, 0);
                setEditing(false);
              }}
              className="h-11 min-w-0 flex-1 truncate rounded-[14px] bg-[#272727] px-3 text-sm font-bold"
            >
              Keep @{kept}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
