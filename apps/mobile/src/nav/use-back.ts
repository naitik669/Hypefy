import { useCallback, useEffect, useRef } from "react";
import { BackHandler } from "react-native";
import { useFocusEffect } from "expo-router";

/**
 * Android's own Back, button or gesture, on the screen in front. The handler
 * answers true when it dealt with it, and false to let the navigator leave.
 *
 * Only while the screen is in front: a screen stays mounted under the one
 * opened from it, and would otherwise take that one's Back. A sheet drawn in
 * a Modal closes itself first (onRequestClose); this never hears that press.
 */
export function useBack(handler: () => boolean): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => latest.current());
      return () => sub.remove();
    }, []),
  );
}
