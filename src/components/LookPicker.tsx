import { useEffect, useState, type KeyboardEvent } from "react";
import type { OrbLook } from "./PressureBlob";
import { ORB_LOOK_NAMES, ORB_LOOKS } from "../orbLook";

/** Each look's thumbnail: the look itself, rendered still on a transparent square. */
const THUMBS = import.meta.glob<string>("../assets/looks/*.png", { eager: true, import: "default" });
const thumb = (look: OrbLook) => THUMBS[`../assets/looks/${look}.png`];

/**
 * The strip's places by their distance from the chosen look: each thumbnail's size and center (px from
 * the strip's middle) and how strongly it shows. The strip ends at the middle of the third place out,
 * so two and a half show each side; the last place, unseen, is where thumbnails slide in from.
 */
const PLACES = [
  { size: 36, x: 0, opacity: 1 },
  { size: 26, x: 37, opacity: 0.8 },
  { size: 20, x: 66, opacity: 0.55 },
  { size: 16, x: 90, opacity: 0.5 },
  { size: 14, x: 111, opacity: 0 },
];
const REACH = PLACES.length - 1;

const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** The place nearest `pos` (counted without wrapping) that holds the look at `index` of `n`. */
export function nearestPlace(pos: number, index: number, n: number): number {
  const ahead = wrap(index - pos, n);
  return ahead <= n / 2 ? pos + ahead : pos + ahead - n;
}

const Arrow = ({ back }: { back?: boolean }) => (
  <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden>
    <path d={back ? "M5 1.5 2.5 4 5 6.5" : "M3 1.5 5.5 4 3 6.5"} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The visualizer picker: a looping strip of every look's thumbnail, the chosen one in the middle and
 * largest, the others smaller and fainter outward, with arrows either side. A thumbnail, an arrow or
 * the arrow keys pick another, and the strip slides to it.
 */
export function LookPicker({ value, onChange }: { value: OrbLook; onChange: (look: OrbLook) => void }) {
  const n = ORB_LOOKS.length;
  // Where the strip is, counted without wrapping, so going past the last look carries on the same way
  // and every thumbnail slides instead of jumping back.
  const [pos, setPos] = useState(() => ORB_LOOKS.indexOf(value));
  // A look picked elsewhere: the nearest place that holds it.
  useEffect(() => setPos((p) => nearestPlace(p, ORB_LOOKS.indexOf(value), n)), [value, n]);
  const go = (to: number) => {
    setPos(to);
    onChange(ORB_LOOKS[wrap(to, n)]);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    go(pos + (e.key === "ArrowLeft" ? -1 : 1));
  };

  const thumbs = [];
  for (let k = pos - REACH; k <= pos + REACH; k++) {
    const d = k - pos;
    const place = PLACES[Math.abs(d)];
    const look = ORB_LOOKS[wrap(k, n)];
    const unseen = Math.abs(d) === REACH;
    thumbs.push(
      <button
        key={k}
        role="radio"
        aria-checked={d === 0}
        aria-label={ORB_LOOK_NAMES[look]}
        aria-hidden={unseen || undefined}
        title={ORB_LOOK_NAMES[look]}
        tabIndex={d === 0 ? 0 : -1}
        className="look-thumb"
        style={{ transform: `translate(-50%, -50%) translateX(${Math.sign(d) * place.x}px) scale(${place.size / PLACES[0].size})`, opacity: place.opacity }}
        onClick={() => go(k)}
      >
        <img src={thumb(look)} alt="" draggable={false} />
      </button>,
    );
  }

  return (
    <div className="look-picker">
      <button className="look-step" aria-label="Previous visualizer" onClick={() => go(pos - 1)}>
        <Arrow back />
      </button>
      <div className="look-strip" role="radiogroup" aria-label="Visualizer" onKeyDown={onKey}>
        {thumbs}
      </div>
      <button className="look-step" aria-label="Next visualizer" onClick={() => go(pos + 1)}>
        <Arrow />
      </button>
      <span className="look-name">{ORB_LOOK_NAMES[value]}</span>
    </div>
  );
}
