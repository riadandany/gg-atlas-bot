/** Falling snow, rain, stars or embers, drawn with CSS only. */
const PARTS = Array.from({ length: 36 }, (_, i) => ({
  left: `${(i * 37 + 11) % 100}%`,
  top: `${(i * 61 + 7) % 100}%`,
  delay: `-${(i * 13) % 11}s`,
  duration: `${6 + (i % 7)}s`,
  scale: 0.5 + (i % 5) / 5,
}));

export default function TeamEffect({ effect }: { effect: string }) {
  if (effect === "none") return null;
  return <div className={`fx fx-${effect}`} aria-hidden="true">{PARTS.map((p, i) => <i key={i} style={{ left: p.left, top: effect === "stars" ? p.top : undefined, animationDelay: p.delay, animationDuration: p.duration, scale: String(p.scale) }} />)}</div>;
}
