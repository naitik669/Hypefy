/**
 * Set how loud a Shot's own sound plays, from shotSound's clipVolume.
 *
 * One place for the three players (the Shots feed, the Home feed card, the
 * caption screen) so none of them can set it differently.
 *
 * iPhone Safari ignores a web page setting volume: there it is always full,
 * so a level above 0 plays the clip at full under the song, and 0 mutes it
 * through `muted` as everywhere else. Android and desktop browsers play the
 * level as chosen.
 */
export function setClipVolume(el: HTMLMediaElement | null, level: number): void {
  if (!el) return;
  const v = Math.min(1, Math.max(0, level));
  if (el.volume !== v) el.volume = v;
}

/**
 * Start a clip with its sound, or silent if the browser will not allow it.
 *
 * A browser that refuses sound refuses the whole play(), so a refused
 * player would sit frozen. This mutes it, tells the caller (so its switch
 * shows silent), and plays it again. Never throws, never rejects.
 */
export function playOrSilence(el: HTMLMediaElement, onSilenced: () => void): Promise<void> {
  el.muted = false;
  let started: Promise<void> | undefined;
  try {
    started = el.play();
  } catch {
    started = Promise.reject(new Error("play threw"));
  }
  return Promise.resolve(started).then(
    () => undefined,
    () => {
      el.muted = true;
      onSilenced();
      try {
        return Promise.resolve(el.play()).catch(() => undefined);
      } catch {
        return undefined;
      }
    },
  );
}
