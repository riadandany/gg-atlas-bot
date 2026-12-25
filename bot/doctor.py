from __future__ import annotations

"""فحص محلي سريع لمشروع ATLAS BOT ULTRA دون الاتصال بـ Discord أو Groq."""

import ast
import importlib.util
import os
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
REQUIRED_IMPORTS = {
    "discord": "discord.py",
    "aiosqlite": "aiosqlite",
    "dotenv": "python-dotenv",
    "aiohttp": "aiohttp",
}
OPTIONAL_IMPORTS = {
    "PIL": "Pillow (بطاقات الترحيب)",
    "arabic_reshaper": "arabic-reshaper (تشكيل العربية في الصور)",
    "bidi": "python-bidi (اتجاه العربية في الصور)",
}
REQUIRED_TABLES = {
    "settings", "tickets", "warnings", "economy", "xp", "giveaways",
    "giveaway_entries", "suggestions", "cases", "applications", "ratings",
    "verification_snapshots", "reminders", "afk", "starboard_posts",
}


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        values[key.strip()] = value
    return values


def check_python_sources() -> tuple[bool, int]:
    sources = sorted(BASE.rglob("*.py"))
    failures = []
    for path in sources:
        try:
            ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        except (SyntaxError, UnicodeError) as exc:
            failures.append(f"{path.relative_to(BASE)}: {exc}")
    if failures:
        for item in failures:
            print(f"  [خطأ] صياغة Python: {item}")
        return False, len(sources)
    print(f"  [OK] صياغة {len(sources)} ملف Python سليمة.")
    return True, len(sources)


def check_imports(required: bool) -> bool:
    packages = REQUIRED_IMPORTS if required else OPTIONAL_IMPORTS
    ok = True
    for module, label in packages.items():
        present = importlib.util.find_spec(module) is not None
        state = "OK" if present else ("مفقود" if required else "اختياري غير مثبت")
        print(f"  [{'OK' if present else ('خطأ' if required else 'تنبيه')}] {label}: {state}")
        if required and not present:
            ok = False
    return ok


def check_env() -> bool:
    env_path = BASE / ".env"
    if not env_path.exists():
        print("  [تنبيه] ملف .env غير موجود؛ انسخ .env.example إلى .env أولاً.")
        return False
    env = read_env(env_path)
    token = env.get("DISCORD_TOKEN", "").strip()
    token_ok = bool(token) and not token.startswith("PUT_YOUR_")
    groq_ok = bool(env.get("GROQ_API_KEY", "").strip())
    dash_enabled = env.get("DASHBOARD_ENABLED", "false").strip().lower() in {"1", "true", "yes", "on"}
    print(f"  [{'OK' if token_ok else 'خطأ'}] DISCORD_TOKEN: {'موجود' if token_ok else 'فارغ أو ما زال مثالاً'}")
    print(f"  [{'OK' if groq_ok else 'تنبيه'}] GROQ_API_KEY: {'موجود (لن تتم طباعة قيمته)' if groq_ok else 'غير موجود؛ ميزة AI لن تعمل'}")
    dashboard_ok = True
    if dash_enabled:
        needed = ("DASHBOARD_CLIENT_ID", "DASHBOARD_CLIENT_SECRET", "DASHBOARD_REDIRECT_URI", "DASHBOARD_SESSION_SECRET")
        missing = [key for key in needed if not env.get(key, "").strip() or "YOUR-" in env.get(key, "") or "CHANGE_THIS" in env.get(key, "")]
        dashboard_ok = not missing
        print(f"  [{'OK' if dashboard_ok else 'تنبيه'}] إعداد لوحة الويب: {'مكتمل مبدئياً' if dashboard_ok else 'إعدادات ناقصة: ' + ', '.join(missing)}")
    return token_ok and dashboard_ok


def check_database() -> bool:
    path = BASE / "data" / "ameer.sqlite3"
    if not path.exists():
        print("  [تنبيه] قاعدة البيانات غير موجودة بعد؛ سيُنشئها البوت عند التشغيل.")
        return True
    try:
        with sqlite3.connect(path) as conn:
            result = conn.execute("PRAGMA integrity_check").fetchone()[0]
            tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        missing = sorted(REQUIRED_TABLES - tables)
        good = result == "ok" and not missing
        print(f"  [{'OK' if good else 'خطأ'}] SQLite integrity_check: {result}")
        if missing:
            print("  [تنبيه] جداول غير موجودة: " + ", ".join(missing))
        return good
    except sqlite3.Error as exc:
        print(f"  [خطأ] تعذر فحص SQLite: {exc}")
        return False


def check_extensions() -> bool:
    """Check that every configured cog file exists before the bot starts."""
    bot_file = BASE / "bot.py"
    try:
        tree = ast.parse(bot_file.read_text(encoding="utf-8"), filename=str(bot_file))
        extensions = None
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign) and any(
                isinstance(target, ast.Name) and target.id == "EXTENSIONS" for target in node.targets
            ):
                extensions = ast.literal_eval(node.value)
                break
        if not isinstance(extensions, (tuple, list)):
            raise ValueError("EXTENSIONS was not found or is not a literal list")
        missing = []
        for extension in extensions:
            module_path = BASE.joinpath(*str(extension).split(".")).with_suffix(".py")
            if not module_path.is_file():
                missing.append(str(extension))
        if missing:
            print("  [خطأ] وحدات غير موجودة: " + ", ".join(missing))
            return False
        print(f"  [OK] كل وحدات البوت موجودة ({len(extensions)} وحدة).")
        return True
    except (OSError, SyntaxError, ValueError, TypeError) as exc:
        print(f"  [خطأ] تعذر فحص وحدات البوت: {exc}")
        return False


def check_shell() -> bool:
    bash = shutil.which("bash")
    scripts = ("run.sh", "install-termux.sh", "start-termux.sh")
    if not bash:
        print("  [تنبيه] bash غير متوفر؛ تم تجاوز فحص سكربتات التشغيل.")
        return True
    ok = True
    for name in scripts:
        path = BASE / name
        if not path.exists():
            continue
        result = subprocess.run([bash, "-n", str(path)], capture_output=True, text=True)
        passed = result.returncode == 0
        print(f"  [{'OK' if passed else 'خطأ'}] {name}: {'سليم' if passed else result.stderr.strip()}")
        ok = ok and passed
    return ok


def main() -> int:
    print("\nATLAS BOT ULTRA — فحص ما قبل التشغيل")
    print("=" * 44)
    print(f"Python: {sys.version.split()[0]} | المسار: {BASE}")
    results = []
    print("\n1) ملفات Python")
    results.append(check_python_sources()[0])
    print("\n2) المكتبات المطلوبة")
    results.append(check_imports(required=True))
    print("\n3) المكتبات الاختيارية")
    check_imports(required=False)
    print("\n4) الإعدادات السرية")
    results.append(check_env())
    print("\n5) قاعدة البيانات")
    results.append(check_database())
    print("\n6) وحدات البوت")
    results.append(check_extensions())
    print("\n7) سكربتات التشغيل")
    results.append(check_shell())
    passed = sum(results)
    print("\n" + "=" * 44)
    if all(results):
        print(f"[نجاح] اجتازت الفحوصات الأساسية ({passed}/{len(results)}). يلزم اختبار الاتصال الفعلي بديسكورد وGroq.")
        return 0
    print(f"[بحاجة إلى إصلاح] اجتازت الفحوصات {passed}/{len(results)}. عالج العناصر التي تحمل [خطأ] أو [تنبيه].")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
