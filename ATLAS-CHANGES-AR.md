# تعديلات موقع ATLAS

## قبل الرفع
1. شغّل بـ Supabase (SQL Editor):
   - `supabase/atlas_plan_names_migration.sql`: أسماء Premium و Ultra Max
   - `supabase/atlas_bot_themes_migration.sql`: جدول تصاميم البوت
2. شغّل `pnpm install && pnpm check && pnpm test && pnpm build`.
3. من `/admin/settings` تأكد من رابط سيرفر Discord.

> لم يتم عمل build أو اختبار في المتصفح أثناء التعديل؛ فُحصت صياغة الملفات فقط.

## ما تم
1. **المسارات:** `/admin/<قسم>` و `/dashboard/servers/<id>/<قسم>`.
2. **التحديث التلقائي:** لا إعادة تحميل عند تجديد الجلسة، والعودة من تسجيل الدخول تفتح الصفحة مباشرة.
3. **الاشتراكات:** صفحة `/admin/access` (مجاني / Premium / Ultra Max / Poster)، منع من السيرفر، قفل بالواجهة، زر طلب الاشتراك.
4. **تخصيص البوت:** تصاميم ATLAS / تخصيص يدوي / الألوان والإيموجي، مع 12 تصميماً.
5. **إدارة التصاميم:** `/admin/themes` (تعديل، إضافة، حذف، استرجاع).
6. **ترتيب اللوحة:** تبويبات للإعدادات وتصنيفات للأوامر.
7. **الرئيسية:** تصميم أبسط للموبايل، بدون الأقسام الأربعة والخلفية ثلاثية الأبعاد والعرض المداري والبانر المتحرك.
8. **الأمان:**
   - سد ثغرة حقن HTML في الإشعارات.
   - سد إعادة توجيه لموقع خارجي بعد تسجيل الدخول.
   - حذف خانة "صلاحيات الصفحات" القديمة التي لم تكن تقفل شيئاً.

## ملفات جديدة
- `client/src/components/AuthCallback.tsx`
- `client/src/components/PlanAccess.tsx`
- `client/src/components/AdminThemes.tsx`
- `client/src/components/dash/SubTabs.tsx`
- `client/src/styles/subtabs.css`
- `client/src/styles/home.css`
- `client/public/themes/*` (صور التصاميم الـ12)
- `shared/planAccess.ts`
- `shared/themes.ts`
- `shared/themeHashes.ts`
- `server/_core/planAccess.ts`
- `server/_core/atlasThemes.ts`
- `scripts/make_themes.py`
- `supabase/atlas_plan_names_migration.sql`
- `supabase/atlas_bot_themes_migration.sql`

## ملفات معدلة
- `client/src/App.tsx`
- `client/src/pages/`: `Home.tsx`, `Dashboard.tsx`, `AtlasAdmin.tsx`, `Subscriptions.tsx`
- `client/src/components/`: `MaintenanceGate.tsx`, `CommandManager.tsx`, `dash/ControlPanel.tsx`, `dash/Customize.tsx`
- `server/_core/`: `atlasApi.ts`, `atlasBotSync.ts`

## مطابقة طلباتك
| الطلب | الحالة |
|---|---|
| مسار لكل صفحة | تم |
| حل التعليق والتحديث التلقائي | عولجت الأسباب بالكود، يحتاج تجربتك |
| أكثر من 10 تصاميم بدون روبوت | تم (12) |
| تحسين الرئيسية والموبايل | تم للرئيسية والتبويبات، يحتاج تجربة على الهاتف |
| تحديد الاشتراك لكل صفحة وميزة | **جزئي** (انظر الناقص) |
| Premium / Ultra Max / Poster | تم |
| زر طلب الاشتراك | تم |
| تخصيص من التطبيق ويدوي | تم كتصاميم جاهزة داخل الموقع |
| فحص كل الثغرات | **جزئي**: فحص موجّه، وليس تدقيقاً أمنياً كاملاً |

## الناقص
- لا يمكن تحديد اشتراك لكل أمر أو تصنيف أوامر على حدة (صفحة الأوامر كاملة فقط).
- لا يمكن تحديد اشتراك لكل زر داخل التذاكر (الصفحة كاملة فقط).
- عند انتهاء الاشتراك تبقى الإعدادات المحفوظة سابقاً تعمل في البوت.
- التخصيص بأوامر من داخل البوت يحتاج كود البوت.
