import type { Stop } from "../ui/keyframes";

/** The web's hype keyframes (globals.css), as numbers a test compares with the stylesheet. */
export const FX = {
  /** hype-pop. The web takes it down at 380ms, before its fade (`shown`). */
  pop: {
    ms: 700,
    shown: 380,
    scale: [[0, 0.3], [0.35, 1.25], [0.7, 1.05], [1, 1.3]] as Stop[],
    opacity: [[0, 0], [0.35, 1], [0.7, 1], [1, 0]] as Stop[],
  },
  /** hype-particle, out by 640ms. */
  particle: { ms: 600, shown: 640, scale: [[0, 0.4], [1, 1]] as Stop[], opacity: [[0, 0], [0.25, 1], [1, 0]] as Stop[] },
  /** hype-burst, on the star you pressed. */
  burst: { ms: 350, scale: [[0, 1], [0.4, 1.35], [1, 1]] as Stop[] },
  /** hype-crack, the same star when the hype is taken back. */
  crack: { ms: 400, scale: [[0, 1], [0.35, 0.82], [1, 1]] as Stop[] },
  /** hype-break-left and hype-break-right, gone by 520ms. */
  breaks: {
    ms: 500,
    shown: 520,
    left: { x: [[0, 0], [0.3, -3], [1, -9]] as Stop[], y: [[0, 0], [0.3, -2], [1, 13]] as Stop[], turn: [[0, 0], [0.3, -8], [1, -38]] as Stop[] },
    right: { x: [[0, 0], [0.3, 3], [1, 10]] as Stop[], y: [[0, 0], [0.3, -1], [1, 15]] as Stop[], turn: [[0, 0], [0.3, 6], [1, 31]] as Stop[] },
  },
} as const;

/** Where HypeParticles sends each star. */
export const SPRAY: readonly (readonly [number, number])[] = [
  [-22, -26],
  [22, -30],
  [-28, -4],
  [28, -2],
  [0, -36],
];
