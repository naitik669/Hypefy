import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FeedComment } from "@hypefy/core/feed-comment";
import { formatCount } from "@hypefy/core/format";
import { Avatar } from "@/avatar";
import { HypeIcon, VerifiedStar } from "@/glyphs";
import { palette } from "@/theme";

/**
 * One comment under the post, in the feed: the web's CommentLine (his note
 * 7). The feed said "1,204 comments" and nothing about what any of them
 * said, so the only way to learn whether a post was worth opening was to
 * open it.
 *
 * Who is shown is decided in core (pickFeedComments): someone you follow
 * first, else the most hyped. Tapping anywhere on the row opens the
 * comments, which is what anyone who reads it wants next.
 */
export function CommentLine({ comment, onOpen }: { comment: FeedComment; onOpen: () => void }) {
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Comments: ${comment.name} said ${comment.body}`}
        onPress={onOpen}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Avatar name={comment.name} hue={comment.avatarHue ?? 280} src={comment.avatarSrc} size={26} />
        <Text numberOfLines={1} style={styles.words}>
          <Text style={styles.name}>{comment.name}</Text>
          {comment.verified ? " " : ""}
          {comment.verified ? <VerifiedStar size={12} /> : null} {comment.body}
        </Text>
        {comment.hypeCount > 0 ? (
          <View style={styles.hypes}>
            <HypeIcon size={12} color={palette.faint} />
            <Text style={styles.count}>{formatCount(comment.hypeCount)}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingTop: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 14,
    backgroundColor: "#171717",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  pressed: { backgroundColor: "#1c1c1c" },
  words: { flex: 1, color: palette.muted, fontSize: 13 },
  name: { color: palette.foreground, fontWeight: "700" },
  hypes: { flexDirection: "row", alignItems: "center", gap: 4 },
  count: { color: palette.faint, fontSize: 11, fontWeight: "500" },
});
