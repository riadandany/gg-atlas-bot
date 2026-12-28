"""Pure risk helpers."""

def risk(joins: int, young: int) -> str:
    """joins/young = members joined in the last 10 minutes, and how many have new accounts."""
    if joins >= 15 or young >= 8:
        return "🔴 مرتفع"
    if joins >= 6 or young >= 3:
        return "🟠 متوسط"
    return "🟢 منخفض"

def too_young(age_days: float, minimum: int) -> bool:
    return minimum > 0 and age_days < minimum
