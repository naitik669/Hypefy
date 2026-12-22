import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { X } from "lucide-react-native";
import { cardUrl, profileUrl, type ProfileLink } from "@hypefy/core/profile-card";
import { accentById } from "@hypefy/core/profile-accent";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { followAction, followLabel, optimisticFollow, settleFollow, type FollowState } from "@hypefy/core/follow";
import { supabase } from "@/supabase";
import { setFollow } from "@/profile/load";
import { loadCard, type CardClient, type CardData, type CardFollow } from "@/profile/card";
import { CardFront, IdFace } from "@/profile/CardFaces";
import { FlipCard } from "@/profile/FlipCard";
import { CardEditor } from "@/profile/CardEditor";
import { facing } from "@/profile/flip";
import { base, family, palette } from "@/theme";

/**
 * The profile card: the web's /u/[username]/card (ProfileCard), a card
 * with the person on the front and their Hypefy ID on the back.
 *
 * At /card/[username] rather than /u/[username]/card: expo-router cannot
 * nest a route under u/[username].tsx, which is a file.
 *
 * Share hands the card's address to the system share sheet, where the web
 * uses navigator.share and falls back to the clipboard; a phone always has
 * the sheet, so the web's "copied" tick has nothing to show here. /u/ is
 * open on the invite wall, so the link works for whoever receives it.
 */
export default function CardScreen() {
  const { username, edit } = useLocalSearchParams<{ username: string; edit?: string }>();
  const insets = useSafeAreaInsets();
  const [loaded, setLoaded] = useState<{ data: CardData; links: ProfileLink[]; follow: CardFollow } | null | undefined>(
    undefined,
  );
  const [failed, setFailed] = useState(false);
  const [half, setHalf] = useState(0);
  const [photoOpen, setPhotoOpen] = useState(false);
  /** ?edit=1 opens the editor, but only on your own card, as on the web. */
  const [pane, setPane] = useState<"card" | "edit">(edit === "1" ? "edit" : "card");

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const me = (await supabase.auth.getUser()).data.user?.id ?? null;
      try {
        const got = await loadCard(supabase as unknown as CardClient, String(username ?? ""), me);
        if (!dropped) setLoaded(got);
      } catch {
        if (!dropped) {
          setFailed(true);
          setLoaded(null);
        }
      }
    })();
    return () => {
      dropped = true;
    };
  }, [username]);

  const card = loaded?.data ?? null;
  const accent = accentById(card?.accentId);
  const edge = accent.color;

  function share() {
    if (!card) return;
    void Share.share({ title: `${card.name} on Hypefy`, message: cardUrl(card.username) }).catch(() => {});
  }

  return (
    <View style={[base.screen, styles.screen]}>
      {/* Tapping the backdrop closes, as it does on the web. */}
      <Pressable accessibilityLabel="Close" onPress={() => router.back()} style={StyleSheet.absoluteFill} />
      <View style={[styles.header, { paddingTop: Math.max(12, insets.top) }]}>
        <Text style={styles.mark}>
          Hypefy<Text style={{ color: edge }}>.</Text>
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <X size={20} color={palette.foreground} />
        </Pressable>
      </View>
      {loaded === undefined ? (
        <ActivityIndicator style={styles.spinner} color={palette.muted} />
      ) : !loaded || !card ? (
        <Text style={styles.note}>{failed ? "Couldn't load this card. Try again later." : "There's no profile with that name."}</Text>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.body, { paddingBottom: Math.max(24, insets.bottom) }]}
        >
          <View style={styles.column}>
            {pane === "edit" && card.isOwn ? (
              <CardEditor
                userId={card.userId}
                links={loaded.links}
                accent={accent.color}
                accentInk={accent.ink}
                onChange={(links) => setLoaded((l) => (l ? { ...l, links } : l))}
                onDone={() => setPane("card")}
              />
            ) : (
              <FlipCard
                half={half}
                onTurn={(dir) => setHalf((h) => h + dir)}
                label={facing(half) === "back" ? `${card.name}'s Hypefy ID` : `${card.name}'s profile card`}
                front={
                  <CardFront
                    data={card}
                    links={loaded.links}
                    loading={false}
                    edge={edge}
                    follow={loaded.follow ? <CardFollowButton targetId={card.userId} given={loaded.follow} /> : null}
                    onPhoto={() => setPhotoOpen(true)}
                    onShare={share}
                    onFlip={() => setHalf((h) => h + 1)}
                  />
                }
                back={<IdFace data={card} url={profileUrl(card.username)} edge={edge} onFlip={() => setHalf((h) => h + 1)} />}
              />
            )}
          </View>
        </ScrollView>
      )}
      {photoOpen && card?.avatarUrl ? (
        <Modal transparent animationType="fade" onRequestClose={() => setPhotoOpen(false)} statusBarTranslucent>
          <Pressable accessibilityLabel="Close photo" onPress={() => setPhotoOpen(false)} style={styles.viewer}>
            <Image source={{ uri: avatarFullUrl(card.avatarUrl) }} style={styles.viewerPhoto} contentFit="contain" />
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

/**
 * The web's FollowButton, variant inline with "Follow +", sized as the
 * card sizes it (h-9 px-5 13px). Optimistic, then corrected from the RPC;
 * a refused follow is put back rather than left looking done.
 */
function CardFollowButton({ targetId, given }: { targetId: string; given: NonNullable<CardFollow> }) {
  const [state, setState] = useState<FollowState>(given.following ? "following" : given.requested ? "requested" : "none");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    if (pending) return;
    const prev = state;
    setPending(true);
    setError(null);
    setState(optimisticFollow(prev));
    const res = await setFollow(supabase as never, followAction(prev), targetId);
    if ("error" in res) {
      setState(prev);
      setError(followAction(prev) === "follow_user" ? "Couldn't follow. Try again." : "Couldn't update that. Try again.");
    } else if (followAction(prev) === "follow_user") {
      setState(settleFollow(res.raw));
    }
    setPending(false);
  }

  const filled = state === "none";
  return (
    <View style={styles.followWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={followLabel(state, "Follow +")}
        onPress={() => void toggle()}
        disabled={pending}
        style={[styles.follow, filled ? styles.followFilled : styles.followOn, pending && styles.busy]}
      >
        <Text style={[styles.followText, !filled && styles.followTextOn]}>{followLabel(state, "Follow +")}</Text>
      </Pressable>
      {error ? <Text style={styles.followError}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // bg-black/90 over the app; the phone opens this as its own screen, so it is the screen's colour.
  screen: { backgroundColor: "rgba(0,0,0,0.9)" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  mark: { fontFamily: family.extrabold, fontSize: 14, letterSpacing: -0.35, color: palette.foreground },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pressed: { backgroundColor: "rgba(255,255,255,0.1)" },
  spinner: { marginTop: 80 },
  note: { marginTop: 80, textAlign: "center", fontFamily: family.normal, fontSize: 14, color: palette.muted },
  scroll: { flex: 1 },
  body: { alignItems: "center", paddingHorizontal: 20 },
  column: { width: "100%", maxWidth: 380 },
  followWrap: { alignItems: "flex-end" },
  follow: { height: 36, paddingHorizontal: 20, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  followFilled: { borderColor: "rgba(255,255,255,0.14)", backgroundColor: palette.elevated },
  followOn: { borderColor: palette.border, backgroundColor: "transparent" },
  busy: { opacity: 0.6 },
  followText: { fontFamily: family.bold, fontSize: 13, color: palette.foreground },
  followTextOn: { color: palette.muted },
  followError: { marginTop: 4, fontFamily: family.normal, fontSize: 11, color: palette.danger },
  viewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.95)", alignItems: "center", justifyContent: "center" },
  viewerPhoto: { width: "100%", height: "80%" },
});
