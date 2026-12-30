"""One log per event type, each with its own toggle, channel and colour."""
import discord
from discord.ext import commands

from cogs.common import log_event
from log_events import EVENTS, audit_key


def message_content_summary(content: str) -> str:
    """Keep audit usefulness without copying secrets or private message text."""
    return f"[محتوى الرسالة مخفي حفاظاً على الخصوصية — {len(content)} حرفاً]" if content else "[لا يوجد نص]"


async def send_log(bot, guild: discord.Guild, key: str, text: str, *, fallback: bool = False) -> None:
    settings = await bot.db.settings(guild.id)
    if not settings.get(f"logx_{key}"):
        if fallback:
            await log_event(bot, guild, text)
        return
    channel = guild.get_channel(int(settings.get(f"logx_{key}_channel") or settings.get("log_channel") or 0))
    if channel is None:
        return
    color = str(settings.get(f"logx_{key}_color") or "d8b566")
    embed = discord.Embed(title=EVENTS[key], description=text[:4000], colour=int(color, 16), timestamp=discord.utils.utcnow())
    try:
        await channel.send(embed=embed, allowed_mentions=discord.AllowedMentions.none())
    except discord.HTTPException:
        pass


def who(user) -> str:
    return f"<@{user.id}> (`{user.id}`)" if user else "غير معروف"


class ServerLogs(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @commands.Cog.listener()
    async def on_member_join(self, member) -> None:
        await send_log(self.bot, member.guild, "member_join", f"{who(member)}\nعمر الحساب: <t:{int(member.created_at.timestamp())}:R>")
        if member.bot:
            await send_log(self.bot, member.guild, "bot_add", who(member))

    @commands.Cog.listener()
    async def on_raw_member_remove(self, payload) -> None:
        guild = self.bot.get_guild(payload.guild_id)
        if guild:
            await send_log(self.bot, guild, "member_leave", who(payload.user))

    @commands.Cog.listener()
    async def on_message_delete(self, m) -> None:
        if m.guild and not m.author.bot:
            files = "\n".join(a.filename for a in m.attachments)
            await send_log(self.bot, m.guild, "msg_delete", f"{who(m.author)} في <#{m.channel.id}>\n{message_content_summary(m.content)}\n{files}")

    @commands.Cog.listener()
    async def on_message_edit(self, before, after) -> None:
        if after.guild and not after.author.bot and before.content != after.content:
            await send_log(self.bot, after.guild, "msg_edit",
                           f"{who(after.author)} [الرسالة]({after.jump_url})\n**قبل:** {message_content_summary(before.content)}\n**بعد:** {message_content_summary(after.content)}")

    @commands.Cog.listener()
    async def on_bulk_message_delete(self, messages) -> None:
        if messages and messages[0].guild:
            await send_log(self.bot, messages[0].guild, "msg_bulk", f"حُذفت {len(messages)} رسالة في <#{messages[0].channel.id}>")

    @commands.Cog.listener()
    async def on_voice_state_update(self, member, before, after) -> None:
        old, new = before.channel, after.channel
        if old == new:
            return
        text = f"انتقل من {old.mention} إلى {new.mention}" if old and new else f"دخل {new.mention}" if new else f"خرج من {old.mention}"
        await send_log(self.bot, member.guild, "voice", f"{who(member)} {text}")

    @commands.Cog.listener()
    async def on_audit_log_entry_create(self, entry) -> None:
        before, after = dict(iter(entry.changes.before)), dict(iter(entry.changes.after))
        key = audit_key(entry.action.name, set(before) | set(after))
        if not key:
            return
        lines = [f"**المنفذ:** <@{entry.user_id}>"]
        target = entry.target
        if target is not None:
            name = getattr(target, "name", None) or getattr(target, "code", "")
            lines.append(f"**الهدف:** {name} (`{getattr(target, 'id', '')}`)")
        if entry.action.name == "member_role_update":
            added = [r.id for r in after.get("roles", [])]
            removed = [r.id for r in before.get("roles", [])]
            lines += [f"➕ <@&{i}>" for i in added] + [f"➖ <@&{i}>" for i in removed]
        else:
            lines += [f"`{n}`: {str(before.get(n, '—'))[:150]} ← {str(after.get(n, '—'))[:150]}" for n in sorted(set(before) | set(after))[:12]]
        if entry.reason:
            lines.append(f"**السبب:** {entry.reason}")
        await send_log(self.bot, entry.guild, key, "\n".join(lines))


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(ServerLogs(bot))
