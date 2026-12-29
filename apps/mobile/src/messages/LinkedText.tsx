import { Linking, StyleSheet, Text } from "react-native";
import { linkParts } from "@hypefy/core/chat-shared";
import { toast } from "../ui/toast";

/**
 * A message's words, with its web links open to a tap.
 *
 * `onHold` is given to each link as well: a link takes the touch from the
 * bubble around it, and holding anywhere on a message opens its menu.
 */
export function LinkedText({ body, onHold }: { body: string; onHold?: () => void }) {
  return linkParts(body).map((part, i) =>
    part.url ? (
      <Text
        key={i}
        accessibilityRole="link"
        style={styles.link}
        onPress={() => void Linking.openURL(part.url!).catch(() => toast("Couldn't open that link.", "error"))}
        onLongPress={onHold}
      >
        {part.text}
      </Text>
    ) : (
      part.text
    ),
  );
}

const styles = StyleSheet.create({ link: { textDecorationLine: "underline" } });
