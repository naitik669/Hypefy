import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { Bug, Clapperboard, ImageIcon, LibraryBig, Lock, Mail, Users, Zap, type LucideIcon } from "lucide-react-native";
import { SUPPORT_EMAIL, problemMailto } from "@hypefy/core/report-problem";
import { SettingsHeader } from "@/settings/Header";
import { GhostShareIcon, HypeIcon, SpotlightIcon } from "@/glyphs";
import {
  HELP_ACTIONS,
  HELP_CONTENT,
  HELP_FOOTER,
  HELP_GESTURES,
  HELP_INTRO,
  HELP_REPORT_NOTE,
  type HelpEntry,
  type HelpIcon,
} from "@/help/content";
import { siteOrigin } from "@/site";
import { base, palette, family } from "@/theme";

/**
 * Help — the web's /help: the glossary of Hypefy's own words, and the app's
 * support contact (Report a problem, Email support), with the legal pages
 * at the foot. The words are in src/help/content.ts, held to the web's.
 *
 * Forced by the platform: the legal pages open in the phone's browser (the
 * website renders and dates them; a second copy here would drift), and
 * "Report a problem" fills in the build as this app's version and update
 * where the web writes its deploy, so support can tell which JS a phone
 * was running.
 */

const LUCIDE: Partial<Record<HelpIcon, LucideIcon>> = {
  post: ImageIcon,
  shot: Zap,
  show: Clapperboard,
  buddy: Users,
  library: LibraryBig,
  private: Lock,
};

function EntryIcon({ icon }: { icon: HelpIcon }) {
  const ink = palette.foreground;
  if (icon === "hype") return <HypeIcon size={19} color={ink} />;
  if (icon === "ghost") return <GhostShareIcon size={19} color={ink} />;
  if (icon === "spotlight") return <SpotlightIcon size={19} color={ink} />;
  const Icon = LUCIDE[icon]!;
  return <Icon size={19} color={ink} />;
}

/** Which JS this phone is running: the app version, and the update on top of it. */
function buildName(): string {
  const version = Constants.expoConfig?.version ?? "unknown";
  return `${version} (${Updates.updateId ? Updates.updateId.slice(0, 8) : "built in"})`;
}

function deviceName(): string {
  const model = (Platform.constants as { Model?: string }).Model;
  return [model, `${Platform.OS} ${String(Platform.Version)}`].filter(Boolean).join(", ");
}

function Section({ title, entries }: { title: string; entries: readonly HelpEntry[] }) {
  return (
    <View>
      <Text style={styles.heading}>{title}</Text>
      {entries.map((e, i) => (
        <View key={e.term} style={[styles.entry, i > 0 && styles.rule]}>
          <View style={styles.iconDot}>
            <EntryIcon icon={e.icon} />
          </View>
          <View style={styles.entryWords}>
            <Text style={styles.term}>{e.term}</Text>
            <Text style={styles.what}>{e.what}</Text>
            {e.link ? (
              <Text accessibilityRole="link" style={styles.link} onPress={() => router.push(e.link!.path as never)}>
                {e.link.label} →
              </Text>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function ContactRow({ icon: Icon, label, sub, onPress }: { icon: LucideIcon; label: string; sub: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.contact, pressed && styles.contactPressed]}>
      <View style={[styles.iconDot, styles.iconDotRaised]}>
        <Icon size={19} color={palette.foreground} />
      </View>
      <View style={styles.entryWords}>
        <Text style={styles.contactLabel}>{label}</Text>
        <Text numberOfLines={1} style={styles.contactSub}>
          {sub}
        </Text>
      </View>
    </Pressable>
  );
}

export default function Help() {
  const insets = useSafeAreaInsets();
  const site = siteOrigin();
  return (
    <View style={base.screen}>
      <SettingsHeader title="Help" />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 48 }]}>
        <Text style={styles.intro}>{HELP_INTRO}</Text>

        <Section title="What you can make" entries={HELP_CONTENT} />
        <Section title="What the buttons mean" entries={HELP_ACTIONS} />

        <View>
          <Text style={styles.heading}>Hidden gestures</Text>
          <View style={styles.gestures}>
            {HELP_GESTURES.map((g) => (
              <Text key={g.lead} style={styles.what}>
                <Text style={styles.strong}>{g.lead}</Text>
                {g.rest}
              </Text>
            ))}
          </View>
        </View>

        <View>
          <Text style={styles.heading}>Still stuck</Text>
          <ContactRow
            icon={Bug}
            label="Report a problem"
            sub="Something broken or not working right"
            onPress={() => void Linking.openURL(problemMailto(buildName(), true, deviceName()))}
          />
          <View style={styles.gap8} />
          <ContactRow icon={Mail} label="Email support" sub={SUPPORT_EMAIL} onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} />
          <Text style={styles.note}>{HELP_REPORT_NOTE}</Text>
        </View>

        <View style={styles.footer}>
          {HELP_FOOTER.map((l) => (
            <Text key={l.path} accessibilityRole="link" style={styles.footerLink} onPress={() => void Linking.openURL(`${site}${l.path}`)}>
              {l.label}
            </Text>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // flex-col gap-6 px-4 pb-12 pt-4
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 24 },
  intro: { color: palette.muted, fontFamily: family.normal, fontSize: 13, lineHeight: 21 },
  // mb-1 px-1 text-xs font-bold uppercase tracking-widest text-faint
  heading: { marginBottom: 4, paddingHorizontal: 4, color: palette.faint, fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2, textTransform: "uppercase" },
  // flex gap-3 py-4, divide-border/50
  entry: { flexDirection: "row", gap: 12, paddingVertical: 16 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(42,42,42,0.5)" },
  // h-10 w-10 rounded-full bg-surface
  iconDot: { height: 40, width: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: palette.surface },
  iconDotRaised: { backgroundColor: palette.elevated },
  entryWords: { flex: 1, minWidth: 0 },
  term: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  // mt-0.5 text-[13px] leading-relaxed text-muted
  what: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: 13, lineHeight: 21 },
  strong: { color: palette.foreground, fontFamily: family.bold },
  // mt-1.5 text-xs font-bold text-accent
  link: { marginTop: 6, alignSelf: "flex-start", color: palette.accent, fontFamily: family.bold, fontSize: 12 },
  gestures: { gap: 8, paddingVertical: 8 },
  // rounded-2xl border border-border bg-surface px-3 py-4 gap-3
  contact: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 16 },
  contactPressed: { backgroundColor: palette.elevated },
  contactLabel: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  contactSub: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  gap8: { height: 8 },
  // mt-3 px-1 text-[11px] text-faint
  note: { marginTop: 12, paddingHorizontal: 4, color: palette.faint, fontFamily: family.normal, fontSize: 11, lineHeight: 16 },
  footer: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 16, rowGap: 8 },
  footerLink: { color: palette.faint, fontFamily: family.normal, fontSize: 11, textDecorationLine: "underline" },
});
