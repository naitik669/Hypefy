"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Camera, Loader2 } from "lucide-react";
import {
  LINK_PROBLEM,
  profileMissing,
  SIGNUP_BIO_MAX,
  SIGNUP_MAX_TAGS,
  SIGNUP_NAME_MAX,
  SIGNUP_NAME_MIN,
  signupLink,
} from "@hypefy/core/signup-flow";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { saveProfile } from "@/app/setup-profile/actions";
import { FlowScreen, PLAIN, PRIMARY, Title } from "@/components/auth/flow/FlowScreen";
import { Field, LongField } from "@/components/auth/flow/Field";
import { NameIdeas } from "@/components/auth/flow/NameIdeas";
import { PickField } from "@/components/auth/flow/PickField";
// The same editor Settings uses, so a photo is framed identically whether
// it is set during setup or changed later.
import { ImageCropper } from "@/components/post/ImageCropper";
import { uploadAvatar, shrinkInCanvas } from "@/lib/avatar-upload";
import { uploadBanner } from "@/lib/banner-upload";
import { dropClaimedName, keepClaimedName, readClaimedName } from "@/lib/claimed-name";
import { haptics } from "@/lib/haptics";
import { INTERESTS, PROFILE_TAGS, PRONOUNS } from "@/lib/profile";
import { createClient } from "@/lib/supabase/client";
import { usernameFromName } from "@/lib/username-seed";
import { useFlowStep } from "@/lib/useFlowStep";
import { useUsernameCheck } from "@/lib/useUsernameCheck";

type FormState = {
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

type Kind = "avatar" | "banner";
const MB = 1024 * 1024;

/**
 * Making the profile, in two pages: who you are (photo, banner, name,
 * username, bio, link; only the name and username are needed), then more
 * about you, which can be skipped. Nothing is saved until the end of the
 * second, so leaving halfway comes back here.
 */
export function SetupStepper({ userId, initial }: { userId: string; initial: FormState & { username: string } }) {
  const supabase = createClient();
  const [step, goTo, goBack] = useFlowStep<"profile" | "about">("profile");
  const [form, setForm] = useState<FormState>(initial);
  const name = useUsernameCheck({ initial: initial.username, userId });
  const [uploading, setUploading] = useState<Kind | null>(null);
  /** Chosen file waiting to be framed. The cropper owns it until done. */
  const [crop, setCrop] = useState<{ src: string; kind: Kind } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [linkBad, setLinkBad] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // The name claimed on the first screen, when the account does not carry it:
  // Google hands back an account that never saw our form.
  useEffect(() => {
    const claimed = initial.username ? "" : readClaimedName();
    if (claimed) name.change(claimed, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function set<K extends keyof FormState>(key: K, val: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: val }));
    setError(null);
  }

  /** Refuse a file here, before the cropper ever sees it. */
  function pick(kind: Kind, file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) return setError("Please choose an image file.");
    if (file.size > 10 * MB) return setError("Image must be under 10MB.");
    setCrop({ src: URL.createObjectURL(file), kind });
  }

  async function uploadCropped(kind: Kind, blob: Blob) {
    setUploading(kind);
    setError(null);
    if (kind === "avatar") {
      // Two files, the full crop and a small copy every screen draws; the
      // URL saved is the small one. See @hypefy/core/avatar-variants.
      const res = await uploadAvatar({
        bucket: supabase.storage.from("avatars"),
        userId,
        blob,
        shrink: shrinkInCanvas,
      });
      if (res.ok) set("avatarUrl", res.url);
      else setError(res.message);
    } else {
      const res = await uploadBanner({ bucket: supabase.storage.from("banners"), userId, blob });
      if (res.ok) set("bannerUrl", res.url);
      else setError(res.message);
    }
    setUploading(null);
  }

  const missing = profileMissing({ displayName: form.displayName, usernameReady: name.ready });

  function next(e: React.FormEvent) {
    e.preventDefault();
    if (name.status === "offline") return name.recheck();
    if (missing || uploading) return;
    if (!signupLink(form.link).ok) return setLinkBad(true);
    haptics.tap();
    setError(null);
    goTo("about");
  }

  function finish(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    haptics.success();
    startTransition(async () => {
      // A profile that saves moves on to people to follow and never returns.
      // Dropped first for that reason, and kept again if it is refused.
      dropClaimedName();
      const res = await saveProfile({
        displayName: form.displayName,
        username: name.username,
        bio: form.bio,
        profileTags: form.tags,
        avatarHue: form.avatarHue,
        avatarUrl: form.avatarUrl,
        bannerUrl: form.bannerUrl,
        pronouns: form.pronouns,
        interests: form.interests,
        link: form.link,
      });
      if (!res?.error) return;
      keepClaimedName(name.username);
      setError(res.error);
      // Everything that can be refused is on the first page.
      goBack();
      name.recheck();
    });
  }

  const card = (big: boolean) => (
    <ProfileCard big={big} form={form} username={name.username} uploading={uploading} onPick={pick} />
  );
  const problem = error && <p role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-sm font-medium text-[#fca5a5]">{error}</p>;

  if (step === "about") {
    const some = form.tags.length + form.interests.length > 0 || !!form.pronouns;
    const list = (label: string) => ({ label, open: open === label, onOpen: (o: boolean) => setOpen(o ? label : null) });
    return (
      <form onSubmit={finish}>
        <FlowScreen
          step="about"
          onBack={goBack}
          side={<Side>{card(true)}</Side>}
          footer={
            <button type="submit" disabled={pending} className={some ? PRIMARY : PLAIN}>
              {pending ? "Setting up…" : some ? "Next" : "Skip for now"}
            </button>
          }
        >
          <Title>More about you</Title>
          <div className="flex items-start gap-3.5 rounded-[22px] bg-[#161616] p-3.5 lg:hidden">
            <Face form={form} size={64} />
            <div className="min-w-0 pt-1">
              <p className="truncate text-xl font-extrabold tracking-tight">{form.displayName}</p>
              <p className="truncate text-sm text-[#b4b4b4]">
                @{name.username}
                {form.pronouns && ` · ${form.pronouns}`}
              </p>
              <Tags tags={form.tags} />
            </div>
          </div>
          {problem}
          <div className="flex flex-col gap-3">
            <PickField {...list("What do you do?")} options={PROFILE_TAGS} picked={form.tags} onChange={(v) => set("tags", v)} max={SIGNUP_MAX_TAGS} />
            <PickField {...list("What are you into?")} options={INTERESTS} picked={form.interests} onChange={(v) => set("interests", v)} />
            <PickField {...list("Pronouns")} options={PRONOUNS} picked={form.pronouns ? [form.pronouns] : []} onChange={(v) => set("pronouns", v[0] ?? null)} max={1} />
          </div>
          <p className="text-sm leading-normal text-[#b4b4b4]">
            What you do and your pronouns show on your profile. What you&apos;re into shapes your feed.
          </p>
        </FlowScreen>
      </form>
    );
  }

  return (
    <>
      {crop && (
        <ImageCropper
          src={crop.src}
          aspect={crop.kind === "banner" ? 3 : 1}
          label={crop.kind === "banner" ? "Frame your banner" : "Frame your photo"}
          onCancel={() => {
            URL.revokeObjectURL(crop.src);
            setCrop(null);
          }}
          onDone={(blob) => {
            URL.revokeObjectURL(crop.src);
            setCrop(null);
            void uploadCropped(crop.kind, blob);
          }}
        />
      )}
      <form onSubmit={next}>
        <FlowScreen
          step="profile"
          side={<Side>{card(true)}</Side>}
          footer={
            <button type="submit" disabled={(!!missing && name.status !== "offline") || !!uploading} className={PRIMARY}>
              {uploading ? "Uploading…" : name.status === "offline" ? "Check again" : (missing ?? "Next")}
            </button>
          }
        >
          <Title>Make your profile</Title>
          <div className="-mx-1 lg:hidden">{card(false)}</div>
          {problem}
          <div className="-mx-1 flex flex-col gap-3 lg:mx-0">
            <Field
              label="Name"
              placeholder="What people call you"
              autoComplete="name"
              maxLength={SIGNUP_NAME_MAX}
              value={form.displayName}
              onChange={(v) => set("displayName", v.slice(0, SIGNUP_NAME_MAX))}
              // Nobody who came straight through Google has claimed a name
              // yet, so offer one made from this.
              onBlur={() => {
                const guess = name.username ? "" : usernameFromName(form.displayName);
                if (guess) name.change(guess, 0);
              }}
              ok={form.displayName.trim().length >= SIGNUP_NAME_MIN}
            />
            <Field
              label="Username"
              prefix="@"
              placeholder="@yourname"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={name.username}
              onChange={(v) => {
                name.change(v);
                setError(null);
              }}
              error={name.problem}
              ok={name.ready}
            />
            <NameIdeas name={name} />
            <LongField label="Bio" placeholder="What are you about?" max={SIGNUP_BIO_MAX} value={form.bio} onChange={(v) => set("bio", v)} />
            <Field
              label="Link"
              placeholder="yoursite.com"
              inputMode="url"
              autoComplete="url"
              autoCapitalize="none"
              autoCorrect="off"
              value={form.link}
              onChange={(v) => {
                set("link", v);
                setLinkBad(false);
              }}
              onBlur={() => setLinkBad(!signupLink(form.link).ok)}
              error={linkBad ? LINK_PROBLEM : null}
            />
          </div>
        </FlowScreen>
      </form>
    </>
  );
}

function Side({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center bg-background px-12">
      <div className="w-full max-w-[600px]">{children}</div>
    </div>
  );
}

function Face({ form, size }: { form: FormState; size: number }) {
  return (
    <span className="block shrink-0 overflow-hidden rounded-[30%] bg-[#2a2a2a]" style={{ width: size, height: size }}>
      {form.avatarUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={size > 100 ? avatarFullUrl(form.avatarUrl) : form.avatarUrl} alt="" className="h-full w-full object-cover" />
      )}
    </span>
  );
}

function Tags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {tags.map((t) => (
        <span key={t} className="rounded-[10px] bg-[#2a2a2a] px-2.5 py-1 text-[13px] font-bold">{t}</span>
      ))}
    </div>
  );
}

const CAMERA = "flex h-[34px] w-[34px] items-center justify-center rounded-xl bg-accent text-accent-ink";

/** The profile as it is being made. Its photo and banner are the buttons that add them. */
function ProfileCard({
  big,
  form,
  username,
  uploading,
  onPick,
}: {
  big: boolean;
  form: FormState;
  username: string;
  uploading: Kind | null;
  onPick: (kind: Kind, file: File) => void;
}) {
  const files = useRef<HTMLInputElement>(null);
  const kind = useRef<Kind>("avatar");
  function choose(k: Kind) {
    kind.current = k;
    files.current?.click();
  }
  const camera = (k: Kind) => (
    <span className={CAMERA}>{uploading === k ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} strokeWidth={2.4} />}</span>
  );
  const face = big ? 140 : 92;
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
        className="relative block aspect-[3/1] w-full overflow-hidden rounded-[18px] bg-[#1a1a1a]"
      >
        {form.bannerUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={form.bannerUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute right-3 top-3">{camera("banner")}</span>
          </>
        ) : (
          <span className="absolute inset-0 flex items-center justify-center gap-2.5 text-[15px] font-bold">
            {camera("banner")}
            Add a banner
          </span>
        )}
      </button>
      <div className="px-3">
        <button
          type="button"
          aria-label={form.avatarUrl ? "Change photo" : "Add a photo"}
          onClick={() => choose("avatar")}
          disabled={!!uploading}
          className="relative block rounded-[34%] bg-background p-[5px]"
          style={{ marginTop: -(face * 0.42) }}
        >
          <Face form={form} size={face} />
          {!form.avatarUrl && (
            <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-[#b4b4b4]">Add photo</span>
          )}
          <span className="absolute -bottom-1 -right-1 rounded-[15px] bg-background p-[3px]">{camera("avatar")}</span>
        </button>
        <p className={`mt-2 truncate font-extrabold leading-[1.15] tracking-[-0.035em] ${big ? "text-[44px]" : "text-[28px]"} ${form.displayName ? "" : "text-[#8f8f8f]"}`}>
          {form.displayName || "Your name"}
        </p>
        <p className="truncate text-[15px] text-[#b4b4b4]">
          @{username || "username"}
          {form.pronouns && ` · ${form.pronouns}`}
        </p>
        {form.bio && <p className="mt-1.5 line-clamp-3 text-[15px] leading-snug text-[#e4e4e4] [overflow-wrap:anywhere]">{form.bio}</p>}
        {big && <Tags tags={form.tags} />}
      </div>
    </div>
  );
}
