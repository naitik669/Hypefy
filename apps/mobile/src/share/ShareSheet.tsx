import { Fragment, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, CircleFadingPlus, Link2, Search, Share2, Users, X } from "lucide-react-native";
import type { Target } from "@hypefy/core/share-targets";
import { tolerate } from "@hypefy/core/query";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { CommentIcon, ShareIcon } from "@/glyphs";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { SheetModal, useSheet } from "@/motion/SheetModal";
import { palette, family, type } from "@/theme";
import { shareReport, type ShareLanding } from "@hypefy/core/share-report";
import { toast } from "@/ui/toast";
import {
  addToShow,
  loadSharePreview,
  loadShareTargets,
  noteShare,
  sendShare,
  shareChoices,
  shareLink,
  whatsappLink,
  type ShareKind,
  type SharePreview,
} from "./send";

/**
 * Send to: the web's ShareSheet (src/components/feed/ShareSheet.tsx).
 *
 * Faces three across on a tall sheet, what you are sending named at the
 * top, a search, and a bottom that is one of two things: with nobody
 * picked, the row of everything else you can do with it (Copy link, Add to
 * Show, WhatsApp, More); pick anyone and that row gives way to who it is
 * going to, a line to add, and one send button. Add to Show on a post with
 * several photos first asks which photo, as the web does.
 *
 * Not ported yet: Ghost Share (its placing flow is web-only), and
 * forwarding a single comment through this sheet.
 *
 * Forced by the platform: the sheet opens at the web's tall resting height
 * (80% of the screen) and does not drag to a taller stop; React Native's
 * Modal has no detents, and a drag sheet would need a gesture module this
 * screen does not otherwise use. "More" opens the phone's own share sheet,
 * which is what the web's navigator.share is on a phone.
 */
export function ShareSheet({
  open,
  onClose,
  kind,
  id,
  imageUrls = [],
  initialSlide = 0,
}: {
  open: boolean;
  onClose: () => void;
  kind: ShareKind;
  id: string;
  /** Every photo of a post, for Add to Show and the slide a send carries. */
  imageUrls?: string[];
  /** The photo on screen when Share was pressed. */
  initialSlide?: number;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [notice, say] = useNotice();
  const [targets, setTargets] = useState<Target[]>([]);
  const [pool, setPool] = useState<Target[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<SharePreview | null>(null);
  const [copied, setCopied] = useState(false);
  const [addingShow, setAddingShow] = useState(false);
  const [showAdded, setShowAdded] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentAll, setSentAll] = useState(false);
  const [choosingPhoto, setChoosingPhoto] = useState(false);
  const [slide, setSlide] = useState(initialSlide);
  /** The photo on screen, by value, so a new array from the card is not a reload. */
  const shownPhoto = imageUrls[initialSlide] || null;

  // Who to offer and what is being sent, read when the sheet opens.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void (async () => {
      const who: { data: { user: { id: string } | null }; error: unknown } = await supabase.auth.getUser();
      const uid = tolerate(who, "share user").user?.id;
      const [loaded, shown] = await Promise.all([
        uid ? loadShareTargets(supabase as never, uid) : Promise.resolve({ targets: [], pool: [] }),
        loadSharePreview(supabase as never, kind, id, shownPhoto).catch(() => null),
      ]);
      if (!live) return;
      setTargets(loaded.targets);
      setPool(loaded.pool);
      setPreview(shown);
      setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [open, kind, id, shownPhoto]);

  const { everyone, filtered } = useMemo(() => shareChoices(targets, pool, query), [targets, pool, query]);
  const chosen = everyone.filter((t) => picked.has(t.key));
  const q = query.trim();

  function toggle(key: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function close() {
    setQuery("");
    setPicked(new Set());
    setNote("");
    setChoosingPhoto(false);
    onClose();
  }

  const sheet = useSheet(open, close);
  const router = useRouter();

  async function copyLink() {
    await Clipboard.setStringAsync(shareLink(kind, id));
    void noteShare(supabase as never, kind, id, "copy");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function shareElsewhere() {
    try {
      const result = await Share.share({ message: shareLink(kind, id), url: shareLink(kind, id) });
      if (result.action === Share.sharedAction) void noteShare(supabase as never, kind, id, "native");
    } catch {
      /* dismissed, or could not open: not a share */
    }
  }

  async function toShow() {
    if (addingShow || showAdded) return;
    setAddingShow(true);
    const who: { data: { user: { id: string } | null }; error: unknown } = await supabase.auth.getUser();
    const uid = tolerate(who, "share user").user?.id;
    const result = uid
      ? await addToShow(supabase as never, { userId: uid, kind, id, imageUrls, slide })
      : { error: "Couldn't add to your Show." };
    setAddingShow(false);
    if ("error" in result) {
      say(result.error, "error");
      return;
    }
    setShowAdded(true);
    setTimeout(() => {
      setShowAdded(false);
      close();
    }, 1100);
  }

  /** Straight to the Show, unless there is a photo to choose first. */
  function addToShowPressed() {
    if (kind === "post" && imageUrls.length > 1) {
      setChoosingPhoto(true);
      return;
    }
    void toShow();
  }

  /** Send to exactly these, as the web's sendTo: also the path a Try again takes. */
  async function sendTo(picked: Target[]): Promise<ShareLanding[]> {
    const result = await sendShare(supabase as never, {
      kind,
      id,
      picked,
      note,
      imageCount: imageUrls.length,
      slide,
    });
    return result.landings;
  }

  /**
   * What the send is told to you, after the sheet has gone: the web's
   * report(). Nothing is said inside the sheet any more — it closes either
   * way, and the toast carries who it reached, who it missed, and the one
   * thing you would do next.
   */
  function report(landings: ShareLanding[]) {
    const said = shareReport(landings);
    if (!said) return;
    const missed = landings.filter((l) => !l.conversationId).map((l) => l.name);
    const named = said.offer === "retry" ? (missed.length === 1 ? missed[0] : null) : landings.find((l) => l.conversationId)?.name ?? null;
    const face = named ? everyone.find((t) => t.name === named) : undefined;
    toast(said.text, said.kind, {
      label: said.label,
      offer: true,
      detail: said.detail,
      face: face ? { name: face.name, hue: face.avatar_hue, src: face.avatar_url } : undefined,
      run: () => {
        if (said.offer === "retry") {
          const again = everyone.filter((t) => missed.includes(t.name));
          void sendTo(again).then(report);
          return;
        }
        router.push(said.conversationId ? `/messages/${said.conversationId}` : "/messages");
      },
    });
  }

  async function send() {
    if (sending || chosen.length === 0) return;
    setSending(true);
    const landings = await sendTo(chosen);
    setSending(false);
    // The tick, then the sheet goes and the toast takes over.
    setSentAll(true);
    setTimeout(() => {
      setSentAll(false);
      close();
      report(landings);
    }, 520);
  }

  const safe = Math.max(0, Math.min(slide, imageUrls.length - 1));
  const names = chosen.map((t) => t.name);

  const footer = choosingPhoto ? (
    <View style={styles.photoFoot}>
      <Pressable accessibilityRole="button" onPress={() => setChoosingPhoto(false)} style={styles.backButton}>
        <ArrowLeft size={16} color={palette.muted} />
        <Text style={styles.backText}>Back</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={addingShow}
        onPress={() => void toShow()}
        style={[styles.addThis, addingShow && styles.dim]}
      >
        {addingShow ? (
          <ActivityIndicator size="small" color={palette.accentInk} />
        ) : showAdded ? (
          <Check size={16} color={palette.accentInk} />
        ) : null}
        <Text style={styles.addThisText}>{showAdded ? "Added to your Show" : "Add this one to your Show"}</Text>
      </Pressable>
    </View>
  ) : picked.size > 0 ? (
    <View style={styles.foot}>
      <View style={styles.toRow}>
        <View style={styles.toFaces}>
          {chosen.slice(0, 3).map((f, i) => (
            <View key={f.key} style={[styles.toFace, { marginLeft: i === 0 ? 0 : -6 }]}>
              <Avatar name={f.name} hue={f.avatar_hue ?? 280} size={24} src={f.avatar_url} radius={8} />
            </View>
          ))}
        </View>
        <Text style={styles.toText} numberOfLines={1}>
          <Text style={styles.toNames}>{names.slice(0, 2).join(", ")}</Text>
          {names.length > 2 && ` and ${names.length - 2} more`}
        </Text>
      </View>
      <View style={styles.sendRow}>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Add a message…"
          placeholderTextColor={palette.faint}
          maxLength={500}
          style={styles.note}
          accessibilityLabel="Add a message"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Send to ${picked.size}`}
          disabled={sending || picked.size === 0}
          onPress={() => void send()}
          style={[styles.sendButton, sending && styles.dim]}
        >
          {sending ? (
            <ActivityIndicator size="small" color={palette.accentInk} />
          ) : sentAll ? (
            <Check size={19} strokeWidth={3} color={palette.accentInk} />
          ) : (
            <>
              {/* The mark for passing something on, and how many it is going
                  to: the web's send button, where the count used to be in
                  the label and nowhere on the button. */}
              <ShareIcon size={18} color={palette.accentInk} strokeWidth={2.6} />
              <Text style={styles.sendCount}>{picked.size}</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  ) : (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.actionsScroll} contentContainerStyle={styles.actions}>
      <Action label={copied ? "Copied" : "Copy link"} done={copied} onPress={() => void copyLink()}>
        {copied ? <Check size={19} color={palette.accent} /> : <Link2 size={19} color={palette.foreground} />}
      </Action>
      <Action label={showAdded ? "Added" : "Add to Show"} done={showAdded} onPress={addToShowPressed}>
        {addingShow ? (
          <ActivityIndicator size="small" color={palette.foreground} />
        ) : showAdded ? (
          <Check size={19} color={palette.accent} />
        ) : (
          <CircleFadingPlus size={19} color={palette.foreground} />
        )}
      </Action>
      <Action
        label="WhatsApp"
        tint={styles.whatsapp}
        onPress={() => {
          void noteShare(supabase as never, kind, id, "whatsapp");
          void Linking.openURL(whatsappLink(kind, id));
        }}
      >
        <CommentIcon size={19} color="#4ade80" />
      </Action>
      <Action label="More" onPress={() => void shareElsewhere()}>
        <Share2 size={19} color={palette.foreground} />
      </Action>
    </ScrollView>
  );

  return (
    <SheetModal sheet={sheet} dim={0.6}>
      <View {...sheet.panel} style={[styles.sheet, { height: height * 0.8 }]}>
        <View {...sheet.handle} style={styles.head}>
          <View style={styles.grip} />
          <View style={styles.titleRow}>
            <Text style={styles.title}>Send to</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={sheet.dismiss} style={styles.closeButton}>
              <X size={18} color={palette.muted} />
            </Pressable>
          </View>
        </View>

        <ScrollView style={styles.body} contentContainerStyle={styles.bodyInner} keyboardShouldPersistTaps="handled">
          {choosingPhoto ? (
            <View style={styles.photoStep}>
              <Text style={styles.photoAsk}>Which photo goes to your Show?</Text>
              <View style={styles.photoBox}>
                {imageUrls[safe] && (
                  <Image source={{ uri: imageUrls[safe] }} style={StyleSheet.absoluteFill} accessibilityLabel="Photo for your Show" />
                )}
                <Text style={styles.photoCount}>
                  {safe + 1}/{imageUrls.length}
                </Text>
                {safe > 0 && (
                  <Pressable accessibilityLabel="Previous photo" onPress={() => setSlide(safe - 1)} style={[styles.photoArrow, styles.photoLeft]}>
                    <ChevronLeft size={18} color="#fff" />
                  </Pressable>
                )}
                {safe < imageUrls.length - 1 && (
                  <Pressable accessibilityLabel="Next photo" onPress={() => setSlide(safe + 1)} style={[styles.photoArrow, styles.photoRight]}>
                    <ChevronRight size={18} color="#fff" />
                  </Pressable>
                )}
              </View>
              <View style={styles.photoDots}>
                {imageUrls.map((_, i) => (
                  <Pressable
                    key={i}
                    accessibilityLabel={`Photo ${i + 1}`}
                    onPress={() => setSlide(i)}
                    style={[styles.photoDot, i === safe && styles.photoDotOn]}
                  />
                ))}
              </View>
            </View>
          ) : (
            <>
              <View style={styles.preview}>
                <View style={styles.thumb}>
                  {preview?.thumb ? (
                    <Image source={{ uri: preview.thumb }} style={StyleSheet.absoluteFill} />
                  ) : (
                    <Text style={styles.thumbText}>Aa</Text>
                  )}
                </View>
                <View style={styles.previewWords}>
                  <Text style={styles.previewTitle} numberOfLines={1}>
                    {preview?.caption?.trim() || (kind === "shot" ? "A Shot" : "A post")}
                  </Text>
                  <Text style={styles.previewSub} numberOfLines={1}>
                    {preview?.username ? `@${preview.username} · ` : ""}
                    {kind === "shot" ? "Shot" : "Post"}
                  </Text>
                </View>
              </View>

              <View style={styles.search}>
                <Search size={15} color={palette.faint} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search"
                  placeholderTextColor={palette.faint}
                  style={styles.searchInput}
                  accessibilityLabel="Search"
                />
              </View>

              {loading ? (
                <View style={styles.grid}>
                  {Array.from({ length: 9 }).map((_, i) => (
                    <View key={i} style={styles.cell}>
                      <View style={styles.skeletonFace} />
                      <View style={styles.skeletonName} />
                    </View>
                  ))}
                </View>
              ) : filtered.length === 0 ? (
                <Text style={styles.empty}>
                  {everyone.length === 0 ? "Follow people or interact with posts to build your circle." : "Nobody by that name."}
                </Text>
              ) : (
                <View style={styles.grid}>
                  {filtered.map((f, i) => {
                    const on = picked.has(f.key);
                    const startsFiller = !q && f.filler && !filtered[i - 1]?.filler;
                    return (
                      <Fragment key={f.key}>
                        {startsFiller && <Text style={styles.fillerLabel}>People you follow</Text>}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={f.kind === "group" ? `${f.name}, group of ${f.members ?? 0}` : f.name}
                          onPress={() => toggle(f.key)}
                          style={styles.cell}
                        >
                          <View style={[styles.faceRing, on && styles.faceRingOn]}>
                            <Avatar name={f.name} hue={f.avatar_hue ?? 160} size={76} src={f.avatar_url} />
                            {f.kind === "group" && (
                              <View style={[styles.badge, styles.groupBadge]}>
                                <Users size={13} strokeWidth={2.6} color={palette.foreground} />
                              </View>
                            )}
                            {on && (
                              <View style={[styles.badge, styles.tickBadge]}>
                                <Check size={13} strokeWidth={3.4} color={palette.accentInk} />
                              </View>
                            )}
                          </View>
                          <Text
                            numberOfLines={1}
                            style={[styles.name, picked.size > 0 && !on ? styles.nameDim : null]}
                          >
                            {f.name}
                          </Text>
                        </Pressable>
                      </Fragment>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + 10 }]}>{footer}</View>
        <NoticeStrip text={notice} bottom={insets.bottom + 100} />
      </View>
    </SheetModal>
  );
}

/** One of the things you can do with it that is not sending it. */
function Action({
  label,
  onPress,
  done = false,
  tint,
  children,
}: {
  label: string;
  onPress: () => void;
  done?: boolean;
  tint?: object;
  children: React.ReactNode;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.action}>
      <View style={[styles.actionTile, done ? styles.actionDone : tint]}>{children}</View>
      <Text style={styles.actionText} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The cell width: three across the body's width, the web's gap-x-2. */
const FACE = 76;

const styles = StyleSheet.create({
  // rounded-t-3xl border-t border-border bg-elevated
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    backgroundColor: palette.elevated,
  },
  head: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  grip: { alignSelf: "center", width: 40, height: 6, borderRadius: 3, backgroundColor: palette.border, marginBottom: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { color: palette.foreground, fontSize: type.base, fontFamily: family.bold },
  closeButton: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  body: { flex: 1 },
  bodyInner: { paddingHorizontal: 20 },
  // mb-3 flex items-center gap-3 rounded-2xl bg-white/[0.04] p-2
  preview: {
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.04)",
    padding: 8,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 11,
    overflow: "hidden",
    backgroundColor: palette.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbText: { color: palette.muted, fontSize: 13, fontFamily: family.extrabold },
  previewWords: { flex: 1, minWidth: 0 },
  previewTitle: { color: palette.foreground, fontSize: 13, fontFamily: family.semibold },
  previewSub: { color: palette.muted, fontSize: 11.5, fontFamily: family.normal },
  // mb-3 flex h-10 items-center gap-2 rounded-2xl bg-surface px-3
  search: {
    marginBottom: 12,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 16,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, minWidth: 0, color: palette.foreground, fontSize: type.sm, fontFamily: family.normal, padding: 0 },
  // grid grid-cols-3 gap-x-2 gap-y-5 pb-2 pt-1
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 20, paddingTop: 4, paddingBottom: 8 },
  cell: { width: "33.333%", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  // col-span-3: the whole row.
  fillerLabel: { width: "100%", paddingTop: 4, paddingBottom: 12, color: palette.faint, fontSize: 11, fontFamily: family.semibold },
  // The web's ring is a box-shadow outside the face (2 of elevated, then 2
  // of accent); React Native draws a border inside, so the box grows by 4.
  faceRing: { width: FACE + 8, height: FACE + 8, padding: 2, borderRadius: (FACE + 8) * 0.3, borderWidth: 2, borderColor: "transparent", margin: -4 },
  faceRingOn: { borderColor: palette.accent },
  badge: {
    position: "absolute",
    bottom: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: palette.elevated,
  },
  groupBadge: { left: 0, backgroundColor: palette.elevated },
  tickBadge: { right: 0, backgroundColor: palette.accent },
  name: { width: "100%", textAlign: "center", color: palette.foreground, fontSize: 13, fontFamily: family.normal },
  nameDim: { color: palette.muted },
  skeletonFace: { width: FACE, height: FACE, borderRadius: FACE * 0.3, backgroundColor: palette.surface },
  skeletonName: { width: 56, height: 12, borderRadius: 4, backgroundColor: palette.surface },
  empty: { paddingVertical: 24, textAlign: "center", color: palette.faint, fontSize: type.sm, fontFamily: family.normal },
  // shrink-0 border-t border-border bg-elevated px-5 pb-[calc(var(--sab)+10px)] pt-2
  footer: { borderTopWidth: 1, borderTopColor: palette.border, paddingHorizontal: 20, paddingTop: 8 },
  // FOOT: h-[82px]
  actionsScroll: { height: 82, marginHorizontal: -20 },
  actions: { alignItems: "flex-start", gap: 12, paddingHorizontal: 20 },
  action: { width: 64, alignItems: "center", gap: 6 },
  actionTile: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
  },
  // bg-accent/15 (accent #a3e635).
  actionDone: { backgroundColor: "rgba(163,230,53,0.15)" },
  whatsapp: { backgroundColor: "#1f3b27" },
  actionText: { width: "100%", textAlign: "center", color: palette.muted, fontSize: 11, lineHeight: 13, fontFamily: family.normal },
  foot: { height: 82, justifyContent: "center", gap: 8 },
  toRow: { height: 24, flexDirection: "row", alignItems: "center", gap: 8 },
  toFaces: { flexDirection: "row" },
  toFace: { borderRadius: 9, borderWidth: 2, borderColor: palette.elevated, margin: -2 },
  toText: { flex: 1, minWidth: 0, color: palette.muted, fontSize: 13, fontFamily: family.normal },
  toNames: { color: palette.foreground, fontFamily: family.semibold },
  sendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  note: {
    flex: 1,
    minWidth: 0,
    height: 44,
    borderRadius: 16,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    color: palette.foreground,
    fontSize: type.sm,
    fontFamily: family.normal,
  },
  // h-11 w-11 rounded-[30%] bg-accent
  // h-11 gap-1.5 rounded-[22px] px-3.5, wide enough for the icon and the count.
  sendButton: { height: 44, borderRadius: 22, backgroundColor: palette.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 14 },
  sendCount: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 14, fontVariant: ["tabular-nums"] },
  dim: { opacity: 0.6 },
  photoStep: { paddingBottom: 8 },
  photoAsk: { marginBottom: 12, textAlign: "center", color: palette.muted, fontSize: 13, fontFamily: family.normal },
  photoBox: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 220,
    aspectRatio: 1,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: palette.surface,
  },
  photoCount: {
    position: "absolute",
    right: 8,
    top: 8,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 8,
    paddingVertical: 2,
    color: "#fff",
    fontSize: type.xs,
    fontFamily: family.bold,
  },
  photoArrow: { position: "absolute", top: 0, bottom: 0, width: 40, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.15)" },
  photoLeft: { left: 0 },
  photoRight: { right: 0 },
  photoDots: { marginTop: 12, flexDirection: "row", justifyContent: "center", gap: 6 },
  photoDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.2)" },
  photoDotOn: { width: 16, backgroundColor: palette.accent },
  photoFoot: { flexDirection: "row", gap: 8 },
  backButton: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 16,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
  },
  backText: { color: palette.muted, fontSize: type.sm, fontFamily: family.semibold },
  addThis: {
    flex: 1,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 16,
    backgroundColor: palette.accent,
  },
  addThisText: { color: palette.accentInk, fontSize: type.sm, fontFamily: family.extrabold },
});
