import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { BEATS, chooseAmbient, setAmbientBeat, setAmbientVolume, toggleAmbient, useAmbient } from "../ambient";
import { SOUND_BY_ID, SOUND_GROUPS } from "../ambientSounds";
import { driftAt, driftPath } from "../drift";
import { ExternalLink, MediaIcon } from "./common";

/**
 * The ambient sound's controls, in Settings and in its badge's card: the sounds to pick from
 * (picking one plays it), its versions if they have names, and (with `credit`, in Settings) who
 * recorded it and its licence; then the binaural beat to play under it; then play or pause and the
 * volume.
 */
export function AmbientControls({ credit = false }: { credit?: boolean }) {
  const ambient = useAmbient();
  const sound = ambient.sound ? SOUND_BY_ID.get(ambient.sound) : undefined;
  const failed = ambient.failed ? SOUND_BY_ID.get(ambient.failed) : undefined;
  const play = ambient.playing ? "Pause" : "Play";
  const group = sound && SOUND_GROUPS.find((g) => g.name === sound.name);
  return (
    <div className="ambient-controls">
      <div className="ambient-group">
        <span className="ambient-label">Ambiance</span>
        <div className="segmented ambient-choices" role="radiogroup" aria-label="Ambiance">
          {SOUND_GROUPS.map((g) => {
            const on = g === group;
            return (
              <button key={g.name} type="button" role="radio" aria-checked={on} className={on ? "on" : undefined} onClick={() => chooseAmbient(on && sound ? sound.id : g.versions[0].id)}>
                {g.name}
              </button>
            );
          })}
        </div>
        {/* Its line is kept for a sound with no versions, so the controls below don't move. */}
        <div className="ambient-versions">
          {group?.versions.some((v) => v.version) && (
            <div className="ambient-version-list" role="radiogroup" aria-label={`${group.name} version`}>
              {group.versions.map((v) => {
                const on = v === sound;
                return (
                  <button key={v.id} type="button" role="radio" aria-checked={on} className={on ? "on" : undefined} onClick={() => chooseAmbient(v.id)}>
                    {v.version}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {failed && <span className="ambient-note setting-note-error">Couldn't play {failed.name}.</span>}
        {credit && sound && "file" in sound && (
          <span className="ambient-note">
            {sound.name}
            {sound.version && ` (${sound.version.toLowerCase()})`} recorded by <ExternalLink href={sound.source}>{sound.author}</ExternalLink>, {sound.license}
          </span>
        )}
      </div>
      <hr className="ambient-divider" />
      <div className="ambient-group">
        <span className="ambient-label">Binaurals</span>
        <div className="segmented" role="radiogroup" aria-label="Binaurals">
          {[null, ...BEATS].map((b) => {
            const on = b === ambient.beat;
            return (
              <button key={b ?? "off"} type="button" role="radio" aria-checked={on} className={on ? "on" : undefined} onClick={() => setAmbientBeat(b)}>
                {b === null ? "Off" : `${b} Hz`}
              </button>
            );
          })}
        </div>
        {ambient.beat !== null && !sound && <span className="ambient-note">Binaurals play under a sound, so pick one to hear them.</span>}
      </div>
      <hr className="ambient-divider" />
      <div className="ambient-now">
        <button type="button" className="ambient-play" aria-label={play} title={play} disabled={!sound} onClick={toggleAmbient}>
          <MediaIcon name={ambient.playing ? "pause" : "play"} />
        </button>
        <input
          type="range"
          className="ambient-volume"
          min={0}
          max={1}
          step={0.01}
          value={ambient.volume}
          aria-label="Volume"
          style={{ "--fill": `${ambient.volume * 100}%` } as CSSProperties}
          onChange={(e) => setAmbientVolume(Number(e.target.value))}
        />
      </div>
    </div>
  );
}

/**
 * The ambient sound's name in the bottom-right corner, right of the song playing, while one is
 * picked: its letters drift while it plays and settle when it's paused. Pointing at it opens its
 * controls above; clicking it plays or pauses.
 */
export function AmbientBadge({ look }: { look: string }) {
  const ambient = useAmbient();
  const sound = ambient.sound ? SOUND_BY_ID.get(ambient.sound) : undefined;
  if (!sound) return null;
  const state = ambient.playing ? "playing" : "paused";
  return (
    <span className="ambient-anchor">
      <button type="button" className={`glass-button look-${look} ambient-badge ${state}`} aria-label={`${sound.name}${sound.version ? `, ${sound.version.toLowerCase()}` : ""}${ambient.beat === null ? "" : ` with ${ambient.beat} Hz beats`}, ${state}`} onClick={toggleAmbient}>
        <DriftingText text={sound.name} moving={ambient.playing} />
      </button>
      <div className="card menu-card ambient-card small" role="group" aria-label="Ambient sound">
        <AmbientControls />
      </div>
    </span>
  );
}

/** How long the letters take to start drifting, or to settle back, in seconds. */
const EASE_S = 0.6;

/**
 * Text whose letters each drift on their own path (see drift.ts) while `moving`, easing in and back
 * to their places. Still for anyone who asks for less motion.
 */
function DriftingText({ text, moving }: { text: string; moving: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const paths = useMemo(() => [...text].map((_, i) => driftPath(text, i)), [text]);
  const movingRef = useRef(moving);
  movingRef.current = moving;
  const kick = useRef<() => void>(() => {});
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const letters = [...el.children] as HTMLElement[];
    let frame = 0;
    let energy = 0;
    let last = 0;
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      const goal = movingRef.current ? 1 : 0;
      energy += (goal - energy) * (1 - Math.exp(-dt / EASE_S));
      if (!goal && energy < 0.003) {
        for (const l of letters) l.style.transform = "";
        frame = 0;
        last = 0;
        return;
      }
      letters.forEach((l, i) => {
        const [x, y, tilt] = driftAt(paths[i], now / 1000);
        l.style.transform = `translate(${(x * energy).toFixed(2)}px, ${(y * energy).toFixed(2)}px) rotate(${(tilt * energy).toFixed(2)}deg)`;
      });
      frame = requestAnimationFrame(tick);
    };
    kick.current = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    if (movingRef.current) kick.current();
    return () => {
      cancelAnimationFrame(frame);
      kick.current = () => {};
    };
  }, [paths]);
  useEffect(() => {
    if (moving) kick.current();
  }, [moving]);
  return (
    <span ref={ref} className="drifting-text" aria-hidden>
      {[...text].map((ch, i) => (
        <span key={i} className="drift-letter">
          {ch === " " ? " " : ch}
        </span>
      ))}
    </span>
  );
}
