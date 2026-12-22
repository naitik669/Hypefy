import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Check, Flag } from "lucide-react-native";
import { formatPackCode, normalisePackCode, PACK_CARD_BUTTON, packByline, packCover, type StickerPack } from "@hypefy/core/sticker-packs";
import { supabase } from "@/supabase";
import { SettingsHeader } from "@/settings/Header";
import { SafetyMenu } from "@/safety/SafetyMenu";
import { StickerPicture } from "@/messages/MessageMedia";
import { PackCoverArt } from "@/stickers/PackCard";
import { packByCode, savePack } from "@/stickers/store";
import { NO_PACK, pageAction, pageAddError } from "@/stickers/packs";
import { base, family, palette } from "@/theme";

/**
 * A pack's own page: the web's /stickers/p/[code] (PackPage). The cover,
 * the name, who made it (a link to them when it is not yours), the code,
 * one button, every sticker, and Report pack.
 *
 * Where this differs from the web, and why:
 *  - **A back header**: the phone has no browser back.
 *  - **No Share.** The web's share sheet hands out the pack's link, and
 *    /stickers/p/ is behind the invite wall (src/lib/invite-gate.ts), so a
 *    link from the phone would open the wall, not the pack. The code is on
 *    the page to pass on instead.
 *  - **No "Join Hypefy to add"**: the phone is signed in to get here.
 */

type Loaded = { kind: "pack"; pack: StickerPack } | { kind: "none" } | { kind: "failed"; message: string };

export default function PackScreen() {
  const { code: raw } = useLocalSearchParams<{ code: string }>();
  const code = normalisePackCode(raw ?? "");
  const [state, setState] = useState<Loaded | null>(code ? null : { kind: "none" });
  const [me, setMe] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    if (!code) return;
    let live = true;
    void (async () => {
      const user = await supabase.auth.getUser();
      if (live) setMe(user.data.user?.id ?? null);
      const r = await packByCode(supabase as never, code);
      if (!live) return;
      setState(r.ok ? (r.value ? { kind: "pack", pack: r.value } : { kind: "none" }) : { kind: "failed", message: r.error });
    })();
    return () => {
      live = false;
    };
  }, [code]);

  async function add(pack: StickerPack) {
    setBusy(true);
    setAddError(null);
    const res = await savePack(supabase as never, pack.code);
    setBusy(false);
    if (!res.ok) return setAddError(pageAddError(res.error));
    setState({ kind: "pack", pack: res.value });
  }

  return (
    <View style={base.screen}>
      <SettingsHeader title="Sticker pack" />
      {state === null ? (
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.faint} accessibilityLabel="Loading" />
        </View>
      ) : state.kind === "failed" ? (
        <Notice title="Couldn't open this pack" text={state.message} />
      ) : state.kind === "none" ? (
        <Notice title="This pack can't be opened" text={NO_PACK} />
      ) : (
        <PackBody
          pack={state.pack}
          busy={busy}
          addError={addError}
          onAdd={() => void add(state.pack)}
          onReport={me && !state.pack.mine ? () => setReporting(true) : null}
        />
      )}
      {state?.kind === "pack" && (
        <SafetyMenu
          open={reporting}
          onClose={() => setReporting(false)}
          target={{ type: "sticker_pack", id: state.pack.id, authorId: state.pack.owner.id, username: state.pack.owner.username }}
          viewerId={me}
          startAt="report"
        />
      )}
    </View>
  );
}

function PackBody({
  pack,
  busy,
  addError,
  onAdd,
  onReport,
}: {
  pack: StickerPack;
  busy: boolean;
  addError: string | null;
  onAdd: () => void;
  onReport: (() => void) | null;
}) {
  const action = pageAction(pack);
  const owner = pack.owner.username;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <PackCoverArt stickers={packCover(pack.stickers, pack.coverStickerId)} size={132} id={`pc${pack.id.replace(/[^a-z0-9]/gi, "")}`} />
      <Text style={styles.name}>{pack.name}</Text>
      {owner && !pack.mine ? (
        <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/u/[username]", params: { username: owner } })}>
          <Text style={styles.byline}>{packByline(pack)}</Text>
        </Pressable>
      ) : (
        <Text style={styles.byline}>{packByline(pack)}</Text>
      )}
      <Text style={styles.code}>{formatPackCode(pack.code)}</Text>
      <View style={styles.actions}>
        {action === "add" ? (
          <Pressable accessibilityRole="button" onPress={onAdd} disabled={busy} style={[styles.add, busy && styles.busy]}>
            {busy ? <ActivityIndicator size="small" color="#0a0a0a" accessibilityLabel="Adding" /> : <Text style={styles.addText}>{PACK_CARD_BUTTON.add}</Text>}
          </Pressable>
        ) : (
          <View style={styles.done}>
            <Check size={15} color={palette.muted} />
            <Text style={styles.doneText}>{PACK_CARD_BUTTON[action]}</Text>
          </View>
        )}
        {addError ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {addError}
          </Text>
        ) : null}
      </View>
      <View style={styles.grid}>
        {pack.stickers.map((s) => (
          <View key={s.id} style={styles.tile}>
            <StickerPicture sticker={s} box={{ width: 96, height: 96 }} />
          </View>
        ))}
      </View>
      {onReport && (
        <Pressable accessibilityRole="button" onPress={onReport} style={styles.report}>
          <Flag size={13} color={palette.faint} />
          <Text style={styles.reportText}>Report pack</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <View style={[base.screen, base.centre, styles.notice]}>
      <Text style={styles.noticeTitle}>{title}</Text>
      <Text style={styles.noticeText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: "center", paddingHorizontal: 16, paddingBottom: 64, paddingTop: 40 },
  name: { marginTop: 16, textAlign: "center", fontSize: 22, fontFamily: family.extrabold, color: palette.foreground },
  byline: { marginTop: 4, fontSize: 12.5, fontFamily: family.semibold, color: palette.muted },
  code: { marginTop: 4, fontSize: 11, letterSpacing: 1.1, fontFamily: family.bold, color: palette.faint },
  actions: { marginTop: 20, width: "100%", maxWidth: 360, gap: 8 },
  add: { height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "#a3e635" },
  busy: { opacity: 0.7 },
  addText: { fontSize: 14, fontFamily: family.extrabold, color: "#0a0a0a" },
  done: { height: 48, borderRadius: 16, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", backgroundColor: palette.surface },
  doneText: { fontSize: 14, fontFamily: family.bold, color: palette.muted },
  error: { textAlign: "center", fontSize: 12, fontFamily: family.normal, color: palette.danger },
  grid: { marginTop: 32, width: "100%", flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: {
    width: "31.6%",
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.03)",
    padding: 8,
  },
  report: { marginTop: 32, flexDirection: "row", alignItems: "center", gap: 6 },
  reportText: { fontSize: 12, fontFamily: family.semibold, color: palette.faint },
  notice: { gap: 8, paddingHorizontal: 32 },
  noticeTitle: { fontSize: 16, fontFamily: family.bold, color: palette.foreground, textAlign: "center" },
  noticeText: { maxWidth: 320, fontSize: 14, fontFamily: family.normal, color: palette.muted, textAlign: "center" },
});
