import asyncio
import unittest
from tts_rules import audio_suffix, chunks, complete_audio_future, stations

class Tts(unittest.TestCase):
    def test_chunks(self):
        parts = chunks("كلمة " * 100 + "x" * 450)
        self.assertTrue(all(0 < len(p) <= 200 for p in parts))
        self.assertEqual(chunks("  "), [])

    def test_stations(self):
        self.assertEqual(stations("a | https://x/y\nbad | file:///etc"), {"a": "https://x/y"})

    def test_audio_suffix_matches_wav_and_edge_mp3_containers(self):
        self.assertEqual(audio_suffix(b"RIFF\x00\x00\x00\x00WAVEfmt "), ".wav")
        self.assertEqual(audio_suffix(b"ID3\x04\x00\x00"), ".mp3")

    def test_audio_suffix_rejects_unknown_container(self):
        with self.assertRaises(ValueError):
            audio_suffix(b"not an audio stream")


class AudioCallback(unittest.IsolatedAsyncioTestCase):
    async def test_callback_error_is_propagated_to_future(self):
        future = asyncio.get_running_loop().create_future()
        failure = RuntimeError("ffmpeg decode failed")
        complete_audio_future(future, failure)
        with self.assertRaisesRegex(RuntimeError, "ffmpeg decode failed"):
            await future

    async def test_successful_callback_resolves_future(self):
        future = asyncio.get_running_loop().create_future()
        complete_audio_future(future, None)
        self.assertIsNone(await future)
