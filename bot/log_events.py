"""Every log type: key -> Arabic label. The dashboard cards are built from this."""
EVENTS = {
    "member_join": "دخول عضو", "member_leave": "خروج عضو", "nickname": "تغيير الاسم", "member_roles": "رتب الأعضاء",
    "msg_delete": "حذف رسالة", "msg_edit": "تعديل رسالة", "msg_bulk": "حذف جماعي", "voice": "الرومات الصوتية",
    "ban": "الحظر", "unban": "فك الحظر", "kick": "الطرد", "timeout": "الإسكات",
    "role_create": "إنشاء رتبة", "role_delete": "حذف رتبة", "role_update": "تعديل رتبة",
    "channel_create": "إنشاء قناة", "channel_delete": "حذف قناة", "channel_update": "تعديل قناة",
    "server_update": "إعدادات السيرفر", "invites": "الدعوات", "webhooks": "الويبهوك", "emojis": "الإيموجي والملصقات",
    "threads": "المواضيع", "bot_add": "إضافة بوت", "ticket_open": "فتح تذكرة", "ticket_claim": "استلام تذكرة",
    "ticket_close": "إغلاق وإعادة فتح التذاكر",
}

def audit_key(action: str, changed: set[str]) -> str | None:
    """Audit log action name -> log type."""
    if action in EVENTS:
        return action
    if action == "member_update":
        return "timeout" if "timed_out_until" in changed else "nickname" if "nick" in changed else None
    if action == "member_role_update":
        return "member_roles"
    if action.startswith("overwrite_"):
        return "channel_update"
    if action == "guild_update":
        return "server_update"
    for prefix, key in (("invite_", "invites"), ("webhook_", "webhooks"), ("emoji_", "emojis"), ("sticker_", "emojis"), ("thread_", "threads")):
        if action.startswith(prefix):
            return key
    return None
