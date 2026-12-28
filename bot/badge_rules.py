"""Which badges a member has earned."""

def badges(messages: int, days_here: int, tickets_handled: int, events_joined: int) -> list[str]:
    rules = (
        (messages >= 100, "💬 متحدث"), (messages >= 1000, "🔥 نشيط جدًا"), (messages >= 5000, "👑 أسطورة الشات"),
        (days_here >= 180, "🛡️ عضو قديم"), (days_here >= 365, "💎 عام كامل"),
        (tickets_handled >= 10, "🤝 مساعد"), (tickets_handled >= 50, "🏆 بطل الدعم"),
        (events_joined >= 5, "🎉 محب الفعاليات"),
    )
    return [name for earned, name in rules if earned]
