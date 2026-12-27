# دليل ATLAS Bot — نسخة التسليم

هذا الأرشيف يحتوي مصدر بوت ATLAS الموجود في المستودع عند الالتزام `714128d`. يشمل كود Python والـ Cogs والاختبارات والأصول والخطوط والإيموجيات وأدلة Windows/Linux/Termux. لم أعدّل كود البوت في هذا العمل؛ التعديلات المنشورة كانت خاصة بمسارات API للموقع وألوان الصفحة الرئيسية.

## محتويات المشروع

| المسار أو الملف | الوظيفة |
|---|---|
| `main.py` | نقطة التشغيل البسيطة التي تستدعي `bot.main`. |
| `bot.py` | إنشاء عميل Discord وتحميل الإضافات، إعداد الأحداث ومزامنة أوامر Slash. |
| `cogs/` | أوامر وميزات البوت المنفصلة حسب المجال. |
| `database.py` | إعداد SQLite ودوال قراءة وكتابة بيانات البوت. قاعدة البيانات الفعلية لا تأتي داخل هذا الأرشيف. |
| `dashboard.py` و`dashboard_settings.py` | لوحة ويب اختيارية وإدارة إعداداتها. |
| `setup_link.py` | إنشاء إعدادات ربط الموقع والبوت واختبار قبول المفتاح من الموقع. |
| `doctor.py` | فحص محلي لمتطلبات التشغيل وإعداد البوت. |
| `settings_schema.json` | تعريف إعدادات البوت التي يستهلكها النظام. |
| `requirements.txt` | الاعتماديات الأساسية. |
| `requirements-dashboard.txt` | اعتماديات لوحة الويب الاختيارية. |
| `requirements-voice.txt` | اعتماديات ميزات الصوت. |
| `run.bat`, `run.sh` | أدوات تشغيل مناسبة لـ Windows وLinux. |
| `install-termux.sh`, `start-termux.sh` | تثبيت وتشغيل على Termux لأجهزة Android. |
| `cogs/` | أوامر الإشراف والحماية والترحيب والتذاكر والمجتمع والاقتصاد والصوت والمزامنة. |
| `tests/` | اختبارات وحدات لمساعدات وإعدادات وقواعد داخل البوت. |
| `assets/` | صور الترحيب، الإيموجيات، الخطوط والملفات الصوتية المستخدمة في الواجهات والميزات. |
| `README_AR.md` و`README_TERMUX.md` | أدلة التشغيل الحالية للمطور وTermux. |
| `CHANGELOG_AR.md` و`QA_REPORT_AR.md` | سجل تحديث وتقرير فحص محفوظان داخل المشروع. |
| `.env.example` | أسماء متغيرات البيئة بقيم فارغة؛ انسخه إلى `.env` محليًا. |

### مجموعات Cogs

- `moderation.py`, `security.py`, `emergency.py`, `prison.py`: الإشراف والحماية والإجراءات المرتبطة بها.
- `welcome.py`, `onboarding.py`, `verification.py`, `applications.py`: الترحيب وتجهيز الأعضاء والتحقق والتقديمات.
- `tickets.py`, `community.py`, `suggestions` وما يرتبط بها: التذاكر ومشاركة المجتمع.
- `economy.py`, `streaks.py`, `season.py`: الاقتصاد والتقدم الدوري.
- `music.py`, `voice_greeter.py`, `voice_speaker.py`: ميزات الصوت الاختيارية.
- `site_sync.py`: الاتصال بنقطة مزامنة ATLAS على الموقع.
- `common.py`, `config.py`, `help.py`, `utility.py`: أدوات مشتركة وإعدادات ومساعدة وأوامر عامة.

## الإعداد الأول

1. ثبّت Python 3.10 أو أحدث وافك ضغط المشروع.
2. انسخ `.env.example` إلى `.env` داخل مجلد البوت.
3. أدخل توكن Discord في `DISCORD_TOKEN` محليًا أو كـ Secret في منصة الاستضافة. لا ترسل التوكن في محادثة ولا ترفعه إلى GitHub.
4. فعّل Discord Gateway Intents المطلوبة في Developer Portal. يتطلب البوت عادةً Server Members Intent وMessage Content Intent بحسب الميزات المستخدمة.
5. ثبّت الاعتماديات وشغّل البوت من مجلد المشروع.

على Windows:

```powershell
run.bat
```

على Linux أو VPS:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
python main.py
```

على Termux اتبع `README_TERMUX.md`، واستخدم `install-termux.sh` أول مرة ثم `start-termux.sh` للتشغيل. ميزات الصوت تحتاج ملفات الاعتماديات الإضافية وFFmpeg. لوحة الويب اختيارية ولا تُفعّل إلا بعد ضبط OAuth وHTTPS ومتغيرات الجلسة.

## إعداد الربط مع موقع ATLAS

لربط مزامنة إعدادات البوت بالموقع، شغّل من مجلد البوت:

```bash
python setup_link.py
```

تُنشأ قيمة عشوائية لـ `ATLAS_SYNC_SECRET` وتُحفظ في `.env` محليًا. أضف القيمة نفسها في متغير Vercel باسم `ATLAS_SYNC_SECRET` ثم أعد نشر الموقع. بعد ذلك اختبر:

```bash
python setup_link.py test
```

لا تنشر ناتج المفتاح أو ملف `.env`. يُستخدم `ATLAS_SITE_URL` لتحديد عنوان الموقع. أي تحديث للموقع أو البوت لا يعني تلقائيًا أن عملية البوت الحالية قد أُعيد تشغيلها؛ أعد تشغيلها على الاستضافة بعد نشر كود البوت.

## متغيرات البيئة

يشرح `bot/.env.example` المتغيرات المتاحة. من أمثلتها `DISCORD_TOKEN` و`BOT_OWNER_ID` و`GROQ_API_KEY` و`ATLAS_SITE_URL` و`ATLAS_SYNC_SECRET`. وتوجد متغيرات مستقلة للوحة الويب والصوت. القيم في المثال فارغة أو أمثلة نطاق، ولا تحتوي أسرار المالك.

## البيانات والنسخ الاحتياطية

لا يتضمن الأرشيف ملف `.env` أو قاعدة بيانات SQLite تشغيلية. أنشأ مجلد `data/` وقاعدة `data/ameer.sqlite3` عند تشغيل البوت، بحسب إعداداته. قبل تحديث نسخة تعمل، أوقف العملية وخذ نسخة احتياطية من قاعدة البيانات وملف `.env` على الاستضافة القديمة. لا تستبدل بيانات التشغيل عند فك ZIP جديد.

## الفحص

تم تحليل صياغة ملفات Python في الحزمة وعددها 55 ملفًا باستخدام `ast.parse` دون تشغيل الاتصال مع Discord. هذا يثبت سلامة الصياغة فقط، ولا يثبت اتصال البوت أو عمله في سيرفر حي. لم أعد تشغيل البوت ولم أختبر Discord أو Groq أو ElevenLabs؛ لم تكن هذه تغييرات مطلوبة لهذا الإصلاح.

يمكنك تشغيل فاحص المشروع محليًا:

```bash
python doctor.py
```

وتشغيل الاختبارات إذا كانت اعتماديات الاختبار مثبتة:

```bash
python -m pytest tests
```

## حدود الأرشيف

الأرشيف يحتوي كل ملفات `bot/` المتعقبة في Git وعددها 287 ملفًا، بالإضافة إلى هذا الدليل. لا يحتوي `.git/` أو ملفات البيئة الحقيقية أو ملف قاعدة بيانات التشغيل أو سجلات الاستضافة. لا يحتاج البوت إلى SQL خاص بالموقع كي يبدأ؛ ترحيلات Supabase الخاصة بمزامنة الموقع تبقى في أرشيف الموقع ضمن `supabase/`.

## فهرس الملفات

القائمة التالية تسجل كل ملف متعقب في مجلد البوت أُدرج في ZIP. تُقرأ أسماء الملفات مع المجلدات الفرعية كما تظهر، والملفات الأساسية موضحة في الأقسام أعلاه.

### `(ملفات الجذر)`

```text
.env.example
.gitignore
CHANGELOG_AR.md
Dockerfile
QA_REPORT_AR.md
README_AR.md
README_TERMUX.md
ai_core.py
apt-packages.txt
bot.py
dashboard.py
dashboard_settings.py
database.py
doctor.py
emojis.py
install-termux.sh
main.py
prison_rules.py
requirements-dashboard.txt
requirements-voice.txt
requirements.txt
run.bat
run.sh
settings_schema.json
setup_link.py
start-termux.sh
streak_rules.py
ticket_panels.py
time_rules.py
visuals.py
```

### `assets`

```text
assets/emojis/animated/arrow_right.gif
assets/emojis/animated/award.gif
assets/emojis/animated/ban.gif
assets/emojis/animated/bell.gif
assets/emojis/animated/bell_concierge.gif
assets/emojis/animated/bolt.gif
assets/emojis/animated/bug.gif
assets/emojis/animated/calendar_days.gif
assets/emojis/animated/camera.gif
assets/emojis/animated/cart_shopping.gif
assets/emojis/animated/chart_line.gif
assets/emojis/animated/check.gif
assets/emojis/animated/circle_arrow_right.gif
assets/emojis/animated/circle_check.gif
assets/emojis/animated/circle_dollar_to_slot.gif
assets/emojis/animated/circle_exclamation.gif
assets/emojis/animated/circle_info.gif
assets/emojis/animated/circle_minus.gif
assets/emojis/animated/circle_plus.gif
assets/emojis/animated/circle_question.gif
assets/emojis/animated/clock.gif
assets/emojis/animated/code.gif
assets/emojis/animated/coins.gif
assets/emojis/animated/comments.gif
assets/emojis/animated/credit_card.gif
assets/emojis/animated/crown.gif
assets/emojis/animated/database.gif
assets/emojis/animated/download.gif
assets/emojis/animated/ellipsis.gif
assets/emojis/animated/envelope.gif
assets/emojis/animated/envelope_open.gif
assets/emojis/animated/eye.gif
assets/emojis/animated/face_angry.gif
assets/emojis/animated/face_grin_stars.gif
assets/emojis/animated/face_grin_tears.gif
assets/emojis/animated/face_laugh.gif
assets/emojis/animated/face_laugh_beam.gif
assets/emojis/animated/face_laugh_squint.gif
assets/emojis/animated/face_rolling_eyes.gif
assets/emojis/animated/face_sad_tear.gif
assets/emojis/animated/face_smile_wink.gif
assets/emojis/animated/fire.gif
assets/emojis/animated/flag.gif
assets/emojis/animated/gear.gif
assets/emojis/animated/gem.gif
assets/emojis/animated/gift.gif
assets/emojis/animated/globe.gif
assets/emojis/animated/handshake.gif
assets/emojis/animated/hashtag.gif
assets/emojis/animated/headphones.gif
assets/emojis/animated/headset.gif
assets/emojis/animated/heart.gif
assets/emojis/animated/inbox.gif
assets/emojis/animated/key.gif
assets/emojis/animated/life_ring.gif
assets/emojis/animated/link.gif
assets/emojis/animated/location_dot.gif
assets/emojis/animated/lock.gif
assets/emojis/animated/medal.gif
assets/emojis/animated/microphone.gif
assets/emojis/animated/moon.gif
assets/emojis/animated/music.gif
assets/emojis/animated/number_0.gif
assets/emojis/animated/number_1.gif
assets/emojis/animated/number_2.gif
assets/emojis/animated/number_3.gif
assets/emojis/animated/number_4.gif
assets/emojis/animated/number_5.gif
assets/emojis/animated/number_6.gif
assets/emojis/animated/number_7.gif
assets/emojis/animated/number_8.gif
assets/emojis/animated/number_9.gif
assets/emojis/animated/paper_plane.gif
assets/emojis/animated/phone.gif
assets/emojis/animated/question.gif
assets/emojis/animated/robot.gif
assets/emojis/animated/rocket.gif
assets/emojis/animated/screwdriver_wrench.gif
assets/emojis/animated/server.gif
assets/emojis/animated/shield.gif
assets/emojis/animated/shield_halved.gif
assets/emojis/animated/shield_heart.gif
assets/emojis/animated/star.gif
assets/emojis/animated/star_half_stroke.gif
assets/emojis/animated/store.gif
assets/emojis/animated/sun.gif
assets/emojis/animated/tag.gif
assets/emojis/animated/tags.gif
assets/emojis/animated/terminal.gif
assets/emojis/animated/ticket.gif
assets/emojis/animated/ticket_simple.gif
assets/emojis/animated/triangle_exclamation.gif
assets/emojis/animated/trophy.gif
assets/emojis/animated/unlock.gif
assets/emojis/animated/upload.gif
assets/emojis/animated/user.gif
assets/emojis/animated/user_gear.gif
assets/emojis/animated/user_shield.gif
assets/emojis/animated/user_tie.gif
assets/emojis/animated/users.gif
assets/emojis/animated/video.gif
assets/emojis/animated/wallet.gif
assets/emojis/animated/xmark.gif
assets/emojis/static/arrow_right.png
assets/emojis/static/award.png
assets/emojis/static/ban.png
assets/emojis/static/bell.png
assets/emojis/static/bell_concierge.png
assets/emojis/static/bolt.png
assets/emojis/static/bug.png
assets/emojis/static/calendar_days.png
assets/emojis/static/camera.png
assets/emojis/static/cart_shopping.png
assets/emojis/static/chart_line.png
assets/emojis/static/check.png
assets/emojis/static/circle_arrow_right.png
assets/emojis/static/circle_check.png
assets/emojis/static/circle_dollar_to_slot.png
assets/emojis/static/circle_exclamation.png
assets/emojis/static/circle_info.png
assets/emojis/static/circle_minus.png
assets/emojis/static/circle_plus.png
assets/emojis/static/circle_question.png
assets/emojis/static/clock.png
assets/emojis/static/code.png
assets/emojis/static/coins.png
assets/emojis/static/comments.png
assets/emojis/static/credit_card.png
assets/emojis/static/crown.png
assets/emojis/static/database.png
assets/emojis/static/download.png
assets/emojis/static/ellipsis.png
assets/emojis/static/envelope.png
assets/emojis/static/envelope_open.png
assets/emojis/static/eye.png
assets/emojis/static/face_angry.png
assets/emojis/static/face_grin_stars.png
assets/emojis/static/face_grin_tears.png
assets/emojis/static/face_laugh.png
assets/emojis/static/face_laugh_beam.png
assets/emojis/static/face_laugh_squint.png
assets/emojis/static/face_rolling_eyes.png
assets/emojis/static/face_sad_tear.png
assets/emojis/static/face_smile_wink.png
assets/emojis/static/fire.png
assets/emojis/static/flag.png
assets/emojis/static/gear.png
assets/emojis/static/gem.png
assets/emojis/static/gift.png
assets/emojis/static/globe.png
assets/emojis/static/handshake.png
assets/emojis/static/hashtag.png
assets/emojis/static/headphones.png
assets/emojis/static/headset.png
assets/emojis/static/heart.png
assets/emojis/static/inbox.png
assets/emojis/static/key.png
assets/emojis/static/life_ring.png
assets/emojis/static/link.png
assets/emojis/static/location_dot.png
assets/emojis/static/lock.png
assets/emojis/static/medal.png
assets/emojis/static/microphone.png
assets/emojis/static/moon.png
assets/emojis/static/music.png
assets/emojis/static/number_0.png
assets/emojis/static/number_1.png
assets/emojis/static/number_2.png
assets/emojis/static/number_3.png
assets/emojis/static/number_4.png
assets/emojis/static/number_5.png
assets/emojis/static/number_6.png
assets/emojis/static/number_7.png
assets/emojis/static/number_8.png
assets/emojis/static/number_9.png
assets/emojis/static/paper_plane.png
assets/emojis/static/phone.png
assets/emojis/static/question.png
assets/emojis/static/robot.png
assets/emojis/static/rocket.png
assets/emojis/static/screwdriver_wrench.png
assets/emojis/static/server.png
assets/emojis/static/shield.png
assets/emojis/static/shield_halved.png
assets/emojis/static/shield_heart.png
assets/emojis/static/star.png
assets/emojis/static/star_half_stroke.png
assets/emojis/static/store.png
assets/emojis/static/sun.png
assets/emojis/static/tag.png
assets/emojis/static/tags.png
assets/emojis/static/terminal.png
assets/emojis/static/ticket.png
assets/emojis/static/ticket_simple.png
assets/emojis/static/triangle_exclamation.png
assets/emojis/static/trophy.png
assets/emojis/static/unlock.png
assets/emojis/static/upload.png
assets/emojis/static/user.png
assets/emojis/static/user_gear.png
assets/emojis/static/user_shield.png
assets/emojis/static/user_tie.png
assets/emojis/static/users.png
assets/emojis/static/video.png
assets/emojis/static/wallet.png
assets/emojis/static/xmark.png
assets/fonts/Cairo-Bold.ttf
assets/fonts/Cairo-Regular.ttf
assets/fonts/DejaVuSans-Bold.ttf
assets/fonts/DejaVuSans.ttf
assets/fonts/Montserrat-Bold.ttf
assets/fonts/Montserrat-Regular.ttf
assets/fonts/Montserrat-Variable.ttf
assets/voice/greeting.mp3
assets/voice/waiting.mp3
assets/welcome-preview.png
```

### `cogs`

```text
cogs/__init__.py
cogs/afk.py
cogs/ai.py
cogs/applications.py
cogs/automation.py
cogs/autoreact.py
cogs/birthdays.py
cogs/command_gate.py
cogs/common.py
cogs/community.py
cogs/config.py
cogs/counter.py
cogs/economy.py
cogs/emergency.py
cogs/emoji_manager.py
cogs/extras.py
cogs/help.py
cogs/moderation.py
cogs/music.py
cogs/onboarding.py
cogs/prison.py
cogs/schedule.py
cogs/season.py
cogs/security.py
cogs/site_sync.py
cogs/starboard.py
cogs/streaks.py
cogs/studio.py
cogs/tickets.py
cogs/utility.py
cogs/verification.py
cogs/voice_greeter.py
cogs/voice_speaker.py
cogs/waiting_room.py
cogs/welcome.py
```

### `tests`

```text
tests/test_ai_core.py
tests/test_dashboard_settings.py
tests/test_prison_rules.py
tests/test_streak_rules.py
tests/test_ticket_panels.py
tests/test_time_rules.py
```
