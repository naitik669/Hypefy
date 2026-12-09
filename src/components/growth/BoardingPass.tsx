import { Avatar } from "@/components/ui/Avatar";
import { formatInviteCode } from "@/lib/invite-link";

/**
 * The invite as a boarding pass (design A, picked 9 Dec 2026): who it is
 * from and the code on the main part; the Hypefy mark, how many it admits
 * and one punched hole per place used on the torn-off stub.
 *
 * Drawn the same on Settings → Invite friends and on the invite page a
 * friend opens; opengraph-image.tsx beside /i/[code] draws the same pass for
 * link previews, in the renderer's own terms.
 */
export function BoardingPass({
  code,
  kind,
  name,
  username,
  avatarUrl,
  hue,
  left,
  max,
}: {
  code: string;
  kind: "member" | "waitlist";
  name: string | null;
  username: string | null;
  avatarUrl: string | null;
  hue: number;
  left: number;
  max: number;
}) {
  const used = Math.max(0, max - left);
  return (
    <div className="relative grid grid-cols-[minmax(0,1fr)_92px] overflow-hidden rounded-[20px] border border-border bg-surface">
      {/* The two notches where the stub tears off. */}
      <span aria-hidden className="absolute -top-[10px] right-[83px] h-[18px] w-[18px] rounded-full bg-background" />
      <span aria-hidden className="absolute -bottom-[10px] right-[83px] h-[18px] w-[18px] rounded-full bg-background" />

      <div className="min-w-0 p-4">
        <div className="mb-4 flex items-center gap-2.5">
          {kind === "member" ? (
            <Avatar name={name ?? username ?? "A friend"} hue={hue} src={avatarUrl ?? undefined} size={36} />
          ) : (
            <span className="flex h-9 w-9 items-center justify-center rounded-[30%] bg-elevated text-sm font-extrabold">
              H<span className="text-accent">.</span>
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{kind === "member" ? name ?? username ?? "A friend" : "Hypefy"}</p>
            <p className="truncate text-xs text-muted">
              {kind === "waitlist" ? "You're off the waitlist" : username ? `@${username} invites you` : "invites you to Hypefy"}
            </p>
          </div>
        </div>
        <p className="text-[11px] text-muted">Invite code</p>
        <p className="whitespace-nowrap text-2xl font-extrabold tracking-[0.06em] tabular-nums">
          {formatInviteCode(code)}
        </p>
      </div>

      <div className="flex flex-col items-center justify-between border-l-2 border-dashed border-border px-2.5 py-3.5 text-center">
        <span className="text-[15px] font-extrabold tracking-tight">
          H<span className="text-accent">.</span>
        </span>
        <div>
          <p className="text-[11px] text-muted">Admits</p>
          <p className="text-xl font-extrabold">{max}</p>
        </div>
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(max, 5)}, 10px)` }} aria-label={`${left} of ${max} left`}>
          {Array.from({ length: Math.min(max, 5) }, (_, i) => (
            <span key={i} className={`h-2.5 w-2.5 rounded-[3px] ${i < used ? "bg-accent" : "bg-elevated"}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
