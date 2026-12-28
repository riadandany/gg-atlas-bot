"""Pure helpers for restoring settings: which keys belong to a part, and old ids -> new ids."""
PARTS = {
    "welcome": ("welcome_", "dm_", "autorole"),
    "tickets": ("ticket", "panel"),
    "protection": ("anti", "raid", "nuke"),
    "logs": ("log",),
    "all": ("",),
}
PRIVATE = ("atlas_backups", "template_last")

def pick(settings: dict, part: str) -> dict:
    return {k: v for k, v in settings.items() if k not in PRIVATE and k.startswith(PARTS[part])}

def remap(value, ids: dict[str, int]):
    """Replace ids anywhere inside a setting, keeping int as int and str as str."""
    if isinstance(value, dict):
        return {k: remap(v, ids) for k, v in value.items()}
    if isinstance(value, list):
        return [remap(v, ids) for v in value]
    if isinstance(value, (int, str)) and not isinstance(value, bool) and str(value) in ids:
        new = ids[str(value)]
        return str(new) if isinstance(value, str) else new
    return value
