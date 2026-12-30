import { useEffect, useRef, useState, type ReactNode } from "react";
import { PanResponder, View, type StyleProp, type ViewInstance, type ViewStyle } from "react-native";
import { holdPress, standing, type PressAnswers } from "@/nav/press";

/** Where a button stands on the screen, as the web's getBoundingClientRect gives it. */
export type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };

/**
 * A button that also answers a hold (nav/press). `open` is told where the
 * button stands, which is measured as the finger lands so that it is known
 * by the time the hold does.
 */
export function HoldButton({
  ms,
  slop,
  label,
  hint,
  selected,
  still = false,
  hitSlop,
  style,
  children,
  open,
  ...rest
}: Omit<PressAnswers, "open" | "tap"> & {
  ms: number;
  slop: number;
  label: string;
  hint: string;
  selected?: boolean;
  /**
   * Inside something that scrolls and is not told to stop (a feed): a press
   * that starts here never scrolls it. Android lets a list be refused only as
   * the finger lands, so it cannot wait for the hold, as the web's Share does.
   */
  still?: boolean;
  hitSlop?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  open: (at: Box) => boolean;
  tap: (at: Box) => void;
}) {
  const view = useRef<ViewInstance>(null);
  const [pressed, setPressed] = useState(false);
  const [finger] = useState(() => createFinger(ms, slop, still, setPressed));
  useEffect(() => finger.answer({ ...rest, open }));
  useEffect(() => () => finger.away(), [finger]);
  const measure = () =>
    view.current?.measureInWindow((left, top, width, height) => finger.stands({ left, top, width, height, right: left + width, bottom: top + height }));
  return (
    <View
      ref={view}
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected: !!selected }}
      hitSlop={hitSlop}
      onTouchStart={measure}
      {...finger.handlers}
      style={[style, pressed && { transform: [{ scale: 0.9 }] }]}
    >
      {children}
    </View>
  );
}

/** Outside the component: the finger reads what it holds, never a render. */
function createFinger(ms: number, slop: number, still: boolean, press: (on: boolean) => void) {
  const box = standing<Box>();
  const nothing = () => {};
  const p = holdPress(ms, slop, { arm: nothing, tap: nothing, open: () => false, slide: nothing, drop: nothing, cancel: nothing });
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    // Until the hold lands a swipe that starts here is the page's, as on the web.
    onPanResponderTerminationRequest: () => !p.holding(),
    onShouldBlockNativeResponder: () => still,
    onPanResponderGrant: (e) => {
      press(true);
      p.down(e.nativeEvent.pageX, e.nativeEvent.pageY);
    },
    onPanResponderMove: (e) => p.move(e.nativeEvent.pageX, e.nativeEvent.pageY),
    onPanResponderRelease: (e) => {
      press(false);
      p.up(e.nativeEvent.pageX, e.nativeEvent.pageY);
    },
    onPanResponderTerminate: () => {
      press(false);
      p.gone();
    },
  });
  return {
    handlers: pan.panHandlers,
    stands: box.stands,
    answer(next: Omit<PressAnswers, "open" | "tap"> & { open: (at: Box) => boolean; tap: (at: Box) => void }) {
      p.answer({
        ...next,
        tap: () => box.whenKnown((at) => next.tap(at)),
        open: () => {
          const at = box.at();
          return at ? next.open(at) : false;
        },
      });
    },
    away: () => {
      box.away();
      p.gone();
    },
  };
}
