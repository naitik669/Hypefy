import type { Track } from "@hypefy/core/track";

/**
 * One song preview at a time, the web's src/lib/music.ts on the phone.
 *
 * The rules are the web's: starting a song anywhere stops whatever else was
 * playing; a tap on the song already playing pauses it (playPreview);
 * ensurePlaying keeps a song going without toggling it and only starts
 * again from its start when asked to (restart); and a Show's song plays
 * only the part its author picked, `length` seconds from `start`, round
 * and round (loop).
 *
 * The player itself is handed in, so this file has no native code in it
 * and the tests drive it with a fake. preview.ts gives it expo-audio's.
 */

/** As much of a native audio player as this uses. */
export type AudioLike = {
  replace(source: { uri: string }): void;
  play(): void;
  pause(): void;
  seekTo(seconds: number): Promise<void> | void;
  readonly playing: boolean;
};

/** What the player reports as it plays. */
export type Tick = { currentTime: number; didJustFinish: boolean };

export type PlayOpts = {
  /** Start again from the part's start each time it ends (a Show's song). */
  loop?: boolean;
  /** Start from the part's start even if this song was paused part-way. */
  restart?: boolean;
};

export type Preview = {
  playPreview(track: Track, opts?: PlayOpts): void;
  ensurePlaying(track: Track, opts?: PlayOpts): void;
  /**
   * Plays for as long as the caller holds it (the web's claimPreview): the
   * newest claim plays, and releasing hands the song back to the claim
   * underneath, or pauses if there is none and it is still playing. So a
   * Shot scrolled away late does not stop the song of the one after it.
   */
  claim(track: Track, opts?: PlayOpts): () => void;
  pause(): void;
  stop(): void;
  playingId(): string | null;
  subscribe(listener: () => void): () => void;
  /** The player's progress, fed in by whoever owns it. */
  onTick(tick: Tick): void;
};

export function makePreview(audio: () => AudioLike): Preview {
  let player: AudioLike | null = null;
  let src: string | null = null;
  let playing: string | null = null;
  let loop: { id: string; start: number; end: number | null } | null = null;
  const listeners = new Set<() => void>();
  const claims: { track: Track; opts?: PlayOpts }[] = [];

  const emit = () => listeners.forEach((l) => l());
  const get = () => (player ??= audio());

  function setLoop(track: Track, opts?: PlayOpts) {
    const start = track.start ?? 0;
    loop = opts?.loop ? { id: track.id, start, end: track.length ? start + track.length : null } : null;
  }

  function begin(track: Track, opts?: PlayOpts) {
    const a = get();
    const sameSrc = src === track.preview;
    setLoop(track, opts);
    if (sameSrc && playing === track.id && a.playing && !opts?.restart) return;
    if (!sameSrc) {
      a.replace({ uri: track.preview });
      src = track.preview;
    }
    // The web puts the start in the URL (#t=); a native player is told.
    if (!sameSrc || opts?.restart) void a.seekTo(track.start ?? 0);
    playing = track.id;
    emit();
    a.play();
  }

  return {
    playPreview(track, opts) {
      if (!track.preview) return;
      if (playing === track.id) {
        player?.pause();
        playing = null;
        emit();
        return;
      }
      begin(track, { ...opts, restart: true });
    },
    ensurePlaying(track, opts) {
      if (!track.preview) return;
      begin(track, opts);
    },
    claim(track, opts) {
      const mine = { track, opts };
      claims.push(mine);
      if (track.preview) begin(track, opts);
      return () => {
        const i = claims.indexOf(mine);
        if (i < 0) return;
        const wasTop = i === claims.length - 1;
        claims.splice(i, 1);
        if (!wasTop) return;
        const under = claims[claims.length - 1];
        if (under) {
          if (under.track.preview) begin(under.track, under.opts);
        } else if (playing === track.id) {
          player?.pause();
          playing = null;
          emit();
        }
      };
    },
    pause() {
      player?.pause();
      if (playing) {
        playing = null;
        emit();
      }
    },
    stop() {
      player?.pause();
      loop = null;
      if (playing) {
        playing = null;
        emit();
      }
    },
    playingId: () => playing,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onTick({ currentTime, didJustFinish }) {
      if (!player || !playing) return;
      const round = loop && loop.id === playing;
      if (round && ((loop!.end !== null && currentTime >= loop!.end) || didJustFinish)) {
        void player.seekTo(loop!.start);
        if (didJustFinish) player.play();
        return;
      }
      if (didJustFinish) {
        playing = null;
        emit();
      }
    },
  };
}
