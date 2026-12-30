import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { LoaderCircle } from "lucide-react";
import GuildSiteView, { type GuildSiteViewConfig } from "@/components/GuildSiteView";
import "@/styles/guildSite.css";

type PublicPage = {
  page: GuildSiteViewConfig;
  member_count?: number;
  online_count?: number;
};

export default function GuildSitePage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const [view, setView] = useState<{ slug: string; data: PublicPage | null; missing: boolean }>({ slug: "", data: null, missing: false });
  const loading = view.slug !== slug;
  const data = loading ? null : view.data;
  const missing = !loading && view.missing;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/atlas/public/guild-pages/${encodeURIComponent(slug)}`, { signal: controller.signal, cache: "no-store", headers: { Accept: "application/json" } })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(body?.error || "تعذر تحميل الصفحة."), { status: response.status });
        return body as PublicPage;
      })
      .then((page) => { if (!controller.signal.aborted) setView({ slug, data: page, missing: false }); })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setView({ slug, data: null, missing: Boolean(error && typeof error === "object" && "status" in error && error.status === 404) });
      })
      ;
    return () => controller.abort();
  }, [slug]);

  useEffect(() => {
    if (data?.page.title) {
      const previous = document.title;
      document.title = `${data.page.title} — ATLAS`;
      return () => { document.title = previous; };
    }
  }, [data?.page.title]);

  if (loading) return <main className="atlas-guild-site guild-site-state" dir="rtl"><LoaderCircle className="guild-site-spinner" size={25}/><p>جارٍ تحميل صفحة المجتمع…</p></main>;
  if (data) return <GuildSiteView page={data.page} memberCount={data.member_count} onlineCount={data.online_count}/>;
  return <main className="atlas-guild-site guild-site-state" dir="rtl"><div className="guild-site-missing-mark">404</div><h1>{missing ? "الصفحة غير متاحة" : "تعذّر تحميل الصفحة"}</h1><p>{missing ? "قد يكون الرابط غير صحيح أو لم يتم نشر الصفحة بعد." : "تحقق من اتصالك ثم أعد المحاولة."}</p><a className="guild-site-primary" href="/">العودة إلى ATLAS</a></main>;
}
