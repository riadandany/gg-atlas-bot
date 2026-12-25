# تشغيل ATLAS BOT ULTRA على Termux (أندرويد)

## قبل التحديث: احفظ بياناتك
أوقف البوت أولاً. إذا كنت تستبدل نسخة موجودة، انسخ قاعدة البيانات `data/ameer.sqlite3` إلى مكان آمن قبل فك ضغط النسخة الجديدة؛ فهي تحتوي إعدادات السيرفرات وسجلات البوت. لا تستبدل ملف `.env` الموجود عندك قبل الاحتفاظ بنسخة منه.

ملف `.env` لا يأتي داخل ZIP لحماية الأسرار. إذا لم يكن عندك ملف `.env`، سينشئه سكربت التثبيت من `.env.example`.

## قبل أي شيء: التوكن
إذا كان التوكن القديم ظهر في ملفات قديمة أو شاركته مع أحد، روح إلى
Discord Developer Portal ← Bot ← **Reset Token** وانسخ التوكن الجديد.

## 1) التثبيت مرة واحدة
1. ثبّت **Termux** من F-Droid (النسخة من Play Store قديمة وما بتشتغل صح).
2. فكّ ضغط المشروع داخل مجلد Termux، مثلاً `~/ATLAS_BOT_ULTRA`.
3. نفّذ:
```bash
cd ~/ATLAS_BOT_ULTRA
chmod +x install-termux.sh start-termux.sh
./install-termux.sh
```
إذا فشل تثبيت **Pillow** فالبوت يبقى يشتغل، لكن الترحيب يصير رسالة نصية بدل البطاقة المصوّرة. يثبت السكربت بقية المتطلبات الأساسية، ويتوقف برسالة واضحة إذا فشل تثبيتها.

## 2) ضبط التوكن
```bash
nano .env
```
ضع القيم التالية في الملف (كل قيمة في سطر مستقل):
```
DISCORD_TOKEN=توكن_بوت_ديسكورد
GROQ_API_KEY=مفتاح_Groq_الخاص_بك
```
اترك `GROQ_MODEL=openai/gpt-oss-20b` كما هو، ولا تشارك أي مفتاح مع أحد.
احفظ بـ `Ctrl+O` ثم `Enter` واخرج بـ `Ctrl+X`.

## 3) التشغيل
```bash
./start-termux.sh
```
- البوت يعيد تشغيل نفسه تلقائياً إذا توقف لسبب غير متوقع.
- للإيقاف: `Ctrl+C`.
- يُفضّل إبقاء التطبيق مفتوحاً أو تفعيل **Wake lock** من إشعار Termux، وتعطيل توفير البطارية لتطبيق Termux من إعدادات الجهاز.

## 4) مساعد ATLAS AI عبر Groq (اختياري)

1. انسخ `.env.example` إلى `.env` إذا لم يكن ملف `.env` موجوداً.
2. أضف مفتاح Groq الخاص بك إلى السطر `GROQ_API_KEY=` داخل `.env`.
3. اترك `GROQ_MODEL=openai/gpt-oss-20b` كما هو كبداية.
4. من ديسكورد نفّذ `/ai` واختر قناة نصية. يحتاج منفّذ الأمر إلى صلاحية **Manage Server**.
5. أي عضو يكتب في القناة المحددة سيحصل على رد تلقائي من ATLAS AI. لكل عضو سياق محادثة منفصل ومؤقت في الذاكرة؛ يُمسح عند إعادة تشغيل البوت أو تغيير قناة AI.
6. يمكن للعضو استخدام `/ai-clear` لمسح سياق محادثته فوراً. الذاكرة مؤقتة في RAM وتنتهي بعد 6 ساعات من عدم النشاط أو عند إعادة تشغيل البوت.
7. للإدارة: `/ai-status` لفحص الإعدادات و`/ai-disable` لإيقاف الرد التلقائي.

تأكد من تفعيل **Server Members Intent** و**Message Content Intent** من Discord Developer Portal ← Bot ← Privileged Gateway Intents، ومنح البوت صلاحيات View Channel وSend Messages وRead Message History في قناة AI. بعد تثبيت المتطلبات وإعداد `.env`، استخدم `python doctor.py` لفحص المشروع محلياً قبل بدء البوت. Groq يفرض حدود استخدام على الخطة المجانية؛ إذا وصلت للحد انتظر تجدد الحصة.

لا تضع مفتاح Groq أو توكن ديسكورد في محادثة عامة أو GitHub. احتفظ بهما داخل `.env` فقط.

## 5) الصوت (اختياري)
```bash
python -m pip install -r requirements-voice.txt
```
ويحتاج `ffmpeg` و`libsodium` وهي مثبتة من `install-termux.sh`.

## 6) لوحة الويب (اختياري)
```bash
python -m pip install -r requirements-dashboard.txt
```
ثم فعّل `DASHBOARD_ENABLED=true` وأكمل بقية المتغيرات في `.env`.

## حل المشاكل الشائعة
| المشكلة | الحل |
|---|---|
| `DISCORD_TOKEN is missing` | ضع التوكن في `.env` بدون مسافات قبل أو بعد |
| `Improper token has been passed` | التوكن غلط أو قديم، سوّ Reset Token |
| `Pillow` لا يتثبّت | شغّل `pkg install libjpeg-turbo libpng freetype` ثم أعد `pip install -r requirements.txt` |
| الترحيب مكسّر بالعربي | ثبّت `arabic-reshaper` و`python-bidi` من requirements.txt |
| `ميزة الصوت غير مثبتة` | نفّذ الخطوة 5 |
| الأوامر ما تظهر في ديسكورد | انتظر دقيقة، وتأكد أن البوت دُعي بصلاحيات `applications.commands` |

## الميزات الجديدة بعد هذا التحديث
بعد إعادة تشغيل البوت وانتظار مزامنة أوامر Slash:
- التذاكر: زر **نسخة HTML** يرسل ملفاً منسقاً يفتح بالمتصفح.
- التحقق: `/verifysetup` ثم `/verifypanel` ثم `/verifyadminpanel` لنشر أزرار الإدارة، أو `/verifylockdown enabled:true`.
- إيقاف التحقق واسترجاع الصلاحيات: `/verifylockdown enabled:false`.
- التقديمات: `/applicationpanel` ثم اختر قناة اللوحة وقناة المراجعة ونوع التقديم.
- إحصائيات الطلبات: `/applicationstats`.

أنشئ فئة مستقلة لقناة التحقق فقط قبل تشغيل القفل. النظام يحفظ صلاحيات الأعضاء والرتبة المحددة ويعيدها عند التحقق أو إيقاف القفل. خذ نسخة احتياطية من `data/ameer.sqlite3` قبل التفعيل، وجرّب على سيرفر تجريبي أولاً. أعضاء Administrator ومالك السيرفر يتجاوزون قيود القنوات بطبيعة Discord.
