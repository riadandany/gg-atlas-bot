const VEIL_VH = 16;
const BLURS = [0.75, 1.5, 3, 6, 12, 24] as const;

export function addVeil(host: HTMLElement): {
  el: HTMLDivElement;
  destroy: () => void;
} {
  const veil = document.createElement("div");
  veil.setAttribute("aria-hidden", "true");
  veil.dataset.kinVeil = "true";
  Object.assign(veil.style, {
    position: "fixed",
    left: "0",
    right: "0",
    bottom: "0",
    height: `${VEIL_VH}vh`,
    pointerEvents: "none",
    zIndex: "2",
  });

  const n = BLURS.length;
  BLURS.forEach((blur, i) => {
    const at = (k: number) => `${Math.min(100, (k / n) * 100).toFixed(2)}%`;
    const end = i + 3 > n ? "#000" : "transparent";
    const mask = `linear-gradient(to bottom, transparent ${at(i)}, #000 ${at(i + 1)}, #000 ${at(i + 2)}, ${end} ${at(i + 3)})`;
    const layer = document.createElement("div");
    Object.assign(layer.style, {
      position: "absolute",
      inset: "0",
      backdropFilter: `blur(${blur}px)`,
      webkitBackdropFilter: `blur(${blur}px)`,
      maskImage: mask,
      webkitMaskImage: mask,
    });
    veil.append(layer);
  });

  host.append(veil);

  return {
    el: veil,
    destroy() {
      veil.remove();
    },
  };
}
