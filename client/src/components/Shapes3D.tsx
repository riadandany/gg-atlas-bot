/** Decorative CSS 3D cubes and rings. No WebGL, so they cost very little. */
export default function Shapes3D() {
  return <div className="lx-3d" aria-hidden="true">
    {[0, 1].map((i) => <div className={`lx-cube c${i}`} key={i}>{[0, 1, 2, 3, 4, 5].map((f) => <i key={f} />)}</div>)}
    <div className="lx-ring" />
  </div>;
}
