import type { PointerEvent } from "react";
import { Link } from "wouter";
import "@/styles/homeHub.css";

const TILES = [
  ["/features", "المزايا", "كل ما يقدمه ATLAS", "/themes/city-banner.jpg"],
  ["/subscriptions", "الاشتراكات", "الخطط وأكواد الهدايا", "/themes/castle-banner.jpg"],
  ["/templates", "قوالب السيرفرات", "طبّق قالباً جاهزاً أو شارك قالبك", "/themes/desert-banner.jpg"],
  ["/team", "فريقنا", "تعرّف على المطورين", "/themes/desert-banner.jpg"],
  ["/dashboard", "لوحة سيرفرك", "تحكم بالبوت من هنا", "/themes/emerald-banner.jpg"],
] as const;

const move = (e: PointerEvent<HTMLElement>) => {
  const box = e.currentTarget.getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
  e.currentTarget.style.transform = `rotateX(${(0.5 - y) * 10}deg) rotateY(${(x - 0.5) * 12}deg)`;
};
const rest = (e: PointerEvent<HTMLElement>) => { e.currentTarget.style.transform = ""; };

export default function HomeHub() {
  return <section className="hub" aria-label="أقسام ATLAS">
    <h2>ابدأ من هنا</h2>
    <div>{TILES.map(([href, title, text, image]) => <Link key={href} href={href} className="hub-tile" onClick={() => window.scrollTo(0, 0)} onPointerMove={move} onPointerLeave={rest} onPointerUp={rest}>
      <img src={image} alt="" loading="lazy" /><span><b>{title}</b><small>{text}</small></span>
    </Link>)}</div>
  </section>;
}
