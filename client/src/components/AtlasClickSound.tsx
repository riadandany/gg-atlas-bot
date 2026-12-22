import { useEffect, useRef } from "react";

export function AtlasClickSoundService() {
  const contextRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    const play = (event: MouseEvent) => {
      if (localStorage.getItem("atlas-click-sound") === "off") return;
      const target = event.target instanceof Element ? event.target.closest("button,a,[role=button]") : null;
      if (!target || target.hasAttribute("data-no-click-sound") || target.hasAttribute("disabled")) return;
      try {
        const Context = window.AudioContext;
        if (!Context) return;
        const context = contextRef.current || (contextRef.current = new Context());
        if (context.state === "suspended") void context.resume();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const now = context.currentTime;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(920, now);
        oscillator.frequency.exponentialRampToValueAtTime(680, now + 0.035);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.016, now + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.05);
      } catch { /* Audio is optional; never block the requested action. */ }
    };
    document.addEventListener("click", play, true);
    return () => { document.removeEventListener("click", play, true); void contextRef.current?.close(); contextRef.current = null; };
  }, []);
  return null;
}
