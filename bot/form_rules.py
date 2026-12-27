"""One question per line; Discord allows 5 inputs per modal and 45 characters per label."""

def questions(raw, default=()) -> list[str]:
    lines = [line.strip()[:45] for line in str(raw or "").splitlines() if line.strip()]
    return list(dict.fromkeys(lines))[:5] or list(default)
