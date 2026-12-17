import { useRef, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { family, palette } from "@/theme";
import { snapIndex } from "@/ui/snap";

/**
 * Styles as icons on a carousel, swiped or tapped, the middle one chosen,
 * framed in the lime box that does not move while the icons do: the web's
 * StyleCarousel (src/components/shows/StyleCarousel.tsx). A poll's styles
 * pick this way, and a song's will.
 *
 * Forced by the platform: the web settles on every scroll event; here the
 * value is taken when the swipe comes to rest, since the row snaps itself.
 */

export const STYLE_ITEM = 56;
export const STYLE_GAP = 14;

/** The option under the lime box at a scroll offset. */
function styleAt(offset: number, count: number): number {
  return snapIndex(offset, STYLE_ITEM + STYLE_GAP, count);
}

export function StyleCarousel<K extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: K; name: string; icon: ReactNode }[];
  value: K;
  onChange: (next: K) => void;
}) {
  const { width } = useWindowDimensions();
  const row = useRef<ScrollViewInstance>(null);
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const pad = width / 2 - STYLE_ITEM / 2;

  function settle(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const next = options[styleAt(e.nativeEvent.contentOffset.x, options.length)];
    if (next && next.key !== value) onChange(next.key);
  }

  function pick(key: K) {
    const at = options.findIndex((o) => o.key === key);
    row.current?.scrollTo({ x: at * (STYLE_ITEM + STYLE_GAP), animated: true });
    onChange(key);
  }

  return (
    <View>
      <View>
        <View pointerEvents="none" style={styles.box} />
        <ScrollView
          ref={row}
          horizontal
          accessibilityRole="radiogroup"
          accessibilityLabel={label}
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: index * (STYLE_ITEM + STYLE_GAP), y: 0 }}
          snapToInterval={STYLE_ITEM + STYLE_GAP}
          decelerationRate="fast"
          onMomentumScrollEnd={settle}
          contentContainerStyle={[styles.row, { paddingLeft: pad, paddingRight: pad }]}
        >
          {options.map((o) => {
            const on = o.key === value;
            return (
              <Pressable
                key={o.key}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={o.name}
                onPress={() => pick(o.key)}
                style={[styles.item, on ? styles.on : styles.off]}
              >
                {o.icon}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <Text style={styles.name}>{options[index]?.name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // absolute left-1/2 top-1/2 h-[68px] w-[68px] rounded-[23px] border-[3px] border-accent
  box: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: 68,
    height: 68,
    marginLeft: -34,
    marginTop: -34,
    borderRadius: 23,
    borderWidth: 3,
    borderColor: palette.accent,
    zIndex: 1,
  },
  // flex items-center py-2, gap 14
  row: { alignItems: "center", gap: STYLE_GAP, paddingVertical: 8 },
  // rounded-[19px], 56 x 56
  item: { width: STYLE_ITEM, height: STYLE_ITEM, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  // bg-white/25 | bg-white/[0.14] opacity-70
  on: { backgroundColor: "rgba(255, 255, 255, 0.25)" },
  off: { backgroundColor: "rgba(255, 255, 255, 0.14)", opacity: 0.7 },
  // mt-1.5 text-center text-xs font-extrabold text-white, shadowed
  name: {
    marginTop: 6,
    textAlign: "center",
    fontSize: 12,
    fontFamily: family.extrabold,
    color: "#ffffff",
    textShadowColor: "rgba(0, 0, 0, 0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});
