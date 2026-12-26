import { TabContext } from "@/components/GuildTabs";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, useContext } from "react";
import {
  Activity, AlertTriangle, Boxes, Bot, ChevronLeft, ClipboardList, Command, Gamepad2, Gift, Layers3, LayoutDashboard,
  MessageSquareText, Pencil, RefreshCw, RotateCcw, Save, Search, Settings2, ShieldCheck,
  Sparkles, Star, Ticket, Trophy, Users, WandSparkles, X,
  type LucideIcon,
} from "lucide-react";
import "@/styles/guildSettingsDraft.css";
import CommandManager from "@/components/CommandManager";
import MessageEditor from "@/components/MessageEditor";
import { DiscordSelect, discordKinds, type Resources } from "@/components/DiscordSelect";
import { atlasDashboardRequest, type DiscordSession } from "@/lib/atlasAuth";
import { IMAGE_FIELDS, RANGES, ImageField, RangeField } from "@/components/DraftControls";

type FieldKind = "text" | "number" | "textarea" | "select" | "toggle";
type FieldSpec = { id: string; label: string; kind?: FieldKind; hint?: string; options?: string[]; placeholder?: string };
type GroupSpec = { title: string; note?: string; fields: FieldSpec[] };
type SectionSpec = { id: string; label: string; icon: LucideIcon; description: string; groups: GroupSpec[] };
type DraftValues = Record<string, string | boolean>;
type PendingNavigation = { href?: string; back?: boolean; onConfirm?: () => void };

const f = (id: string, label: string, kind: FieldKind = "text", hint?: string, options?: string[], placeholder?: string): FieldSpec => ({ id, label, kind, hint, options, placeholder });
const g = (title: string, fields: FieldSpec[], note?: string): GroupSpec => ({ title, fields, note });
const sections: Array<{ group: string; items: SectionSpec[] }> = [
  { group: "الأساسيات", items: [
    { id: "settings", label: "إعدادات البوت", icon: Settings2, description: "الخيارات العامة وسلوك ATLAS ضمن السيرفر.", groups: [g("الإعدادات الأساسية", [f("prefix", "بادئة الأوامر", "text", "يمكن تركها فارغة إذا كانت الأوامر تفاعلية فقط.", undefined, "-"), f("managerRole", "رتبة إدارة البوت", "text", "اسم/معرّف الرتبة؛ لا يغيّر صلاحيات Discord."), f("language", "لغة الرسائل", "select", undefined, ["العربية", "الإنجليزية", "حسب لغة العضو"]), f("showcase", "إظهار السيرفر في الدليل", "toggle")]), g("وصول الإدارة", [f("adminRoles", "رتب الإدارة المسموحة", "textarea", "رتبة واحدة في كل سطر."), f("timezone", "المنطقة الزمنية", "select", undefined, ["Asia/Amman", "Asia/Jerusalem", "Asia/Riyadh", "Asia/Dubai", "Asia/Baghdad", "Africa/Cairo", "Africa/Casablanca", "UTC"])]) ] },
    { id: "commands", label: "الأوامر", icon: Command, description: "إدارة عرض الأوامر واختصاراتها المقترحة.", groups: [g("إدارة الأوامر", [f("search", "بحث عن أمر", "text", undefined, undefined, "مثال: تذكرة، حماية"), f("enabled", "إتاحة جميع الأوامر", "toggle"), f("aliases", "الاختصارات المقترحة", "textarea", "اختصار في كل سطر؛ لا تُسجل في البوت من هنا.")]) ] },
  ] },
  { group: "المجتمع", items: [
    { id: "welcome", label: "الترحيب والمغادرة", icon: MessageSquareText, description: "رسائل الدخول والمغادرة وخيارات بطاقات الترحيب.", groups: [g("ترحيب بالصورة", [f("imageEnabled", "تفعيل بطاقة الترحيب", "toggle"), f("channel", "قناة الترحيب", "text"), f("background", "رابط الخلفية", "text", "المقاس المقترح 1024 × 500."), f("message", "نص الترحيب", "textarea", "متغيرات مقترحة: {user} {username} {server} {membercount}"), f("avatarShape", "شكل الصورة", "select", undefined, ["دائري", "مربع بزوايا", "مربع"]), f("avatarX", "موضع الصورة X", "number"), f("avatarY", "موضع الصورة Y", "number")]), g("رسائل نصية ومغادرة", [f("textEnabled", "تفعيل الترحيب النصي", "toggle"), f("channels", "قنوات الترحيب", "textarea", "قناة واحدة في كل سطر."), f("departureChannel", "قناة المغادرة", "text"), f("departureMessage", "رسالة المغادرة", "textarea")]) ] },
    { id: "giveaways", label: "القيفاواي", icon: Gift, description: "نموذج إعداد الجوائز وشروط المشاركة.", groups: [g("إعداد القيفاواي", [f("prize", "الجائزة", "text"), f("channel", "القناة", "text"), f("winners", "عدد الفائزين", "number"), f("duration", "المدة", "number"), f("durationUnit", "وحدة المدة", "select", undefined, ["دقائق", "ساعات", "أيام"]), f("enabled", "تفعيل القيفاواي", "toggle")]), g("التخصيص والشروط", [f("title", "العنوان", "text"), f("description", "الوصف", "textarea"), f("image", "رابط الصورة", "text"), f("requiredRole", "رتبة مطلوبة", "text"), f("minInvites", "أقل عدد دعوات", "number"), f("bonusRoles", "رتب فرص إضافية", "textarea")]) ] },
    { id: "levels", label: "المكافآت واللفلات", icon: Trophy, description: "خيارات XP الكتابي والصوتي وإعلانات الترقية.", groups: [g("نظام XP", [f("enabled", "تفعيل نظام اللفلات", "toggle"), f("xpMin", "أدنى XP للرسالة", "number"), f("xpMax", "أعلى XP للرسالة", "number"), f("cooldown", "الانتظار بين الرسائل (ثانية)", "number"), f("voiceXp", "XP للفويس بالدقيقة", "number"), f("voiceCompany", "اشتراط وجود عضو آخر بالفويس", "toggle")]), g("الإعلانات والمكافآت", [f("announce", "طريقة إعلان الترقية", "select", undefined, ["نفس القناة", "قناة محددة", "خاص", "إيقاف"]), f("announceChannel", "قناة الإعلان", "text"), f("announceMessage", "رسالة الترقية", "textarea", "متغيرات: {user} و{level}."), f("rewardRoles", "رتب المكافآت والمستوى", "textarea"), f("keepRoles", "الإبقاء على الرتب السابقة", "toggle"), f("excludeChannels", "قنوات مستثناة", "textarea")]) ] },
    { id: "invites", label: "الدعوات والعجلة", icon: RefreshCw, description: "تتبع الدعوات وخيارات نقاط العجلة.", groups: [g("تتبع الدعوات", [f("enabled", "تفعيل التتبع", "toggle"), f("logChannel", "قناة السجل", "text"), f("minimumAge", "أقل عمر للحساب (أيام)", "number"), f("stayHours", "مدة البقاء قبل احتساب النقطة", "number")]), g("العجلة", [f("wheelEnabled", "تفعيل العجلة", "toggle"), f("wheelImage", "رابط صورة العجلة", "text"), f("prizes", "الجوائز والاحتمالات", "textarea")]) ] },
    { id: "roles", label: "الرتب بالأزرار", icon: Layers3, description: "تصميم قوائم اختيار الرتب للأعضاء.", groups: [g("لوحة الرتب", [f("style", "نوع القائمة", "select", undefined, ["أزرار", "قائمة منسدلة"]), f("title", "عنوان اللوحة", "text"), f("description", "الوصف", "textarea"), f("items", "الخيارات (اسم | رتبة | إيموجي)", "textarea")]) ] },
    { id: "responses", label: "الردود التلقائية", icon: MessageSquareText, description: "قواعد ردود واقتراحات وآراء المجتمع.", groups: [g("الردود", [f("enabled", "تفعيل الردود التلقائية", "toggle"), f("rules", "الكلمة ← الرد", "textarea", "قاعدة واحدة في كل سطر."), f("channels", "القنوات المسموحة", "textarea")]), g("الاقتراحات والآراء", [f("suggestions", "تفعيل الاقتراحات", "toggle"), f("suggestionChannel", "قناة الاقتراحات", "text"), f("reviewChannel", "قناة قرارات الإدارة", "text"), f("reviewRoles", "رتب المراجعين", "textarea"), f("anonymous", "اقتراحات مجهولة", "toggle"), f("cooldown", "مدة الانتظار (ثانية)", "number")]) ] },
    { id: "community", label: "المجتمع والألعاب", icon: Gamepad2, description: "أفكار لألعاب Discord وأدوات المجتمع.", groups: [g("الألعاب", [f("enabled", "تشغيل الألعاب", "toggle"), f("channels", "الرومات المسموحة", "textarea"), f("starterRoles", "رتب السماح بالبدء", "textarea"), f("cooldown", "مدة الانتظار", "number"), f("gameList", "الألعاب المقترحة", "textarea", "مثل: XO، أسئلة، كلمات، مافيا.")]), g("أدوات المجتمع", [f("weeklyNight", "سهرة ألعاب أسبوعية", "toggle"), f("temporaryVoice", "الروم الصوتي المؤقت", "text"), f("newMemberRadar", "رادار الأعضاء الجدد", "toggle"), f("youtube", "تنبيهات يوتيوب", "toggle"), f("reminders", "تذكيرات المجتمع", "toggle")]) ] },
    { id: "extras", label: "إضافات", icon: Boxes, description: "أعياد الميلاد ولوحة النجوم والبلاغات والرسائل الثابتة.", groups: [g("أعياد الميلاد والنجوم", [f("birthdays", "تهنئة أعياد الميلاد", "toggle"), f("birthdayChannel", "قناة التهنئة", "text"), f("birthdayMessage", "رسالة التهنئة", "textarea"), f("starboard", "تفعيل لوحة النجوم", "toggle"), f("starChannel", "قناة لوحة النجوم", "text"), f("starThreshold", "الحد الأدنى للتفاعلات", "number")]), g("البلاغات والعدادات", [f("reportChannel", "قناة البلاغات الخاصة", "text"), f("reportRole", "رتبة منشن الإدارة", "text"), f("counters", "العدادات (نوع | قناة)", "textarea"), f("persistentMessages", "الرسائل الثابتة", "textarea")]) ] },
  ] },
  { group: "الحراسة", items: [
    { id: "moderation", label: "الحماية والإشراف", icon: ShieldCheck, description: "إعدادات AutoMod والتحقق والحماية المقترحة.", groups: [g("AutoMod", [f("enabled", "تفعيل AutoMod", "toggle"), f("logChannel", "قناة سجل الإشراف", "text"), f("bannedWords", "الكلمات المحظورة", "textarea"), f("wordAction", "إجراء الكلمات", "select", undefined, ["حذف", "حذف وإسكات", "طرد", "حظر"]), f("invites", "منع روابط دعوات Discord", "toggle"), f("links", "منع الروابط غير المسموحة", "toggle"), f("allowedDomains", "النطاقات المسموحة", "textarea"), f("mentionLimit", "حد المنشن", "number")]), g("التحقق والحماية", [f("verification", "تفعيل التحقق", "toggle"), f("verificationMode", "طريقة التحقق", "select", undefined, ["زر", "صورة تحقق"]), f("verificationChannel", "قناة التحقق", "text"), f("verifiedRole", "الرتبة بعد التحقق", "text"), f("antiRaid", "Anti-Raid", "toggle"), f("antiNuke", "Anti-Nuke", "toggle"), f("excluded", "قنوات ورتب مستثناة", "textarea")]) ] },
    { id: "tickets", label: "التذاكر", icon: Ticket, description: "إعداد لوحات الدعم والأقسام والنماذج.", groups: [g("لوحة الدعم", [f("category", "تصنيف التذاكر", "text"), f("logChannel", "قناة السجلات", "text"), f("supportRoles", "رتب فريق الدعم", "textarea"), f("openLimit", "حد التذاكر لكل عضو", "number"), f("title", "عنوان اللوحة", "text"), f("banner", "رابط البانر", "text"), f("rules", "قواعد فتح التذكرة", "textarea")]), g("الأقسام والنماذج", [f("sections", "الأقسام (اسم | وصف | إيموجي)", "textarea"), f("questions", "أسئلة قبل الفتح", "textarea"), f("autoClose", "الإغلاق التلقائي", "toggle"), f("rating", "طلب تقييم بعد الإغلاق", "toggle")]) ] },
    { id: "applications", label: "تقديم الإدارة", icon: Users, description: "إعدادات تقديمات الفريق ومراجعة الطلبات.", groups: [g("التقديمات", [f("enabled", "تشغيل التقديم", "toggle"), f("reviewRoom", "غرفة استقبال الطلبات", "text"), f("reviewerRoles", "رتب المراجعين", "textarea"), f("title", "عنوان اللوحة", "text"), f("description", "وصف اللوحة", "textarea"), f("positions", "المناصب والأسئلة", "textarea")]) ] },
    { id: "assistant", label: "المساعد الذكي", icon: Sparkles, description: "إعداد شخصية المساعد وقنوات الرد؛ يتطلب تطبيقها ربطًا آمنًا مع البوت والنموذج.", groups: [g("شخصية المساعد", [f("enabled", "تشغيل المساعد", "toggle"), f("name", "الاسم", "text"), f("dialect", "اللهجة", "select", undefined, ["فصحى مبسطة", "شامي", "خليجي", "مصري"]), f("instructions", "تعليمات وقوانين السيرفر", "textarea")]), g("القنوات والصلاحيات", [f("channels", "قنوات الرد", "textarea"), f("escalationRole", "رتبة التحويل للإدارة", "text"), f("allowedRoles", "الرتب المسموح لها", "textarea"), f("facts", "معلومات قاعدة المعرفة", "textarea")]) ] },
    { id: "logs", label: "السجلات", icon: ClipboardList, description: "توزيع أحداث Discord على قنوات السجل.", groups: [g("تنظيم السجلات", [f("layout", "طريقة التوزيع", "select", undefined, ["قناة لكل نوع", "قناة لكل قسم", "قناة واحدة"]), f("category", "فئة السجلات", "text"), f("memberLogs", "قناة دخول وخروج الأعضاء", "text"), f("messageLogs", "قناة الرسائل", "text"), f("moderationLogs", "قناة العقوبات والحماية", "text"), f("serverLogs", "قناة تغييرات السيرفر", "text"), f("voiceLogs", "قناة تغييرات الصوت", "text")]) ] },
    { id: "staff", label: "تقرير الإدارة", icon: Activity, description: "مؤشرات الأداء تُعرض بعد وجود تكامل وبيانات حقيقية فقط.", groups: [g("إعداد التقرير", [f("period", "الفترة", "select", undefined, ["7 أيام", "30 يومًا", "هذا الشهر"]), f("staffRoles", "رتب الإدارة المحتسبة", "textarea"), f("includeTickets", "احتساب التذاكر", "toggle"), f("includeRatings", "احتساب التقييمات", "toggle"), f("includeVoice", "احتساب نشاط الصوت", "toggle")]) ] },
  ] },
  { group: "البوت", items: [
    { id: "embeds", label: "صانع الرسائل", icon: Pencil, description: "تحرير شكل رسالة غني ومعاينتها قبل إرسالها يدويًا.", groups: [g("محتوى الرسالة", [f("channel", "القناة", "text"), f("title", "العنوان", "text"), f("color", "لون التضمين", "text", undefined, undefined, "#c9a85b"), f("description", "الوصف", "textarea"), f("image", "رابط الصورة", "text"), f("footer", "تذييل الرسالة", "text"), f("link", "زر رابط (اسم | رابط)", "text")]), g("الجدولة", [f("sendAt", "موعد الإرسال", "text"), f("repeatHours", "التكرار بالساعات", "number"), f("senderName", "اسم المرسل", "text")]) ] },
    { id: "customization", label: "التخصيص", icon: WandSparkles, description: "خيارات مظهر ATLAS التي ستحتاج API البوت حتى تُطبّق.", groups: [g("مظهر البوت", [f("theme", "الثيم", "select", undefined, ["ATLAS الداكن", "ذهبي", "أزرق", "مخصص"]), f("botName", "الاسم داخل السيرفر", "text"), f("bio", "النبذة", "textarea"), f("avatar", "رابط الصورة", "text"), f("banner", "رابط البانر", "text")]), g("الإيموجيات", [f("emojiOverrides", "اسم الإيموجي = كود Discord", "textarea")]) ] },
    { id: "premium", label: "الاشتراك والمزايا", icon: Star, description: "إعدادات الخطط الفعلية تُدار من صفحة الاشتراك.", groups: [g("الخطة", [f("plan", "خطة العرض", "select", undefined, ["Free", "Pro", "Pro Max", "Poster"]), f("code", "رمز الاشتراك", "text", "استرداد الكود متاح من زر استرداد الكود أعلى الصفحة.")]), g("ملاحظات الاستحقاقات", [f("features", "المزايا المطلوبة", "textarea", "تُحدد المزايا الحقيقية من نظام الخطط في ATLAS.")]) ] },
  ] },
];

const allSections = sections.flatMap((group) => group.items);
export const PAGE_OPTIONS = allSections.map(({ id, label }) => ({ id, label }));
const defaults: DraftValues = Object.fromEntries(allSections.flatMap((section) => section.groups.flatMap((group) => group.fields.map((field) => [`${section.id}.${field.id}`, field.kind === "toggle" ? false : ""] as const))));
function parseDraft(raw: string | null): DraftValues { try { const value = raw ? JSON.parse(raw) : {}; return value && typeof value === "object" && !Array.isArray(value) ? value as DraftValues : {}; } catch { return {}; } }
function readDraft(storageKey: string): DraftValues { try { return { ...defaults, ...parseDraft(localStorage.getItem(storageKey)) }; } catch { return { ...defaults }; } }

export default function GuildSettingsDraft({ session, guildId, guildName, accountId }: { guildId: string; guildName: string; accountId: string; session: DiscordSession }) {
  const [resources, setResources] = useState<Resources | null>(null);
  const [resourceError, setResourceError] = useState("");
  useEffect(() => {
    let alive = true;
    atlasDashboardRequest<Resources>(`/api/atlas/dashboard/guilds/${guildId}/resources`, session)
      .then((r) => { if (alive) { setResources(r); setResourceError(""); } })
      .catch((e) => { if (alive) setResourceError(e instanceof Error ? e.message : "تعذر التحميل"); });
    return () => { alive = false; };
  }, [guildId, session]);
  const storageKey = `atlas-server-settings-draft:${accountId}:${guildId}`;
  const [sectionId, setSectionId] = useState("overview");
  const { jump } = useContext(TabContext);
  const [handledJump, setHandledJump] = useState(jump.n);
  if (jump.n !== handledJump) {
    setHandledJump(jump.n);
    if (jump.section) setSectionId(jump.section);
  }
  const [values, setValues] = useState<DraftValues>(() => readDraft(storageKey));
  const [saved, setSaved] = useState<DraftValues>(() => readDraft(storageKey));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [pendingNavigation, setPendingNavigation] = useState<PendingNavigation | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const leavingRef = useRef(false);

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(saved), [values, saved]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { if (leavingRef.current) return; event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const priorState = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    const guardState = { ...priorState, atlasUnsavedChangesGuard: true };
    window.history.pushState(guardState, "", currentUrl);
    const blockExternalExit = (event: Event) => {
      const exitEvent = event as CustomEvent<() => void>;
      event.preventDefault();
      setPendingNavigation({ onConfirm: exitEvent.detail });
    };
    const blockLinkNavigation = (event: MouseEvent) => {
      if (leavingRef.current || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download")) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.href === window.location.href) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setPendingNavigation({ href: destination.href });
    };
    const blockHistoryBack = () => {
      if (leavingRef.current) return;
      window.history.pushState(guardState, "", currentUrl);
      setPendingNavigation({ back: true });
    };
    document.addEventListener("click", blockLinkNavigation, true);
    window.addEventListener("popstate", blockHistoryBack);
    window.addEventListener("atlas:before-exit", blockExternalExit);
    return () => {
      document.removeEventListener("click", blockLinkNavigation, true);
      window.removeEventListener("popstate", blockHistoryBack);
      window.removeEventListener("atlas:before-exit", blockExternalExit);
      if (!leavingRef.current && `${window.location.pathname}${window.location.search}${window.location.hash}` === currentUrl) window.history.back();
    };
  }, [dirty]);

  const current = allSections.find((section) => section.id === sectionId) || allSections[0];
  const isOverview = sectionId === "overview";
  const filtered = sections.map((category) => ({ ...category, items: category.items.filter((item) => !search.trim() || item.label.includes(search.trim()) || item.description.includes(search.trim())) })).filter((category) => category.items.length);
  const update = (field: FieldSpec, event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const value = field.kind === "toggle" ? (event.target as HTMLInputElement).checked : event.target.value;
    setValues((before) => ({ ...before, [`${sectionId}.${field.id}`]: value }));
  };
  const choose = (id: string) => { setSectionId(id); setMobileOpen(false); };
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 3200); };
  const save = () => { try { localStorage.setItem(storageKey, JSON.stringify(values)); setSaved({ ...values }); notify("تم الحفظ على هذا الجهاز فقط؛ لم تُرسل الإعدادات إلى البوت."); return true; } catch { notify("تعذر الحفظ على هذا الجهاز. تحقق من مساحة التخزين المتاحة."); return false; } };
  const resetUnsavedChanges = () => { setValues({ ...saved }); setConfirmReset(false); notify("أُعيدت التغييرات غير المحفوظة إلى آخر نسخة محفوظة على هذا الجهاز."); };
  const resolveNavigation = (choice: "save" | "discard") => {
    if (!pendingNavigation) return;
    if (choice === "save" && !save()) return;
    const destination = pendingNavigation;
    if (choice === "discard") setValues({ ...saved });
    leavingRef.current = true;
    setPendingNavigation(null);
    if (destination.onConfirm) destination.onConfirm();
    else if (destination.href) window.location.assign(destination.href);
    else if (destination.back) window.history.go(-2);
  };

  return <section className="atlas-server-panel" aria-label={`إعدادات ${guildName}`}>
    <div className="atlas-server-panel-intro"><div className="atlas-server-panel-mark"><Bot size={21}/></div><div><span>إدارة السيرفر</span><h2>إعدادات السيرفر</h2><p>تُحفظ التغييرات على هذا الجهاز فقط، ولا تُرسل إلى بوت ATLAS أو Discord.</p></div><span className="atlas-local-save-badge">حفظ محلي</span></div>
    <div className="atlas-server-workspace">
      <button className="atlas-draft-mobile-toggle" type="button" onClick={() => setMobileOpen((open) => !open)}>{mobileOpen ? <X size={17}/> : <Settings2 size={17}/>} {current.label}</button>
      <aside className={`atlas-draft-sidebar${mobileOpen ? " is-open" : ""}`}>
        <label className="atlas-draft-search"><Search size={15}/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث عن قسم" aria-label="ابحث عن قسم"/></label>
        <button className={`atlas-draft-home${isOverview ? " active" : ""}`} type="button" onClick={() => choose("overview")}><LayoutDashboard size={16}/><span>نظرة عامة</span></button>
        {filtered.map((category) => <div className="atlas-draft-nav-group" key={category.group}><small>{category.group}</small>{category.items.map((item) => { const Icon = item.icon; return <button key={item.id} className={item.id === sectionId ? "active" : ""} onClick={() => choose(item.id)}><Icon size={16}/><span>{item.label}</span></button>; })}</div>)}
        <div className="atlas-draft-sidebar-note"><ShieldCheck size={15}/><span>الدخول لهذه الصفحة تحقق مسبقًا من المالك/Administrator ووجود البوت في السيرفر.</span></div>
      </aside>
      <div className="atlas-draft-content">
        {isOverview ? <>
          <header className="atlas-draft-overview-hero"><div><span>لوحة السيرفر</span><h2>{guildName}</h2><p>اختر نظامًا من القائمة الجانبية لعرض إعداداته.</p></div><div className="atlas-draft-overview-mark"><Bot size={31}/><small>ATLAS</small></div></header>
          <div className="atlas-draft-overview-stats"><div><b>{allSections.length}</b><span>نظامًا في القائمة</span></div><div><b>{allSections.reduce((sum, item) => sum + item.groups.reduce((groupSum, group) => groupSum + group.fields.length, 0), 0)}</b><span>حقلًا متاحًا</span></div><div><b>{Object.values(saved).filter((value) => value !== "" && value !== false).length}</b><span>قيمة محفوظة محليًا</span></div></div>
          <div className="atlas-draft-overview-title"><div><small>الأقسام</small><h3>أنظمة السيرفر</h3></div><span><i/> الإعدادات على هذا الجهاز</span></div>
          <div className="atlas-system-grid">{allSections.map((item) => { const Icon = item.icon; const fieldCount = item.groups.reduce((sum, group) => sum + group.fields.length, 0); const configuredCount = item.groups.flatMap((group) => group.fields).filter((field) => { const value = saved[`${item.id}.${field.id}`]; return value !== "" && value !== false && value !== undefined; }).length; return <button className="atlas-system-tile atlas-glare-hover" type="button" key={item.id} onClick={() => choose(item.id)}><span className="atlas-system-icon"><Icon size={20}/></span><span className="atlas-system-copy"><b>{item.label}</b><small>{configuredCount ? `${configuredCount} قيمة محفوظة محليًا` : `${fieldCount} إعدادًا`}</small></span><span className="atlas-system-state">محلي</span><span className="atlas-system-open">فتح الإعدادات <ChevronLeft size={14}/></span></button>; })}</div>
        </> : <>
        <header className="atlas-draft-heading"><div><span>إعدادات السيرفر</span><h3>{current.label}</h3><p>{current.description}</p></div><div className="atlas-draft-heading-actions"><button type="button" onClick={() => choose("overview")}><LayoutDashboard size={15}/> كل الأنظمة</button></div></header>
        {sectionId === "commands" && <CommandManager guildId={guildId} session={session}/>}
        <div className="atlas-draft-groups" hidden={sectionId === "commands"}>{current.groups.map((group) => <section className="atlas-draft-card" key={group.title}><div className="atlas-draft-card-title"><h4>{group.title}</h4>{group.note && <p>{group.note}</p>}</div><div className="atlas-draft-fields">{group.fields.map((field) => {
          const key = `${sectionId}.${field.id}`; const value = values[key] ?? (field.kind === "toggle" ? false : "");
          if (field.kind === "toggle") return <label className="atlas-draft-toggle" key={field.id}><span><b>{field.label}</b>{field.hint && <small>{field.hint}</small>}</span><input type="checkbox" checked={Boolean(value)} onChange={(event) => update(field, event)}/><i aria-hidden="true"/></label>;
          const common = { id: `draft-${field.id}`, value: String(value), onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => update(field, event), placeholder: field.placeholder || "أدخل قيمة…" };
          const set = (next: string) => update(field, { target: { value: next } } as ChangeEvent<HTMLInputElement>);
          const kinds = !field.kind || field.kind === "text" || field.kind === "textarea" ? discordKinds(field.id, field.label) : null;
          if (kinds) return <DiscordSelect key={key} label={field.label} value={String(value)} multiple={field.kind === "textarea"} kinds={kinds} data={resources} error={resourceError} onChange={set}/>;
          if (field.kind === "textarea" || ((!field.kind || field.kind === "text") && /رسالة|وصف|عنوان|اسم|نص/.test(field.label))) return <MessageEditor key={key} label={field.label} value={String(value)} emojis={resources?.emojis} onChange={set}/>;
          if (IMAGE_FIELDS.has(field.id)) return <ImageField key={key} label={field.label} hint={field.hint} value={String(value)} onChange={set}/>;
          if (field.kind === "number" && RANGES[field.id]) return <RangeField key={key} label={field.label} hint={field.hint} value={String(value)} onChange={set} range={RANGES[field.id]}/>;
          return <label className="atlas-draft-field" htmlFor={common.id} key={field.id}><span>{field.label}</span>{field.kind === "select" ? <select {...common}><option value="">اختر قيمة</option>{[...(field.options || []), ...(value && !field.options?.includes(String(value)) ? [String(value)] : [])].map((option) => <option key={option} value={option}>{option}</option>)}</select> : <input {...common} type={field.kind === "number" ? "number" : "text"}/>}{field.hint && <small>{field.hint}</small>}</label>;
        })}</div></section>)}</div>
        </>}
      </div>
    </div>
    {dirty && <div className="atlas-draft-savebar" role="region" aria-label="تغييرات غير محفوظة"><span><i/> توجد تغييرات غير محفوظة</span><div className="atlas-draft-save-actions"><button className="atlas-draft-reset-button" type="button" onClick={() => setConfirmReset(true)}><RotateCcw size={15}/> إعادة تعيين</button><button type="button" onClick={save}><Save size={16}/> حفظ</button></div></div>}
    {toast && <div className="atlas-draft-toast" role="status">{toast}</div>}
    {confirmReset && <div className="atlas-draft-dialog-backdrop"><section className="atlas-draft-dialog" role="alertdialog" aria-modal="true" aria-labelledby="atlas-reset-title"><span className="atlas-draft-dialog-icon"><RotateCcw size={20}/></span><h3 id="atlas-reset-title">إعادة تعيين التغييرات؟</h3><p>سيتم تجاهل التعديلات غير المحفوظة والعودة إلى آخر نسخة محفوظة على هذا الجهاز.</p><div className="atlas-draft-dialog-actions"><button type="button" onClick={() => setConfirmReset(false)}>إلغاء</button><button className="danger" type="button" onClick={resetUnsavedChanges}>إعادة تعيين</button></div></section></div>}
    {pendingNavigation && <div className="atlas-draft-dialog-backdrop"><section className="atlas-draft-dialog" role="alertdialog" aria-modal="true" aria-labelledby="atlas-leave-title"><span className="atlas-draft-dialog-icon warning"><AlertTriangle size={21}/></span><button className="atlas-draft-dialog-close" type="button" aria-label="البقاء في الصفحة" onClick={() => setPendingNavigation(null)}><X size={18}/></button><h3 id="atlas-leave-title">لديك تغييرات غير محفوظة</h3><p>لن تغادر الصفحة قبل اختيار حفظ التغييرات أو تجاهلها. إغلاق التبويب أو تحديثه يخضع أيضًا لتنبيه المتصفح.</p><div className="atlas-draft-dialog-actions leave"><button type="button" onClick={() => setPendingNavigation(null)}>البقاء هنا</button><button className="danger" type="button" onClick={() => resolveNavigation("discard")}>مغادرة دون حفظ</button><button className="primary" type="button" onClick={() => resolveNavigation("save")}><Save size={15}/> حفظ ومغادرة</button></div></section></div>}
  </section>;
}
