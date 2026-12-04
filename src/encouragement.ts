/**
 * The hard-edged encouragement focus mode shows beside the timer, a new one every five minutes on the
 * clock (so it's the same line whenever you look within those five minutes).
 */

export const ENCOURAGEMENT_EVERY_MS = 5 * 60_000;

export const ENCOURAGEMENTS = [
  "Stay hard.",
  "Taking souls.",
  "Nobody's coming to save you.",
  "Tired isn't done.",
  "Callous your mind.",
  "There's more in the tank.",
  "Get comfortable being uncomfortable.",
  "Embrace the suck.",
  "Earn every minute.",
  "The work doesn't care how you feel.",
  "Your mind quits first. Don't listen.",
  "One more rep.",
  "No shortcuts.",
  "Discipline beats motivation.",
  "Keep the promise you made yourself.",
  "Outwork your excuses.",
  "Hard is the point.",
  "Win the next five minutes.",
  "Be the one who finishes.",
  "Don't negotiate with comfort.",
  "Pain is information. Keep moving.",
  "Your excuses are lying to you.",
  "Head down. Grind.",
  "Make the voice in your head work for you.",
  "Nobody cares. Work harder.",
  "Finish what you started.",
  "Stay in the fight.",
  "Comfort is the enemy.",
  "Earn your rest.",
  "Who's gonna carry the boats?",
];

/** The line for a moment: the same for five minutes, then the next. */
export function encouragementAt(now: number): string {
  return ENCOURAGEMENTS[Math.floor(now / ENCOURAGEMENT_EVERY_MS) % ENCOURAGEMENTS.length];
}
