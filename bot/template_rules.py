"""Pure helpers for server templates (no discord import, so they are testable)."""
import re

ADMINISTRATOR = 1 << 3

def parse_code(value: str) -> str | None:
    m = re.fullmatch(r"<?(?:(?:https?://)?(?:discord\.new/|discord(?:app)?\.com/template/))?([A-Za-z0-9]{2,32})/?>?", value.strip())
    return m.group(1) if m else None

def safe_bits(value, allowed: int) -> int:
    """Never grant Administrator, or anything the bot does not have itself."""
    return int(value or 0) & allowed & ~ADMINISTRATOR
