import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Plus, Users } from "lucide-react-native";
import { Avatar } from "@/avatar";
import { palette, type, family } from "@/theme";
import { watchedOnThisPhone, type OwnBubble, type RingBubble } from "@/shows/ring";

/**
 * The row of Shows at the top of Home: the web's ShowsRow
 * (src/components/home/ShowsRow.tsx), the same sizes and the same rings.
 *
 * Your own bubble first: lime until you have watched your live Show, grey
 * once you have, no ring when there is nothing live. The + badge always
 * adds one. Then everyone else, unseen first: lime, or gold when any of
 * their live Shows went to a narrower room than everybody; grey once seen.
 */

/** The watched ring, as the web's #3a3a3a. */
const SEEN = "#3a3a3a";

function Ring({ colour, children }: { colour: string | null; children: React.ReactNode }) {
  return (
    <View style={[styles.ring, { backgroundColor: colour ?? "transparent" }]}>
      {/* The gap is there without a ring too, so the names line up. */}
      <View style={styles.gap}>{children}</View>
    </View>
  );
}

export function ShowsRow({ own, bubbles }: { own: OwnBubble | null; bubbles: RingBubble[] }) {
  const ownSeen = watchedOnThisPhone(own?.latestShowId ?? own?.showId ?? null);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      <View style={styles.cell}>
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={own?.hasActiveShow ? "Watch your Show" : "Add a Show"}
            onPress={() =>
              own?.hasActiveShow && own.showId
                ? router.push({ pathname: "/shows/[showId]", params: { showId: own.showId } })
                : router.push("/create-show")
            }
          >
            {own ? (
              <Ring colour={!own.hasActiveShow ? null : ownSeen ? SEEN : palette.accent}>
                <Avatar name={own.name} hue={own.hue} size={56} src={own.avatarUrl} radius={18} />
              </Ring>
            ) : (
              <View style={styles.empty}>
                <Plus size={20} color={palette.muted} strokeWidth={2.4} />
              </View>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a Show"
            onPress={() => router.push("/create-show")}
            style={styles.add}
            hitSlop={6}
          >
            <Plus size={13} color={palette.accentInk} strokeWidth={3} />
          </Pressable>
        </View>
        <Text style={styles.name} numberOfLines={1}>
          Your Show
        </Text>
      </View>

      {bubbles.map((b) => {
        const seen = b.seen || watchedOnThisPhone(b.latestId);
        return (
          <Pressable
            key={b.latestId}
            accessibilityRole="button"
            accessibilityLabel={`${b.name}'s Show${seen ? ", watched" : ""}`}
            onPress={() => router.push({ pathname: "/shows/[showId]", params: { showId: b.id } })}
            style={styles.cell}
          >
            <View>
              <Ring colour={seen ? SEEN : b.restricted ? palette.hype : palette.accent}>
                <Avatar name={b.name} hue={b.hue} size={56} src={b.avatar_url} radius={18} />
              </Ring>
              {b.shared && (
                <View style={styles.shared}>
                  <Users size={11} color={palette.accent} />
                </View>
              )}
            </View>
            <Text style={[styles.name, seen && styles.nameSeen]} numberOfLines={1}>
              {b.name}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // px-4 py-4, gap-4
  row: { paddingHorizontal: 16, paddingVertical: 16, gap: 16 },
  // w-16, gap-1.5
  cell: { width: 64, alignItems: "center", gap: 6 },
  ring: { borderRadius: 22, padding: 2.5 },
  gap: { borderRadius: 20, padding: 2, backgroundColor: palette.background },
  empty: {
    width: 60,
    height: 60,
    borderRadius: 20,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: palette.border,
    backgroundColor: palette.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  // h-6 w-6 at -bottom-1 -right-1, with ring-4: the web's ring is drawn
  // OUTSIDE the 24 (a box-shadow), so here the border adds 4 each side and
  // the box moves out by the same 4. It was inside, leaving a 16 dot.
  add: {
    position: "absolute",
    right: -4 - 4,
    bottom: -4 - 4,
    width: 24 + 8,
    height: 24 + 8,
    borderRadius: 16,
    backgroundColor: palette.accent,
    borderWidth: 4,
    borderColor: palette.background,
    alignItems: "center",
    justifyContent: "center",
  },
  // h-5 w-5 at -0.5 with ring-2, outside the box as above.
  shared: {
    position: "absolute",
    right: -2 - 2,
    bottom: -2 - 2,
    width: 20 + 4,
    height: 20 + 4,
    borderRadius: 12,
    backgroundColor: palette.elevated,
    borderWidth: 2,
    borderColor: palette.background,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { maxWidth: 64, color: palette.muted, fontSize: type.xs, fontFamily: family.normal },
  nameSeen: { color: palette.faint },
});
