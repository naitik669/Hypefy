import { StyleSheet, Text } from "react-native";
import { router } from "expo-router";
import { richParts } from "@hypefy/core/rich-text";
import { family, palette } from "@/theme";

/**
 * The words of a caption or a body with their #tags and @names lit and
 * opening: the web's RichPostText. Goes inside a Text, which gives the size,
 * the line fold and what a tap on the plain words does.
 */
export function RichWords({ text }: { text: string }) {
  return richParts(text).map((part, i) => {
    if (part.kind === "text") return part.text;
    const open =
      part.kind === "tag"
        ? () => router.push({ pathname: "/tag/[tag]", params: { tag: part.tag } })
        : () => router.push({ pathname: "/u/[username]", params: { username: part.username } });
    return (
      <Text key={i} accessibilityRole="link" onPress={open} style={part.kind === "tag" ? styles.tag : styles.name}>
        {part.text}
      </Text>
    );
  });
}

const styles = StyleSheet.create({
  tag: { color: palette.hashtag, fontFamily: family.bold },
  name: { color: palette.verified, fontFamily: family.bold },
});
