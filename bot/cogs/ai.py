from __future__ import annotations

import asyncio
import logging
import os
import time
from collections import defaultdict, deque

import aiohttp
import discord
from discord import app_commands
from discord.ext import commands

from .common import BRAND, make_embed

log = logging.getLogger("ameer.ai")

API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "openai/gpt-oss-20b"
SYSTEM_PROMPT = (
    "أنت ATLAS AI، مساعد ذكي وودود داخل سيرفر ديسكورد. "
    "أجب بلغة المستخدم، وافهم اللهجات العربية ومنها اللهجة الأردنية. "
    "كن واضحاً ومفيداً، ولا تدّعِ أنك نفذت إجراءً داخل ديسكورد أو أنك تعرف معلومات غير متاحة لك. "
    "استخدم Markdown بشكل مناسب، واختصر عندما يطلب المستخدم ذلك. "
    "إذا كان السؤال غير واضح فاطلب توضيحاً واحداً."
)


class AICog(commands.Cog):
    """Groq-powered AI chat restricted to the channel selected by a server admin."""
    ai = app_commands.Group(
        name="ai",
        description="إعدادات ومساعد ATLAS AI",
        guild_only=True
    )

    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.model = os.getenv("GROQ_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
        self._histories: dict[tuple[int, int, int], deque[dict[str, str]]] = defaultdict(
            lambda: deque(maxlen=16)
        )
        self._last_request: dict[tuple[int, int], float] = {}
        self._last_activity: dict[tuple[int, int, int], float] = {}
        self._user_locks: dict[tuple[int, int, int], asyncio.Lock] = {}
        self._last_cleanup = time.monotonic()
        self._semaphore = asyncio.Semaphore(3)
        self._session: aiohttp.ClientSession | None = None

    async def cog_load(self) -> None:
        timeout = aiohttp.ClientTimeout(total=50, connect=12)
        self._session = aiohttp.ClientSession(timeout=timeout)

    async def cog_unload(self) -> None:
        if self._session and not self._session.closed:
            await self._session.close()
        self._session = None

    @ai.command(name="setup", description="تفعيل مساعد ATLAS AI في قناة تختارها")
    @app_commands.describe(channel="القناة التي سيرد فيها الذكاء الاصطناعي تلقائياً")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.guild_only()
    async def ai_setup(
        self, interaction: discord.Interaction, channel: discord.TextChannel
    ) -> None:
        if interaction.guild is None:
            await interaction.response.send_message("هذا الأمر داخل السيرفر فقط.", ephemeral=True)
            return
        me = interaction.guild.me
        if me is None:
            await interaction.response.send_message("تعذر التحقق من صلاحيات البوت.", ephemeral=True)
            return
        permissions = channel.permissions_for(me)
        if not (permissions.view_channel and permissions.send_messages and permissions.read_message_history):
            await interaction.response.send_message(
                "لا أملك صلاحيات مشاهدة القناة وإرسال الرسائل وقراءة سجلها. عدّل صلاحياتي ثم أعد المحاولة.",
                ephemeral=True,
            )
            return

        await self.bot.db.set(interaction.guild.id, "ai_channel_id", channel.id)
        self._clear_guild_history(interaction.guild.id)
        embed = make_embed(
            "تم تفعيل ATLAS AI بنجاح 🤖",
            f"القناة المحددة: {channel.mention}\n\n"
            "من الآن، أي عضو يكتب رسالة في هذه القناة سيحصل على رد تلقائي من الذكاء الاصطناعي.\n"
            "استخدم `/ai setup` مرة أخرى لتغيير القناة.",
            BRAND,
        )
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @ai.command(name="clear", description="مسح ذاكرة محادثتك الخاصة مع ATLAS AI")
    @app_commands.guild_only()
    async def ai_clear(self, interaction: discord.Interaction) -> None:
        if interaction.guild is None:
            await interaction.response.send_message("هذا الأمر داخل السيرفر فقط.", ephemeral=True)
            return
        configured_channel = await self.bot.db.get(interaction.guild.id, "ai_channel_id")
        key = (interaction.guild.id, int(configured_channel or 0), interaction.user.id)
        self._histories.pop(key, None)
        self._last_activity.pop(key, None)
        lock = self._user_locks.get(key)
        if lock is not None and not lock.locked():
            self._user_locks.pop(key, None)
        await interaction.response.send_message(
            "تم مسح سياق محادثتك مع ATLAS AI. ابدأ من جديد متى ما أردت.", ephemeral=True
        )

    @ai.command(name="disable", description="إيقاف مساعد ATLAS AI في هذا السيرفر")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.guild_only()
    async def ai_disable(self, interaction: discord.Interaction) -> None:
        if interaction.guild is None:
            return await interaction.response.send_message("هذا الأمر داخل السيرفر فقط.", ephemeral=True)
        await self.bot.db.set(interaction.guild.id, "ai_channel_id", None)
        self._clear_guild_history(interaction.guild.id)
        await interaction.response.send_message(
            embed=make_embed("تم إيقاف ATLAS AI", "لن يرد المساعد تلقائياً في أي قناة حتى تفعيله مجدداً عبر `/ai setup`.", BRAND),
            ephemeral=True,
        )

    @ai.command(name="status", description="عرض حالة إعداد مساعد ATLAS AI")
    @app_commands.checks.has_permissions(manage_guild=True)
    @app_commands.guild_only()
    async def ai_status(self, interaction: discord.Interaction) -> None:
        if interaction.guild is None:
            return await interaction.response.send_message("هذا الأمر داخل السيرفر فقط.", ephemeral=True)
        channel_id = await self.bot.db.get(interaction.guild.id, "ai_channel_id")
        channel = interaction.guild.get_channel(int(channel_id)) if channel_id else None
        key_ready = bool(os.getenv("GROQ_API_KEY", "").strip())
        description = (
            f"**القناة:** {channel.mention if isinstance(channel, discord.TextChannel) else 'غير مفعّلة'}\n"
            f"**النموذج:** `{self.model}`\n"
            f"**مفتاح Groq:** {'موجود' if key_ready else 'غير مضبوط'}"
        )
        await interaction.response.send_message(
            embed=make_embed("حالة ATLAS AI", description, BRAND), ephemeral=True
        )

    def _clear_guild_history(self, guild_id: int) -> None:
        for key in [key for key in self._histories if key[0] == guild_id]:
            self._histories.pop(key, None)
            self._last_activity.pop(key, None)
            lock = self._user_locks.get(key)
            if lock is not None and not lock.locked():
                self._user_locks.pop(key, None)

    def _cleanup_state(self, now: float) -> None:
        """Expire inactive in-memory chat state to keep a long-running bot bounded."""
        if now - self._last_cleanup < 300:
            return
        cutoff = now - 6 * 60 * 60
        expired = [key for key, touched in self._last_activity.items() if touched < cutoff]
        for key in expired:
            lock = self._user_locks.get(key)
            if lock is not None and lock.locked():
                continue
            self._histories.pop(key, None)
            self._last_activity.pop(key, None)
            self._user_locks.pop(key, None)
            self._last_request.pop((key[0], key[2]), None)
        self._last_cleanup = now

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        if message.guild is None or message.author.bot or message.webhook_id:
            return
        try:
            channel_id = await self.bot.db.get(message.guild.id, "ai_channel_id")
        except Exception:
            log.exception("Could not read AI channel setting")
            return
        if not channel_id or message.channel.id != int(channel_id):
            return
        content = (message.content or "").strip()
        if not content:
            return
        if len(content) > 6000:
            await message.reply(
                "رسالتك طويلة جداً. اختصرها إلى 6000 حرف أو أقل وحاول مرة ثانية.",
                mention_author=False,
                allowed_mentions=discord.AllowedMentions.none(),
            )
            return

        api_key = os.getenv("GROQ_API_KEY", "").strip()
        if not api_key:
            await message.reply(
                "ميزة AI غير جاهزة بعد. على مالك البوت إضافة GROQ_API_KEY داخل ملف `.env` ثم إعادة التشغيل.",
                mention_author=False,
                allowed_mentions=discord.AllowedMentions.none(),
            )
            return
        if self._session is None or self._session.closed:
            log.error("Groq HTTP session is not available")
            return

        user_key = (message.guild.id, message.channel.id, message.author.id)
        cooldown_key = (message.guild.id, message.author.id)
        now = time.monotonic()
        self._cleanup_state(now)
        self._last_activity[user_key] = now
        wait = 3.0 - (now - self._last_request.get(cooldown_key, 0.0))
        if wait > 0:
            await message.reply(
                f"تمهّل قليلاً، جرّب بعد {wait:.1f} ثانية.",
                mention_author=False,
                allowed_mentions=discord.AllowedMentions.none(),
            )
            return
        self._last_request[cooldown_key] = now

        lock = self._user_locks.setdefault(user_key, asyncio.Lock())
        async with lock:
            history = self._histories[user_key]
            user_turn = {"role": "user", "content": f"{message.author.display_name}: {content}"}
            # Do not mutate saved history until the provider returns a usable answer.
            payload = {
                "model": self.model,
                "messages": [{"role": "system", "content": SYSTEM_PROMPT}, *list(history), user_turn],
                "max_completion_tokens": 900,
                "stream": False,
            }
            try:
                async with self._semaphore:
                    async with message.channel.typing():
                        async with self._session.post(
                            API_URL,
                            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                            json=payload,
                        ) as response:
                            if response.status == 429:
                                await message.reply(
                                    "وصلنا مؤقتاً إلى حد الطلبات المجانية من مزود AI. انتظر قليلاً ثم حاول مجدداً.",
                                    mention_author=False,
                                    allowed_mentions=discord.AllowedMentions.none(),
                                )
                                return
                            if response.status in (401, 403):
                                log.error("Groq rejected the API key (HTTP %s)", response.status)
                                await message.reply(
                                    "مفتاح Groq غير صحيح أو غير مفعّل. راجع GROQ_API_KEY في ملف `.env`.",
                                    mention_author=False,
                                    allowed_mentions=discord.AllowedMentions.none(),
                                )
                                return
                            if response.status >= 400:
                                details = await response.text()
                                log.error("Groq API error HTTP %s: %s", response.status, details[:1000])
                                await message.reply(
                                    "تعذر على خدمة AI معالجة الطلب حالياً. جرّب مرة ثانية بعد قليل.",
                                    mention_author=False,
                                    allowed_mentions=discord.AllowedMentions.none(),
                                )
                                return
                            data = await response.json()
                answer = data["choices"][0]["message"]["content"]
                if isinstance(answer, list):
                    answer = "\n".join(
                        part.get("text", "") for part in answer if isinstance(part, dict)
                    )
                answer = str(answer or "").strip()
                if not answer:
                    await message.reply(
                        "ما قدرت أجهز إجابة واضحة. جرّب صياغة السؤال بطريقة ثانية.",
                        mention_author=False,
                        allowed_mentions=discord.AllowedMentions.none(),
                    )
                    return
                history.append(user_turn)
                history.append({"role": "assistant", "content": answer[:12000]})
                # Discord caps message content at 2000 characters.
                chunks = [answer[i : i + 1900] for i in range(0, len(answer), 1900)]
                for index, chunk in enumerate(chunks):
                    if index == 0:
                        await message.reply(
                            chunk,
                            mention_author=False,
                            allowed_mentions=discord.AllowedMentions.none(),
                        )
                    else:
                        await message.channel.send(
                            chunk, allowed_mentions=discord.AllowedMentions.none()
                        )
            except asyncio.TimeoutError:
                await message.reply(
                    "تأخر رد خدمة AI وانتهت مهلة الاتصال. حاول مرة ثانية.",
                    mention_author=False,
                    allowed_mentions=discord.AllowedMentions.none(),
                )
            except (aiohttp.ClientError, ValueError, TypeError, KeyError, IndexError):
                log.exception("AI request failed")
                await message.reply(
                    "صار خطأ أثناء الاتصال بالذكاء الاصطناعي. جرّب بعد قليل.",
                    mention_author=False,
                    allowed_mentions=discord.AllowedMentions.none(),
                )
            except discord.HTTPException:
                log.exception("Could not send AI response to Discord")


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(AICog(bot))
