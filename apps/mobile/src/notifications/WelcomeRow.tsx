import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { newcomerName } from "@hypefy/core/first-things";
import { helloName } from "@hypefy/core/signup-flow";
import { HypeIcon } from "@/glyphs";
import { supabase } from "@/supabase";
import { family, palette } from "@/theme";

/** The first line of a new account's Activity: a hello, and what the page is for. The web's notifications/WelcomeRow.tsx. */
export function WelcomeRow() {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    void newcomerName(supabase as never).then((who) => {
      if (!gone) setName(who);
    });
    return () => {
      gone = true;
    };
  }, []);
  if (!name) return null;
  return (
    <View style={styles.row}>
      <View style={styles.tile}>
        <HypeIcon size={22} color={palette.accentInk} fill={palette.accentInk} />
      </View>
      <Text style={styles.text}>
        <Text style={styles.strong}>Welcome to Hypefy, {helloName(name)}.</Text> Hypes, follows and comments land here.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#141a0b", paddingHorizontal: 16, paddingVertical: 12 },
  tile: { width: 46, height: 46, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: palette.accent },
  text: { flex: 1, color: palette.foreground, fontFamily: family.normal, fontSize: 15, lineHeight: 21 },
  strong: { fontFamily: family.bold },
});
