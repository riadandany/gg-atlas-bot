"""Pure text helpers for speech."""

def chunks(text: str, limit: int = 200) -> list[str]:
    """Split on spaces so each part fits Groq's per-request limit."""
    parts, current = [], ""
    for word in text.split():
        while len(word) > limit:
            if current:
                parts.append(current)
                current = ""
            parts.append(word[:limit])
            word = word[limit:]
        if current and len(current) + 1 + len(word) > limit:
            parts.append(current)
            current = word
        else:
            current = f"{current} {word}".strip()
    return parts + [current] if current else parts

def stations(raw: str) -> dict[str, str]:
    """Lines of "name | https://stream"."""
    found = {}
    for line in (raw or "").splitlines():
        name, _, url = (p.strip() for p in line.partition("|"))
        if name and url.startswith(("https://", "http://")):
            found[name[:80]] = url
    return found
