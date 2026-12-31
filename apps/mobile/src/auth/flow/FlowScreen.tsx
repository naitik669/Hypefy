import { useEffect, type ReactNode } from "react";
import { BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft } from "lucide-react-native";
import { SIGNUP_STEPS, stepNumber, type SignupStep } from "@hypefy/core/signup-flow";
import { palette, family } from "@/theme";

/**
 * The frame every sign-up and sign-in screen is drawn in: the phone half of
 * the web's flow/FlowScreen.tsx. One column that scrolls as a block, with the
 * button at the foot of the screen.
 *
 * Android's own Back does what the arrow does. The browser's Back does that
 * on the web, through its history; here the steps are not routes, so without
 * this it would leave the flow and lose what was typed.
 */
export function FlowScreen({
  step,
  onBack,
  top,
  children,
  footer,
  pinned,
}: {
  /** Which of the six sign-up steps this is. Sign-in has no bar. */
  step?: SignupStep;
  onBack?: () => void;
  /** A picture behind the top of the screen. */
  top?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Keep the footer on the screen when the page above it is long. Not for a page with a keyboard. */
  pinned?: boolean;
}) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!onBack) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const foot = footer && <View style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}>{footer}</View>;
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {top && <View style={styles.top}>{top}</View>}
        <View style={[styles.bar, { paddingTop: insets.top + 14 }]}>
          {onBack ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
              <ChevronLeft size={22} color={palette.foreground} />
            </Pressable>
          ) : (
            // Holds its height when there is nowhere to go back to.
            <View style={styles.noBack} />
          )}
          {step && <StepBar step={step} />}
        </View>
        <View style={styles.body}>{children}</View>
        {!pinned && foot}
      </ScrollView>
      {pinned && foot}
    </KeyboardAvoidingView>
  );
}

function StepBar({ step }: { step: SignupStep }) {
  const at = stepNumber(step);
  return (
    <View accessible accessibilityLabel={`Step ${at} of ${SIGNUP_STEPS.length}`} style={styles.steps}>
      {SIGNUP_STEPS.map((s, i) => (
        <View key={s} style={[styles.stepPart, i < at && styles.stepDone]} />
      ))}
    </View>
  );
}

export function Wordmark({ size = 20 }: { size?: number }) {
  return (
    <Text style={[styles.wordmark, { fontSize: size }]}>
      Hypefy<Text style={styles.dot}>.</Text>
    </Text>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.title}>
      {children}
    </Text>
  );
}

/** The quiet line under a title. */
export function Sub({ children }: { children: ReactNode }) {
  return <Text style={styles.sub}>{children}</Text>;
}

/** The big buttons: lime for the one way forward, white for a plain one, grey for the other way in. */
export function Big({
  children,
  onPress,
  kind = "primary",
  disabled,
  icon,
}: {
  children: string;
  onPress: () => void;
  kind?: "primary" | "plain" | "quiet";
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const off = disabled && kind === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.big, styles[kind], off && styles.off, disabled && !off && styles.faint, pressed && styles.pressed]}
    >
      {icon}
      <Text style={[styles.bigText, { color: off ? "#a6a6a6" : kind === "primary" ? palette.accentInk : kind === "plain" ? "#0a0a0a" : palette.foreground }]}>
        {children}
      </Text>
    </Pressable>
  );
}

/** A line of text you can tap, a finger tall. `strong` is the part in white. */
export function TextLink({ children, strong, onPress, disabled }: { children?: string; strong?: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={styles.link}>
      <Text style={styles.linkText}>
        {children}
        {strong && <Text style={!disabled && styles.linkStrong}>{children ? ` ${strong}` : strong}</Text>}
      </Text>
    </Pressable>
  );
}

/** Something went wrong with the whole form, or something was sent. */
export function Message({ children, good }: { children: string; good?: boolean }) {
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.message, good && styles.messageGood]}>
      {children}
    </Text>
  );
}

/**
 * Phone | Username. Phone numbers cannot be used until codes can be sent, and
 * the tab says so rather than failing.
 *
 * Android only. An iPhone build must leave the tab out: Apple's review turns
 * down apps that show features that do not work yet.
 */
export const SHOW_PHONE_TAB = Platform.OS !== "ios";

export function WayTabs({ way, onChange, other }: { way: "phone" | "name"; onChange: (way: "phone" | "name") => void; other: string }) {
  if (!SHOW_PHONE_TAB) return null;
  const phone = way === "phone";
  return (
    <View style={styles.tabs}>
      <Pressable accessibilityRole="tab" accessibilityState={{ selected: phone }} onPress={() => onChange("phone")} style={[styles.tab, phone && styles.tabOn]}>
        <Text style={[styles.tabText, phone && styles.tabTextOn]}>Phone</Text>
        <View style={[styles.soon, phone && styles.soonOn]}>
          <Text style={[styles.soonText, phone && styles.tabTextOn]}>Soon</Text>
        </View>
      </Pressable>
      <Pressable accessibilityRole="tab" accessibilityState={{ selected: !phone }} onPress={() => onChange("name")} style={[styles.tab, styles.tabWide, !phone && styles.tabOn]}>
        <Text style={[styles.tabText, !phone && styles.tabTextOn]}>{other}</Text>
      </Pressable>
    </View>
  );
}

export function PhoneSoon({ children }: { children: string }) {
  return (
    <>
      <View style={styles.phone}>
        <Text style={styles.phoneLabel}>Phone number</Text>
        <View style={styles.phoneBox}>
          <Text style={styles.phoneText}>+91</Text>
          <View style={styles.phoneRule} />
          <Text style={styles.phoneText}>Not open yet</Text>
        </View>
      </View>
      <View style={styles.phoneNote}>
        <Text style={styles.phoneNoteTitle}>Phone numbers are coming soon</Text>
        <Text style={styles.phoneNoteText}>{children}</Text>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  scroll: { flexGrow: 1 },
  top: { position: "absolute", left: 0, right: 0, top: 0 },
  bar: { flexDirection: "row", alignItems: "center", gap: 14, paddingLeft: 16, paddingRight: 20 },
  back: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "#141414b3" },
  noBack: { height: 44 },
  steps: { flex: 1, flexDirection: "row", gap: 5 },
  stepPart: { flex: 1, height: 4, borderRadius: 2, backgroundColor: "rgba(255, 255, 255, 0.3)" },
  stepDone: { backgroundColor: "#ffffff" },
  body: { flex: 1, gap: 16, paddingHorizontal: 24, paddingTop: 20 },
  footer: { gap: 6, paddingHorizontal: 24, paddingTop: 20 },

  wordmark: { color: palette.foreground, fontFamily: family.extrabold, letterSpacing: -0.5 },
  dot: { color: palette.accent },
  title: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 32, lineHeight: 36, letterSpacing: -0.96 },
  sub: { marginTop: -4, color: "#b4b4b4", fontFamily: family.normal, fontSize: 15, lineHeight: 22 },

  big: { height: 54, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, borderRadius: 16 },
  primary: { backgroundColor: palette.accent },
  plain: { backgroundColor: "#ffffff" },
  quiet: { backgroundColor: "#1e1e1e" },
  off: { backgroundColor: "#2a2a2a" },
  faint: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.99 }] },
  bigText: { fontFamily: family.bold, fontSize: 16 },
  link: { height: 44, alignItems: "center", justifyContent: "center" },
  linkText: { color: "#b4b4b4", fontFamily: family.semibold, fontSize: 14 },
  linkStrong: { color: palette.foreground, fontFamily: family.bold },
  message: {
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "rgba(255, 69, 69, 0.1)",
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: "#fca5a5",
    fontFamily: family.medium,
    fontSize: 14,
    lineHeight: 20,
  },
  messageGood: { backgroundColor: "rgba(163, 230, 53, 0.1)", color: palette.accent },

  tabs: { flexDirection: "row", gap: 4, borderRadius: 17, backgroundColor: "#1a1a1a", padding: 4 },
  tab: { flex: 1, height: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 13 },
  tabWide: { flex: 1.25 },
  tabOn: { backgroundColor: "#ffffff" },
  tabText: { color: palette.foreground, fontFamily: family.bold, fontSize: 15 },
  tabTextOn: { color: "#0a0a0a" },
  soon: { borderRadius: 7, backgroundColor: "#333333", paddingHorizontal: 7, paddingVertical: 3 },
  soonOn: { backgroundColor: "#e4e4e4" },
  soonText: { color: palette.foreground, fontFamily: family.bold, fontSize: 12 },

  phone: { gap: 6 },
  phoneLabel: { color: "#b4b4b4", fontFamily: family.semibold, fontSize: 13 },
  phoneBox: {
    height: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 18,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: "#3a3a3a",
    paddingHorizontal: 16,
  },
  phoneText: { color: "#a0a0a0", fontFamily: family.semibold, fontSize: 16 },
  phoneRule: { width: 1, height: 22, backgroundColor: "#3a3a3a" },
  phoneNote: { gap: 4, borderRadius: 20, backgroundColor: "#161616", padding: 16 },
  phoneNoteTitle: { color: palette.foreground, fontFamily: family.bold, fontSize: 16 },
  phoneNoteText: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 21 },
});
