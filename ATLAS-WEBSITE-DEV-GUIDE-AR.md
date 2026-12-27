# دليل المطور لموقع ATLAS

هذه الحزمة لقطة من موقع ATLAS المنشور في مستودع `riadandany/gg-atlas-bot` عند الالتزام `61291de` على الفرع `main`. تضم واجهة الموقع، وخادم API الخاص بالموقع، والأنواع والملفات المشتركة، وأصول التصميم، وملفات SQL والاختبارات. لا تتضمن مجلد البوت المنفصل `bot/` ولا الأسرار أو ملفات البناء والاعتماديات المثبتة.

## حالة النسخة

- إصلاح ترويسة الصفحة الرئيسية وقائمة الحساب وتحسينات تنسيق الهاتف موجودة في `client/src/pages/Home.tsx` و`client/src/styles/atlas.css`.
- فحوص النسخة عند تسليم تعديل الترويسة: TypeScript نجح، والاختبارات 177/177، وبناء Vite نجح.
- الالتزام `61291de` رُفع إلى `main`، وحالة نشر Vercel لهذا الالتزام كانت ناجحة.
- شُغّل `supabase/atlas_bot_themes_migration.sql` على مشروع Supabase للإنتاج في 2026-12-27. جرى التحقق من وجود الجدول وتفعيل RLS وصلاحيات CRUD لدور `service_role`.
- ملف SQL `supabase/atlas_plan_names_migration.sql` لم يُشغّل؛ لأنه سيغيّر اسمي الخطتين الحاليين `Pro` و`Pro Max` إلى `Premium` و`Ultra Max`.

## محتويات المشروع

| المسار | دوره |
|---|---|
| `client/` | تطبيق React/Vite وملف HTML العام والأصول التي تُقدَّم للمتصفح. |
| `client/src/pages/` | صفحات الموقع العامة ولوحات المستخدم والإدارة. |
| `client/src/components/` | عناصر الواجهة المشتركة، ومنها مكونات التذاكر والتخصيص والرفع والإدارة. |
| `client/src/components/ui/` | مكونات واجهة مبنية على Radix/shadcn وأنماطها. |
| `client/src/styles/` | الأنماط العامة وأنماط الصفحة الرئيسية واللوحات والمكونات. |
| `client/src/lib/` | مساعدات المصادقة، تخزين حالة الجلسة، الرفع، الصيانة، وعمليات الواجهة. |
| `client/src/config/` | إعدادات الموقع والثيم. |
| `client/public/` | الملفات الثابتة التي يطلبها المتصفح مباشرة، ومنها الصور والخطوط والفيديو. |
| `server/` | خادم Express وواجهات API ومنطق الصلاحيات والتكاملات. |
| `server/_core/` | وحدات الخادم الأساسية: API أطلس، Discord، Supabase، المصادقة، الثيمات، الاشتراكات، التخزين وتهيئة المنصة. |
| `api/atlas.ts` | مدخل وظيفة Vercel التي توصل طلبات `/api/atlas/*` بخادم API. |
| `shared/` | أنواع وثوابت ومنطق مشترك بين الواجهة والخادم، بما فيه إعدادات البوت والخطط والثيمات. |
| `supabase/` | مخطط قاعدة البيانات وترحيلات PostgreSQL التي تُشغّل يدويًا على Supabase. |
| `drizzle/` و`drizzle.config.ts` | إعدادات Drizzle ومخطط مساعد. ملف `drizzle/0000_initial_users.sql` مكتوب بصيغة MySQL، وليس ترحيلًا لتشغيله على Supabase/PostgreSQL. |
| `assets/` | أصول تصميم ATLAS الأصلية المستخدمة أو المحفوظة للمشروع. |
| `docs/` | وثائق تكامل وقرارات تقنية إضافية. |
| `scripts/` | أدوات محلية لإنشاء أو تجهيز الأصول. |
| `server/*.test.ts` و`client/src/**/*.test.ts` | اختبارات Vitest. |
| `package.json` و`pnpm-lock.yaml` | الاعتماديات وأوامر التطوير والفحص والبناء. |
| `vite.config.ts` و`tsconfig.json` و`eslint.config.js` | إعدادات Vite وTypeScript وESLint. |
| `vercel.json` | إعداد بناء Vercel ومجلد الإخراج وإعادة توجيه API ومسارات SPA. |

## المسارات الحالية

تُعرّف المسارات في `client/src/App.tsx` باستخدام `wouter`:

- `/`: الرئيسية؛ تتضمن تسجيل Discord وقائمة الحساب عند وجود جلسة.
- `/features`: صفحة المميزات.
- `/subscriptions`: صفحة الخطط والاسترداد.
- `/admin/:tab?`: واجهة إدارة الموقع.
- `/dashboard`: لوحة المستخدم والسيرفرات.
- `/dashboard/servers/:guildId/:page?`: واجهة لوحة السيرفر.
- `/redeem`: واجهة استرداد الكود.
- `/404` وأي مسار غير معروف: صفحة غير موجودة.

استخدم `client/src/App.tsx` كمصدر الحقيقة للمسارات. توجد ملفات في المشروع قديمة أو غير مربوطة بمسار حالي.

## أهم ملفات التعديل

- `client/src/pages/Home.tsx`: بنية الرئيسية وترويسة الحساب وقائمتها.
- `client/src/styles/atlas.css` و`client/src/styles/home.css`: أنماط ATLAS والرئيسية واستجابة الشاشات.
- `client/src/pages/Dashboard.tsx`: صفحات لوحة المستخدم والسيرفر واسترداد الرمز.
- `client/src/pages/AtlasAdmin.tsx`: واجهة الأدمن.
- `client/src/components/AdminThemes.tsx`: إدارة تصاميم البوت في واجهة الموقع.
- `server/_core/atlasApi.ts`: مسارات API والتحقق من الجلسة والصلاحيات والتكامل مع Supabase وDiscord.
- `server/_core/atlasThemes.ts`: عمليات إدارة تصاميم البوت في قاعدة البيانات.
- `server/_core/atlasBotSync.ts`: واجهات مزامنة إعدادات البوت.
- `server/_core/publicConfig.ts`: قائمة إعدادات المنصة العامة التي يمكن إرسالها للمتصفح. لا تضف أسرارًا إلى هذه القائمة.
- `supabase/atlas_bot_themes_migration.sql`: تعريف جدول التصاميم.

## تدفق الواجهة والخادم

تعمل الواجهة في `client/src`. تعتمد صفحات الموقع على ملفات `server/_core/` عبر API أو tRPC. في النشر على Vercel، يحوّل `vercel.json` طلبات `/api/atlas/*` إلى `api/atlas.ts`؛ وهذا الملف يسجل معالجات `registerAtlasApi` الموجودة في `server/_core/atlasApi.ts`. المسارات الأخرى تُعاد إلى `client/index.html` لتعمل صفحات SPA.

مفاتيح الخدمة والرموز السرية يجب أن تبقى في إعدادات الخادم أو Vercel، وألا تُستخدم ضمن متغير `VITE_*` أو تُكتب في الشيفرة أو ترفع إلى GitHub. يُستخدم دور `service_role` من جهة الخادم فقط.

## إعداد بيئة التطوير

يتطلب المشروع Node.js 20 أو أحدث و`pnpm` 10. لا ترفق `node_modules`؛ أعد تثبيت الاعتماديات من ملف القفل:

```bash
pnpm install --frozen-lockfile
```

للتطوير الكامل عبر Express وVite:

```bash
pnpm dev
```

أوامر التحقق:

```bash
pnpm check
pnpm test
pnpm build:static
```

أوامر أخرى معرّفة في `package.json`:

- `pnpm build`: يبني الواجهة والخادم المجمّع.
- `pnpm start`: يشغّل بناء الخادم.
- `pnpm dev:static`: يشغّل Vite فقط للواجهة الثابتة.
- `pnpm lint`: يشغّل ESLint.
- `pnpm db:push` و`pnpm db:migrate`: أوامر Drizzle؛ لا تشغّلها على قاعدة الإنتاج قبل تحديد اتصالها ونوع قاعدة البيانات ومراجعة أثرها. تشغيل ترحيلات Supabase يتم من ملفات SQL المخصصة لها.

## إعداد الأسرار

لا يحتوي هذا الأرشيف على مفاتيح أو كلمات مرور. عرّف فقط القيم التي تحتاجها البيئة والميزات المفعلة، من خلال Vercel Environment Variables أو ملف محلي مستثنى من Git مثل `.env.local`.

أسماء متغيرات قد يحتاجها التطبيق بحسب المسار المستخدم:

- Supabase: `SUPABASE_URL` و`SUPABASE_ANON_KEY` و`SUPABASE_SERVICE_ROLE_KEY`.
- حساب الأدمن الابتدائي: `ADMIN_BOOTSTRAP_USERNAME` و`ADMIN_BOOTSTRAP_PASSWORD`.
- ربط Discord والبوت: `ATLAS_DISCORD_BOT_TOKEN` أو `DISCORD_BOT_TOKEN`، و`ATLAS_DISCORD_WEBHOOK_SECRET`، و`ATLAS_SYNC_SECRET`.
- تكاملات المنصة أو التخزين في البيئات التي تستخدمها: `MANUS_PROJECT_ID`، `MANUS_JWT_SECRET`، `MANUS_API_URL`، `MANUS_API_KEY`، `MANUS_OAUTH_API_URL`، `OWNER_OPEN_ID`، `DATABASE_URL`، و`MANUS_STORAGE_GATEWAY_MODE`.

قد تختلف المتغيرات اللازمة بين بيئة التطوير والإنتاج. راجع استخدامات `process.env` في `server/` قبل تعريفها. لا تضع قيمة سرية في رسالة عامة أو ملف مرفوع.

## قاعدة البيانات وملفات SQL

ملفات `supabase/*.sql` تخص PostgreSQL/Supabase. شغّل الترحيل المطلوب فقط، وبالترتيب الذي توضحه تعليقاته. لا تعِد تشغيل ملفات تاريخية عشوائيًا إذا كانت آثارها موجودة؛ بعض الملفات تغيّر بيانات الخطط أو السياسات حتى عندما تكون قابلة لإعادة التشغيل.

من الترحيلات المهمة:

- `supabase/supabase_schema.sql`: الجداول الأساسية للموقع والإدارة وسجلات التدقيق.
- `supabase/atlas_subscriptions_migration.sql`: الخطط والأكواد والاشتراكات ودالة الاسترداد.
- `supabase/atlas_poster_entitlements_migration.sql`: استحقاقات الخطط وسجل نشر Discord.
- `supabase/atlas_account_subscriptions_migration.sql`: اشتراكات الحساب.
- `supabase/atlas_bot_sync_migration.sql`: مزامنة إعدادات البوت.
- `supabase/atlas_users_notifications_migration.sql`: ملفات المستخدمين والإشعارات.
- `supabase/atlas_plan_descriptions_migration.sql`: وصف الخطط.
- `supabase/atlas_subscription_code_recovery_migration.sql`: حفظ نسخة مشفّرة من الأكواد الجديدة.
- `supabase/atlas_bot_themes_migration.sql`: جدول تصاميم البوت، وقد نُفّذ وتحقق منه على المشروع الحالي.
- `supabase/atlas_api_grants_fix.sql`: إصلاح منح صلاحيات API.
- `supabase/atlas_plan_names_migration.sql`: يغيّر تسميات `pro` و`pro_max` إلى `Premium` و`Ultra Max`. لم يُنفذ في قاعدة الإنتاج الحالية لأن الأسماء القائمة هي `Pro` و`Pro Max`.

عند تغيير قاعدة البيانات، اكتب ترحيلًا جديدًا قابلًا لإعادة التشغيل متى أمكن، ولا تعدّل ترحيلًا سبق تطبيقه دون خطة واضحة للتوافق.

## إعداد Discord والنشر

في Supabase Authentication، يجب تفعيل مزود Discord وضبط عنوان العودة المسموح لنطاق الإنتاج والمعاينات المطلوبة. في Vercel، المشروع مضبوط على `pnpm build:static` ومجلد إخراج `dist/public`. يوجّه `vercel.json` واجهة API إلى `api/atlas.ts` ويعيد المسارات الأخرى إلى SPA.

النشر الحالي متصل بمستودع GitHub `riadandany/gg-atlas-bot` وفرع `main`، ويبدأ Vercel بناءً تلقائيًا بعد وصول commit. لا تنشر أسرارًا أو ملفات `.env` في المستودع. بعد أي تعديل كبير، شغّل فحوص TypeScript والاختبارات والبناء ثم اختبر الصفحات ذات الصلة على الهاتف والحاسوب.

## ملفات قديمة وملاحظات تسليم

تحتوي النسخة الكاملة على وثائق قديمة وبعض وحدات واجهة قد لا تكون مستخدمة الآن. `client/src/App.tsx` هو مصدر الحقيقة لمسارات الموقع، وملفات الإعداد الفعلية هي `package.json` و`vercel.json`. كما أن `AGENTS.md` و`README.md` وبعض ملاحظات التحديث التاريخية قد تحمل وصفًا من مرحلة أقدم؛ اعتمد هذا الدليل عند مراجعة حالة التسليم الحالية.

## حدود الأرشيف

يضم الأرشيف ملفات الموقع المتعقبة في Git، بما فيها الواجهة وخادم API وملفات Supabase والاختبارات والوثائق. يستبعد مجلد `bot/` لأنه مشروع البوت المنفصل وليس مصدر الموقع، ويستبعد `.git/` و`node_modules/` و`dist/` وملفات البيئة والأسرار. يحتوي ZIP على هذا الدليل نفسه في جذره.