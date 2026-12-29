import { Pressable, StyleSheet, Text, View } from "react-native";
import { findGlow } from "@hypefy/core/cosmetic-tiers";
import { findNameplate } from "@hypefy/core/nameplates";
import { findBubbleStyle, type BubbleStyleDef } from "@hypefy/core/chat-looks";
import { readBorder } from "@hypefy/core/css-paint";
import { WALL_FRAME, WALL_STYLES, type WallLook, type WallTab } from "@hypefy/core/billing/wall";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { DisplayName } from "@/cosmetics/DisplayName";
import { Nameplate } from "@/cosmetics/Nameplate";
import { VerifiedStar } from "@/glyphs";
import { ChatDecor } from "@/messages/ChatDecor";
import { BannerArt } from "@/profile/BannerArt";
import { FACE_LABELS } from "@/style/look";
import { Paint } from "@/ui/Paint";
import { family, palette } from "@/theme";

export type WallMe = {
  name: string;
  username: string | null;
  avatarUrl: string | null;
  hue: number;
  bannerUrl: string | null;
  isPremium: boolean;
};

/** Your profile, your row in someone's Messages, and one message from you (web PremiumPlans' Stage). */
export function Stage({ me, look }: { me: WallMe; look: WallLook }) {
  const bubble = findBubbleStyle(look.bubble);
  return (
    <View accessibilityLabel="Your profile with Premium" style={styles.stage}>
      {/* A slice of the banner, so the choices under this card are on screen
          when the wall opens: tapping them is the whole idea. */}
      <View style={styles.banner}>
        <BannerArt bannerUrl={me.bannerUrl} isPremium={me.isPremium} />
      </View>
      <View style={styles.stageBody}>
        <View style={styles.who}>
          <AvatarFrame wearer={{ avatar_decoration: WALL_FRAME, is_premium: true }} size={78}>
            <Avatar name={me.name} hue={me.hue} size={78} src={me.avatarUrl} radius={24} />
          </AvatarFrame>
          <View style={styles.flex}>
            <View style={styles.nameRow}>
              <DisplayName name={me.name} profile={{ name_font: look.font, name_glow: look.glow, is_premium: true }} size={25} style={styles.name} />
              <VerifiedStar size={20} />
            </View>
            {me.username && (
              <Text numberOfLines={1} style={styles.handle}>
                @{me.username}
              </Text>
            )}
          </View>
        </View>
        {/* NameplateRow: a pretend Messages row wearing the nameplate. */}
        <View style={styles.row}>
          <Nameplate id={look.plate} style={styles.fill} />
          <Avatar name={me.name} hue={me.hue} size={44} src={me.avatarUrl} radius={12} />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.rowName}>
              {me.name}
            </Text>
            <Text numberOfLines={1} style={styles.rowPreview}>
              sent a photo
            </Text>
          </View>
        </View>
        {bubble && (
          <View style={styles.mine}>
            <Bubble def={bubble} words="see you at eight" decor />
          </View>
        )}
      </View>
    </View>
  );
}

/** One of your messages in a bubble style. Paints under the words, so a decoration can hang over the edge. */
function Bubble({ def, words, decor = false }: { def: BubbleStyleDef; words: string; decor?: boolean }) {
  const { bubble } = def;
  const border = readBorder(bubble.border);
  return (
    <View style={[styles.bubble, decor ? styles.bubbleBig : styles.bubbleSmall, border && { borderWidth: border.width, borderColor: border.color, borderStyle: border.style }]}>
      <Paint css={bubble.background} clip={styles.corners} />
      {decor && def.decor && <ChatDecor decor={def.decor} mine />}
      <Text numberOfLines={1} style={{ color: bubble.color, fontFamily: family.semibold, fontSize: decor ? 15 : 13 }}>
        {words}
      </Text>
    </View>
  );
}

const labelOf = (tab: WallTab, id: string) =>
  (tab === "font" ? FACE_LABELS[id] : tab === "glow" ? findGlow(id)?.label : tab === "plate" ? findNameplate(id)?.label : findBubbleStyle(id)?.label) ?? id;

/** The choices under a tab: three across, nameplates two. */
export function Choices({ tab, look, name, onPick }: { tab: WallTab; look: WallLook; name: string; onPick: (id: string) => void }) {
  return (
    <View style={styles.grid}>
      {WALL_STYLES[tab].map((id) => {
        const label = labelOf(tab, id);
        const on = look[tab] === id;
        const bubble = tab === "bubble" ? findBubbleStyle(id) : null;
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(id)}
            style={({ pressed }) => [styles.choice, tab === "plate" ? styles.half : styles.third, pressed && styles.pressed]}
          >
            {tab === "font" && <DisplayName name={name.split(" ")[0] || "You"} profile={{ name_font: id, is_premium: true }} size={18} style={styles.choiceName} />}
            {tab === "glow" && <DisplayName name={label} profile={{ name_glow: id, is_premium: true }} size={18} style={styles.choiceGlow} />}
            {tab === "plate" && (
              <>
                <Nameplate id={id} style={styles.fill} />
                <Text numberOfLines={1} style={styles.choicePlate}>
                  {label}
                </Text>
              </>
            )}
            {bubble && <Bubble def={bubble} words={label} />}
            {/* Over the art, so a nameplate does not paint across its own ring. */}
            <View pointerEvents="none" style={[styles.fill, styles.ring, on && styles.ringOn]} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { transform: [{ scale: 0.98 }] },
  fill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  stage: { overflow: "hidden", borderRadius: 20, backgroundColor: palette.surface },
  banner: { height: 72, justifyContent: "center", overflow: "hidden" },
  stageBody: { gap: 10, paddingHorizontal: 16, paddingBottom: 12 },
  who: { marginTop: -24, flexDirection: "row", alignItems: "flex-end", gap: 20 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  // The line keeps one height whichever face is on, so the card does not jump as you tap.
  name: { flexShrink: 1, color: palette.foreground, fontFamily: family.bold, fontSize: 25, lineHeight: 31 },
  handle: { color: "#a0a0a0", fontFamily: family.normal, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, overflow: "hidden", borderRadius: 16, backgroundColor: "rgba(255,255,255,0.03)", paddingHorizontal: 12, paddingVertical: 10 },
  rowName: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  rowPreview: { color: palette.muted, fontFamily: family.normal, fontSize: 13 },
  mine: { marginTop: 4, alignItems: "flex-end" },
  corners: { borderRadius: 16, borderBottomRightRadius: 6 },
  bubble: { maxWidth: "100%", borderRadius: 16, borderBottomRightRadius: 6 },
  bubbleBig: { paddingHorizontal: 14, paddingVertical: 8 },
  bubbleSmall: { paddingHorizontal: 12, paddingVertical: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  // h-[60px] rounded-[14px] bg-surface px-2
  choice: { height: 60, flexGrow: 1, alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: 14, backgroundColor: palette.surface, paddingHorizontal: 8 },
  third: { width: "31%" },
  half: { width: "47%" },
  choiceName: { maxWidth: "100%", color: palette.foreground, fontFamily: family.normal, fontSize: 18 },
  choiceGlow: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 18 },
  choicePlate: { width: "100%", paddingLeft: 6, color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  ring: { borderRadius: 14, borderWidth: 2, borderColor: palette.border },
  ringOn: { borderColor: palette.foreground },
});
