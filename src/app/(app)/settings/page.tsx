import Link from "next/link";
import { CookiePreferencesButton } from "@/components/consent/ConsentBanner";
import {
  LibraryBig,
  History,
  Archive,
  UserCircle,
  Shield,
  ShieldCheck,
  Lock,
  Bell,
  Hash,
  BarChart3,
  Star,
  UserPlus,
  CalendarClock,
  HelpCircle,
  ShieldAlert,
  Sparkles,
  ShoppingBag,
  Activity,
  Mail,
  Image as ImageIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { SignOutButton } from "@/components/SignOutButton";
import { AccountSwitcher } from "@/components/settings/AccountSwitcher";
import { InviteRow } from "@/components/growth/InviteButton";
import { SettingsCard, SettingsRow } from "@/components/settings/SettingsCard";
import { PremiumSettingsRow } from "@/components/billing/PremiumSettingsRow";
import { getPrivateProfile } from "@/lib/profile";
import { SAVED_PROFILE_COLUMNS } from "@/lib/saved-accounts";

const ITEMS = [
  {
    href: "/settings/profile",
    label: "Edit profile",
    sub: "Photo, banner, name, bio, tags",
    icon: UserCircle,
  },
  {
    href: "/settings/style",
    label: "Your style",
    sub: "Name font, glow, avatar decoration, banners",
    icon: Sparkles,
  },
  {
    href: "/marketplace",
    label: "Marketplace",
    sub: "Frames, bubbles, themes and more",
    icon: ShoppingBag,
  },
  {
    href: "/settings/account",
    label: "Account",
    sub: "Email and login",
    icon: Shield,
  },
  // Security was buried as a single toggle at the bottom of Privacy, which is
  // the wrong place for the thing that decides whether a stolen password is
  // enough to get in.
  {
    href: "/settings/security",
    label: "Security",
    sub: "Two-step verification, backup codes, devices",
    icon: ShieldCheck,
  },
  {
    href: "/settings/privacy",
    label: "Privacy",
    sub: "Who can reach you",
    icon: Lock,
  },
  {
    href: "/settings/notifications",
    label: "Notifications",
    sub: "What pings you",
    icon: Bell,
  },
  {
    href: "/settings/topics",
    label: "Topics you follow",
    sub: "Hashtags in your feed",
    icon: Hash,
  },
  // Always listed, on or off. The switch itself lives on the page it
  // unlocks: a toggle buried in settings that reveals a screen elsewhere
  // is two steps and no explanation of what the second one is for.
  {
    href: "/creator",
    label: "Creator tools",
    sub: "Your reach, and what is working",
    icon: BarChart3,
  },
];

/**
 * The lists the app keeps for you. Every one of these existed as data with no
 * screen: Hypers could be added to but never reviewed, follow
 * requests lived only in a notification you could clear, Saved was capped at
 * 30, and /create/scheduled was reachable only from inside the composer that
 * had just scheduled something.
 */
const LISTS = [
  {
    href: "/library",
    label: "Library",
    sub: "Posts, Shots and sounds you kept, and your playlists",
    icon: LibraryBig,
  },
  { href: "/hypers", label: "Hype buddies", sub: "Your closest people", icon: Star },
  {
    href: "/activity",
    label: "Your interactions",
    sub: "What you hyped, said, watched and rehyped",
    icon: History,
  },
  {
    href: "/settings/archive",
    label: "Archive",
    sub: "Posts and Shots you took off without deleting",
    icon: Archive,
  },
  {
    href: "/requests",
    label: "Follow requests",
    sub: "Received and sent",
    icon: UserPlus,
  },
  {
    href: "/create/scheduled",
    label: "Scheduled",
    sub: "Waiting to go out",
    icon: CalendarClock,
  },
];

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // Admin and who joined with their invite: theirs alone to read.
  const [mine, own] = user
    ? await Promise.all([
        getPrivateProfile(supabase),
        supabase.from("profiles").select(`id, ${SAVED_PROFILE_COLUMNS}`).eq("id", user.id).maybeSingle(),
      ])
    : [null, null];
  const isAdmin = mine?.isAdmin ?? false;
  const joined = mine?.referralCount ?? 0;

  return (
    <>
      <PageHeader title="Settings" showBack />

      <div className="flex flex-col gap-6 px-4 pt-2 pb-10">
        <section>
          <p className="mb-2 px-1 text-xs font-bold uppercase tracking-widest text-faint">
            Accounts
          </p>
          <AccountSwitcher me={own?.data ?? null} />
        </section>

        <PremiumSettingsRow />

        <SettingsCard title="General">
          {ITEMS.map((item) => (
            <SettingsRow key={item.href} {...item} />
          ))}
        </SettingsCard>

        <SettingsCard title="Your lists">
          {LISTS.map((item) => (
            <SettingsRow key={item.href} {...item} />
          ))}
        </SettingsCard>

        <section>
          <p className="mb-2 px-1 text-xs font-bold uppercase tracking-widest text-faint">
            Friends
          </p>
          <InviteRow joined={joined ?? 0} />
        </section>

        <SettingsCard title="Support">
          <SettingsRow
            href="/help"
            label="Help"
            sub="What Hype, Shot and Show mean, and where to report a problem"
            icon={HelpCircle}
          />
        </SettingsCard>

        {/* Moderation. The queue existed and was linked from nowhere — the only
            way in was typing the URL. The page's own notFound() gate is still
            the real check; this link is convenience, not security. */}
        {isAdmin && (
          <SettingsCard title="Moderation">
            <SettingsRow
              href="/admin/reports"
              label="Reports queue"
              sub="Review reports, remove content, suspend accounts"
              icon={ShieldAlert}
              tone="warn"
            />
            {/* The people who asked on hypefy.chat to hear when Hypefy
                opened (8 Dec 2026): nothing read the list before. */}
            <SettingsRow
              href="/admin/waitlist"
              label="Waitlist"
              sub="Copy an invite for each person who asked to join"
              icon={Mail}
            />
            {/* Photos uploaded before the small-copy change (PR 129) are
                still drawn at 1080px everywhere, the desktop rail included
                (9 Dec 2026). One button makes their small copies. */}
            <SettingsRow
              href="/admin/avatars"
              label="Profile photo sizes"
              sub="Make small copies of photos uploaded before 1 Dec"
              icon={ImageIcon}
            />
            {/* The deployment check: which keys and jobs are on, and the
                report queue against the /grievance deadlines. It was built
                and linked from nowhere (8 Dec 2026 audit). Admin-gated by
                the route itself; this row is convenience. Raw JSON, so a
                document link rather than an app page. */}
            <SettingsRow
              href="/api/readiness"
              document
              label="Readiness check"
              sub="Which services and jobs are switched on, as raw data"
              icon={Activity}
            />
          </SettingsCard>
        )}

        <SignOutButton />

        {/* Where a cookie choice is changed after the first time. The banner
            only asks once; this is the "any time" the banner promises. */}
        <CookiePreferencesButton className="mx-auto block rounded-pill border border-border px-4 py-2 text-xs font-semibold text-muted transition-colors hover:text-foreground" />

        <p className="text-center text-[11px] text-faint">
          <Link href="/terms" className="underline hover:text-muted">
            Terms of Service
          </Link>
          <span className="mx-2">·</span>
          <Link href="/privacy" className="underline hover:text-muted">
            Privacy Policy
          </Link>
          <span className="mx-2">·</span>
          <Link href="/guidelines" className="underline hover:text-muted">
            Community Guidelines
          </Link>
          <span className="mx-2">·</span>
          <Link href="/cookies" className="underline hover:text-muted">
            Cookie Policy
          </Link>
          <span className="mx-2">·</span>
          <Link href="/child-safety" className="underline hover:text-muted">
            Child Safety
          </Link>
          <span className="mx-2">·</span>
          {/* Rule 3(2)(a) of the IT Rules 2021 wants the complaint mechanism
              published prominently, not only named inside another document. */}
          <Link href="/grievance" className="underline hover:text-muted">
            Grievance Redressal
          </Link>
        </p>
      </div>
    </>
  );
}
