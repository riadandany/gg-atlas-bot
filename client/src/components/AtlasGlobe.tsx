import { useEffect, useRef } from "react";

/** A slowly turning 3D ATLAS globe. Loads three.js only here and rests while off screen. */
export default function AtlasGlobe() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let dispose = () => {}, dead = false;
    void import("three").then((THREE) => {
      const el = box.current;
      if (dead || !el) return;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }); } catch { return; }
      const size = Math.min(el.clientWidth, 420);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.setSize(size, size);
      el.appendChild(renderer.domElement);
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.1, 20), group = new THREE.Group();
      camera.position.z = 4.4;
      const material = new THREE.MeshBasicMaterial({ color: 0xc9a84c, wireframe: true, transparent: true, opacity: 0.35 });
      group.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), material));
      for (const tilt of [0.4, -0.7, 1.2]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.012, 8, 90), new THREE.MeshBasicMaterial({ color: 0xe9c46a }));
        ring.rotation.set(Math.PI / 2 + tilt, tilt, 0);
        group.add(ring);
      }
      scene.add(group);
      const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
      let visible = false;
      const draw = (time: number) => {
        if (!motionPreference.matches) group.rotation.y = time / 14000;
        renderer.render(scene, camera);
      };
      const syncMotion = () => {
        if (!visible) return;
        if (motionPreference.matches) {
          renderer.setAnimationLoop(null);
          draw(0);
        } else renderer.setAnimationLoop(draw);
      };
      const watch = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) syncMotion();
        else renderer.setAnimationLoop(null);
      });
      watch.observe(el);
      motionPreference.addEventListener("change", syncMotion);
      dispose = () => {
        watch.disconnect(); motionPreference.removeEventListener("change", syncMotion); renderer.setAnimationLoop(null);
        scene.traverse((o) => { const m = o as InstanceType<typeof THREE.Mesh>; m.geometry?.dispose(); (m.material as InstanceType<typeof THREE.Material> | undefined)?.dispose(); });
        renderer.dispose(); renderer.domElement.remove();
      };
    });
    return () => { dead = true; dispose(); };
  }, []);
  return <div ref={box} aria-hidden="true" style={{ display: "grid", placeItems: "center", minHeight: 280, position: "relative", zIndex: 2 }} />;
}
