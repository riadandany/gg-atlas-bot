import { ChevronLeft } from "lucide-react";
import { BorderBeam } from "@/components/magicui/border-beam";

export default function AtlasOrbitShowcase({ inviteUrl }: { inviteUrl: string }) {
  return (
    <section className="atlas-orbit" aria-labelledby="atlas-orbit-title">
      <div className="atlas-orbit-copy">
        <img src="/media/atlas/atlas-avatar.webp" alt="شعار ATLAS BOT" width={132} height={132} loading="lazy" />
        <h2 id="atlas-orbit-title">كل مجتمعك في مدارٍ واحد.</h2>
        <p>الإشراف والحماية والتذاكر والمستويات، من بوت عربي واحد.</p>
        <a className="atlas-primary" href={inviteUrl} target="_blank" rel="noreferrer">أضف ATLAS إلى سيرفرك<ChevronLeft size={18} /></a>
      </div>
      <div className="atlas-armillary" aria-hidden="true">
        <span className="atlas-sphere"><i /><i /><i /><i /><i /></span>
        <span className="atlas-ring" /><span className="atlas-ring" /><span className="atlas-ring" />
      </div>
      <BorderBeam size={120} duration={88} borderWidth={2} />
    </section>
  );
}
