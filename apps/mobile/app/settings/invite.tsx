import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { Check, Copy, Share2 } from "lucide-react-native";
import { formatInviteCode } from "@hypefy/core/invite-link";
import { Avatar } from "@/avatar";
import { SettingsHeader } from "@/settings/Header";
import { supabase } from "@/supabase";
import { base, family, palette } from "@/theme";
import { INVITE_FOOT, NO_LINK_TEXT, leftLine, loadInvite, profileShareMessage, ticketMessage, type InviteView } from "@/invite/load";

/**
 * Invite friends — the web's /settings/invite (design A, 8 Dec 2026): the
 * boarding pass, Share ticket and Copy code, how many are left, who joined.
 *
 * Copy gives the code, to say or type on the invite wall; Share gives the
 * /i/ link, which is open on the wall. Forced difference: Android's share
 * sheet takes one message, so the link is appended to the text (see
 * ticketMessage) where the web passes text and url separately.
 */
export default function InviteFriends() {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<InviteView | null | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const user = (await supabase.auth.getUser()).data.user;
      const got = user ? await loadInvite(supabase as never, user.id) : null;
      if (!dropped) setView(got);
    })();
    return () => {
      dropped = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const flash = () => {
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  const tap = () => void Haptics.selectionAsync().catch(() => {});

  async function copy(code: string) {
    tap();
    await Clipboard.setStringAsync(formatInviteCode(code)).catch(() => {});
    flash();
  }
  async function share(message: string) {
    tap();
    await Share.share({ message }).catch(() => {});
  }

  return (
    <View style={base.screen}>
      <SettingsHeader title="Invite friends" />
      {view === undefined ? (
        <ActivityIndicator style={styles.spinner} color={palette.muted} />
      ) : view === null ? null : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
          {!view.code ? (
            <NoLink username={view.username} onShare={share} />
          ) : (
            <>
              <View>
                <BoardingPass view={view} code={view.code} />
                <View style={styles.buttons}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={view.left === 0}
                    onPress={() => void share(ticketMessage(view.code!))}
                    style={[styles.shareButton, view.left === 0 && styles.disabled]}
                  >
                    <Share2 size={16} color="#000" strokeWidth={2.6} />
                    <Text style={styles.shareText}>Share ticket</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={view.left === 0}
                    onPress={() => void copy(view.code!)}
                    style={[styles.copyButton, view.left === 0 && styles.disabled]}
                  >
                    {copied ? <Check size={16} color={palette.accent} /> : <Copy size={16} color={palette.foreground} />}
                    <Text style={styles.copyText}>{copied ? "Copied" : "Copy code"}</Text>
                  </Pressable>
                </View>
                <Text style={styles.left} accessibilityLiveRegion="polite">
                  {leftLine(view.left, view.max)}
                </Text>
              </View>

              {view.joined.length > 0 && (
                <View style={styles.joined}>
                  {view.joined.map((j, i) => (
                    <Pressable
                      key={j.username ?? i}
                      accessibilityRole="link"
                      disabled={!j.username}
                      onPress={() => j.username && router.push({ pathname: "/u/[username]", params: { username: j.username } })}
                      style={[styles.joiner, i > 0 && styles.joinerRule]}
                    >
                      <Avatar name={j.display_name ?? j.username ?? "?"} hue={j.avatar_hue ?? 200} src={j.avatar_url} size={32} />
                      <Text style={styles.joinerName} numberOfLines={1}>
                        {j.display_name ?? j.username} joined
                      </Text>
                      <View style={styles.joinedBadge}>
                        <Text style={styles.joinedBadgeText}>Joined</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
              <Text style={styles.foot}>{INVITE_FOOT}</Text>
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function NoLink({ username, onShare }: { username: string | null; onShare: (message: string) => Promise<void> }) {
  const message = profileShareMessage(username);
  return (
    <View style={styles.noLink}>
      <Text style={styles.noLinkText}>{NO_LINK_TEXT}</Text>
      {message && (
        <Pressable accessibilityRole="button" onPress={() => void onShare(message)} style={styles.noLinkButton}>
          <Share2 size={16} color="#000" strokeWidth={2.6} />
          <Text style={styles.shareText}>Share profile</Text>
        </Pressable>
      )}
    </View>
  );
}

/** The web's BoardingPass (src/components/growth/BoardingPass.tsx), member kind. */
function BoardingPass({ view, code }: { view: InviteView; code: string }) {
  const used = Math.max(0, view.max - view.left);
  const holes = Math.min(view.max, 5);
  const who = view.name ?? view.username ?? "A friend";
  return (
    <View style={styles.pass}>
      <View style={styles.passMain}>
        <View style={styles.passWho}>
          <Avatar name={who} hue={view.hue} src={view.avatarUrl} size={36} />
          <View style={styles.passWhoText}>
            <Text style={styles.passName} numberOfLines={1}>
              {who}
            </Text>
            <Text style={styles.passSub} numberOfLines={1}>
              {view.username ? `@${view.username} invites you` : "invites you to Hypefy"}
            </Text>
          </View>
        </View>
        <Text style={styles.passLabel}>Invite code</Text>
        <Text style={styles.passCode} numberOfLines={1}>
          {formatInviteCode(code)}
        </Text>
      </View>
      <View style={styles.stub}>
        <Text style={styles.mark}>
          H<Text style={styles.markDot}>.</Text>
        </Text>
        <View style={styles.admits}>
          <Text style={styles.passLabel}>Admits</Text>
          <Text style={styles.admitsNumber}>{view.max}</Text>
        </View>
        <View style={styles.holes} accessibilityLabel={`${view.left} of ${view.max} left`}>
          {Array.from({ length: holes }, (_, i) => (
            <View key={i} style={[styles.hole, i < used && styles.holeUsed]} />
          ))}
        </View>
      </View>
      {/* The two notches where the stub tears off. */}
      <View style={[styles.notch, styles.notchTop]} />
      <View style={[styles.notch, styles.notchBottom]} />
    </View>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 48 },
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 16 },
  buttons: { marginTop: 12, flexDirection: "row", gap: 8 },
  shareButton: { flex: 1, height: 44, borderRadius: 12, backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  shareText: { color: "#000", fontSize: 14, fontFamily: family.bold },
  copyButton: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  copyText: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  disabled: { opacity: 0.5 },
  left: { marginTop: 12, textAlign: "center", color: palette.muted, fontSize: 12, fontFamily: family.normal },
  joined: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 16, paddingVertical: 4 },
  joiner: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  joinerRule: { borderTopWidth: 1, borderTopColor: palette.border },
  joinerName: { flex: 1, minWidth: 0, color: palette.foreground, fontSize: 14, fontFamily: family.normal },
  joinedBadge: { borderRadius: 8, borderWidth: 1, borderColor: palette.accent, paddingHorizontal: 8, paddingVertical: 2 },
  joinedBadgeText: { color: palette.accent, fontSize: 12, fontFamily: family.bold },
  foot: { paddingHorizontal: 4, color: palette.muted, fontSize: 12, fontFamily: family.normal },
  noLink: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 16 },
  noLinkText: { color: palette.muted, fontSize: 14, fontFamily: family.normal },
  noLinkButton: { marginTop: 12, height: 44, borderRadius: 12, backgroundColor: palette.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  pass: { flexDirection: "row", overflow: "hidden", borderRadius: 20, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  passMain: { flex: 1, minWidth: 0, padding: 16 },
  passWho: { marginBottom: 16, flexDirection: "row", alignItems: "center", gap: 10 },
  passWhoText: { flex: 1, minWidth: 0 },
  passName: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  passSub: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
  passLabel: { color: palette.muted, fontSize: 11, fontFamily: family.normal },
  passCode: { color: palette.foreground, fontSize: 24, fontFamily: family.extrabold, letterSpacing: 1.4, fontVariant: ["tabular-nums"] },
  stub: { width: 92, alignItems: "center", justifyContent: "space-between", borderLeftWidth: 2, borderStyle: "dashed", borderLeftColor: palette.border, paddingHorizontal: 10, paddingVertical: 14 },
  mark: { color: palette.foreground, fontSize: 15, fontFamily: family.extrabold },
  markDot: { color: palette.accent },
  admits: { alignItems: "center" },
  admitsNumber: { color: palette.foreground, fontSize: 20, fontFamily: family.extrabold },
  holes: { flexDirection: "row", gap: 4 },
  hole: { width: 10, height: 10, borderRadius: 3, backgroundColor: palette.elevated },
  holeUsed: { backgroundColor: palette.accent },
  notch: { position: "absolute", right: 83, width: 18, height: 18, borderRadius: 9, backgroundColor: palette.background },
  notchTop: { top: -10 },
  notchBottom: { bottom: -10 },
});
