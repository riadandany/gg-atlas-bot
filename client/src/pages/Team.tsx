import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import "@/styles/lux.css";
import { Link, useRoute } from "wouter";
import { ArrowRight, Code, Copy, Crown, Flame, Gem, Headset, Heart, Link2, MapPin, MessageCircle, Pause, PenLine, Play, Shield, Star } from "lucide-react";
import TeamEffect from "@/components/TeamEffect";
import "@/styles/team.css";

export type Member = {
  slug: string; name: string; role: string; bio: string; location: string; avatar: string; background: string;
  discord: string; link: string; music: string; musicTitle: string; accent: string; effect: string; badges: string[]; hidden?: boolean;
};

export const BADGES: Record<string, [typeof Crown, string]> = {
  crown: [Crown, "المالك"], code: [Code, "مطوّر"], shield: [Shield, "الإدارة"], star: [Star, "مميز"], gem: [Gem, "داعم"],
  flame: [Flame, "نشيط"], heart: [Heart, "محبوب"], pen: [PenLine, "مصمم"], link: [Link2, "شريك"], support: [Headset, "الدعم الفني"],
};

export const Badges = ({ list }: { list: string[] }) => <span className="tm-badges">{list.map((id) => { const b = BADGES[id]; if (!b) return null; const Icon = b[0]; return <span key={id} title={b[1]} aria-label={b[1]}><Icon size={17} /></span>; })}</span>;

const Avatar = ({ m, className }: { m: Member; className: string }) => m.avatar
  ? <img className={className} src={m.avatar} alt={m.name} loading="lazy" />
  : <span className={`${className} tm-letter`}>{m.name.slice(0, 1)}</span>;

function useTeam() {
  const [team, setTeam] = useState<Member[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/atlas/public/team").then(async (r) => { if (!r.ok) throw new Error(); setTeam(await r.json()); }).catch(() => setError("تعذر تحميل الفريق. حدّث الصفحة."));
  }, []);
  return { team, error };
}

/** Tilts a card toward the pointer and moves its light spot. */
const tilt = {
  onPointerMove: (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
    e.currentTarget.style.setProperty("--x", `${x * 100}%`);
    e.currentTarget.style.setProperty("--y", `${y * 100}%`);
    e.currentTarget.style.setProperty("--rx", `${(0.5 - y) * 7}deg`);
    e.currentTarget.style.setProperty("--ry", `${(x - 0.5) * 9}deg`);
  },
  onPointerLeave: (e: PointerEvent<HTMLElement>) => { e.currentTarget.style.setProperty("--rx", "0deg"); e.currentTarget.style.setProperty("--ry", "0deg"); },
};

const look = (m: Member) => ({ "--accent": m.accent, "--bg-image": m.background ? `url("${m.background}")` : "none" }) as CSSProperties;

export default function Team() {
  const { team, error } = useTeam();
  useEffect(() => { document.title = "فريق ATLAS"; }, []);
  return <main className="tm-page" dir="rtl">
    <TeamEffect effect="stars" />
    <header className="tm-hero"><h1>فريق ATLAS</h1><p>اللي بنوا البوت وبيشتغلوا عليه كل يوم.</p></header>
    <div className="tm-list">
      {error && <p className="tm-empty" role="alert">{error}</p>}
      {!team && !error && <p className="tm-empty">جارٍ التحميل…</p>}
      {team?.length === 0 && <p className="tm-empty">لم يُضف أعضاء بعد.</p>}
      {team?.map((m, i) => <Link key={m.slug} href={`/u/${m.slug}`} className="tm-card" style={{ ...look(m), animationDelay: `${i * 90}ms` }} {...tilt}>
        <Avatar m={m} className="tm-avatar" />
        <span className="tm-info"><b dir="auto">{m.name}</b><small dir="auto">{m.role}</small><Badges list={m.badges} /></span>
      </Link>)}
    </div>
  </main>;
}

const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");

export function TeamProfile() {
  const [, params] = useRoute("/u/:slug");
  const { team, error } = useTeam();
  const member = team?.find((m) => m.slug === params?.slug);
  const audio = useRef<HTMLAudioElement>(null);
  const [entered, setEntered] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (member) document.title = `${member.name} · ATLAS`; }, [member]);

  if (!member) return <main className="tm-page tm-center" dir="rtl"><p className="tm-empty">{error || (team ? "هذا العضو غير موجود." : "جارٍ التحميل…")}</p><Link href="/team" className="tm-back"><ArrowRight size={16} /> الفريق</Link></main>;
  // Browsers only allow sound after a tap, hence the entry screen.
  const enter = () => { setEntered(true); void audio.current?.play().catch(() => {}); };
  const toggle = () => { const a = audio.current; if (!a) return; if (a.paused) void a.play().catch(() => {}); else a.pause(); };
  const copy = () => { void navigator.clipboard?.writeText(member.slug).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); };

  return <main className="tm-page tm-center tm-profile" dir="rtl" style={look(member)}>
    <div className="tm-backdrop" />
    <TeamEffect effect={member.effect} />
    {member.music && <audio ref={audio} src={member.music} preload="none" loop onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onDurationChange={(e) => setLength(e.currentTarget.duration)} />}
    {!entered && <button type="button" className="tm-gate" onClick={enter}><Avatar m={member} className="tm-avatar big" /><b>اضغط للدخول</b></button>}
    <Link href="/team" className="tm-back"><ArrowRight size={16} /> الفريق</Link>
    <article className={`tm-glass${entered ? " in" : ""}`} {...tilt}>
      <Avatar m={member} className="tm-avatar big" />
      <h1 dir="auto">{member.name}</h1>
      <button type="button" className="tm-handle" onClick={copy}><Copy size={13} /> <span dir="ltr">{copied ? "تم النسخ ✓" : `@${member.slug}`}</span></button>
      <strong dir="auto">{member.role}</strong>
      <Badges list={member.badges} />
      {member.bio && <p dir="auto">{member.bio}</p>}
      {member.music && <div className="tm-player">
        <button type="button" onClick={toggle} aria-label={playing ? "إيقاف" : "تشغيل"}>{playing ? <Pause size={20} /> : <Play size={20} />}</button>
        <div><b dir="auto">{member.musicTitle || "مقطع صوتي"}</b>
          <input type="range" aria-label="موضع التشغيل" min={0} max={length || 1} step={1} value={Math.min(time, length || 1)} onChange={(e) => { if (audio.current && length) audio.current.currentTime = Number(e.target.value); }} />
          <span dir="ltr"><small>{clock(time)}</small><small>{clock(length)}</small></span></div>
      </div>}
      <div className="tm-links">
        {member.discord && <a href={member.discord} target="_blank" rel="noreferrer" aria-label="الملف على Discord"><MessageCircle size={20} /> Discord</a>}
        {member.link && <a href={member.link} target="_blank" rel="noreferrer"><Link2 size={20} /> رابط</a>}
      </div>
      {member.location && <footer><MapPin size={14} /> {member.location}</footer>}
    </article>
  </main>;
}
