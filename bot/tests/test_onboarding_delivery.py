import unittest
from unittest.mock import AsyncMock, Mock, patch

import discord

from cogs import onboarding


class OnboardingDeliveryTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.embed = discord.Embed(title="Setup", description="Panel content")
        self.view = discord.ui.View()
        self.channel = Mock()
        self.channel.send = AsyncMock()
        self.channel.permissions_for = Mock(return_value=type(
            "Permissions", (), {"view_channel": True, "send_messages": True}
        )())
        self.guild = type("Guild", (), {})()
        self.guild.name = "Example"
        self.guild.system_channel = self.channel
        self.guild.text_channels = [self.channel]
        self.guild.me = object()
        self.guild.id = 123

    async def test_unknown_adder_posts_explicit_setup_steps_in_server(self):
        with patch.object(onboarding, "panel", AsyncMock(return_value=(self.embed, self.view))):
            result = await onboarding.send_setup_message(object(), self.guild, None)

        self.assertEqual(result, "channel")
        self.channel.send.assert_awaited_once()
        sent_embed = self.channel.send.await_args.kwargs["embed"]
        self.assertIn("وصل بوت ATLAS إلى سيرفر Example والخدمات جاهزة للإعداد", sent_embed.description)
        self.assertIn("لم تُنشأ قنوات الخدمات تلقائياً", sent_embed.description)
        self.assertIn("اضغط زر الخدمة المطلوبة", sent_embed.description)

    async def test_dm_failure_falls_back_to_server_channel(self):
        recipient = AsyncMock()
        recipient.send.side_effect = discord.Forbidden(
            response=type("Response", (), {"status": 403, "reason": "Forbidden"})(), message="blocked"
        )
        with patch.object(onboarding, "panel", AsyncMock(return_value=(self.embed, self.view))):
            result = await onboarding.send_setup_message(object(), self.guild, recipient)

        self.assertEqual(result, "channel")
        recipient.send.assert_awaited_once()
        self.channel.send.assert_awaited_once()

    async def test_dm_is_preferred_when_available(self):
        recipient = AsyncMock()
        with patch.object(onboarding, "panel", AsyncMock(return_value=(self.embed, self.view))):
            result = await onboarding.send_setup_message(object(), self.guild, recipient)

        self.assertEqual(result, "dm")
        recipient.send.assert_awaited_once_with(embed=self.embed, view=self.view)
        self.channel.send.assert_not_awaited()

    async def test_forbidden_audit_log_is_logged_and_uses_channel_fallback(self):
        async def audit_entries(**kwargs):
            if False:
                yield None
            raise discord.Forbidden(
                response=type("Response", (), {"status": 403, "reason": "Forbidden"})(),
                message="missing permission",
            )

        self.guild.audit_logs = audit_entries
        bot = Mock()
        bot.user = type("User", (), {"id": 999})()
        bot.fetch_user = AsyncMock(side_effect=AssertionError("must not guess the owner"))
        cog = onboarding.Onboarding(bot)
        with (
            patch("cogs.onboarding.asyncio.sleep", new=AsyncMock()),
            patch("cogs.onboarding.send_setup_message", new=AsyncMock(return_value="channel")) as send,
            self.assertLogs(onboarding.log, level="WARNING") as captured,
        ):
            await cog.on_guild_join(self.guild)

        self.assertIn("View Audit Log", " ".join(captured.output))
        send.assert_awaited_once_with(bot, self.guild, None)
        bot.fetch_user.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
