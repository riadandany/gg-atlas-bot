import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { BadgeCheck, Coins, LoaderCircle, MessageCircle, Package, RefreshCw, ShoppingBag, Sparkles, Shirt, UserRound, WandSparkles } from "lucide-react";
import { atlasAccountMutation, atlasAccountRequest, beginDiscordLogin, discordDisplayName } from "@/lib/atlasAuth";
import type { DiscordSession } from "@/lib/atlasAuth";
import { useAtlasSession } from "@/pages/Dashboard";
import "@/styles/store.css";

type Category = { id: string; name: string; slug?: string };
type Product = { id: string; category_id: string; slug: string; name: string; description: string; kind: string; slot: string; price_credits: number; metadata: Record<string, unknown> };
type Catalog = { categories: Category[]; products: Product[] };
type InventoryItem = { id: string; product_id: string; product: { name: string; slot: string; metadata: Record<string, unknown> } };
type EquippedItem = { slot: string; product_id: string; product: { name: string; metadata: Record<string, unknown> } };
type Account = { discord_id: string; credits: number; inventory: InventoryItem[]; equipped: EquippedItem[]; profile: { bio: string } };

async function storeRequest<T>(path: string, method: string, body: unknown, session: DiscordSession): Promise<T> {
  if (!session.access_token) throw new Error("انتهت جلسة الدخول. سجّل الدخول مجدداً.");
  const response = await fetch(path, { method, cache: "no-store", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, ...(session.provider_token ? { "x-discord-provider-token": session.provider_token } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : `تعذّر إكمال العملية (HTTP ${response.status}).`);
  return payload as T;
}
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
  const [bio, setBio] = useState("");
  const [code, setCode] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const c = await fetch("/api/atlas/store/catalog", { cache: "no-store" });
      if (!c.ok) throw new Error(`تعذّر تحميل المتجر (HTTP ${c.status}).`);
      setCatalog(await c.json());
      if (auth.session) {
        const me = await atlasAccountRequest<Account>("/api/atlas/store/me", auth.session);
        setAccount(me); setBio(me.profile?.bio || "");
      } else setAccount(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذّر تحميل المتجر."); }
    finally { setLoading(false); }
  }, [auth.session?.access_token, auth.session?.user.id]);
  useEffect(() => { void load(); }, [load]);
  const shown = useMemo(() => catalog.products.filter(p => (category === "all" || p.category_id === category)), [catalog.products, category]);
  const mutate = async (key: string, task: () => Promise<void>) => { setBusy(key); setError(""); setNotice(""); try { await task(); await load(); } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذّر إكمال الطلب."); } finally { setBusy(""); } };
  const purchase = (p: Product) => auth.session && void mutate(p.id, async () => { await atlasAccountMutation("/api/atlas/store/purchase", { product_id: p.id, idempotency_key: randomKey() }, auth.session!); setNotice("تم تنفيذ طلب الشراء بنجاح."); });
  const equip = (item: InventoryItem) => auth.session && void mutate(`equip-${item.id}`, async () => { await storeRequest("/api/atlas/store/equip", "POST", { product_id: item.product_id, slot: item.product.slot }, auth.session!); setNotice("تم تجهيز العنصر."); });
  const unequip = (item: EquippedItem) => auth.session && void mutate(`unequip-${item.slot}`, async () => { await storeRequest("/api/atlas/store/equip", "POST", { product_id: null, slot: item.slot }, auth.session!); setNotice("تم إلغاء تجهيز العنصر."); });
  const saveBio = (e: FormEvent) => { e.preventDefault(); if (auth.session) void mutate("bio", async () => { await storeRequest("/api/atlas/store/profile", "PATCH", { bio: bio.trim() }, auth.session!); setNotice("تم حفظ نبذة الملف."); }); };
  const redeem = (e: FormEvent) => { e.preventDefault(); if (auth.session) void mutate("code", async () => { await atlasAccountMutation("/api/atlas/store/redeem", { code: code.trim() }, auth.session!); setCode(""); setNotice("تم استرداد الرمز."); }); };
  const login = async () => { setLoginBusy(true); setError(""); try { await beginDiscordLogin(`${location.pathname}${location.search}`); } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذّر بدء تسجيل الدخول."); setLoginBusy(false); } };
  return <main className="atlas-store" dir="rtl"><header className="store-topbar"><div className="store-brand"><span className="store-mark">A</span><span>ATLAS <small>STORE</small></span></div><nav aria-label="تنقل لوحة الحساب"><Link href="/dashboard">لوحة الحساب</Link><Link href="/templates">القوالب</Link><Link href="/subscriptions">الاشتراكات</Link></nav>{account && <div className="store-credit"><Coins size={17}/><b>{Number(account.credits || 0).toLocaleString("ar")}</b><span>رصيد</span></div>}</header>
    <div className="store-content"><section className="store-hero"><div><small><Sparkles size={14}/> متجر ATLAS</small><h1>لمستك، بطريقتك</h1><p>اكتشف عناصر تجميلية لحسابك، جهّز ما تملكه، وخصص نبذة ملفك.</p></div><div className="store-hero-art" aria-hidden="true"><WandSparkles size={42}/><i>✦</i></div></section>
    {auth.loading ? <div className="store-state"><LoaderCircle className="spin"/> جارٍ التحقق من جلسة Discord…</div> : !auth.session ? <section className="store-login"><MessageCircle size={24}/><div><b>سجّل الدخول لمتابعة المتجر</b><p>تحتاج إلى حساب Discord لعرض رصيدك ومخزونك والشراء.</p></div><button onClick={() => void login()} disabled={loginBusy}>{loginBusy ? "جارٍ فتح Discord…" : "تسجيل الدخول عبر Discord"}</button></section> : null}
    {(error || auth.error) && <div className="store-message is-error" role="alert">{error || auth.error}<button onClick={() => void load()} aria-label="إعادة المحاولة"><RefreshCw size={16}/></button></div>}{notice && <div className="store-message" role="status"><BadgeCheck size={17}/>{notice}</div>}
    {auth.session && <section className="store-welcome"><div className="store-user"><span><UserRound size={20}/></span><div><small>مرحباً بعودتك</small><b>{discordDisplayName(auth.session.user)}</b></div></div><div className="store-balance"><Coins size={21}/><div><small>رصيدك الحالي</small><b>{account ? Number(account.credits).toLocaleString("ar") : "—"} <small>رصيد</small></b></div></div></section>}
    <section className="store-section"><div className="store-section-title"><div><small>اختر ما يناسبك</small><h2><ShoppingBag size={21}/> المنتجات</h2></div><span>{catalog.products.length} عنصر</span></div><div className="store-categories"><button className={category === "all" ? "active" : ""} onClick={() => setCategory("all")}>الكل</button>{catalog.categories.map(c => <button key={c.id} className={category === c.id ? "active" : ""} onClick={() => setCategory(c.id)}>{c.name}</button>)}</div>
      {loading ? <div className="store-state"><LoaderCircle className="spin"/> جارٍ تحميل عناصر المتجر…</div> : shown.length ? <div className="store-products">{shown.map(p => { const owned = account?.inventory.some(i => i.product_id === p.id); const equipped = account?.equipped.some(i => i.product_id === p.id); return <article className="store-product" key={p.id}><div className="store-preview" style={{ "--preview-accent": safeColor(p.metadata?.color) } as React.CSSProperties}><span>{safeGlyph(p.metadata?.icon)}</span><small>{p.slot || "عنصر تجميلي"}</small><i/></div><div className="store-product-copy"><small>{catalog.categories.find(c => c.id === p.category_id)?.name || p.kind}</small><h3>{p.name}</h3><p>{p.description || "عنصر تجميلي لإضفاء طابعك الخاص."}</p><div><b><Coins size={15}/>{Number(p.price_credits).toLocaleString("ar")}</b>{owned && <span>{equipped ? "مجهّز" : "في المخزون"}</span>}</div></div>{auth.session && <button className="store-buy" disabled={!account || Boolean(busy) || Boolean(owned)} onClick={() => purchase(p)}>{busy === p.id ? "جارٍ الشراء…" : owned ? equipped ? "مجهّز" : "في المخزون" : account ? "شراء" : "بانتظار بيانات الرصيد"}</button>}</article>; })}</div> : <div className="store-empty"><Package size={26}/><b>لا توجد منتجات في هذه الفئة حالياً</b><p>تظهر العناصر المنشورة من المتجر هنا.</p></div>}</section>
    {account && <div className="store-lower"><section className="store-panel"><div className="store-section-title"><div><small>العناصر التي تملكها</small><h2><Package size={20}/> مخزوني</h2></div><span>{account.inventory.length} عنصر</span></div>{account.inventory.length ? <div className="store-inventory">{account.inventory.map(item => <article key={item.id}><span className="store-inventory-icon" style={{ "--preview-accent": safeColor(item.product.metadata?.color) } as React.CSSProperties}>{safeGlyph(item.product.metadata?.icon)}</span><div><b>{item.product.name}</b><small>الخانة: {item.product.slot}</small></div><button disabled={Boolean(busy)} onClick={() => equip(item)}>{busy === `equip-${item.id}` ? "جارٍ التجهيز…" : account.equipped.some(e => e.product_id === item.product_id) ? "مجهّز" : "تجهيز"}</button></article>)}</div> : <p className="store-muted">لم تشترِ عناصر بعد. منتجاتك الجديدة ستظهر هنا.</p>}{account.equipped.length > 0 && <div className="store-equipped"><b>العناصر المجهّزة</b>{account.equipped.map(item => <span key={item.slot}>{item.product.name} · {item.slot}<button disabled={Boolean(busy)} onClick={() => unequip(item)}>إلغاء التجهيز</button></span>)}</div>}</section>
      <div className="store-side"><form className="store-panel store-bio" onSubmit={saveBio}><div className="store-section-title"><div><small>مساحة تعبّر عنك</small><h2><UserRound size={19}/> نبذة الملف</h2></div></div><textarea value={bio} maxLength={240} onChange={e => setBio(e.target.value)} placeholder="اكتب نبذة قصيرة…"/><small>{bio.length}/240</small><button disabled={busy === "bio"}>{busy === "bio" ? "جارٍ الحفظ…" : "حفظ النبذة"}</button></form><form className="store-panel store-redeem" onSubmit={redeem}><div className="store-section-title"><div><small>قسائم ورصيد</small><h2><BadgeCheck size={19}/> استرداد كود</h2></div></div><label htmlFor="store-code">أدخل رمزك</label><input id="store-code" dir="ltr" autoComplete="off" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="ATLAS-…" required maxLength={64}/><button disabled={!code.trim() || busy === "code"}>{busy === "code" ? "جارٍ التحقق…" : "استرداد"}</button></form></div></div>}
    </div><footer className="store-footer">تُعالج عمليات الشراء والاسترداد بواسطة خادم ATLAS؛ تظهر حالة المنتج بعد تأكيد الخادم.</footer></main>;
}
