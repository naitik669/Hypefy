import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import type { FirstPerson } from "@hypefy/core/first-people";
import { cardKind, linesWidth, nameLines, PAPER } from "@hypefy/core/signup-looks";
import { Avatar } from "@/avatar";
import { hslToHex } from "@/avatar-color";
import { Gradient } from "@/onboarding/motion";
import { TagIcon } from "@/onboarding/signup-icons";
import { palette, family } from "@/theme";
import paper from "../../../../public/onboarding/paper.webp";

const hueOf = (p: FirstPerson) => p.avatar_hue ?? 280;
export const paperInk = (p: FirstPerson) => hslToHex(hueOf(p), ...PAPER.ink);

/** What fills the card: their photo, or their posts, or paper in their own colour. The web's PersonPicture.tsx. */
export function PersonPicture({ person }: { person: FirstPerson }) {
  const kind = cardKind(person);
  if (kind === "paper") {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: hslToHex(hueOf(person), ...PAPER.sheet) }]}>
        <Image source={paper} contentFit="cover" style={StyleSheet.absoluteFill} />
        <View style={styles.mark}><TagIcon tag={person.profile_tags?.[0]} size={250} strokeWidth={1.5} color={paperInk(person)} /></View>
      </View>
    );
  }
  if (kind === "posts") {
    const [first, ...rest] = person.photos;
    return (
      <View style={StyleSheet.absoluteFill}>
        <View style={styles.posts}>
          <Image source={{ uri: first }} contentFit="cover" cachePolicy="memory-disk" style={styles.firstPost} />
          {rest.length > 0 && (
            <View style={styles.otherPosts}>
              {rest.map((src) => <Image key={src} source={{ uri: src }} contentFit="cover" cachePolicy="memory-disk" style={styles.post} />)}
            </View>
          )}
        </View>
        <Gradient
          x2={0}
          y2={1}
          stops={[
            { offset: 0.45, color: "#1a1a1a", opacity: 0 },
            { offset: 0.66, color: "#1a1a1a", opacity: 1 },
            { offset: 1, color: "#1a1a1a", opacity: 1 },
          ]}
        />
      </View>
    );
  }
  return (
    <View style={StyleSheet.absoluteFill}>
      <Image source={{ uri: avatarFullUrl(person.avatar_url)! }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />
      <Gradient
        x2={0}
        y2={1}
        stops={[
          { offset: 0.35, color: "#0a0a0a", opacity: 0 },
          { offset: 0.8, color: "#0a0a0a", opacity: 0.92 },
          { offset: 1, color: "#0a0a0a", opacity: 0.92 },
        ]}
      />
    </View>
  );
}

/** What they have in common with the new account. On paper it is in the paper's ink. */
export function Why({ person }: { person: FirstPerson }) {
  const onPaper = cardKind(person) === "paper";
  if (!person.why) return null;
  return <Text style={[styles.why, onPaper && { backgroundColor: paperInk(person), color: "#ffffff" }]}>{person.why}</Text>;
}

/** At the top of a paper card: their profile picture, smaller on a short screen, and the why. */
export function PaperTop({ person, name }: { person: FirstPerson; name: string }) {
  const { height } = useWindowDimensions();
  return (
    <View style={styles.top}>
      <View importantForAccessibility="no-hide-descendants"><Avatar name={name} hue={hueOf(person)} src={person.avatar_url} size={height < 740 ? 48 : 96} /></View>
      <Why person={person} />
    </View>
  );
}

/** Who they are. */
export function PersonWords({ person, name }: { person: FirstPerson; name: string }) {
  const { width, height } = useWindowDimensions();
  const kind = cardKind(person);
  const handle = person.username ? `@${person.username}` : "";
  const tags = person.profile_tags ?? [];
  if (kind === "paper") {
    const lines = nameLines(name);
    const ink = paperInk(person);
    // The card is the screen less 32, and its words are in 18 on each side.
    const size = Math.min(92, height * 0.1, (width - 68) / linesWidth(lines));
    return (
      <View style={styles.onPaper}>
        <View accessible accessibilityLabel={name}>
          {lines.map((l, i) => (
            <Text key={i} numberOfLines={1} style={[styles.big, { color: ink, fontSize: size, lineHeight: size * 1.26, letterSpacing: size * -0.05, marginVertical: size * -0.16 }]}>{l}</Text>
          ))}
        </View>
        <Text numberOfLines={2} style={[styles.bio, { color: ink }]}>{person.bio || handle}</Text>
        {tags.length > 0 && (
          <View style={[styles.tags, height < 740 && styles.oneRow]}>
            {tags.map((t) => (
              <View key={t} style={[styles.tag, { backgroundColor: `${ink}1f` }]}>
                <TagIcon tag={t} size={17} strokeWidth={2.2} color={ink} />
                <Text style={[styles.tagText, { color: ink }]}>{t}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  }
  const words = (
    <View style={styles.who}>
      <Text numberOfLines={1} style={styles.name}>{name}</Text>
      <Text numberOfLines={2} style={styles.words}>{tags.join(", ") || person.bio || handle}</Text>
    </View>
  );
  if (kind === "photo") return words;
  return (
    <View style={styles.beside}>
      <Avatar name={name} hue={hueOf(person)} src={person.avatar_url} size={64} />
      {words}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { position: "absolute", right: -36, top: -32, opacity: 0.15, transform: [{ rotate: "-14deg" }] },
  posts: { height: "66%", flexDirection: "row", gap: 6 },
  firstPost: { flex: 1.55 },
  otherPosts: { flex: 1, gap: 6 },
  post: { flex: 1 },
  why: { alignSelf: "flex-start", overflow: "hidden", borderRadius: 10, backgroundColor: palette.accent, paddingHorizontal: 12, paddingVertical: 6, color: palette.accentInk, fontFamily: family.bold, fontSize: 13 },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  onPaper: { gap: 14 },
  big: { fontFamily: family.extrabold },
  bio: { fontFamily: family.semibold, fontSize: 18, lineHeight: 25 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  // One row on a short screen, so the name stays clear of the picture.
  oneRow: { maxHeight: 36, overflow: "hidden" },
  tag: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 12, paddingHorizontal: 12 },
  tagText: { fontFamily: family.bold, fontSize: 14 },
  beside: { flexDirection: "row", alignItems: "center", gap: 14 },
  who: { flexShrink: 1, minWidth: 0 },
  name: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 34, lineHeight: 40, letterSpacing: -1.36 },
  words: { marginTop: 2, color: "#e4e4e4", fontFamily: family.normal, fontSize: 15, lineHeight: 21 },
});
