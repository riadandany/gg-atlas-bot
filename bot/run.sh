#!/usr/bin/env bash
# تشغيل ATLAS BOT ULTRA على Linux / VPS.
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "تم إنشاء .env. أضف DISCORD_TOKEN ثم شغّل ./run.sh مجدداً."
  exit 0
fi

if [[ ! -d .venv ]]; then python3 -m venv .venv; fi
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt

# اقرأ إعداد لوحة الويب بعد ضمان وجود .env.
if grep -Eiq '^DASHBOARD_ENABLED=(true|1|yes|on)[[:space:]]*$' .env; then
  pip install -r requirements-dashboard.txt
fi

if ! grep -Eq '^DISCORD_TOKEN=[^[:space:]#].+' .env || grep -q 'PUT_YOUR_BOT_TOKEN_HERE' .env; then
  echo 'ضع توكن ديسكورد الصحيح في .env بعد DISCORD_TOKEN= ثم شغّل ./run.sh.'
  exit 1
fi

exec python main.py
