import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import type { SignInPerson } from "@hypefy/core/sign-in-person";
import { Avatar } from "@/avatar";
import { hslToHex } from "@/avatar-color";
import { TextLink } from "@/auth/flow/FlowScreen";
import { Gradient } from "@/onboarding/motion";
import { family, palette } from "@/theme";

/** Who is signing in: the phone half of the web's flow/Person.tsx. */

/** Their banner behind the top of the screen: FlowScreen's `top`. */
export function personBanner(person: SignInPerson | null) {
  if (!person?.bannerUrl) return undefined;
  return (
    <View style={styles.banner}>
      <Image source={{ uri: person.bannerUrl }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** Their photo, with the way out beside it. */
export function PersonPhoto({ person, onLeave }: { person: SignInPerson; onLeave: () => void }) {
  return (
    <View style={[styles.row, !!person.bannerUrl && styles.overBanner]}>
      <View style={styles.photo}>
        <Avatar name={person.name} hue={person.avatarHue} src={avatarFullUrl(person.avatarUrl)} size={112} />
      </View>
      <TextLink strong="Not you?" onPress={onLeave} />
    </View>
  );
}

export function PersonName({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" numberOfLines={1} style={styles.name}>
      {children}
    </Text>
  );
}

/** Whose password it is: their banner, photo and name, with the way out. */
export function PersonCard({ person, onLeave }: { person: SignInPerson; onLeave: () => void }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardBanner}>
        <Gradient
          x2={1}
          y2={1}
          stops={[
            { offset: 0, color: hslToHex(person.avatarHue, 45, 46), opacity: 1 },
            { offset: 1, color: hslToHex((person.avatarHue + 36) % 360, 45, 34), opacity: 1 },
          ]}
        />
        {!!person.bannerUrl && <Image source={{ uri: person.bannerUrl }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />}
      </View>
      <View style={styles.cardRow}>
        <View style={styles.cardPhoto}>
          <Avatar name={person.name} hue={person.avatarHue} src={avatarFullUrl(person.avatarUrl)} size={72} />
        </View>
        <View style={styles.cardWho}>
          <Text numberOfLines={1} style={styles.cardName}>{person.name}</Text>
          <Text numberOfLines={1} style={styles.cardUser}>@{person.username}</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={onLeave} style={styles.leave}>
          <Text style={styles.leaveText}>Not you?</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { height: 220 },
  row: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  overBanner: { paddingTop: 60 },
  photo: { marginLeft: -5, borderRadius: 39, backgroundColor: palette.background, padding: 5 },
  card: { overflow: "hidden", borderRadius: 24, backgroundColor: "#1a1a1a" },
  cardBanner: { height: 92 },
  cardRow: { height: 56, flexDirection: "row", alignItems: "center", gap: 14, paddingLeft: 16, paddingRight: 8 },
  cardPhoto: { marginTop: -34, borderRadius: 26, backgroundColor: "#1a1a1a", padding: 4 },
  cardWho: { flex: 1, minWidth: 0 },
  cardName: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 18, lineHeight: 22 },
  cardUser: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 20 },
  leave: { height: 44, justifyContent: "center", paddingHorizontal: 12 },
  leaveText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  name: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 36, lineHeight: 42, letterSpacing: -1.4 },
});
