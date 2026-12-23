"use client";

import { useCallback, useEffect, useState } from "react";
import { forgetAllIdentitiesExcept } from "@/lib/e2ee/store";
import { Laptop, Loader2, Smartphone } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { tagPush } from "@/lib/push";
import { useToast } from "@/components/ui/ToastProvider";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  DEVICES_SHOWN,
  endDevice,
  endDeviceWords,
  loadDevices,
  signOutOthers,
  type Device,
  type DevicesDb,
} from "@hypefy/core/devices";

/**
 * Where you're signed in: every live session by device, a sign out on each,
 * and one for all the others.
 *
 * Sign-out is local everywhere else in the app, so a session on a device you
 * no longer have (a sold phone, a shared computer) keeps working until it is
 * ended from here.
 *
 * "Others" rather than "global" as the offered action: signing out of the page
 * you are standing on reads as a crash rather than a security measure. For the
 * same reason this device's own line has no button.
 */
export function SessionsCard() {
  const [supabase] = useState(createClient);
  const db = supabase as unknown as DevicesDb;
  const toast = useToast();
  const [devices, setDevices] = useState<Device[] | null | "loading">("loading");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<Device | "others" | null>(null);

  const load = useCallback(async () => setDevices(await loadDevices(db).catch(() => null)), [db]);
  useEffect(() => {
    let live = true;
    void loadDevices(db)
      .catch(() => null)
      .then((d) => live && setDevices(d));
    return () => {
      live = false;
    };
  }, [db]);

  async function endOne(device: Device) {
    setAsking(null);
    setBusy(device.id);
    const result = await endDevice(db, device.id).catch(() => "failed" as const);
    if (result === "failed") toast("Couldn't sign out that device", "error");
    else {
      toast(result === "ended" ? "Signed out" : "That device was already signed out", "success");
      await load();
    }
    setBusy(null);
  }

  async function endOthers() {
    setAsking(null);
    setBusy("others");
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) await tagPush(supabase, user.id).catch(() => {});
    if (!(await signOutOthers(db).catch(() => false))) {
      setBusy(null);
      toast("Couldn't sign out the other devices", "error");
      return;
    }

    // Every stored refresh token for every account in the switcher is dead
    // now. Leaving them would mean the switcher offers sessions that fail on
    // tap and silently drop themselves.
    try {
      localStorage.removeItem("hypefy_accounts");
    } catch {
      /* private mode — nothing was stored to begin with */
    }

    // And the encryption keys of the saved accounts, for the same reason.
    // Not the current one: this device is still signed in as them, and
    // wiping their key would make them recover on the device they never left.
    if (user) await forgetAllIdentitiesExcept(user.id);

    await load();
    setBusy(null);
    toast("Signed out everywhere else", "success");
  }

  const list = Array.isArray(devices) ? devices : [];
  const shown = all ? list : list.slice(0, DEVICES_SHOWN);
  const one = asking && asking !== "others" ? asking : null;

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-elevated">
      {devices === "loading" && (
        <p className="flex items-center gap-3 p-4 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" />
          Loading your devices…
        </p>
      )}
      {devices === null && (
        <div className="flex items-center gap-3 p-4">
          <p className="flex-1 text-sm text-muted">Couldn&apos;t load your devices.</p>
          <button
            type="button"
            onClick={() => {
              setDevices("loading");
              void load();
            }}
            className="min-h-11 rounded-xl border border-border px-4 text-xs font-bold"
          >
            Try again
          </button>
        </div>
      )}
      {shown.length > 0 && (
        <ul>
          {shown.map((d, i) => (
            <li
              key={d.id}
              className={`flex items-center gap-3 px-3.5 py-3 ${i > 0 ? "border-t border-border" : ""}`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-surface text-foreground">
                {d.kind === "phone" ? <Smartphone size={18} /> : <Laptop size={18} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{d.name}</p>
                <p className="mt-0.5 text-xs leading-snug text-muted">{d.when}</p>
              </div>
              {!d.current && (
                <button
                  type="button"
                  aria-label={`Sign out ${d.name}`}
                  disabled={busy !== null}
                  onClick={() => setAsking(d)}
                  className="flex min-h-11 shrink-0 items-center rounded-xl border border-border bg-surface px-3.5 text-xs font-bold transition-colors active:bg-white/5 disabled:opacity-50"
                >
                  {busy === d.id ? <Loader2 size={14} className="animate-spin" /> : "Sign out"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!all && list.length > DEVICES_SHOWN && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="min-h-11 w-full border-t border-border text-xs font-bold"
        >
          {`Show all ${list.length} devices`}
        </button>
      )}
      {/* Hidden only when this is known to be the one device. */}
      {devices !== "loading" && (devices === null || list.length > 1) && (
        <div className="border-t border-border p-3.5">
          <button
            type="button"
            onClick={() => setAsking("others")}
            disabled={busy !== null}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-surface text-xs font-bold transition-colors active:bg-white/5 disabled:opacity-50"
          >
            {busy === "others" && <Loader2 size={14} className="animate-spin" />}
            {busy === "others" ? "Signing out…" : "Sign out everywhere else"}
          </button>
        </div>
      )}

      <ConfirmDialog
        open={one !== null}
        onClose={() => setAsking(null)}
        onConfirm={() => (one ? endOne(one) : undefined)}
        title="Sign out this device?"
        body={endDeviceWords(one?.name ?? "")}
        confirmLabel="Sign out"
        danger
      />
      <ConfirmDialog
        open={asking === "others"}
        onClose={() => setAsking(null)}
        onConfirm={endOthers}
        title="Sign out everywhere else?"
        body="Every other device will need to sign in again. It can take up to an hour to stop. Your saved accounts on this device are cleared too, since their sessions end as well."
        confirmLabel="Sign out others"
        danger
      />
    </div>
  );
}
