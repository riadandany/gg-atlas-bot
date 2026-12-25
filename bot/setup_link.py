"""python setup_link.py        prepares .env for the website link
python setup_link.py test   checks that the website accepts the secret"""
import json, secrets, sys, urllib.error, urllib.request
from pathlib import Path

ENV = Path(__file__).with_name(".env")
lines = ENV.read_text(encoding="utf-8").splitlines() if ENV.exists() else []


def read(key):
    return next((l.split("=", 1)[1].strip() for l in reversed(lines) if l.startswith(key + "=")), "")


def write(key, value):
    global lines
    lines = [l for l in lines if not l.startswith(key + "=")] + [f"{key}={value}"]


site = (read("ATLAS_SITE_URL") or "https://gg-atlas-bot.vercel.app").rstrip("/")
secret = read("ATLAS_SYNC_SECRET")
if len(secret) < 32:
    secret = secrets.token_hex(32)
write("ATLAS_SITE_URL", site)
write("ATLAS_SYNC_SECRET", secret)
ENV.write_text("\n".join(lines) + "\n", encoding="utf-8")

if "test" in sys.argv:
    request = urllib.request.Request(site + "/api/atlas/bot/sync", data=json.dumps({"guilds": []}).encode(),
                                     headers={"Authorization": "Bearer " + secret, "Content-Type": "application/json"})
    try:
        urllib.request.urlopen(request, timeout=25)
        print("✅ الموقع قبل المفتاح. شغّل البوت الآن.")
    except urllib.error.HTTPError as error:
        print("❌ المفتاح غير مضاف في Vercel أو مختلف، أو لم تعد النشر." if error.code == 401 else f"❌ خطأ من الموقع: {error.code}")
    except OSError as error:
        print("❌ تعذر الوصول للموقع:", error)
else:
    print("1) أضف في Vercel متغيراً اسمه ATLAS_SYNC_SECRET بهذه القيمة (لا ترسلها لأحد):\n")
    print(secret)
    print("\n2) أعد النشر (Redeploy).\n3) شغّل: python setup_link.py test")
