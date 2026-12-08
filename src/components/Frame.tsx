import type { CSSProperties, ReactNode } from "react";
import gilt from "../assets/moulding.jpg";
import woodFloater from "../assets/floater-wood.jpg";
import darkFloater from "../assets/floater-dark.jpg";
import whiteFloater from "../assets/floater-white.jpg";
import { MOULDINGS, type FrameKind } from "../art";
import "./Frame.css";

/** Each frame's moulding tile. */
const TILES: Record<FrameKind, string> = { gilt, wood: woodFloater, dark: darkFloater, white: whiteFloater };

/**
 * A canvas w×h in its frame, t all round: four lengths of the frame's moulding, `moulding` wide, each
 * mitered at the corners and turned so its outer edge faces out. The gilt frame's joints show by the
 * light falling differently on each side, and its sight edge's shadow falls on the canvas, which runs
 * `over` past the moulding's inner edge, under its lip. In a floater the canvas floats in front, in a
 * gap filled with shadow, its edges rolling away as a canvas does over its stretcher. `children` are
 * what's on the canvas: a painting, or the floating orb's pomodoro.
 */
export function Frame({ kind, w, h, t, moulding: m, over, children }: { kind: FrameKind; w: number; h: number; t: number; moulding: number; over: number; children: ReactNode }) {
  const floater = kind !== "gilt";
  const W = w + 2 * t;
  const H = h + 2 * t;
  const tile = Math.round((MOULDINGS[kind].width * m) / MOULDINGS[kind].height);
  // Each side is a length of moulding laid along the top edge, then turned into place; its ends are
  // cut at 45° where they meet. Light from straight above: the gilt moulding's sloping sides catch it
  // unevenly, its two sides a little darker than its top and its bottom darker still; a floater's
  // flat face, square to the light, doesn't.
  const side = (length: number, shade: number, place: CSSProperties): CSSProperties => ({
    width: length,
    height: m,
    backgroundImage: `linear-gradient(rgba(0, 0, 0, ${floater ? 0 : shade}), rgba(0, 0, 0, ${floater ? 0 : shade})), url(${TILES[kind]})`,
    backgroundSize: `100% 100%, ${tile}px ${m}px`,
    backgroundRepeat: "no-repeat, repeat-x",
    clipPath: `polygon(0 0, 100% 0, calc(100% - ${m}px) 100%, ${m}px 100%)`,
    ...place,
  });
  return (
    <div className={`framed framed-${kind}${floater ? " framed-floater" : ""}`} style={{ width: W, height: H }}>
      <div className="framed-side" style={side(W, 0, { left: 0, top: 0 })} />
      <div className="framed-side" style={side(H, 0.06, { left: W, top: 0, transformOrigin: "0 0", transform: "rotate(90deg)" })} />
      <div className="framed-side" style={side(W, 0.16, { left: 0, top: H - m, transform: "rotate(180deg)" })} />
      <div className="framed-side" style={side(H, 0.06, { left: 0, top: H, transformOrigin: "0 0", transform: "rotate(-90deg)" })} />
      {floater && <div className="framed-gap" style={{ inset: m }} />}
      <div className="framed-canvas" style={{ left: t - over, top: t - over, width: w + 2 * over, height: h + 2 * over }}>
        {children}
      </div>
    </div>
  );
}
