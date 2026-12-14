import { StyleSheet, Text, type StyleProp, type TextStyle } from "react-native";
import { nameStyleFor } from "./name-style";
import { useNameFaces } from "./hooks";

/**
 * A display name in its owner's Premium face and glow: the web's
 * DisplayName (src/components/ui/DisplayName.tsx), used in the same places
 * (profile header, Messages list, chat header). Plain everywhere else, as
 * on the web: six faces down one feed reads as six apps.
 *
 * A glow gets room to spread, as the web's GLOW_ROOM gives it: Android clips
 * a text shadow to the Text's own box, so the box is padded and pulled back
 * by the same amount.
 */
export function DisplayName({
  name,
  profile,
  size,
  style,
  numberOfLines = 1,
}: {
  name: string;
  profile: { name_font?: string | null; name_glow?: string | null; is_premium?: boolean | null } | null | undefined;
  size: number;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const ready = useNameFaces(!!profile?.name_font && !!profile?.is_premium);
  const cosmetic = nameStyleFor(profile, size, ready);
  return (
    <Text
      style={[style, cosmetic, cosmetic?.textShadowColor ? styles.glowRoom : null]}
      numberOfLines={numberOfLines}
    >
      {name}
    </Text>
  );
}

const styles = StyleSheet.create({
  glowRoom: { paddingHorizontal: 14, marginHorizontal: -14, paddingVertical: 6, marginVertical: -6 },
});
