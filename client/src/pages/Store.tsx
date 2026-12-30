import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Coins, LoaderCircle, Package, RefreshCw, ShoppingBag } from "lucide-react";
import { atlasAccountMutation, atlasAccountRequest, beginDiscordLogin, discordDisplayName } from "@/lib/atlasAuth";
import type { DiscordSession } from "@/lib/atlasAuth";
import { RedeemCodeDialog, useAtlasSession } from "@/pages/Dashboard";
import "@/styles/store.css";
import "@/styles/atlasPalette.css";

type Category = { id: string; name: string; slug?: string };
type Product = { id: string; category_id: string; slug: string; name: string; description: string; kind: string; slot: string; price_credits: number; metadata: Record<string, unknown> };
type Catalog = { categories: Category[]; products: Product[] };
type InventoryItem = { id: string; product_id: string; product: { name: string; slot: string; metadata: Record<string, unknown> } };
type EquippedItem = { slot: string; product_id: string; product: { name: string; metadata: Record<string, unknown> } };
type Account = { discord_id: string; credits: number; inventory: InventoryItem[]; equipped: EquippedItem[]; profile: { bio: string } };

const randomKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const safeColor = (value: unknown) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#c5a24b";
const safeGlyph = (value: unknown) => typeof value === "string" && /^[\p{Emoji}\p{Emoji_Component}]{1,5}$/u.test(value) ? value : "✦";

export default function Store() {
  const auth = useAtlasSession();
  const [catalog, setCatalog] = useState<Catalog>({ categories: [], products: [] });
  const [account, setAccount] = useState<Account | null>(null);
  const [category, setCategory] = useState("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const c = await fetch("/api/atlas/store/catalog", { cache: "no-store" });
      if (!c.ok) throw new Error(`تعذّر تحميل المتجر (HTTP ${c.status}).`);
      setCatalog(await c.json());
      if (auth.session) {
        const me = await atlasAccountRequest<Account>("/api/atlas/store/me", auth.session);
        setAccount(me);
      } else setAccount(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذّر تحميل المتجر."); }
    finally { setLoading(false); }
  }, [auth.session?.access_token, auth.session?.user.id]);
  useEffect(() => { void load(); }, [load]);
  const shown = useMemo(() => catalog.products.filter(p => (category === "all" || p.category_id === category)), [catalog.products, category]);
  const mutate = async (key: string, task: () => Promise<void>) => { setBusy(key); setError(""); setNotice(""); try { await task(); await load(); } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذّر إكمال الطلب."); } finally { setBusy(""); } };
  const purchase = (p: Product) => auth.session && void mutate(p.id, async () => { await atlasAccountMutation("/api/atlas/store/purchase", { product_id: p.id, idempotency_key: randomKey() }, auth.session!); setNotice("تم تنفيذ طلب الشراء بنجاح."); });
  useEffect(() => { if (new URLSearchParams(window.location.search).get("redeem") === "1") setRedeemOpen(true); }, []);
  const closeRedeem = () => { setRedeemOpen(false); const url = new URL(window.location.href); url.searchParams.delete("redeem"); window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`); };
  const login = async () => { setLoginBusy(true); setError(""); try { await beginDiscordLogin(`${location.pathname}${location.search}`); } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذّر بدء تسجيل الدخول."); setLoginBusy(false); } };
  return <main className="atlas-store" dir="rtl"><header className="store-topbar"><div className="store-brand"><span className="store-mark">A</span><span>ATLAS <small>STORE</small></span></div><div className="store-topbar-greeting"><small>{auth.session ? "أهلاً بعودتك" : "مرحباً بك في"}</small><b>{auth.session ? discordDisplayName(auth.session.user) : "متجر ATLAS"}</b></div><div className="store-topbar-actions">{auth.session && <div className="store-credit"><Coins size={17}/><b>{account ? Number(account.credits || 0).toLocaleString("ar") : "—"}</b><span>رصيد</span></div>}{!auth.loading && !auth.session && <button className="store-login-button" type="button" onClick={() => void login()} disabled={loginBusy}>{loginBusy ? "جارٍ فتح Discord…" : "دخول Discord"}</button>}<button className="store-redeem-button" type="button" onClick={() => setRedeemOpen(true)}><BadgeCheck size={16}/> استبدال كود</button></div></header>
    <div className="store-content">
    {auth.loading && <div className="store-state"><LoaderCircle className="spin"/> جارٍ التحقق من جلسة Discord…</div>}
    {(error || auth.error) && <div className="store-message is-error" role="alert">{error || auth.error}<button onClick={() => void load()} aria-label="إعادة المحاولة"><RefreshCw size={16}/></button></div>}{notice && <div className="store-message" role="status"><BadgeCheck size={17}/>{notice}</div>}
    <section className="store-section"><div className="store-section-title"><div><small>اختر ما يناسبك</small><h2><ShoppingBag size={21}/> المنتجات</h2></div><span>{catalog.products.length} عنصر</span></div><div className="store-categories"><button className={category === "all" ? "active" : ""} onClick={() => setCategory("all")}>الكل</button>{catalog.categories.map(c => <button key={c.id} className={category === c.id ? "active" : ""} onClick={() => setCategory(c.id)}>{c.name}</button>)}</div>
      {loading ? <div className="store-state"><LoaderCircle className="spin"/> جارٍ تحميل عناصر المتجر…</div> : shown.length ? <div className="store-products">{shown.map(p => { const isSub = p.kind === "subscription"; const owned = !isSub && account?.inventory.some(i => i.product_id === p.id); const equipped = !isSub && account?.equipped.some(i => i.product_id === p.id); return <article className="store-product" key={p.id}><div className="store-preview" style={{ "--preview-accent": safeColor(p.metadata?.color) } as React.CSSProperties}><span>{safeGlyph(p.metadata?.icon)}</span><small>{isSub ? `اشتراك ${Number(p.metadata?.duration_days) || "?"} يوم` : (p.slot || "عنصر تجميلي")}</small><i/></div><div className="store-product-copy"><small>{catalog.categories.find(c => c.id === p.category_id)?.name || p.kind}</small><h3>{p.name}</h3><p>{p.description || "عنصر تجميلي لإضفاء طابعك الخاص."}</p><div><b><Coins size={15}/>{Number(p.price_credits).toLocaleString("ar")}</b>{owned && <span>{equipped ? "مجهّز" : "في المخزون"}</span>}</div></div>{auth.session && <button className="store-buy" disabled={!account || Boolean(busy) || Boolean(owned)} onClick={() => purchase(p)}>{busy === p.id ? "جارٍ الشراء…" : owned ? equipped ? "مجهّز" : "في المخزون" : account ? "شراء" : "بانتظار بيانات الرصيد"}</button>}</article>; })}</div> : <div className="store-empty"><Package size={26}/><b>لا توجد منتجات في هذه الفئة حالياً</b><p>تظهر العناصر المنشورة من المتجر هنا.</p></div>}</section>
    </div><RedeemCodeDialog open={redeemOpen} onClose={closeRedeem} onRedeemed={() => { void load(); }}/></main>;
}
