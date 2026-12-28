"""Pure helpers for speech text, audio containers, and playback callbacks."""

import asyncio


def audio_suffix(audio: bytes) -> str:
    """Return the matching file suffix for TTS providers used by the bot."""
    if audio.startswith(b"RIFF") and audio[8:12] == b"WAVE":
        return ".wav"
    # Edge TTS emits MPEG audio by default; Groq responses are requested as WAV.
    if audio.startswith(b"ID3") or (len(audio) > 1 and audio[0] == 0xFF and audio[1] & 0xE0 == 0xE0):
        return ".mp3"
    raise ValueError("Unsupported TTS audio container")


def complete_audio_future(future: asyncio.Future, error: Exception | None) -> None:
    """Propagate the voice player's callback result to its awaiting Future."""
    if future.done():
        return
    if error is None:
        future.set_result(None)
    else:
        future.set_exception(error)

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
