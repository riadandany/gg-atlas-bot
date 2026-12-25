#!/data/data/com.termux/files/usr/bin/bash
# تثبيت ATLAS BOT ULTRA على Termux (مرة واحدة فقط).
set -e
cd "$(dirname "$0")"
echo "==> تحديث حزم Termux"
pkg update -y && pkg upgrade -y
echo "==> تثبيت الأدوات المطلوبة للبناء والصور والصوت"
pkg install -y python git clang make libjpeg-turbo libpng freetype libwebp libffi openssl libsodium ffmpeg
echo "==> تثبيت مكتبات Python الأساسية"
python -m pip install --upgrade pip wheel setuptools
if ! python -m pip install -r requirements.txt; then
  echo "!! تعذر تثبيت المتطلبات كاملة. سأعيد المحاولة دون Pillow حتى يعمل البوت برسائل ترحيب نصية."
  if ! python -m pip install -r <(grep -vi '^Pillow' requirements.txt); then
    echo "تعذر تثبيت المتطلبات الأساسية. راجع رسالة pip أعلاه ثم أعد المحاولة."
    exit 1
  fi
fi
echo "==> (اختياري) الصوت والموسيقى:"
echo "    python -m pip install -r requirements-voice.txt"
echo "==> (اختياري) لوحة الويب:"
echo "    python -m pip install -r requirements-dashboard.txt"
if [ ! -f .env ]; then cp .env.example .env; fi
echo "==> تم. افتح .env وضع التوكن الجديد بعد DISCORD_TOKEN= ثم شغّل: ./start-termux.sh"
