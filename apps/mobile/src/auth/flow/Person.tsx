import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import type { SignInPerson } from "@hypefy/core/sign-in-person";
import { Avatar } from "@/avatar";
import { TextLink } from "@/auth/flow/FlowScreen";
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

const styles = StyleSheet.create({
  banner: { height: 220 },
  row: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  overBanner: { paddingTop: 60 },
  photo: { marginLeft: -5, borderRadius: 39, backgroundColor: palette.background, padding: 5 },
  name: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 36, lineHeight: 42, letterSpacing: -1.4 },
});
