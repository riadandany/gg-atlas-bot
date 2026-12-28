"""Pure helpers and a small curated list for scheduled azkar messages."""
from __future__ import annotations

INTERVALS_MINUTES = (30, 60, 180, 720)
AZKAR = (
    "سُبْحَانَ اللهِ وَبِحَمْدِهِ، سُبْحَانَ اللهِ الْعَظِيمِ.",
    "لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ.",
    "أَسْتَغْفِرُ اللهَ وَأَتُوبُ إِلَيْهِ.",
    "اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ.",
    "سُبْحَانَ اللهِ، وَالْحَمْدُ لِلَّهِ، وَلَا إِلَهَ إِلَّا اللهُ، وَاللهُ أَكْبَرُ.",
    "لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللهِ.",
    "رَضِيتُ بِاللهِ رَبًّا، وَبِالْإِسْلَامِ دِينًا، وَبِمُحَمَّدٍ نَبِيًّا.",
    "اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنَّا.",
)


def interval_minutes(value) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return 60
    return number if number in INTERVALS_MINUTES else 60


def azkar_at(index: int) -> str:
    return AZKAR[int(index) % len(AZKAR)]
