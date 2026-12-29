import type { ReactNode } from "react";
import Link from "next/link";
import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { ProfileBanner } from "@/components/profile/ProfileBanner";
import { accentVars } from "@/lib/profile-accent";
import { FollowStats } from "@/components/profile/FollowStats";
import { VerifiedBadgeButton } from "@/components/billing/VerifiedBadgeButton";
import { DisplayName } from "@/components/ui/DisplayName";
import { HyperStar } from "@/components/ui/HyperStar";
import { MutualHyperBadge } from "@/components/ui/MutualHyperBadge";
import { AnthemChip } from "@/components/profile/AnthemChip";
import { FeatureOnly } from "@/components/features/FeatureOnly";
import {
  ProfileStatusBubble,
  type ProfileNote,
} from "@/components/profile/ProfileStatusBubble";
import { STATUS_ENABLED } from "@/lib/status-feature";
import { SharedFollowsLine } from "@/components/profile/SharedFollowsLine";
import { DesktopWideMark } from "@/components/profile/DesktopWideMark";

/**
 * Profile hero — banner, the squircle avatar overlapping its bottom-left
 * corner, post/follower/following counts beside it, identity, and tags.
 * Shared by the own-profile and public-profile pages so they can't drift.
 */
export function ProfileHeader({
  name,
  username,
  pronouns = null,
  memberNo = null,
  joinedAt = null,
  interests = [],
  bio,
  tags,
  hue,
  avatarUrl,
  bannerUrl,
  hasActiveShow,
  entryShowId,
  userId,
  currentUserId,
  stats,
  actions,
  verified = false,
  isHyper = false,
  isMutualHyper = false,
  anthemEditable = false,
  anthem = null,
  note = null,
  noteEditable = false,
  accentId,
  cosmetics = null,
}: {
  name: string;
  username: string | null;
  /** One of PRONOUNS, or null. Beside the handle, in the same quiet grey. */
  pronouns?: string | null;
  /** For the Hypefy ID behind the avatar: the number, the date, the line. */
  memberNo?: number | null;
  joinedAt?: string | null;
  interests?: string[];
  bio: string | null;
  tags: string[];
  hue: number;
  avatarUrl: string | null | undefined;
  bannerUrl: string | null | undefined;
  hasActiveShow: boolean;
  entryShowId: string | null;
  userId: string;
  currentUserId: string | null;
  stats: { posts: number; followers: number; following: number };
  actions?: ReactNode;
  verified?: boolean;
  isHyper?: boolean;
  isMutualHyper?: boolean;
  anthemEditable?: boolean;
  anthem?: unknown;
  note?: ProfileNote;
  noteEditable?: boolean;
  /** Profile owner's accent. Tints THIS subtree only. */
  accentId?: string | null;
  /** Premium and Shop styling: name font and glow, decoration, banner. */
  cosmetics?: { is_premium?: boolean | null; name_font?: string | null; name_glow?: string | null; avatar_decoration?: string | null } | null;
}) {
  const isPremium = !!cosmetics?.is_premium;
  return (
    // Redefining the two accent variables here re-tints every bg-accent /
    // text-accent below it and nothing else — the bottom nav and feed are not
    // descendants, so the viewer's own chrome stays Hypefy lime.
    <div style={accentVars(accentId)} data-profile-header>
      {/* The desktop layout (the cover) is CSS keyed on this mark; the data-ph-*
          names below are what it places. Phones ignore both. */}
      <DesktopWideMark />
      {/* Relative wrapper, not the banner itself: ProfileBanner carries the
          caller's margins, and the pencil has to sit inside those. */}
      <div className="relative mx-2 mt-2" data-ph-banner>
        <ProfileBanner
          bannerUrl={bannerUrl}
          isPremium={isPremium}
          className="rounded-card"
        />
      </div>

      <div className="px-4" data-ph-body>
        {/* Avatar + stats */}
        <div className="flex items-end gap-4" data-ph-top>
          <div className="relative -mt-11 inline-block rounded-[26px] shadow-[0_8px_20px_rgba(0,0,0,0.45)]" data-ph-avatar>
            {STATUS_ENABLED && (
              <ProfileStatusBubble
                note={note}
                editable={noteEditable}
                me={{ name, hue, avatarUrl: avatarUrl ?? null }}
                ownerId={userId}
                viewerId={currentUserId}
              />
            )}
            <ProfileAvatar
              name={name}
              hue={hue}
              avatarUrl={avatarUrl}
              hasActiveShow={hasActiveShow}
              showId={entryShowId}
              wearer={cosmetics}
              card={{
                cosmetics: cosmetics ?? undefined,
                accentId,
                userId,
                name,
                username,
                pronouns,
                bio,
                tags,
                interests,
                hue,
                avatarUrl,
                verified,
                joinedAt,
                memberNo,
                anthem,
                stats,
                isOwn: currentUserId === userId,
              }}
            />
          </div>
          <FollowStats
            username={username}
            posts={stats.posts}
            followers={stats.followers}
            following={stats.following}
          />
        </div>

        {/* Identity */}
        <div className="mt-3" data-ph-identity>
          <span className="flex items-center gap-1 text-base font-bold leading-tight">
            <DisplayName name={name} profile={cosmetics} />
            {verified && (
              <VerifiedBadgeButton name={name} isOwn={currentUserId === userId} />
            )}
            {isHyper && <HyperStar className="h-4 w-4 shrink-0" />}
            {isMutualHyper && <MutualHyperBadge />}
            {/* Not in the app: the plans it leads to cannot be bought there,
                so the chip would be an invitation to a page with no way to
                accept it. Hidden until the page knows where it is running,
                so the app never shows it for a moment and takes it back. */}
            {!verified && currentUserId === userId && (
              <FeatureOnly id="purchase">
                <Link
                  href="/premium/badge"
                  className="ml-1 rounded-full border border-verified/30 px-2 py-0.5 text-[11px] font-bold text-verified transition-colors hover:bg-verified/10"
                >
                  Get verified
                </Link>
              </FeatureOnly>
            )}
          </span>
          {(username || pronouns) && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
              {username && <span>@{username}</span>}
              {username && pronouns && <span aria-hidden className="text-faint">·</span>}
              {pronouns && <span>{pronouns}</span>}
            </p>
          )}
          {/* No box of its own on a phone; the desktop cover sets the song
              and the bio side by side under the banner. */}
          <div className="contents" data-ph-intro>
            <AnthemChip
              anthem={anthem}
              editable={anthemEditable}
              userId={anthemEditable ? userId : undefined}
            />
            {bio && <p className="mt-1.5 text-sm leading-snug">{bio}</p>}
            {/* Someone else's profile: the people you have in common. Not on
                your own, where it would compare you to yourself. */}
            {currentUserId && currentUserId !== userId && (
              <SharedFollowsLine otherId={userId} />
            )}
          </div>
        </div>

        {/* Profile tags */}
        {tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5" data-ph-tags>
            {tags.map((tag) => (
              <span
                key={tag}
                className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {actions && <div className="mt-3 flex gap-2" data-ph-actions>{actions}</div>}
      </div>
    </div>
  );
}
