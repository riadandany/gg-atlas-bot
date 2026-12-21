import { themeConfig } from "./themeConfig";

/**
 * Kin — Arabic (ar / RTL) edition.
 * All visible copy, labels, datasets and modal strings live here.
 * Locale: `lang="ar"`, `dir="rtl"`; Western digits are kept for the OS-style clock,
 * counters and keyboard shortcuts.
 */

export type MemoryRangeKey = "Day" | "Week" | "Month";

export type ModalId = "access" | "signin" | "status";

export interface BarDataset {
  values: readonly number[];
  axis: readonly string[];
  now: number;
  keptCount: number;
  forgottenCount: number;
}

export interface ShortcutChip {
  label: string;
  kbd?: string;
}

export interface GalleryCardItem {
  id: "people" | "places";
  className: string;
  src: string;
  alt: string;
  caption: string;
  count: string;
  at: number;
  drift: number;
}

export interface StatusSubsystem {
  name: string;
  state: string;
  detail: string;
  tone: "live" | "lavender" | "quiet";
}

export const siteConfig = {
  locale: {
    lang: "ar",
    dir: "rtl" as "ltr" | "rtl",
    clockLocale: "en-GB",
    numberLocale: "en-US",
  },
  meta: {
    title: "ATLAS — عالم أكثر تنظيمًا",
    description:
      "ATLAS Bot — رفيق سيرفرك الذكي، بهوية عربية وتجربة مصممة لمجتمعات Discord.",
    brandName: "ATLAS Bot",
  },
  header: {
    homeLabel: "Kin OS — العودة إلى الأعلى",
    statusLabel: "Kin يستمع",
    statusAriaLabel: "Kin يستمع — عرض حالة النظام",
    navLabel: "الأقسام",
    osLinkLabel: "إطار النظام",
    mobileMenuLabel: "فتح قائمة التنقل",
    mobileMenuCloseLabel: "إغلاق قائمة التنقل",
    navLinks: [
      { id: "status", label: "الحالة", href: "#status", action: "modal" as const, modal: "status" as ModalId },
      { id: "agents", label: "الوكلاء", href: "#agents", action: "scroll" as const },
      { id: "memory", label: "الذاكرة", href: "#memory", action: "scroll" as const },
    ],
    signInLabel: "تسجيل الدخول",
    signInHref: "#signin",
    ctaLabel: "انضم إلى قائمة الانتظار",
    ctaHref: "#access",
  },
  hero: {
    srHeading: "مرحبًا، أنا Kin",
    pixelTitleLines: ["مرحبًا،", "أنا Kin"] as const,
    badge: "نسخة تجريبية خاصة",
    meta: "Kin OS 0.9 · ذاكرة على الجهاز",
    leadLine1: "Kin هو نظام التشغيل",
    leadLine2: "الذي يراك.",
    leadSecondary: "يسألك قبل أن يتصرف.",
  },
  os: {
    srHeading: "كل ما حولك، في مكان هادئ واحد.",
    frameBadge: "Kin OS",
    frameTitlePrimary: "كل ما حولك،",
    frameTitleSecondary: "في مكان هادئ واحد.",
    gallery: [
      {
        id: "people",
        className: "ow--img-b",
        src: themeConfig.assets.galleryPeopleUrl,
        alt: "دراسة بورتريه محفوظة في معرض الأشخاص",
        caption: "الأشخاص",
        count: "4",
        at: 0.42,
        drift: 12,
      },
      {
        id: "places",
        className: "ow--img-c",
        src: themeConfig.assets.galleryPlacesUrl,
        alt: "منظر جدول جبلي محفوظ في معرض الأماكن",
        caption: "أماكن",
        count: "9",
        at: 0.48,
        drift: 16,
      },
    ] satisfies readonly GalleryCardItem[],
    addImageLabel: "إضافة صورة",
    toolbarChips: [
      { label: "لخّص", kbd: "⌘S" },
      { label: "أعد الصياغة", kbd: "⌘R" },
      { label: "لاحقًا", kbd: "L" },
    ] satisfies readonly ShortcutChip[],
    focusChart: {
      title: "تركيز هذا الأسبوع",
      delta: "+12%",
      bars: [46, 62, 34, 28, 74, 58, 66] as readonly number[],
      nowIndex: 6,
      axisStart: "الخميس",
      axisEnd: "الآن",
    },
    composer: {
      placeholder: "اسأل Kin أي شيء…",
      typedPrompt:
        "انقل موعدي مع آنا الساعة 3 مساءً إلى الجمعة، وأخبرها بسبب التغيير.",
      chips: ["صورة", "ملف"] as readonly string[],
    },
    toastText: "تم. حصلت آنا على الموعد الجديد.",
  },
  memory: {
    badge: "على الجهاز",
    eyebrow: "الذاكرة",
    titlePrimary: "Kin يتذكّر، لتتفرّغ أنت.",
    titleSecondary: "وكل ما يحفظه يبقى على جهازك.",
    body: "الأشخاص والأماكن والوعود التي تتمنى أن يتذكّرها صديق، محفوظة حيث لا يصل إليها أحد سواك.",
    chips: [
      { label: "الأشخاص" },
      { label: "الأماكن" },
      { label: "الوعود" },
      { label: "التفضيلات" },
    ] satisfies readonly ShortcutChip[],
    rememberedPanel: {
      title: "المحفوظ",
      rangeAriaLabel: "النطاق الزمني",
      defaultRange: "Week" as MemoryRangeKey,
      ranges: ["Day", "Week", "Month"] as readonly MemoryRangeKey[],
      rangeLabels: {
        Day: "يوم",
        Week: "أسبوع",
        Month: "شهر",
      } satisfies Record<MemoryRangeKey, string>,
      nowLabel: "الآن",
      keptSuffix: "لحظة محفوظة",
      forgottenSuffix: "نُسيت بطلبك",
      datasets: {
        Day: {
          values: [14, 22, 46, 38, 18, 26, 58, 44, 30, 62, 40, 72],
          axis: ["8 ص", "10 ص", "12 م", "2 م", "4 م", "الآن"],
          now: 11,
          keptCount: 48,
          forgottenCount: 9,
        },
        Week: {
          values: [48, 62, 30, 24, 70, 56, 66],
          axis: ["الخميس", "الجمعة", "السبت", "الأحد", "الاثنين", "الثلاثاء", "الآن"],
          now: 6,
          keptCount: 1204,
          forgottenCount: 312,
        },
        Month: {
          values: [
            34, 52, 28, 61, 44, 22, 57, 70, 38, 26, 49, 63, 31, 55, 72,
            40, 24, 58, 66, 35, 47, 69, 29, 53, 74, 42, 36, 60, 51, 68,
          ],
          axis: ["22 سبتمبر", "29 سبتمبر", "6 أكتوبر", "13 أكتوبر", "الآن"],
          now: 29,
          keptCount: 4892,
          forgottenCount: 1140,
        },
      } satisfies Record<MemoryRangeKey, BarDataset>,
    },
    storagePanel: {
      title: "أين تُحفظ",
      badge: "مشفّرة",
      devicePercent: 100,
      deviceLabel: "على هذا الجهاز · 100%",
      cloudLabel: "السحابة · 0%",
      chips: [
        { label: "احذفها متى شئت", kbd: "⌘⌫" },
        { label: "تصدير", kbd: "⌘E" },
      ] satisfies readonly ShortcutChip[],
    },
  },
  agents: {
    badge: "نشط",
    eyebrow: "الوكلاء",
    titlePrimary: "يعمل نيابةً عنك.",
    titleSecondary: "ويسألك قبل أن يفعل.",
    body: "يتولّى الوكلاء الأعمال الشاقة، من البريد إلى التقويم إلى المهام اليومية، ويتوقفون عند كل ما يحتاج قرارك أنت.",
    chips: [
      { label: "اسأل Kin", kbd: "⌘K" },
      { label: "لخّص", kbd: "⌘S" },
      { label: "لاحقًا", kbd: "L" },
    ] satisfies readonly ShortcutChip[],
    timeSavedPanel: {
      title: "الوقت الموفَّر اليوم",
      minutesCount: 134,
      initialFormatted: "2 س 14 د",
      hmUnits: { hours: "س", minutes: "د" },
      values: [
        10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 84, 10, 10, 10, 10, 24,
        24, 24, 66, 40, 10, 10, 10, 52, 10, 92, 30, 10, 10, 48, 64,
      ] as readonly number[],
      axis: ["6 ص", "8 ص", "10 ص", "12 م", "2 م", "الآن"] as readonly string[],
      nowLabel: "الآن",
      now: 30,
      handledCount: 3240,
      noteSuffix: "مُنجزة هذا الأسبوع · 3 بانتظارك",
    },
    goldenTimePanel: {
      title: "الوقت الذهبي",
      badge: "يحتاجك · 3",
      percentCount: 78,
      statLabel: "أُنجز بينما كنت مركّزًا",
      totalTicks: 48,
      litTicks: 37,
      note: "22% احتاجت إليك · تنتظرك الساعة 9:30",
    },
  },
  modals: {
    demoNoticeBadge: "عرض تفاعلي",
    closeLabel: "إغلاق النافذة",
    access: {
      title: "اطلب الوصول إلى النسخة التجريبية الخاصة",
      subtitle: "يصل Kin OS 0.9 على دفعات هادئة، بعد التحقق من جهازك.",
      demoDisclaimer:
        "عرض تفاعلي فقط — لا يُرسَل أي شيء أو يُخزَّن أو يُشترَك فيه.",
      emailLabel: "البريد الإلكتروني للعمل أو للاستخدام الشخصي",
      emailPlaceholder: "you@domain.example",
      focusLabel: "ما أول ما ينبغي أن يساعدك Kin في حمايته؟",
      focusOptions: [
        "التقويم والوعود",
        "فرز البريد الوارد",
        "ذاكرة خاصة على الجهاز",
      ] as readonly string[],
      submitLabel: "اعرض بطاقة قائمة الانتظار",
      confirmedTitle: "تم حجز بطاقة العرض",
      confirmedBody:
        "مركزك المحاكى رقم 4,182 في قائمة انتظار النسخة التجريبية Kin OS 0.9. لم يُرسَل أي بريد أو يُحفظ.",
      resetLabel: "جرّب إدخالًا آخر",
      doneLabel: "تم",
    },
    signin: {
      title: "تسجيل الدخول إلى Kin OS",
      subtitle: "افتح حافظتك المحلية بمفتاح مرور أو مفتاح الجهاز.",
      demoDisclaimer:
        "عرض تفاعلي فقط — لا يجري أي تحقق حقيقي ولا أي بحث عن حساب.",
      handleLabel: "معرّف الجهاز أو البريد الإلكتروني",
      handlePlaceholder: "kin.local · alex",
      passkeyLabel: "حاكِ فتح المفتاح",
      unlockedTitle: "فُتحت الحافظة المحلية (عرض)",
      unlockedBody:
        "جلسة محلية محاكاة نشطة لعلامة تبويب المعاينة هذه فقط. لم تُصدَر أي رموز سحابية.",
      enclaveMeta: "بصمة المفتاح · 9F4A·C8E2 · على الجهاز فقط",
      lockLabel: "اقفل جلسة العرض",
      continueLabel: "واصل الاستكشاف",
    },
    status: {
      title: "حالة النظام",
      subtitle: "قياسات وقت التشغيل والعرض لنظام Kin OS 0.9 المحلي.",
      demoDisclaimer:
        "عرض تفاعلي — قياسات نظام محاكاة محليًا مع حالة عارض المتصفح الفعلية.",
      jumpHeading: "انتقل إلى قسم",
      jumpLinks: [
        { label: "الأعلى · الواجهة", href: "#top" },
        { label: "إطار النظام", href: "#os" },
        { label: "الذاكرة على الجهاز", href: "#memory" },
        { label: "الوكلاء الأحياء", href: "#agents" },
      ] as readonly { label: string; href: string }[],
      renderer: {
        name: "مرحلة السحابة النقطية",
        fallback: "احتياطي مصفوفة نقطية عبر CSS نشط (WebGL غير متاح)",
        initializing: "جارٍ تهيئة تمثال السحابة النقطية عبر Three.js WebGL…",
        activePrefix: "نشط ·",
        activeSuffix: "نقطة ‎.pcd‎ + موجة GPGPU",
        pillWebgl: "WebGL",
        pillFallback: "احتياطي",
      },
      subsystems: [
        {
          name: "حافظة الذاكرة على الجهاز",
          state: "تعمل",
          detail: "فهرس محلي مشفّر · 0% مزامنة سحابية",
          tone: "lavender",
        },
        {
          name: "ضوابط الوكلاء الأحياء",
          state: "يستمع",
          detail: "سياسة السؤال قبل التصرّف · 3 بانتظار المراجعة",
          tone: "live",
        },
        {
          name: "ناقل الصوت والسياق",
          state: "في الاستعداد",
          detail: "استدلال محلي جاهز · زمن استيقاظ 14 ملّي ثانية",
          tone: "quiet",
        },
      ] satisfies readonly StatusSubsystem[],
    },
  },
  notFound: {
    code: "404",
    title: "لا شيء يعيش على هذا العنوان",
    body: "عُد إلى Kin OS لتستكشف المرحلة النقطية، والذاكرة على الجهاز، والوكلاء الأحياء.",
    cta: "العودة إلى Kin OS",
  },
} as const;
