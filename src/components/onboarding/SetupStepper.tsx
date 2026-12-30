"use client";

import { useEffect, useState, useTransition } from "react";
import { FIRST_INTERESTS, FIRST_TAGS, profileMissing, SIGNUP_MAX_TAGS, signupLink } from "@hypefy/core/signup-flow";
import { packDraft, readDraft } from "@hypefy/core/profile-draft";
import { saveProfile } from "@/app/setup-profile/actions";
import { Chips } from "@/components/auth/flow/Chips";
import { Tiles } from "@/components/auth/flow/Tiles";
import { FlowScreen, PRIMARY, QUIET, Title } from "@/components/auth/flow/FlowScreen";
import { BigProfile, EditCard, SmallProfile, type PictureKind, type ProfileForm } from "@/components/onboarding/ProfileCard";
// The same editor Settings uses, so a photo is framed identically whether
// it is set during setup or changed later.
import { ImageCropper } from "@/components/post/ImageCropper";
import { uploadAvatar, shrinkInCanvas } from "@/lib/avatar-upload";
import { uploadBanner } from "@/lib/banner-upload";
import { dropClaimedName, dropProfileDraft, keepClaimedName, keepProfileDraft, readClaimedName, readProfileDraft } from "@/lib/claimed-name";
import { haptics } from "@/lib/haptics";
import { INTERESTS, PROFILE_TAGS, PRONOUNS } from "@/lib/profile";
import { createClient } from "@/lib/supabase/client";
import { useFlowStep } from "@/lib/useFlowStep";
import { useUsernameCheck } from "@/lib/useUsernameCheck";

const MB = 1024 * 1024;

/**
 * Making the profile, in two pages: who you are (photo, banner, name,
 * username, bio, link; only the name and username are needed), changed on
 * the card itself, then more about you, which can be skipped. Nothing is saved
 * to the account until the end of the second. Leaving halfway comes back here,
 * with what was typed kept on this browser.
 */
export function SetupStepper({ userId, initial }: { userId: string; initial: ProfileForm & { username: string } }) {
  const supabase = createClient();
  const [step, goTo, goBack] = useFlowStep<"profile" | "about">("profile");
  const [form, setForm] = useState<ProfileForm>(initial);
  /** Read before anything is written over it. */
  const [draftRead, setDraftRead] = useState(false);
  const name = useUsernameCheck({ initial: initial.username, userId });
  const [uploading, setUploading] = useState<PictureKind | null>(null);
  /** Chosen file waiting to be framed. The cropper owns it until done. */
  const [crop, setCrop] = useState<{ src: string; kind: PictureKind } | null>(null);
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

  // Left halfway, here and back. The browser's storage, so not known until
  // the page is in it.
  useEffect(() => {
    const kept = readDraft(readProfileDraft(), userId);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (kept) setForm((prev) => ({ ...prev, ...kept }));
    setDraftRead(true);
  }, [userId]);
  useEffect(() => {
    if (draftRead) keepProfileDraft(packDraft(userId, form));
  }, [draftRead, userId, form]);

  function set<K extends keyof ProfileForm>(key: K, val: ProfileForm[K]) {
    setForm((prev) => ({ ...prev, [key]: val }));
    setError(null);
  }

  /** Refuse a file here, before the cropper ever sees it. */
  function pick(kind: PictureKind, file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) return setError("Please choose an image file.");
    if (file.size > 10 * MB) return setError("Image must be under 10MB.");
    setCrop({ src: URL.createObjectURL(file), kind });
  }

  async function uploadCropped(kind: PictureKind, blob: Blob) {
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
      dropProfileDraft();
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
      keepProfileDraft(packDraft(userId, form));
      setError(res.error);
      // Everything that can be refused is on the first page.
      goBack();
      name.recheck();
    });
  }

  const side = (
    <div className="flex h-full items-center justify-center bg-background px-12">
      <div className="w-full max-w-[600px]">
        <BigProfile form={form} username={name.username} uploading={uploading} onPick={pick} />
      </div>
    </div>
  );
  const problem = error && <p role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-sm font-medium text-[#fca5a5]">{error}</p>;

  if (step === "about") {
    const some = form.tags.length + form.interests.length > 0 || !!form.pronouns;
    return (
      <form onSubmit={finish}>
        <FlowScreen
          step="about"
          pinned
          onBack={goBack}
          side={side}
          footer={
            <button type="submit" disabled={pending} className={some ? PRIMARY : QUIET}>
              {pending ? "Setting up…" : some ? "Next" : "Skip for now"}
            </button>
          }
        >
          <Title>More about you.</Title>
          <SmallProfile form={form} username={name.username} />
          {problem}
          <div className="flex flex-col gap-6 pt-1">
            <Tiles label="What are you into?" note="Shapes your feed" options={INTERESTS} first={FIRST_INTERESTS} picked={form.interests} onChange={(v) => set("interests", v)} />
            <Chips label="What do you do?" options={PROFILE_TAGS} first={FIRST_TAGS} picked={form.tags} onChange={(v) => set("tags", v)} max={SIGNUP_MAX_TAGS} />
            <Chips label="Pronouns" note="Optional" options={PRONOUNS} picked={form.pronouns ? [form.pronouns] : []} onChange={(v) => set("pronouns", v[0] ?? null)} max={1} />
          </div>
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
          side={side}
          footer={
            <>
              <button type="submit" disabled={(!!missing && name.status !== "offline") || !!uploading} className={PRIMARY}>
                {uploading ? "Uploading…" : name.status === "offline" ? "Check again" : (missing ?? "Next")}
              </button>
              <p className="flex h-11 items-center justify-center text-sm text-[#b4b4b4]">You can change all of it later.</p>
            </>
          }
        >
          <Title>Make your profile.</Title>
          <p className="-mt-2 text-[15px] text-[#b4b4b4]">This is what people see. Tap a part to change it.</p>
          {problem}
          <div className="-mx-2 lg:mx-0">
            <EditCard form={form} uploading={uploading} onPick={pick} name={name} set={set} linkBad={linkBad} onLinkBad={setLinkBad} onNameEdit={() => setError(null)} />
          </div>
        </FlowScreen>
      </form>
    </>
  );
}
