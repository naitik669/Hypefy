import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { followLabel, readFollow, type FollowState } from "@hypefy/core/follow";
import { useFollowMark } from "@/feed/useMarks";
import { supabase } from "@/supabase";
import { family } from "@/theme";

/**
 * Follow, beside the name on a Shot: the web's FollowButton variant "shot".
 * Asked once as the Shot arrives. Followed already, or not known: nothing.
 * Followed from here: a tick, which stays until the Shot has gone, so the
 * row does not jump under the thumb.
 */
export function ShotFollow({ me, authorId, active }: { me: string; authorId: string; active: boolean }) {
  const [first, setFirst] = useState<FollowState | null>(null);
  useEffect(() => {
    if (!active || first) return;
    let live = true;
    void readFollow(supabase as never, me, authorId).then((state) => {
      if (live) setFirst(state);
    });
    return () => {
      live = false;
    };
  }, [active, first, me, authorId]);
  if (!first || first === "following") return null;
  return <Chip authorId={authorId} first={first} />;
}

function Chip({ authorId, first }: { authorId: string; first: FollowState }) {
  const { state, pending, toggle } = useFollowMark(authorId, first);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={state === "following" ? "Following. Tap to unfollow" : followLabel(state)}
      disabled={pending}
      hitSlop={6}
      onPress={toggle}
      style={({ pressed }) => [styles.touch, pressed && styles.pressed, pending && styles.dim]}
    >
      <View style={styles.box}>
        {state === "following" ? <Check size={16} strokeWidth={3} color="#ffffff" /> : <Text style={styles.word}>{followLabel(state)}</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touch: { minHeight: 44, justifyContent: "center" },
  // h-8 min-w-16 rounded-[11px] bg-white/[0.16] px-2.5 text-[13px] font-bold
  box: { height: 32, minWidth: 64, paddingHorizontal: 10, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255, 255, 255, 0.16)" },
  word: { color: "#ffffff", fontFamily: family.bold, fontSize: 13 },
  pressed: { transform: [{ scale: 0.95 }] },
  dim: { opacity: 0.6 },
});
