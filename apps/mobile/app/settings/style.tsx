import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check } from "lucide-react-native";
import { supabase } from "@/supabase";
import {
  changedFields,
  loadStyle,
  lookOf,
  patchFor,
  saveLabel,
  saveLook,
  wardrobe,
  type Look,
  type StyleMe,
} from "@/style/look";
import { NAME_FACES } from "@/cosmetics/name-style";
import { useFrameCatalog, useNameFaces } from "@/cosmetics/hooks";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { DisplayName } from "@/cosmetics/DisplayName";
import { Nameplate } from "@/cosmetics/Nameplate";
import { PLATE_FADE_PX } from "@/cosmetics/nameplate-geometry";
import { Avatar } from "@/avatar";
import { VerifiedStar } from "@/glyphs";
import { BannerArt } from "@/profile/BannerArt";
import { SettingsHeader } from "@/settings/Header";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { base, palette, family } from "@/theme";

/**
 * Your style: the web's /settings/style StyleEditor. Your card on top as
 * others will see it (banner, framed photo, name in its face and glow, a
 * chat pair, your nameplate "In Messages"), Save right under it, then only
 * the things you own, by shelf. Picking changes the card at once; nothing
 * is stored until Save, which sends only what changed.
 *
 * Not here, and why:
 *  - **The Bubbles shelf**: the phone does not draw bubble styles yet (the
 *    chat thread draws the app's own bubble), so it cannot show them. A
 *    bubble style you wear is kept as it is.
 *  - **The Marketplace card and "Find some" links**: the phone has no
 *    Marketplace; buying is the web's checkout.
 *  - **?wear=** (the Marketplace's "Wear" button): nothing on the phone
 *    sends it.
 * The answer to Save is the foot strip, not a toast (no app-wide toast).
 */

type Tab = "frames" | "names" | "nameplates";
const TABS: { id: Tab; label: string }[] = [
  { id: "frames", label: "Frames" },
  { id: "names", label: "Names" },
  { id: "nameplates", label: "Nameplates" },
];

type Loaded = { kind: "ready"; me: StyleMe; owned: string[] } | { kind: "failed"; message: string };

export default function StyleScreen() {
  const [state, setState] = useState<Loaded | null>(null);

  const read = useCallback(async (): Promise<Loaded> => {
    try {
      const res = await supabase.auth.getUser();
      if (res.error) throw new Error(`auth: ${res.error.message}`);
      const user = res.data.user;
      if (!user) return { kind: "failed", message: "You are signed out." };
      const got = await loadStyle(supabase as never, user.id);
      return got ? { kind: "ready", ...got } : { kind: "failed", message: "Your profile could not be found." };
    } catch (e) {
      return { kind: "failed", message: e instanceof Error ? e.message : "Could not load your style." };
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const got = await read();
      if (!cancelled) setState(got);
    })();
    return () => {
      cancelled = true;
    };
  }, [read]);

  return (
    <View style={base.screen}>
      <SettingsHeader title="Your style" />
      {state === null ? (
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : state.kind === "failed" ? (
        <View style={[base.screen, base.centre]}>
          <Text style={base.title}>Could not load your style</Text>
          <Text style={[base.body, styles.gap]}>{state.message}</Text>
        </View>
      ) : (
        <Editor me={state.me} owned={state.owned} />
      )}
    </View>
  );
}

function Editor({ me, owned }: { me: StyleMe; owned: string[] }) {
  const insets = useSafeAreaInsets();
  const catalog = useFrameCatalog();
  const facesReady = useNameFaces(true);
  const [saved, setSaved] = useState<Look>(() => lookOf(me));
  const [draft, setDraft] = useState<Look>(() => lookOf(me));
  const [tab, setTab] = useState<Tab>("frames");
  const [saving, setSaving] = useState(false);
  const [notice, say] = useNotice();

  const premium = me.is_premium;
  const shelves = wardrobe(owned, premium, catalog);
  const changeCount = changedFields(draft, saved).length;
  const dirty = changeCount > 0;
  const set = (patch: Partial<Look>) => setDraft((d) => ({ ...d, ...patch }));
  const name = me.display_name ?? me.username ?? "You";
  const hue = me.avatar_hue ?? 200;
  const view = { ...draft, is_premium: premium };

  const save = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    const refusal = await saveLook(supabase as never, me.id, patchFor(draft, saved));
    setSaving(false);
    if (refusal) {
      say(refusal, "error");
      return;
    }
    setSaved(draft);
    say("Saved", "success");
  };

  return (
    <>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 64 }]}>
        {/* Your card, as others will see it. */}
        <View style={styles.section}>
          <View style={styles.card}>
            <BannerArt bannerId={me.banner_id ?? "default"} bannerUrl={me.banner_url} isPremium={premium} />
            <View style={styles.cardBody}>
              <View style={styles.cardTop}>
                <View style={styles.avatarWrap}>
                  <AvatarFrame wearer={view} size={76}>
                    <Avatar name={name} hue={hue} size={76} src={me.avatar_url} radius={22} />
                  </AvatarFrame>
                </View>
                {dirty && (
                  <View style={styles.previewChip}>
                    <Text style={styles.previewText}>Preview</Text>
                  </View>
                )}
              </View>
              <View style={styles.nameRow}>
                <DisplayName name={name} profile={view} size={18} style={styles.name} />
                {me.is_verified && <VerifiedStar size={16} />}
              </View>
              {me.username && <Text style={styles.handle}>@{me.username}</Text>}
              <View style={styles.chat}>
                <View style={styles.theirs}>
                  <Text style={styles.theirsText}>new look?</Text>
                </View>
                <View style={styles.mine}>
                  <Text style={styles.mineText}>always</Text>
                </View>
              </View>
              {draft.nameplate && (
                <View style={styles.plateBlock}>
                  <Text style={styles.plateLabel}>In Messages</Text>
                  <PlateRow id={draft.nameplate} name={name} avatarUrl={me.avatar_url} hue={hue} />
                </View>
              )}
            </View>
          </View>

          {dirty ? (
            <View style={styles.saveRow}>
              <Pressable accessibilityRole="button" onPress={() => setDraft(saved)} style={styles.discard}>
                <Text style={styles.discardText}>Discard</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => void save()} style={styles.save}>
                {saving && <ActivityIndicator size="small" color={palette.accentInk} />}
                <Text style={styles.saveText}>{saveLabel(changeCount)}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.savedBar}>
              <Check size={15} color={palette.faint} />
              <Text style={styles.savedText}>Saved</Text>
            </View>
          )}
        </View>

        {/* What you own. */}
        <View style={styles.section}>
          <Text style={styles.h2} accessibilityRole="header">
            Your items
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} style={styles.tabsScroll}>
            {TABS.map((t) => (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                accessibilityState={{ selected: tab === t.id }}
                onPress={() => setTab(t.id)}
                style={[styles.tab, tab === t.id ? styles.tabOn : styles.tabOff]}
              >
                <Text style={[styles.tabText, tab === t.id ? styles.tabTextOn : styles.tabTextOff]}>{t.label}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {tab === "frames" && (
            <Shelf empty={shelves.frames.length === 0 ? "frames" : null}>
              <Tile on={!draft.avatar_decoration} label="None" onPress={() => set({ avatar_decoration: null })}>
                <Avatar name={name} hue={hue} size={40} src={me.avatar_url} />
              </Tile>
              {shelves.frames.map((d) => (
                <Tile key={d.id} on={draft.avatar_decoration === d.id} label={d.label} onPress={() => set({ avatar_decoration: d.id })}>
                  <AvatarFrame wearer={{ avatar_decoration: d.id, is_premium: premium }} size={44}>
                    <Avatar name={name} hue={hue} size={44} src={me.avatar_url} />
                  </AvatarFrame>
                </Tile>
              ))}
            </Shelf>
          )}

          {tab === "names" && (
            <View style={styles.names}>
              <Shelf empty={shelves.faces.length === 0 ? "name styles" : null}>
                <Tile on={!draft.name_font} label="Default" onPress={() => set({ name_font: null })}>
                  <Text style={styles.aa}>Aa</Text>
                </Tile>
                {shelves.faces.map((f) => {
                  const face = NAME_FACES.find((x) => x.id === f.id);
                  return (
                    <Tile key={f.id} on={draft.name_font === f.id} label={f.label} onPress={() => set({ name_font: f.id })}>
                      <Text style={[styles.aaFace, facesReady && face ? { fontFamily: face.family, fontSize: 20 * face.scale } : null]}>Aa</Text>
                    </Tile>
                  );
                })}
              </Shelf>
              {shelves.glows.length > 0 && (
                <View style={styles.swatches}>
                  <Swatch on={!draft.name_glow} label="No glow" onPress={() => set({ name_glow: null })}>
                    <View style={styles.noGlow} />
                  </Swatch>
                  {shelves.glows.map((g) => (
                    <Swatch key={g.id} on={draft.name_glow === g.id} label={`${g.label} glow`} onPress={() => set({ name_glow: g.id })}>
                      <View style={[styles.glowDot, { backgroundColor: g.color, shadowColor: g.color }]} />
                    </Swatch>
                  ))}
                </View>
              )}
            </View>
          )}

          {tab === "nameplates" && (
            <View style={styles.plates}>
              <PlateOption on={!draft.nameplate} label="None" onPress={() => set({ nameplate: null })}>
                <PlateRow id={null} name={name} avatarUrl={me.avatar_url} hue={hue} small />
              </PlateOption>
              {shelves.plates.map((n) => (
                <PlateOption key={n.id} on={draft.nameplate === n.id} label={n.label} onPress={() => set({ nameplate: n.id })}>
                  <PlateRow id={n.id} name={name} avatarUrl={me.avatar_url} hue={hue} small />
                </PlateOption>
              ))}
              {shelves.plates.length === 0 && <Text style={styles.emptyText}>No nameplates yet.</Text>}
            </View>
          )}
        </View>
      </ScrollView>
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </>
  );
}

/** Shelf: four across, gap-2.5, with the web's "No … yet." under an empty one. */
function Shelf({ children, empty }: { children: React.ReactNode; empty: string | null }) {
  return (
    <View style={styles.shelfWrap}>
      <View style={styles.shelf}>{children}</View>
      {empty && <Text style={styles.emptyText}>No {empty} yet.</Text>}
    </View>
  );
}

function Tile({ on, label, onPress, children }: { on: boolean; label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={onPress} style={styles.tile}>
      <View style={[styles.tileBox, on ? styles.on : styles.off]}>{children}</View>
      <Text style={[styles.tileLabel, on ? styles.tileLabelOn : null]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function Swatch({ on, label, onPress, children }: { on: boolean; label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={[styles.swatch, on ? styles.on : styles.off]}>
      {children}
    </Pressable>
  );
}

function PlateOption({ on, label, onPress, children }: { on: boolean; label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={[styles.plateOption, on ? styles.on : styles.off]}>
      <View style={styles.flex}>{children}</View>
      <Text style={[styles.plateOptionLabel, on ? styles.tileLabelOn : null]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A Messages row with the nameplate behind it, as the inbox draws one. */
function PlateRow({ id, name, avatarUrl, hue, small = false }: { id: string | null; name: string; avatarUrl: string | null; hue: number; small?: boolean }) {
  const size = small ? 36 : 44;
  return (
    <View style={[styles.plateRow, { height: size + 16 }]}>
      {id && <Nameplate id={id} fadeRight={PLATE_FADE_PX} style={styles.plateArt} />}
      <Avatar name={name} hue={hue} size={size} src={avatarUrl} />
      <Text style={styles.plateName} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 8, textAlign: "center", paddingHorizontal: 24 },
  flex: { flex: 1, minWidth: 0 },
  // flex-col gap-6 px-4 pb-16 pt-3
  body: { gap: 24, paddingHorizontal: 16, paddingTop: 12 },
  section: { gap: 12 },
  // rounded-3xl border border-white/[0.07] bg-elevated
  card: { overflow: "hidden", borderRadius: 24, borderWidth: 1, borderColor: "rgba(255, 255, 255, 0.07)", backgroundColor: palette.elevated },
  cardBody: { paddingHorizontal: 20, paddingBottom: 20 },
  cardTop: { marginTop: -36, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  avatarWrap: { borderRadius: 26, backgroundColor: palette.elevated, padding: 4 },
  previewChip: { marginBottom: 4, borderRadius: 999, backgroundColor: "rgba(255, 255, 255, 0.1)", paddingHorizontal: 10, paddingVertical: 4 },
  previewText: { color: palette.muted, fontFamily: family.semibold, fontSize: 11 },
  nameRow: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flexShrink: 1, color: palette.foreground, fontFamily: family.bold, fontSize: 18 },
  handle: { color: palette.muted, fontFamily: family.normal, fontSize: 13 },
  chat: { marginTop: 16, gap: 8 },
  // rounded-2xl rounded-bl-md bg-surface px-3 py-1.5 text-[13px]
  theirs: { alignSelf: "flex-start", borderRadius: 16, borderBottomLeftRadius: 6, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 6 },
  theirsText: { color: palette.foreground, fontFamily: family.normal, fontSize: 13 },
  // The app's own bubble: rounded-2xl rounded-br-md bg-accent text-accent-ink, medium.
  mine: { alignSelf: "flex-end", borderRadius: 16, borderBottomRightRadius: 6, backgroundColor: palette.accent, paddingHorizontal: 12, paddingVertical: 6 },
  mineText: { color: palette.accentInk, fontFamily: family.medium, fontSize: 13 },
  plateBlock: { marginTop: 16 },
  plateLabel: { marginBottom: 6, color: palette.faint, fontFamily: family.semibold, fontSize: 11 },
  saveRow: { flexDirection: "row", gap: 8 },
  discard: { height: 48, justifyContent: "center", borderRadius: 16, backgroundColor: palette.surface, paddingHorizontal: 20 },
  discardText: { color: palette.muted, fontFamily: family.semibold, fontSize: 14 },
  save: { flex: 1, height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16, backgroundColor: palette.accent },
  saveText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 14 },
  savedBar: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 16, backgroundColor: palette.surface },
  savedText: { color: palette.faint, fontFamily: family.semibold, fontSize: 14 },
  h2: { paddingHorizontal: 4, color: palette.foreground, fontFamily: family.bold, fontSize: 15 },
  tabsScroll: { marginHorizontal: -16 },
  tabs: { gap: 6, paddingHorizontal: 16 },
  tab: { height: 32, justifyContent: "center", borderRadius: 999, paddingHorizontal: 14 },
  tabOn: { backgroundColor: palette.foreground },
  tabOff: { backgroundColor: palette.surface },
  tabText: { fontFamily: family.bold, fontSize: 12 },
  tabTextOn: { color: palette.background },
  tabTextOff: { color: palette.muted },
  shelfWrap: { gap: 12 },
  shelf: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  // A quarter of the row less its share of the three gaps.
  tile: { width: "22.5%", alignItems: "center", gap: 6 },
  tileBox: { width: "100%", aspectRatio: 1, alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: 16, borderWidth: 2, backgroundColor: palette.surface, padding: 6 },
  on: { borderColor: palette.accent },
  off: { borderColor: "transparent" },
  tileLabel: { width: "100%", textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: 11 },
  tileLabelOn: { color: palette.foreground, fontFamily: family.semibold },
  aa: { color: palette.foreground, fontFamily: family.bold, fontSize: 20 },
  aaFace: { color: palette.foreground, fontSize: 20 },
  names: { gap: 16 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatch: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, borderWidth: 2, backgroundColor: palette.surface },
  noGlow: { width: 16, height: 2, borderRadius: 1, backgroundColor: palette.faint, transform: [{ rotate: "45deg" }] },
  glowDot: { width: 20, height: 20, borderRadius: 10, shadowOpacity: 1, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
  plates: { gap: 8 },
  plateOption: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, borderWidth: 2, padding: 2 },
  plateOptionLabel: { width: 80, paddingRight: 8, textAlign: "right", color: palette.muted, fontFamily: family.normal, fontSize: 11 },
  plateRow: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, overflow: "hidden", paddingHorizontal: 8 },
  plateArt: { left: 0, right: 0, top: 0, bottom: 0, borderRadius: 16 },
  plateName: { flex: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  emptyText: { paddingHorizontal: 4, color: palette.muted, fontFamily: family.normal, fontSize: 13 },
});
