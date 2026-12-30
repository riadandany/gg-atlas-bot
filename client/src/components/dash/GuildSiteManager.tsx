import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Eye, LoaderCircle, Save, ShieldCheck } from "lucide-react";
import { atlasDashboardMutation, atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import GuildSiteView from "@/components/GuildSiteView";
import ImageUpload from "@/components/ImageUpload";
import { DEFAULT_GUILD_SITE_CONFIG, normalizeGuildSiteSlug, validateGuildSiteConfig, type GuildSiteConfig } from "../../../../shared/guildSite";
import "@/styles/guildSite.css";
import "@/styles/guildSiteManager.css";

const sitePath = (guildId: string) => `/api/atlas/dashboard/guilds/${encodeURIComponent(guildId)}/site-page`;

type LoadedConfig = { config: GuildSiteConfig; updated_at: string | null };

export default function GuildSiteManager({ guildId, name, members, session }: { guildId: string; name: string; members?: number; session: DiscordSession }) {
  const [draft, setDraft] = useState<GuildSiteConfig>({ ...DEFAULT_GUILD_SITE_CONFIG, title: name.slice(0, 80) || "سيرفر Discord" });
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(true);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void atlasDashboardRequest<LoadedConfig>(sitePath(guildId), session)
      .then((result) => {
        if (!alive) return;
        setDraft({ ...DEFAULT_GUILD_SITE_CONFIG, ...result.config });
        setUpdatedAt(result.updated_at);
      })
      .catch((error: unknown) => { if (alive) setNotice({ text: error instanceof Error ? error.message : "تعذر تحميل إعدادات صفحة السيرفر.", bad: true }); })
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [guildId, session]);

  const normalizedSlug = normalizeGuildSiteSlug(draft.slug);
  const publicUrl = useMemo(() => normalizedSlug ? `${window.location.origin}/s/${encodeURIComponent(normalizedSlug)}` : "", [normalizedSlug]);
  const set = <K extends keyof GuildSiteConfig>(key: K, value: GuildSiteConfig[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const setRulesText = (text: string) => set("rules", text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  const rulesText = draft.rules.join("\n");
  const staffText = draft.staff.map((person) => `${person.name} | ${person.role}`).join("\n");
  const setStaffText = (text: string) => set("staff", text.split(/\r?\n/).map((line) => line.split("|").map((part) => part.trim())).filter(([person]) => Boolean(person)).map(([person, role]) => ({ name: person, role: role || "" })));

  const save = async () => {
    const config = { ...draft, slug: normalizedSlug || draft.slug.trim().toLowerCase() };
    if (!validateGuildSiteConfig(config)) {
      setNotice({ text: "راجع الحقول: الرابط مطلوب وفريد، والوصف/الدعوة/الألوان وقائمة القوانين أو الطاقم تحتاج إلى قيم صالحة.", bad: true });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const result = await atlasDashboardMutation<{ config: GuildSiteConfig; updated_at: string | null }>(sitePath(guildId), { config }, session);
      setDraft({ ...DEFAULT_GUILD_SITE_CONFIG, ...result.config });
      setUpdatedAt(result.updated_at);
      setNotice({ text: result.config.published ? "حُفظت الصفحة ونُشرت بنجاح." : "حُفظت المسودة؛ لم تُنشر للزوار." });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "تعذر حفظ إعدادات الصفحة.", bad: true });
    } finally { setBusy(false); }
  };

  if (!loaded) return <section className="guild-site-manager-loading"><LoaderCircle className="guild-site-spinner" size={21}/> جارٍ تحميل إعدادات صفحة المجتمع…</section>;

  return <div className="guild-site-manager" dir="rtl">
    <header className="guild-site-manager-heading"><div><p>صفحة عامة مستقلة للسيرفر</p><h2>موقع المجتمع</h2><span>عدّل بيانات الصفحة وعاينها هنا؛ لن يراها الزوار حتى تحفظها وتفعّل النشر.</span></div><span className={`guild-site-manager-state${draft.published ? " is-live" : ""}`}><i/>{draft.published ? "منشورة" : "مسودة"}</span></header>
    <div className="guild-site-manager-grid">
      <section className="guild-site-editor" aria-label="إعدادات صفحة السيرفر">
        <article className="gsm-card">
          <h3>المعلومات الأساسية</h3>
          <label>رابط الصفحة <span dir="ltr">/s/</span><input dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={32} value={draft.slug} onChange={(event) => set("slug", event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} placeholder="my-community" aria-label="المعرّف المخصص لصفحة المجتمع"/><small>{publicUrl || "اكتب رابطًا لاتينيًا قصيرًا؛ يجب أن يكون فريدًا وغير محجوز."}</small></label>
          <label>اسم المجتمع<input maxLength={80} value={draft.title} onChange={(event) => set("title", event.target.value)} placeholder={name}/></label>
          <label>وصف الصفحة <small>{draft.description.length}/1000</small><textarea maxLength={1000} rows={4} value={draft.description} onChange={(event) => set("description", event.target.value)} placeholder="اكتب نبذة واضحة عن المجتمع…"/></label>
          <ImageUpload label="صورة المجتمع" value={draft.imageUrl} onChange={(url) => set("imageUrl", url)} auth={{ account: true }} />
          <ImageUpload label="بانر المجتمع" value={draft.bannerUrl} onChange={(url) => set("bannerUrl", url)} auth={{ account: true }} />
          <label>رابط دعوة Discord<input type="url" dir="ltr" maxLength={200} value={draft.inviteUrl} onChange={(event) => set("inviteUrl", event.target.value.trim())} placeholder="https://discord.gg/..."/><small>يُقبل رابط Discord الآمن فقط؛ لا نجلب الرابط من الخادم.</small></label>
        </article>

        <article className="gsm-card">
          <h3>الأقسام والخصوصية</h3>
          <label className="gsm-toggle"><input type="checkbox" checked={draft.showRules} onChange={(event) => set("showRules", event.target.checked)}/><span><b>إظهار القوانين</b><small>القائمة التي تدخلها أدناه فقط.</small></span></label>
          {draft.showRules && <label>قانون واحد في كل سطر<textarea rows={5} maxLength={9000} value={rulesText} onChange={(event) => setRulesText(event.target.value)} placeholder="احترم أعضاء المجتمع\nالتزم بقواعد Discord"/></label>}
          <label className="gsm-toggle"><input type="checkbox" checked={draft.showStaff} onChange={(event) => set("showStaff", event.target.checked)}/><span><b>إظهار طاقم الإدارة</b><small>أدخل الاسم والرتبة يدويًا؛ لن نعرض أعضاء Discord تلقائيًا.</small></span></label>
          {draft.showStaff && <label>عضو واحد في كل سطر بصيغة: الاسم | الرتبة<textarea rows={5} maxLength={6600} value={staffText} onChange={(event) => setStaffText(event.target.value)} placeholder="مدير المجتمع | إدارة\nاسم الإداري | مشرف"/></label>}
          <label className="gsm-toggle"><input type="checkbox" checked={draft.showMembers} onChange={(event) => set("showMembers", event.target.checked)}/><span><b>إظهار عدد الأعضاء</b><small>عدد تقريبي يقدمه Discord؛ لن تُعرض قائمة أعضاء.</small></span></label>
          <label className="gsm-toggle"><input type="checkbox" checked={draft.showOnline} onChange={(event) => set("showOnline", event.target.checked)}/><span><b>إظهار عدد المتصلين</b><small>يظهر فقط إذا أعاد Discord عددًا تقريبيًا متاحًا.</small></span></label>
        </article>

        <article className="gsm-card">
          <h3>المظهر والألوان</h3>
          <label>نمط الصفحة<select value={draft.theme} onChange={(event) => set("theme", event.target.value as "light" | "dark")}><option value="light">نهاري</option><option value="dark">ليلي</option></select></label>
          <div className="gsm-colors"><label>الكحلي الأساسي<input type="color" value={draft.primaryColor} onChange={(event) => set("primaryColor", event.target.value)}/><code dir="ltr">{draft.primaryColor}</code></label><label>الذهبي الثانوي<input type="color" value={draft.accentColor} onChange={(event) => set("accentColor", event.target.value)}/><code dir="ltr">{draft.accentColor}</code></label></div>
        </article>

        <article className="gsm-card gsm-future"><h3>أقسام إضافية</h3><p>المتجر، الأخبار، العروض، التقييمات، الفعاليات، السحوبات، البطولات، التقديم المفتوح وأعلى المستويات غير معروضة كميزات فعّالة الآن؛ لم يظهر في البيانات الحالية مصدر عام موثوق ومتكامل لها لكل سيرفر.</p></article>

        <article className="gsm-publish-card"><label className="gsm-toggle"><input type="checkbox" checked={draft.published} onChange={(event) => set("published", event.target.checked)}/><span><b>{draft.published ? "نشر الصفحة للزوار" : "تفعيل النشر بعد الحفظ"}</b><small>{draft.published ? "إيقاف الخيار ثم الحفظ يجعل الرابط العام غير متاح." : "تبقى الصفحة خاصة إلى أن تحفظ هذا الخيار مفعّلًا."}</small></span></label>
          {notice && <p className={`gsm-notice${notice.bad ? " is-bad" : ""}`} role={notice.bad ? "alert" : "status"}>{notice.text}</p>}
          {updatedAt && <small className="gsm-updated">آخر حفظ: {new Date(updatedAt).toLocaleString("ar")}</small>}
          <div className="gsm-actions"><button type="button" className="gsm-preview-button" onClick={() => setPreview((value) => !value)}><Eye size={16}/>{preview ? "إخفاء المعاينة" : "معاينة خاصة"}</button><button type="button" className="gsm-save-button" disabled={busy || !draft.title.trim()} onClick={() => void save()}>{busy ? <LoaderCircle className="guild-site-spinner" size={16}/> : <Save size={16}/>} {busy ? "جارٍ الحفظ…" : "حفظ الإعدادات"}</button></div>
          {draft.published && publicUrl && <a className="gsm-open-link" href={publicUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> فتح الصفحة المنشورة</a>}
          <p className="gsm-security-note"><ShieldCheck size={15}/> لا تتم معاينة المسودة عبر رابط عام. التحقق من الصلاحية يجري على الخادم عند كل قراءة أو حفظ.</p>
        </article>
      </section>

      {preview && <aside className="guild-site-preview-pane" aria-label="معاينة خاصة قبل النشر"><div className="guild-site-preview-pane-label"><Eye size={15}/> معاينة خاصة قبل الحفظ والنشر</div><GuildSiteView page={draft} memberCount={members} preview/></aside>}
    </div>
  </div>;
}
