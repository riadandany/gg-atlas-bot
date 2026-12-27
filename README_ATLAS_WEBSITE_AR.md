# دليل موقع ATLAS — نسخة التسليم

هذه حزمة مصدر الموقع المنشور على `https://gg-atlas-bot.vercel.app`، المبني من المستودع `riadandany/gg-atlas-bot`. مصدر هذه النسخة هو الالتزام `714128d` على الفرع `main`، وحالة نشره على Vercel ناجحة. يحتوي الأرشيف الموقع وخادم API والاختبارات والوثائق وملفات Supabase، ويستثني مجلد مصدر البوت `bot/` لأنه موجود في أرشيف مستقل.

## حالة الإصلاح المضمنة

كانت مسارات الفريق العامة والإدارية مكتوبة في `server/_core/atlasMedia.ts`، لكن `registerAtlasApi` لم يكن يستدعي هذه الوحدة. لذلك كان `/api/atlas/admin/me` يعمل، بينما كانت طلبات الفريق تنتهي بـ HTTP 404. الالتزام `714128d` يسجل الوحدة بعد وسيط حماية same-origin الخاص بمسارات الإدارة.

بعد النشر، أعاد `/api/atlas/admin/team` الرمز 401 عند الاختبار دون جلسة، وهو الرد المتوقع للمستخدم غير المسجل. وأعاد `/api/atlas/public/team` الرمز 200 مع قائمة فارغة، ما يعني أن المسار يعمل ولا توجد عناصر فريق عامة محفوظة حاليًا. يتطلب عرض أعضاء الفريق إضافتهم من تبويب الفريق في لوحة الإدارة.

أُعيدت لوحة الصفحة الرئيسية من البنفسجي إلى العاجي والأسود والذهبي. بقي تأثير الزجاج في الشريط والبطاقات، مع قواعد مقابلة للوضع الداكن. لم يتطلب الإصلاح أي تغيير قاعدة بيانات، ولم يُشغّل SQL.

## أجزاء المشروع

| المسار | ما يحتويه |
|---|---|
| `client/` | واجهة React وVite، ملف HTML، الصور والخطوط والفيديو والأصول العامة. |
| `client/src/pages/` | صفحات الرئيسية والمميزات والاشتراكات والفريق وملفات الأعضاء ولوحتي المستخدم والإدارة. |
| `client/src/components/` | مكونات الواجهة المشتركة، ومن ضمنها إعدادات الفريق، رفع الوسائط، عناصر لوحة الإدارة والمكونات المرئية. |
| `client/src/components/ui/` | عناصر واجهة مشتركة مبنية على Radix وأنماط متوافقة مع Tailwind. |
| `client/src/styles/` | الأنماط العامة وأنماط الصفحات والإدارة والفريق والزجاج؛ `home-glass.css` يضبط زجاج الرئيسية وألوانها. |
| `client/src/lib/` | منطق تسجيل الدخول وDiscord والجلسات والطلبات والتخزين المؤقت والمزايا المشتركة. |
| `client/src/config/` | إعداد الثيمات والمؤثرات والواجهة. |
| `client/public/` | أصول ثابتة يطلبها المتصفح مباشرة. |
| `server/` | منطق الخادم واختبارات API والمصادقة والتكاملات. |
| `server/_core/atlasApi.ts` | تسجيل مسارات API، الجلسات، الصلاحيات، وعمليات ATLAS الأساسية. يسجل أيضًا وحدات البوت والثيمات والوسائط. |
| `server/_core/atlasMedia.ts` | تحميل صور وصوت إلى Supabase Storage، والتحقق من أعضاء الفريق، ومسارات الفريق العامة والإدارية. |
| `server/_core/atlasBotSync.ts` | استقبال ومراجعة مزامنة إعدادات البوت. |
| `server/_core/atlasThemes.ts` | مسارات وعمليات تصاميم البوت. |
| `api/atlas.ts` | مدخل وظيفة Vercel؛ ينشئ Express ويسجل `registerAtlasApi`. |
| `vercel.json` | أمر بناء Vercel ومجلد الإخراج وإعادة توجيه `/api/atlas/*` وبقية مسارات SPA. |
| `shared/` | أنواع وتعريفات منطق مشترك بين الموقع والخادم. |
| `supabase/` | مخططات وترحيلات PostgreSQL الخاصة بالموقع. راجع محتوى أي SQL قبل تشغيله. |
| `drizzle/` و`drizzle.config.ts` | مخطط وأدوات Drizzle المستخدمة ببعض مسارات المشروع؛ ليست بديلًا عن ملفات Supabase. |
| `assets/` و`preview/` | أصول وملفات معاينة خاصة بالمشروع. |
| `docs/` وملفات Markdown في الجذر | ملاحظات تقنية وسجلات تحديث؛ بعضها تاريخي وقد يصف إصدارًا أقدم. هذا الدليل يصف حزمة التسليم الحالية. |
| `package.json` و`pnpm-lock.yaml` | تعريف الاعتماديات وأوامر التطوير والفحص والبناء. |
| `vite.config.ts` و`tsconfig.json` و`eslint.config.js` | إعداد Vite وTypeScript وESLint. |

## صفحات الموقع

تُعرّف المسارات الحالية في `client/src/App.tsx`:

| المسار | الصفحة أو الوظيفة |
|---|---|
| `/` | الرئيسية وتسجيل Discord وقائمة الحساب. |
| `/features` | شرح المميزات. |
| `/subscriptions` | الخطط والاشتراكات. |
| `/team` | صفحة فريق الإدارة. |
| `/u/:slug` | صفحة عضو الفريق بمعرّف قصير. |
| `/admin/:tab?` | لوحة إدارة الموقع وتبويباتها. |
| `/dashboard` | لوحة المستخدم والسيرفرات. |
| `/dashboard/servers/:guildId/:page?` | لوحة إعدادات سيرفر Discord. |
| `/redeem` | واجهة استبدال رمز الاشتراك. |
| `/404` وأي مسار غير معروف | صفحة غير موجودة. |

## أهم الملفات عند إجراء تعديل

- `client/src/App.tsx`: مصدر الحقيقة لمسارات الواجهة وتحميل الصفحات.
- `client/src/pages/Home.tsx`: محتوى الرئيسية، تسجيل Discord، وقائمة الحساب.
- `client/src/styles/atlas.css` و`client/src/styles/home-glass.css`: الهوية البصرية للصفحة الرئيسية، الألوان، استجابة الهاتف وتأثير الزجاج.
- `client/src/pages/Team.tsx` و`client/src/components/TeamAdmin.tsx`: واجهة الفريق وإدارته.
- `client/src/pages/AtlasAdmin.tsx`: تبويبات لوحة إدارة الموقع.
- `client/src/pages/Dashboard.tsx`: لوحة المستخدم والسيرفر وإعداداتها.
- `api/atlas.ts` و`server/_core/atlasApi.ts`: مدخل API وتسجيل المسارات والتحقق من الجلسة.
- `server/_core/atlasMedia.ts`: أعضاء الفريق والرفع إلى Storage.
- `server/_core/atlasBotSync.ts`: مسارات الربط بين الموقع والبوت.
- `supabase/*.sql`: تغييرات قاعدة البيانات، عند الحاجة وبعد مراجعة الأثر.

## تشغيل الموقع محليًا

يتطلب المشروع Node.js 20 أو أحدث و`pnpm` 10. من مجلد جذر الموقع شغّل:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

أوامر التحقق المستخدمة في هذه النسخة:

```bash
pnpm check
pnpm test
pnpm build:static
```

نجح `pnpm check`، ونجحت الاختبارات وعددها 177 في 17 ملفًا، ونجح `pnpm build:static`. ظهر تحذير Vite عن بعض حزم JavaScript الأكبر من 500 KB؛ لم يمنع البناء أو النشر.

## الإعدادات والأسرار

لا يحتوي ZIP على ملف `.env` أو مفاتيح حقيقية. لا تضع الأسرار داخل ملفات `VITE_*` أو الشيفرة أو GitHub. عرّف القيم الخادمية في بيئة Vercel أو ملف محلي غير متعقب.

قد تحتاج الميزات إلى قيم مثل `SUPABASE_URL` و`SUPABASE_ANON_KEY` و`SUPABASE_SERVICE_ROLE_KEY` وبيانات تهيئة حساب الإدارة. وقد تتطلب تكاملات Discord والبوت متغيرات إضافية مثل `ATLAS_SYNC_SECRET` أو أسرار Webhook. راجع استدعاءات `process.env` قبل ضبط البيئة. مفتاح `SUPABASE_SERVICE_ROLE_KEY` سري ويُستخدم على الخادم فقط.

## قاعدة البيانات والنشر

ملفات `supabase/` لا تُنفذ تلقائيًا بمجرد رفع الشيفرة. لا تشغّل ترحيلًا إلا إذا احتاجه التغيير وكان أثره واضحًا. لم يحتج إصلاح 404 أو تغيير ألوان الرئيسية إلى SQL.

يرتبط المستودع بفرع `main` في GitHub. دفع commit جديد يبدأ نشر Vercel تلقائيًا. نشر الإصلاح الحالي ناجح عند الالتزام `714128d`.

## حدود الأرشيف

الأرشيف مبني من الملفات المتعقبة في Git للالتزام `714128d`. يحتوي 466 ملفًا من ملفات الموقع، بالإضافة إلى هذا الدليل. مجلد البوت المنفصل `bot/` غير موجود داخل ZIP الموقع. كما يستثني الأرشيف `.git/` و`node_modules/` و`dist/` وملفات `.env` والأسرار. أُدرجت الملفات الثابتة اللازمة للموقع، ومنها الصور والفيديو.

## فهرس الملفات

القائمة التالية تفهرس كل ملف متعقب ضُم إلى أرشيف الموقع. تُقرأ أسماء الملفات ضمن المجلدات الموضحة أعلاه، والملفات الأساسية موصوفة في هذا الدليل.

### `(ملفات الجذر)`

```text
AGENTS.md
ATLAS-CHANGES-AR.md
ATLAS-WEBSITE-DEV-GUIDE-AR.md
ATLAS_PROJECT_BRIEF.md
DEPLOY-AR.md
Dockerfile
README.md
UPDATE-AR.md
UPDATE-ATLAS-DEC-27.txt
app.config.ts
architecture.md
components.json
drizzle.config.ts
eslint.config.js
package.json
plan.md
pnpm-lock.yaml
pnpm-workspace.yaml
requirements.md
template.json
tsconfig.json
vercel.json
vite.config.ts
vitest.config.ts
تعديلات_التصميم.md
ميزة_البوستر.md
```

### `api`

```text
api/atlas.ts
```

### `assets`

```text
assets/atlas-banner-wide.png
assets/atlas-logo-original-alpha.png
assets/atlas-logo-transparent-preview.png
assets/atlas-square-brand-art.png
assets/images/icon.png
```

### `client`

```text
client/Creations.webp
client/index.html
client/public/__manus__/debug-collector.js
client/public/emojis/arrow_right.png
client/public/emojis/award.png
client/public/emojis/ban.png
client/public/emojis/bell.png
client/public/emojis/bell_concierge.png
client/public/emojis/bolt.png
client/public/emojis/bug.png
client/public/emojis/calendar_days.png
client/public/emojis/camera.png
client/public/emojis/cart_shopping.png
client/public/emojis/chart_line.png
client/public/emojis/check.png
client/public/emojis/circle_arrow_right.png
client/public/emojis/circle_check.png
client/public/emojis/circle_dollar_to_slot.png
client/public/emojis/circle_exclamation.png
client/public/emojis/circle_info.png
client/public/emojis/circle_minus.png
client/public/emojis/circle_plus.png
client/public/emojis/circle_question.png
client/public/emojis/clock.png
client/public/emojis/code.png
client/public/emojis/coins.png
client/public/emojis/comments.png
client/public/emojis/credit_card.png
client/public/emojis/crown.png
client/public/emojis/database.png
client/public/emojis/download.png
client/public/emojis/ellipsis.png
client/public/emojis/envelope.png
client/public/emojis/envelope_open.png
client/public/emojis/eye.png
client/public/emojis/face_angry.png
client/public/emojis/face_grin_stars.png
client/public/emojis/face_grin_tears.png
client/public/emojis/face_laugh.png
client/public/emojis/face_laugh_beam.png
client/public/emojis/face_laugh_squint.png
client/public/emojis/face_rolling_eyes.png
client/public/emojis/face_sad_tear.png
client/public/emojis/face_smile_wink.png
client/public/emojis/fire.png
client/public/emojis/flag.png
client/public/emojis/gear.png
client/public/emojis/gem.png
client/public/emojis/gift.png
client/public/emojis/globe.png
client/public/emojis/handshake.png
client/public/emojis/hashtag.png
client/public/emojis/headphones.png
client/public/emojis/headset.png
client/public/emojis/heart.png
client/public/emojis/inbox.png
client/public/emojis/key.png
client/public/emojis/life_ring.png
client/public/emojis/link.png
client/public/emojis/location_dot.png
client/public/emojis/lock.png
client/public/emojis/medal.png
client/public/emojis/microphone.png
client/public/emojis/moon.png
client/public/emojis/music.png
client/public/emojis/number_0.png
client/public/emojis/number_1.png
client/public/emojis/number_2.png
client/public/emojis/number_3.png
client/public/emojis/number_4.png
client/public/emojis/number_5.png
client/public/emojis/number_6.png
client/public/emojis/number_7.png
client/public/emojis/number_8.png
client/public/emojis/number_9.png
client/public/emojis/paper_plane.png
client/public/emojis/phone.png
client/public/emojis/question.png
client/public/emojis/robot.png
client/public/emojis/rocket.png
client/public/emojis/screwdriver_wrench.png
client/public/emojis/server.png
client/public/emojis/shield.png
client/public/emojis/shield_halved.png
client/public/emojis/shield_heart.png
client/public/emojis/star.png
client/public/emojis/star_half_stroke.png
client/public/emojis/store.png
client/public/emojis/sun.png
client/public/emojis/tag.png
client/public/emojis/tags.png
client/public/emojis/terminal.png
client/public/emojis/ticket.png
client/public/emojis/ticket_simple.png
client/public/emojis/triangle_exclamation.png
client/public/emojis/trophy.png
client/public/emojis/unlock.png
client/public/emojis/upload.png
client/public/emojis/user.png
client/public/emojis/user_gear.png
client/public/emojis/user_shield.png
client/public/emojis/user_tie.png
client/public/emojis/users.png
client/public/emojis/video.png
client/public/emojis/wallet.png
client/public/emojis/xmark.png
client/public/favicon.svg
client/public/fonts/GeistPixel-Circle.woff2
client/public/fonts/GeistPixel-Square.woff2
client/public/manus-routes.json
client/public/media/Zaghetto.pcd
client/public/media/atlas/atlas-ad-poster.jpg
client/public/media/atlas/atlas-ad.mp4
client/public/media/atlas/atlas-avatar.webp
client/public/media/atlas/atlas-banner-ar.gif
client/public/media/atlas/atlas-mascot-gold.webp
client/public/media/atlas/atlas-mascot.webp
client/public/media/atlas/atlas-orbit-hd.webp
client/public/media/atlas/atlas-orbit.webp
client/public/media/atlas/banner.png
client/public/media/atlas/logo.png
client/public/media/atlas/scene-01-bg.webp
client/public/media/atlas/scene-01-mid.webp
client/public/media/atlas/scene-01-near.webp
client/public/media/atlas/scene-02-bg.webp
client/public/media/atlas/scene-02-mid.webp
client/public/media/atlas/scene-02-near.webp
client/public/media/atlas/scene-03-bg.webp
client/public/media/atlas/scene-03-mid.webp
client/public/media/atlas/scene-04-bg.webp
client/public/media/atlas/scene-04-mid.webp
client/public/media/atlas/subscription-orbit.jpg
client/public/media/gallery-people.webp
client/public/media/gallery-places.webp
client/public/themes/castle-avatar.jpg
client/public/themes/castle-banner.jpg
client/public/themes/christmas-avatar.jpg
client/public/themes/christmas-banner.jpg
client/public/themes/city-avatar.jpg
client/public/themes/city-banner.jpg
client/public/themes/coding-avatar.jpg
client/public/themes/coding-banner.jpg
client/public/themes/desert-avatar.jpg
client/public/themes/desert-banner.jpg
client/public/themes/emerald-avatar.jpg
client/public/themes/emerald-banner.jpg
client/public/themes/gaming-avatar.jpg
client/public/themes/gaming-banner.jpg
client/public/themes/hearts-avatar.jpg
client/public/themes/hearts-banner.jpg
client/public/themes/management-avatar.jpg
client/public/themes/management-banner.jpg
client/public/themes/music-avatar.jpg
client/public/themes/music-banner.jpg
client/public/themes/ocean-avatar.jpg
client/public/themes/ocean-banner.jpg
client/public/themes/orbit-avatar.jpg
client/public/themes/orbit-banner.jpg
client/public/themes/ramadan-avatar.jpg
client/public/themes/ramadan-banner.jpg
client/public/themes/royal-avatar.jpg
client/public/themes/royal-banner.jpg
client/public/themes/stars-avatar.jpg
client/public/themes/stars-banner.jpg
client/public/themes/valentine-avatar.jpg
client/public/themes/valentine-banner.jpg
client/public/themes/winter-avatar.jpg
client/public/themes/winter-banner.jpg
client/src/App.tsx
client/src/Creations.webp
client/src/_core/hooks/useAuth.ts
client/src/components/AIChatBox.tsx
client/src/components/AdminBotProfile.tsx
client/src/components/AdminThemes.tsx
client/src/components/AtlasClickSound.tsx
client/src/components/AtlasFeedback.tsx
client/src/components/AtlasGlobe.tsx
client/src/components/AtlasOrbitShowcase.tsx
client/src/components/AtlasPublicPlanTeaser.tsx
client/src/components/AuthCallback.tsx
client/src/components/BotLinkPanel.tsx
client/src/components/CommandManager.tsx
client/src/components/DashboardLayout.tsx
client/src/components/DashboardLayoutSkeleton.tsx
client/src/components/DashboardWelcome.tsx
client/src/components/DiscordSelect.tsx
client/src/components/DraftControls.tsx
client/src/components/EmojiPicker.tsx
client/src/components/ErrorBoundary.tsx
client/src/components/GlassDock.tsx
client/src/components/GuildIdentityCard.tsx
client/src/components/GuildOverview.tsx
client/src/components/GuildSettingsDraft.tsx
client/src/components/GuildTabs.tsx
client/src/components/HomeHub.tsx
client/src/components/ImageUpload.tsx
client/src/components/MaintenanceGate.tsx
client/src/components/MaintenanceSettingsPanel.tsx
client/src/components/ManusDialog.tsx
client/src/components/Map.tsx
client/src/components/MessageEditor.tsx
client/src/components/PagePicker.tsx
client/src/components/PlanAccess.tsx
client/src/components/Select.tsx
client/src/components/TeamAdmin.tsx
client/src/components/TeamEffect.tsx
client/src/components/TicketStudio.tsx
client/src/components/WelcomeCardDesigner.tsx
client/src/components/dash/Actions.tsx
client/src/components/dash/ControlPanel.tsx
client/src/components/dash/Customize.tsx
client/src/components/dash/Overview.tsx
client/src/components/dash/SubTabs.tsx
client/src/components/dash/fields.tsx
client/src/components/dash/pageOptions.ts
client/src/components/kin/AgentsSection.tsx
client/src/components/kin/HeroSection.tsx
client/src/components/kin/KinDemoModals.tsx
client/src/components/kin/KinHeader.tsx
client/src/components/kin/KinStage.tsx
client/src/components/kin/MemorySection.tsx
client/src/components/kin/OsSection.tsx
client/src/components/magicui/border-beam.tsx
client/src/components/magicui/dock.tsx
client/src/components/magicui/number-ticker.tsx
client/src/components/magicui/shine-border.tsx
client/src/components/tickets/PanelEditor.tsx
client/src/components/tickets/model.ts
client/src/components/tickets/parts.tsx
client/src/components/ui/accordion.tsx
client/src/components/ui/alert-dialog.tsx
client/src/components/ui/alert.tsx
client/src/components/ui/aspect-ratio.tsx
client/src/components/ui/avatar.tsx
client/src/components/ui/badge.tsx
client/src/components/ui/breadcrumb.tsx
client/src/components/ui/button-group.tsx
client/src/components/ui/button.tsx
client/src/components/ui/calendar.tsx
client/src/components/ui/card.tsx
client/src/components/ui/carousel.tsx
client/src/components/ui/chart.tsx
client/src/components/ui/checkbox.tsx
client/src/components/ui/collapsible.tsx
client/src/components/ui/command.tsx
client/src/components/ui/context-menu.tsx
client/src/components/ui/dialog.tsx
client/src/components/ui/drawer.tsx
client/src/components/ui/dropdown-menu.tsx
client/src/components/ui/empty.tsx
client/src/components/ui/field.tsx
client/src/components/ui/form.tsx
client/src/components/ui/hover-card.tsx
client/src/components/ui/input-group.tsx
client/src/components/ui/input-otp.tsx
client/src/components/ui/input.tsx
client/src/components/ui/item.tsx
client/src/components/ui/kbd.tsx
client/src/components/ui/label.tsx
client/src/components/ui/menubar.tsx
client/src/components/ui/navigation-menu.tsx
client/src/components/ui/pagination.tsx
client/src/components/ui/popover.tsx
client/src/components/ui/progress.tsx
client/src/components/ui/radio-group.tsx
client/src/components/ui/resizable.tsx
client/src/components/ui/scroll-area.tsx
client/src/components/ui/select.tsx
client/src/components/ui/separator.tsx
client/src/components/ui/sheet.tsx
client/src/components/ui/sidebar.tsx
client/src/components/ui/skeleton.tsx
client/src/components/ui/slider.tsx
client/src/components/ui/sonner.tsx
client/src/components/ui/spinner.tsx
client/src/components/ui/switch.tsx
client/src/components/ui/table.tsx
client/src/components/ui/tabs.tsx
client/src/components/ui/textarea.tsx
client/src/components/ui/toggle-group.tsx
client/src/components/ui/toggle.tsx
client/src/components/ui/tooltip.tsx
client/src/config/siteConfig.test.ts
client/src/config/siteConfig.ts
client/src/config/themeConfig.ts
client/src/const.ts
client/src/contexts/ThemeContext.tsx
client/src/hooks/useComposition.ts
client/src/hooks/useMobile.tsx
client/src/hooks/usePersistFn.ts
client/src/index.css
client/src/lib/atlasAuth.test.ts
client/src/lib/atlasAuth.ts
client/src/lib/atlasGuildCache.test.ts
client/src/lib/atlasGuildCache.ts
client/src/lib/discordToken.test.ts
client/src/lib/discordToken.ts
client/src/lib/image.ts
client/src/lib/kin/cloud.ts
client/src/lib/kin/cursor.ts
client/src/lib/kin/frame.ts
client/src/lib/kin/headerClock.ts
client/src/lib/kin/liquid.ts
client/src/lib/kin/reveal.ts
client/src/lib/kin/scroll.ts
client/src/lib/kin/squircle.ts
client/src/lib/kin/tone.ts
client/src/lib/kin/veil.ts
client/src/lib/maintenance.test.ts
client/src/lib/maintenance.ts
client/src/lib/trpc.ts
client/src/lib/upload.ts
client/src/lib/utils.ts
client/src/main.tsx
client/src/pages/AtlasAdmin.tsx
client/src/pages/ComponentShowcase.tsx
client/src/pages/Dashboard.tsx
client/src/pages/Features.tsx
client/src/pages/Home.tsx
client/src/pages/NotFound.tsx
client/src/pages/Subscriptions.tsx
client/src/pages/Team.tsx
client/src/platform.d.ts
client/src/styles/admin.css
client/src/styles/adminLux.css
client/src/styles/adminPolish.css
client/src/styles/atlas.css
client/src/styles/botLink.css
client/src/styles/brand.css
client/src/styles/cardDesigner.css
client/src/styles/commandManager.css
client/src/styles/customize.css
client/src/styles/dashboard.css
client/src/styles/discordSelect.css
client/src/styles/draftControls.css
client/src/styles/emojiPicker.css
client/src/styles/feedback.css
client/src/styles/fonts.css
client/src/styles/glass.css
client/src/styles/guildOverview.css
client/src/styles/guildSettingsDraft.css
client/src/styles/guildTools.css
client/src/styles/home-glass.css
client/src/styles/home.css
client/src/styles/homeHub.css
client/src/styles/kin.css
client/src/styles/luxe.css
client/src/styles/maintenance.css
client/src/styles/modals.css
client/src/styles/panel.css
client/src/styles/panels-glass.css
client/src/styles/planlock.css
client/src/styles/publicPages.css
client/src/styles/rtl.css
client/src/styles/select.css
client/src/styles/showcase.css
client/src/styles/subtabs.css
client/src/styles/team-admin.css
client/src/styles/team.css
client/src/styles/tickets.css
client/src/styles/tokens.css
client/src/styles/upload.css
client/src/styles/welcome.css
```

### `docs`

```text
docs/discord-poster-integration.md
```

### `drizzle`

```text
drizzle/0000_initial_users.sql
drizzle/meta/0000_snapshot.json
drizzle/meta/_journal.json
drizzle/relations.ts
drizzle/schema.ts
```

### `patches`

```text
patches/wouter@3.7.1.patch
```

### `preview`

```text
preview/preview-admin.png
preview/preview-dashboard.png
preview/preview-lock.png
```

### `scripts`

```text
scripts/make_themes.py
```

### `server`

```text
server/_core/atlasApi.test.ts
server/_core/atlasApi.ts
server/_core/atlasBotSync.ts
server/_core/atlasMedia.ts
server/_core/atlasThemes.ts
server/_core/context.ts
server/_core/cookies.ts
server/_core/dataApi.ts
server/_core/discordCache.ts
server/_core/env.ts
server/_core/heartbeat.ts
server/_core/imageGeneration.ts
server/_core/index.ts
server/_core/llm.ts
server/_core/map.ts
server/_core/notification.ts
server/_core/oauth.ts
server/_core/planAccess.ts
server/_core/publicConfig.ts
server/_core/rasterLayers.ts
server/_core/sdk.ts
server/_core/storageProxy.ts
server/_core/systemRouter.ts
server/_core/trpc.ts
server/_core/types/cookie.d.ts
server/_core/types/manusTypes.ts
server/_core/vite.ts
server/_core/voiceTranscription.ts
server/auth.logout.test.ts
server/auth.providers.test.ts
server/auth.teamRole.test.ts
server/botCommands.test.ts
server/botSettings.test.ts
server/botSync.test.ts
server/db.teamRole.test.ts
server/db.ts
server/discordCache.test.ts
server/imageGeneration.test.ts
server/imageGeneration.types.test.ts
server/platform.test.ts
server/routers.ts
server/storage.ts
```

### `shared`

```text
shared/_core/errors.ts
shared/botSettings.ts
shared/const.ts
shared/planAccess.ts
shared/themeHashes.ts
shared/themes.ts
shared/types.ts
```

### `supabase`

```text
supabase/atlas_account_subscriptions_migration.sql
supabase/atlas_api_grants_fix.sql
supabase/atlas_bot_sync_migration.sql
supabase/atlas_bot_themes_migration.sql
supabase/atlas_plan_descriptions_migration.sql
supabase/atlas_plan_names_migration.sql
supabase/atlas_poster_entitlements_migration.sql
supabase/atlas_subscription_code_recovery_migration.sql
supabase/atlas_subscriptions_migration.sql
supabase/atlas_users_notifications_migration.sql
supabase/supabase_schema.sql
```
