# نشر ATLAS (Vercel + Supabase)

## تحديث الموقع الحالي
1. **نسخة احتياطية:** احتفظ بالكود الحالي (branch أو ZIP).
2. **Supabase ← SQL Editor:** شغّل الملفين إذا لم تشغّلهما:
   - `supabase/atlas_plan_names_migration.sql` (بدونه يبقى الاسم Pro Max)
   - `supabase/atlas_bot_themes_migration.sql`
3. **فحص محلي:**
   ```
   pnpm install
   pnpm check
   pnpm test
   pnpm build:static
   ```
4. **الرفع:** انسخ محتويات مجلد `ATLAS` إلى مستودع GitHub ثم `git add -A && git commit -m "ATLAS update" && git push`. يبني Vercel تلقائياً.
5. **بعد النشر:** افتح `/admin/settings` وتأكد من رابط سيرفر Discord، ثم `/admin/access` وحدد الاشتراكات.

## متغيرات Vercel (Settings ← Environment Variables)
`SUPABASE_URL` `SUPABASE_ANON_KEY` `SUPABASE_SERVICE_ROLE_KEY` `ATLAS_DISCORD_BOT_TOKEN` (أو `DISCORD_BOT_TOKEN`) `ATLAS_DISCORD_WEBHOOK_SECRET` `ATLAS_SYNC_SECRET` `ADMIN_BOOTSTRAP_USERNAME` `ADMIN_BOOTSTRAP_PASSWORD`

الموقع الحالي يعمل بها على الأغلب، فلا تغيّرها. لا ترفعها إلى GitHub.

## إعداد من الصفر
راجع `README.md` لترتيب ملفات `supabase/` الأساسية، ثم شغّل الملفين أعلاه.

## إذا ظهرت مشكلة
- من Vercel: Deployments ← النسخة السابقة ← Instant Rollback.
- أرسل نص الخطأ من سجل البناء.

## آخر تعديلات
- ترتيب الاشتراكات: Poster ثم Premium ثم Ultra Max، والأعلى يفتح ما تحته.
- قفل واسم الاشتراك المطلوب بجانب الصفحة في القائمة.
- خطأ 429: تُستخدم قائمة السيرفرات المحفوظة 5 دقائق، وزر «تحديث» يطلبها من جديد.
- على الهاتف: شريط واحد داخل لوحة السيرفر.
- إعادة تنسيق لوحة الأدمن.
- رجوع الواجهة الرئيسية الأصلية مع مجسم ATLAS ثلاثي الأبعاد.
