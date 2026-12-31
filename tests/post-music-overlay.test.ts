import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * A song on the media: a Shot's record, and the sleeve that unrolls.
 *
 * A post's disc no longer lives here. It sat in the corner of the photo
 * and now sits in a row under it, with only the speaker left on the
 * picture — song-under-the-post.test.ts owns that placement, and
 * track-chip.test.ts owns the chip's behaviour, since it mounts it.
 *
 * What is left here is everything else: a Shot's record in its case, the
 * speaker's wording, and the unroll itself, which both surfaces share.
 */

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const box = read("src/components/music/SoundBox.tsx");


describe("the speaker says what it really does", () => {
  const mute = read("src/components/music/MusicMuteButton.tsx");

  it("it is named as the global control it is, not as this post's", () => {
    // Sitting in the corner of one post, it looks local. It is not: it
    // silences every music surface in the app and persists.
    expect(mute).toContain('aria-label={muted ? "Unmute music everywhere" : "Mute music everywhere"}');
  });

  it("and says so once, the first time it is used", () => {
    expect(mute).toContain("Music off everywhere, not just this post");
    const fn = mute.slice(mute.indexOf("function explainOnce"), mute.indexOf("const look"));
    // Once ever, and never at the cost of the mute itself working: the
    // read has to be inside the try, not merely somewhere near a catch.
    // Private mode throws on the very first getItem.
    expect(fn).toMatch(/try\s*\{[^}]*localStorage\.getItem\(TOLD_KEY\)/);
    expect(fn).toMatch(/\}\s*catch\s*\{/);
  });
});

describe("on a Shot", () => {
  it("the cover is printed on a disc, on a black sleeve", () => {
    // It was a plate with a hole punched in it over a full-bleed cover,
    // meant to read as a record caged behind the front of a machine. At
    // 44px it read as a dark blob with a bright dot in it. The disc is the
    // whole of what you see now: artwork edge to edge, a clear hub in the
    // middle, and the square behind it is a sleeve.
    expect(box).toContain("data-sound-disc");
    expect(box).toContain("data-sound-hub");
    expect(box).not.toContain("data-sound-plate");
    expect(box).toContain("bg-black");
  });

  it("and the light on it does not go round with it", () => {
    // The one thing that makes a spinning circle read as a CD: on a real
    // disc the rainbow is the light, so it stays where the light is while
    // the disc turns underneath. Both sit outside the element that spins.
    const spun = box.slice(box.indexOf("data-sound-disc"), box.indexOf("data-sound-sheen"));
    expect(spun).toContain("animate-[spin_3600ms_linear_infinite]");
    for (const still of ["data-sound-sheen", "data-sound-glare", "data-sound-hub"]) {
      const at = box.indexOf(still);
      expect(at, still).toBeGreaterThan(0);
      // Nothing between the attribute and the end of its own element asks
      // for the animation.
      expect(box.slice(at, box.indexOf("/>", at)), still).not.toContain("animate-[spin");
    }
  });

  it("it turns only while the song is playing", () => {
    // With the Shot, not with the song: a Shot on its own audio has no
    // song playing, so a music-driven disc would never have turned at all.
    expect(box).toContain("const roll = spinning ?? songPlaying;");
    expect(box).toContain('roll ? "animate-[spin_3600ms_linear_infinite]" : ""');
  });

  it("and holds still for anyone who asked for less motion", () => {
    // A disc rotating for ever in the corner of every Shot is exactly the
    // kind of persistent motion that reduced-motion exists for.
    expect(box).toContain("motion-reduce:animate-none");
  });

  it("tapping it opens the sound's page, unless its caller wants the menu", () => {
    // On a Shot the disc is also the way into that Shot's menu, which is
    // why the three dots are gone from the rail — so there it is a button
    // that opens ShotSoundMenu, and the menu carries the link on. Anywhere
    // that passes no handler keeps the plain link.
    expect(box).toContain("href={soundHref(track.id)}");
    expect(box).toContain("if (onActivate) {");
    expect(box).toContain('aria-haspopup="menu"');
  });
});

describe("a Shot's sound", () => {
  // Look B, 31 Dec 2026: the name no longer rolls out of the disc over the
  // caption. It takes the caption's line for a moment (tests/shot-look).
  const reel = read("src/components/shots/ReelsFeed.tsx");

  it("turns with the Shot rather than with the song", () => {
    expect(reel).toMatch(/<SoundBox\s+track=\{sound\}\s+spinning=\{isActive && playing\}/);
  });
});

describe("the line that says how much of the Shot is left", () => {
  const reel = read("src/components/shots/ReelsFeed.tsx");

  it("advances every frame rather than four times a second", () => {
    // `timeupdate` fires about 4Hz. The bar was moved from there and given a
    // 150ms width transition to cover the gap, which it could not: the line
    // visibly jumped a quarter-second at a time. It is driven off the frame
    // clock now, and stopped when the Shot is not running.
    expect(reel).toContain("requestAnimationFrame(function step()");
    expect(reel).toContain("cancelAnimationFrame(raf)");
    expect(reel).toContain("if (!isActive || !playing) return;");
  });

  it("on a transform, and not through a render of the whole Shot", () => {
    // Width is layout, and the device this has to be smooth on does not
    // composite it. Sixty renders a second of a Shot to move 3px is the
    // other half of the same mistake, so the bar is painted on its own ref.
    expect(reel).toContain("const fillRef = useRef<HTMLDivElement>(null);");
    expect(reel).toMatch(/el\.style\.transform = `translate3d\(\$\{\(at - 1\) \* 100}%/);
    expect(reel).not.toContain("setProgress");
    expect(reel).not.toContain('transition: "width');
  });

  it("and the end that moves is round", () => {
    // Which is why it slides a full-width bar in rather than scaling one:
    // scaleX would stretch a 1.5px cap into a long ellipse at low progress.
    const bar = reel.slice(reel.indexOf("{/* Playback progress"));
    // The track, from where the line itself starts rather than from the
    // strip that now sits over it.
    const el = bar.slice(bar.indexOf("overflow-hidden"), bar.indexOf("</div>", bar.indexOf("ref={fillRef}")));
    expect(el).toContain("overflow-hidden rounded-full");
    expect(el).toContain("h-full w-full rounded-full bg-accent");
    expect(el).not.toContain("width:");
  });
});

describe("dragging the line moves through the Shot", () => {
  const reel = read("src/components/shots/ReelsFeed.tsx");
  const bar = reel.slice(reel.indexOf("{/* Playback progress"));

  it("the finger lands on a strip, not on three pixels of line", () => {
    // 3px is enough to read as progress and nowhere near enough to grab.
    // The target is 28px of nothing, bottom-aligned on the line.
    expect(bar).toContain('className="pointer-events-auto absolute inset-x-0 bottom-0 z-10 h-7 touch-none"');
    expect(bar).toContain("ref={scrubRef}");
  });

  it("and the feed's swipe never sees the gesture", () => {
    // The reel pages on a vertical drag and this is a horizontal one on the
    // same surface. Stopping the touch events here means the two gestures
    // never have to know about each other — and in particular that none of
    // the swipe's own axis logic has to be touched to make room for this.
    expect(bar).toContain("onTouchStart={(e) => e.stopPropagation()}");
    expect(bar).toContain("onTouchMove={(e) => e.stopPropagation()}");
    expect(bar).toContain("onTouchEnd={(e) => e.stopPropagation()}");
    // Captured, so a finger that slides off the strip keeps scrubbing.
    expect(bar).toContain("e.currentTarget.setPointerCapture(e.pointerId)");
  });

  it("the Shot stops while it is held, and goes on if it was going", () => {
    // A Shot still running under a scrub fights the finger for the
    // position. Scrubbing a Shot that was already paused must leave it
    // paused, which is why what to do afterwards is read from the video.
    const fn = reel.slice(reel.indexOf("const scrubStart ="), reel.indexOf("const scrubEnd ="));
    expect(fn).toContain("resumeAfter.current = !el.paused;");
    expect(fn).toContain("el.pause();");
    expect(reel).toContain("if (el && resumeAfter.current) void el.play().catch(() => {});");
    // `playing` is the feed's idea of whether this Shot is running. A scrub
    // is not a pause, and touching it here would ripple into the feed.
    const held = reel.slice(
      reel.indexOf("const scrubStart ="),
      reel.indexOf("resumeAfter.current = false;"),
    );
    expect(held.length).toBeGreaterThan(200);
    expect(held).not.toContain("setPlaying");
  });

  it("the position is measured off the strip and stops short of the end", () => {
    // Measured against the element rather than the window, so the column's
    // width is not a thing this has to know. And clamped: `timeupdate`
    // sends anything at or past the trimmed end back to the start, and a
    // scrub to the far right is not a request to replay.
    const fn = reel.slice(reel.indexOf("const seekToX ="), reel.indexOf("const scrubStart ="));
    expect(fn).toContain("strip.getBoundingClientRect()");
    expect(fn).toContain("el.currentTime = Math.min(from + p * span, to - 0.05);");
    // Across the trimmed window, like the bar itself.
    expect(fn).toContain("const to = window0.end ?? el.duration;");
  });

  it("it grows under the finger, and says where it is", () => {
    // Something has to show it is being held, and the only place a Shot's
    // length is ever written down is here, while you are looking for a spot.
    expect(reel).toContain("const barH = scrubbing ? PROGRESS_H * 3 : PROGRESS_H;");
    expect(bar).toContain("scrubbing ? \"bg-white/40\" : \"bg-white/[0.26]\"");
    expect(bar).toContain("{scrubbing && (");
    // The clock is written to the node, not through state: this runs on
    // every frame of the drag.
    expect(reel).toContain("timeRef.current.textContent = `${clock(p * span)} / ${clock(span)}`;");
  });
});
