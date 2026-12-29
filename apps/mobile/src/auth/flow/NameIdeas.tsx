import { Pressable, StyleSheet, Text, View } from "react-native";
import type { useUsernameCheck } from "@/onboarding/useUsernameCheck";
import { palette, family } from "@/theme";

/** Free names near the one typed, while that one can't be had. A tap takes it. */
export function NameIdeas({ name }: { name: ReturnType<typeof useUsernameCheck> }) {
  if (name.ready || !name.ideas.length) return null;
  return (
    <View style={styles.ideas}>
      {name.ideas.map((idea) => (
        <Pressable key={idea} accessibilityRole="button" onPress={() => name.change(idea, 0)} style={styles.idea}>
          <Text style={styles.ideaText}>@{idea}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  ideas: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  idea: { height: 44, justifyContent: "center", borderRadius: 14, backgroundColor: "#1e1e1e", paddingHorizontal: 14 },
  ideaText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
});
