#!/data/data/com.termux/files/usr/bin/bash
# تشغيل ATLAS BOT ULTRA على Termux مع إعادة التشغيل عند التوقف المفاجئ.
set -u
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  cp .env.example .env
  echo "تم إنشاء .env. افتحه وأضف DISCORD_TOKEN ثم أعد تشغيل السكربت."
  exit 0
fi

if ! grep -Eq '^DISCORD_TOKEN=[^[:space:]#].+' .env || grep -q 'PUT_YOUR_BOT_TOKEN_HERE' .env; then
  echo "ضع توكن ديسكورد الصحيح في .env بعد DISCORD_TOKEN= ثم شغّل السكربت مرة ثانية."
  exit 1
fi

command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock
stop_bot() {
  echo "تم إيقاف البوت."
  exit 0
}
trap stop_bot INT TERM

while true; do
  python main.py
  code=$?
  if [ "$code" -eq 0 ]; then
    echo "انتهى تشغيل البوت بشكل طبيعي."
    break
  fi
  echo "توقف البوت برمز $code. إعادة التشغيل بعد 10 ثوانٍ... (Ctrl+C للإيقاف)"
  sleep 10
done
