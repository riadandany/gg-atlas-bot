"""Built-in server templates, in the same shape Discord uses for templates."""
VIEW = 1 << 10

# key: (title, [(category, staff_only, text channels, voice channels)])
READY = {
    "gaming": ("سيرفر ألعاب", [
        ("📌 البداية", False, ["القوانين", "الترحيب", "الإعلانات"], []),
        ("🎮 الألعاب", False, ["الدردشة", "البحث-عن-فريق", "المقاطع"], ["سكواد 1", "سكواد 2"]),
        ("🛡️ الإدارة", True, ["شات-الإدارة", "السجلات", "التقديمات"], [])]),
    "community": ("مجتمع عربي", [
        ("📌 البداية", False, ["القوانين", "الترحيب", "الإعلانات"], []),
        ("💬 المجلس", False, ["الدردشة", "الصور", "الاقتراحات"], ["المجلس", "هدوء"]),
        ("🛡️ الإدارة", True, ["شات-الإدارة", "السجلات", "التقديمات"], [])]),
    "store": ("متجر", [
        ("📌 البداية", False, ["القوانين", "الترحيب", "الإعلانات"], []),
        ("🛒 المتجر", False, ["المنتجات", "الأسعار", "آراء-العملاء", "الدعم"], []),
        ("🛡️ الإدارة", True, ["شات-الإدارة", "السجلات", "التقديمات"], [])]),
}

def template_data(key: str) -> dict:
    roles = [{"id": 0, "name": "@everyone"}] + [
        {"id": i, "name": name, "color": color, "hoist": i > 1, "permissions": 0}
        for i, (name, color) in enumerate((("عضو", 0x95A5A6), ("الدعم", 0x3498DB), ("الإدارة", 0xD8B566)), 1)]
    channels, ident = [], 100
    for position, (category, staff, texts, voices) in enumerate(READY[key][1]):
        overwrites = [{"id": 0, "deny": VIEW}, {"id": 2, "allow": VIEW}, {"id": 3, "allow": VIEW}] if staff else []
        parent = ident = ident + 1
        channels.append({"id": parent, "type": 4, "name": category, "position": position, "permission_overwrites": overwrites})
        for kind, name in [(0, n) for n in texts] + [(2, n) for n in voices]:
            ident += 1
            channels.append({"id": ident, "type": kind, "name": name, "parent_id": parent, "position": ident, "permission_overwrites": overwrites})
    return {"roles": roles, "channels": channels}
