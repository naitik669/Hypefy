import type { ReactNode } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import Svg, { Path } from "react-native-svg";
import { FRAME_REACH, framePlacement, wearableFrame } from "@hypefy/core/frames";
import { useFrameCatalog } from "./hooks";

/**
 * A frame over an avatar: the web's AvatarFrame
 * (src/components/ui/AvatarFrame.tsx), same catalogue, same placement, same
 * tier rule. The photo keeps its size and place; the frame is an overlay
 * allowed to reach past it, so nothing around the avatar moves.
 *
 * An uploaded frame is an SVG drawn as an image (expo-image renders SVG),
 * never parsed into views, so like the web's `<img>` it cannot run anything
 * the file carries. Bolt, the one frame still drawn in code, is the same
 * path as the web's.
 *
 * With nothing to wear it renders the avatar alone.
 */
export function AvatarFrame({
  wearer,
  size,
  children,
}: {
  wearer: { avatar_decoration?: string | null; is_premium?: boolean | null } | null | undefined;
  size: number;
  children: ReactNode;
}) {
  const catalog = useFrameCatalog();
  const asset = wearableFrame(wearer, catalog);
  if (!asset) return <>{children}</>;

  if (asset.url) {
    const box = framePlacement(size, asset);
    return (
      <View style={{ width: size, height: size }}>
        {children}
        <Image
          source={{ uri: asset.url }}
          contentFit="contain"
          cachePolicy="memory-disk"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            left: box.left,
            top: box.top,
            width: box.width,
            height: box.height,
            transform: asset.rotation ? [{ rotate: `${asset.rotation}deg` }] : undefined,
          }}
        />
      </View>
    );
  }

  if (asset.id !== "deco-bolt") return <>{children}</>;
  return <Bolt size={size}>{children}</Bolt>;
}

/** Bolt, the one frame still drawn in code. By itself for a preview, which shows a frame whoever is underneath. */
export function Bolt({ size, children }: { size: number; children: ReactNode }) {
  const reach = FRAME_REACH * 100;
  const pad = (size * reach) / 100;
  return (
    <View style={{ width: size, height: size }}>
      {children}
      <Svg
        pointerEvents="none"
        viewBox={`${-reach} ${-reach} ${100 + 2 * reach} ${100 + 2 * reach}`}
        width={size + 2 * pad}
        height={size + 2 * pad}
        style={{ position: "absolute", left: -pad, top: -pad }}
      >
        <Path
          d="M104 -22 L84 12 L98 12 L86 40 L118 0 L102 0 L114 -22 Z"
          fill="#fde047"
          stroke="#713f12"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}
