import Svg, { ClipPath, Defs, G, Path, Rect, RadialGradient, Stop, SvgXml } from "react-native-svg";
import { Image as ExpoImage } from "expo-image";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { chatMediaUrl } from "@/messages/media";
import { supabase } from "@/supabase";
import {
  COVER_H,
  COVER_W,
  SHEET_H,
  SHEET_W,
  fontOf,
  paperOf,
  waxOf,
  type FontKey,
  type LetterItem,
  type LetterStamp,
  type PaperKey,
  type StickerKey,
  type WaxKey,
} from "@hypefy/core/dm-letter";
import { LETTER_ART } from "@/letters/art";
import { LETTER_FAMILY } from "@/letters/fonts";
import { family } from "@/theme";

/**
 * The parts a letter is drawn from, the web's src/components/letters/
 * LetterArt.tsx part for part: the sheet, the wax seal, the stamp and the
 * envelope, laid out against the same 390 x 690 and 306 x 202 from
 * packages/core and then scaled.
 *
 * Forced by the platform, and so different here:
 *  - **The papers are SvgXml**, from src/letters/art.ts, because Metro does
 *    not serve an .svg as an image the way next/image does. The strings are
 *    the website's own public/letters files, so the drawing is identical.
 */

const BLOB =
  "M50 2 C59 0 66 5 73 8 C81 11 89 15 92 24 C95 32 99 40 98 50 C97 58 98 66 93 74 C88 82 81 88 73 92 C65 95 58 99 49 98 C41 97 32 98 25 92 C18 87 9 82 6 74 C2 66 1 58 2 50 C3 41 1 32 6 24 C11 16 18 11 26 8 C33 5 41 4 50 2Z";
const MARK = "M0 1.307H5.109V9.624H13.307V1.307H18.416V22.693H13.307V13.901H5.109V22.693H0Z";

const WAX_SHADE: Record<WaxKey, [string, string]> = {
  red: ["#d14b40", "#8d1c19"],
  lime: ["#a8e04a", "#6a9c1c"],
  black: ["#4a4a4a", "#1a1a1a"],
  gold: ["#e0b346", "#96681a"],
  pink: ["#e87ba8", "#a83464"],
  blue: ["#5b8ddd", "#1f4687"],
};

/** The wax seal, whole or snapped in two. */
export function WaxSeal({ wax, size, broken = false, id }: { wax: WaxKey; size: number; broken?: boolean; id: string }) {
  const [light, dark] = WAX_SHADE[wax] ?? WAX_SHADE.red;
  const mid = waxOf(wax).mid;
  const half = (side: "l" | "r") => (
    <G
      clipPath={`url(#${id}-${side})`}
      translateX={broken ? (side === "l" ? -7 : 7) : 0}
      translateY={broken ? (side === "l" ? 2 : 4) : 0}
      rotation={broken ? (side === "l" ? -7 : 6) : 0}
      origin="50, 50"
    >
      <Path d={BLOB} fill={`url(#${id}-g)`} stroke={dark} strokeWidth={1.5} />
      <Path d={MARK} fill={dark} fillOpacity={0.55} transform="translate(40 38) scale(1.05)" />
      <Path d={MARK} fill={light} fillOpacity={0.3} transform="translate(39.3 37.3) scale(1.05)" />
      <Rect x={61} y={56} width={4.6} height={4.6} fill={dark} fillOpacity={0.55} />
    </G>
  );
  return (
    <Svg width={size} height={size} viewBox="-4 -4 108 108">
      <Defs>
        <RadialGradient id={`${id}-g`} cx="0.36" cy="0.3" r="0.8">
          <Stop offset="0" stopColor={light} />
          <Stop offset="0.6" stopColor={mid} />
          <Stop offset="1" stopColor={dark} />
        </RadialGradient>
        <ClipPath id={`${id}-l`}>
          <Path d="M-10 -10H57L46 30L58 54L44 78L52 110H-10Z" />
        </ClipPath>
        <ClipPath id={`${id}-r`}>
          <Path d="M110 -10H57L46 30L58 54L44 78L52 110H110Z" />
        </ClipPath>
      </Defs>
      {half("l")}
      {half("r")}
    </Svg>
  );
}

const STICKER_PATH: Record<StickerKey, { d: string; c: string } | "logo"> = {
  heart: { d: "M12 20.5C5 15.5 2.5 12 2.5 8.5A5 5 0 0 1 12 6.5 5 5 0 0 1 21.5 8.5C21.5 12 19 15.5 12 20.5Z", c: "#e0453f" },
  star: { d: "M12 2.4 L14.94 7.96 L21.13 9.03 L16.76 13.55 L17.64 19.77 L12 17 L6.36 19.77 L7.24 13.55 L2.87 9.03 L9.06 7.96 Z", c: "#ffb400" },
  bolt: { d: "M13.5 2L4.5 13.5H11L9.5 22 19.5 10H13Z", c: "#2e6fe0" },
  moon: { d: "M20 14.5A8.5 8.5 0 1 1 10 3.5 7 7 0 0 0 20 14.5Z", c: "#7a6bb0" },
  leaf: { d: "M12 21C12 14 6 12 3 6 10 5 13 9 13.5 12 15 8 18 6 21.5 6.5 21 12 17 15 12.5 15.5L12 21Z", c: "#4f8a3c" },
  h: "logo",
};

export function LetterSticker({ s, size }: { s: StickerKey; size: number }) {
  const art = STICKER_PATH[s];
  if (art === "logo") {
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Rect x={1} y={1} width={46} height={46} rx={15} fill="#fff" />
        <Rect x={4} y={4} width={40} height={40} rx={12} fill="#0a0a0a" />
        <Path d={MARK} fill="#fff" transform="translate(13 12)" />
        <Rect x={33.5} y={31.2} width={3.5} height={3.5} fill="#a3e635" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="-2 -2 28 28">
      <Path d={art.d} fill="#fff" stroke="#fff" strokeWidth={5} strokeLinejoin="round" />
      <Path d={art.d} fill={art.c} stroke={art.c} strokeWidth={1} strokeLinejoin="round" />
    </Svg>
  );
}

/** The stamp on a cover. */
export function LetterStampArt({ stamp, width, frame }: { stamp: LetterStamp; width: number; frame: string }) {
  const h = Math.round(width * 1.18);
  return (
    <View
      style={{
        width,
        height: h,
        borderWidth: Math.max(2, Math.round(width / 16)),
        borderStyle: "dotted",
        borderColor: frame,
        backgroundColor: "#fbf8f0",
        padding: Math.max(1, Math.round(width / 22)),
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {stamp.src ? (
        <ExpoImage source={{ uri: stamp.src }} alt="" contentFit="cover" style={{ width: "100%", height: "100%" }} />
      ) : (
        <LetterSticker s={stamp.kind} size={Math.round(width * 0.62)} />
      )}
    </View>
  );
}

/**
 * A photo on the paper: the web's LetterPhoto.
 *
 * It lives in chat-media, so it is read through an hour-long signed link,
 * exactly as a photo sent in this chat is.
 */
export function LetterPhoto({ src, size = 122 }: { src: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void chatMediaUrl(supabase as never, src).then((signed) => {
      if (alive) setUrl(signed);
    });
    return () => {
      alive = false;
    };
  }, [src]);
  const h = Math.round(size * 0.85);
  return (
    <View style={{ backgroundColor: "#fff", paddingTop: 7, paddingHorizontal: 7, paddingBottom: 22 }}>
      {url ? (
        <ExpoImage source={{ uri: url }} alt="" contentFit="cover" style={{ width: size, height: h }} />
      ) : (
        <View style={{ width: size, height: h, backgroundColor: "#e8e2d6" }} />
      )}
    </View>
  );
}

/** The song's disc: a control the reader draws, never part of the paper. */
export function LetterDisc({ title, artist, art, size = 64 }: { title: string; artist: string; art?: string; size?: number }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, maxWidth: 250 }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: "#1a1a1a", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {art ? <ExpoImage source={{ uri: art }} alt="" contentFit="cover" style={StyleSheet.absoluteFill} /> : null}
        <View style={{ width: size * 0.22, height: size * 0.22, borderRadius: size * 0.11, backgroundColor: "#f7efdf" }} />
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} style={{ fontFamily: LETTER_FAMILY.type, fontSize: 14, color: "#4a3a28" }}>{title}</Text>
        <Text numberOfLines={1} style={{ fontFamily: LETTER_FAMILY.type, fontSize: 14, color: "#4a3a28", opacity: 0.7 }}>{artist}</Text>
      </View>
    </View>
  );
}

/** A letter, drawn at whatever width it is given. */
export function LetterSheet({
  paper,
  font,
  ink,
  body,
  items = [],
  to,
  from,
  date,
  width,
  rounded = 10,
}: {
  paper: PaperKey;
  font: FontKey;
  ink?: string | null;
  body: string;
  items?: LetterItem[];
  to?: string | null;
  from?: string | null;
  date?: string;
  width: number;
  rounded?: number;
}) {
  const p = paperOf(paper);
  const f = fontOf(font);
  const k = width / SHEET_W;
  const art = LETTER_ART[`p_${paper}`] ?? LETTER_ART.p_plain;
  return (
    <View style={{ width, height: Math.round(SHEET_H * k), borderRadius: rounded, overflow: "hidden" }}>
      <View style={{ width: SHEET_W, height: SHEET_H, transform: [{ scale: k }], transformOrigin: "0% 0%" }}>
        <SvgXml xml={art} width={SHEET_W} height={SHEET_H} style={StyleSheet.absoluteFill} />
        <View style={[styles.row, { top: p.toY }]}>
          <Text style={[styles.small, { color: p.soft }]}>{to ? `To @${to}` : ""}</Text>
          <Text style={[styles.small, { color: p.soft }]}>{date ?? ""}</Text>
        </View>
        <Text
          style={{
            position: "absolute",
            left: 44,
            top: p.bodyY,
            width: 302,
            fontFamily: LETTER_FAMILY[font],
            fontSize: f.size,
            lineHeight: 36,
            color: ink ?? p.ink,
          }}
        >
          {body}
        </Text>
        <Text style={[styles.small, styles.from, { top: p.fromY, color: p.soft }]}>{from ? `From @${from}` : ""}</Text>
        <Svg width={SHEET_W} height={SHEET_H} style={StyleSheet.absoluteFill} pointerEvents="none">
          {items.map((it, i) =>
            it.k === "ink" ? (
              <Path key={i} d={it.d} fill="none" stroke={it.c} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" />
            ) : null,
          )}
        </Svg>
        {items.map((it, i) =>
          it.k === "sticker" ? (
            <View key={i} style={{ position: "absolute", left: it.x, top: it.y, transform: [{ rotate: `${it.r}deg` }] }}>
              <LetterSticker s={it.s} size={58} />
            </View>
          ) : it.k === "photo" ? (
            <View key={i} style={{ position: "absolute", left: it.x, top: it.y, transform: [{ rotate: `${it.r}deg` }] }}>
              <LetterPhoto src={it.src} />
            </View>
          ) : null,
        )}
      </View>
    </View>
  );
}

/** The envelope, with its stamp, the person it is for, and the seal. */
export function LetterCover({
  envelope,
  wax,
  stamp,
  to,
  width,
  broken = false,
  sealId,
}: {
  envelope: PaperKey;
  wax: WaxKey;
  stamp: LetterStamp;
  to?: string | null;
  width: number;
  broken?: boolean;
  sealId: string;
}) {
  const k = width / COVER_W;
  const p = paperOf(envelope);
  const seal = Math.round(width * 0.27);
  const art = LETTER_ART[`e_${envelope}`] ?? LETTER_ART.e_plain;
  return (
    <View style={{ width, height: Math.round(COVER_H * k) }}>
      <SvgXml xml={art} width={width} height={Math.round(COVER_H * k)} style={StyleSheet.absoluteFill} />
      <View style={{ position: "absolute", left: stamp.x * k, top: stamp.y * k }}>
        <LetterStampArt stamp={stamp} width={Math.round(width * 0.15)} frame={p.accent} />
      </View>
      {to ? (
        <Text
          style={{
            position: "absolute",
            right: width * 0.05,
            bottom: width * 0.05,
            fontFamily: LETTER_FAMILY.hand,
            fontSize: Math.max(13, Math.round(width * 0.08)),
            color: p.ink,
          }}
        >
          @{to}
        </Text>
      ) : null}
      <View style={{ position: "absolute", left: (width - seal) / 2, top: Math.round(COVER_H * k * 0.46) - seal / 2 }}>
        <WaxSeal wax={wax} size={seal} broken={broken} id={sealId} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { position: "absolute", left: 44, right: 44, flexDirection: "row", justifyContent: "space-between" },
  small: { fontFamily: LETTER_FAMILY.type, fontSize: 15, lineHeight: 18 },
  from: { position: "absolute", left: 44, right: 44, textAlign: "right" },
  // Named so the app's own face is reachable where a letter falls back to it.
  app: { fontFamily: family.semibold },
});
