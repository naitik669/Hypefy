import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import type { SignInPerson } from "@hypefy/core/sign-in-person";
import { Avatar } from "@/avatar";
import { TextLink } from "@/auth/flow/FlowScreen";
import { WallTop } from "@/auth/flow/PhotoWall";
import { family, palette } from "@/theme";

/** Who is signing in: the phone half of the web's flow/Person.tsx. */

/** Their banner behind the top of the screen, or the wall without one: FlowScreen's `top`. */
export function personBanner(person: SignInPerson | null) {
  if (!person?.bannerUrl) return <WallTop />;
  return (
    <View style={styles.banner}>
      <Image source={{ uri: person.bannerUrl }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** Their photo, with the way out beside it. */
export function PersonPhoto({ person, onLeave }: { person: SignInPerson; onLeave: () => void }) {
  return (
    <View style={styles.row}>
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
  row: { paddingTop: 60, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  photo: { marginLeft: -5, borderRadius: 39, backgroundColor: palette.background, padding: 5 },
  name: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 36, lineHeight: 42, letterSpacing: -1.4 },
});
