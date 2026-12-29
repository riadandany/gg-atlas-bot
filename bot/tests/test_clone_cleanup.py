import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
import sys

# test_ai_core may leave a small aiohttp stand-in during pytest collection.
if not hasattr(sys.modules.get("aiohttp"), "__file__"):
    sys.modules.pop("aiohttp", None)

from cogs.ready_templates import ReadyTemplates, cleanup_plan, delete_cleanup_plan


class FakeRole:
    def __init__(self, name, position, *, default=False, managed=False):
        self.name, self.position = name, position
        self._default, self.managed = default, managed
        self.delete = AsyncMock()

    def is_default(self):
        return self._default

    def __lt__(self, other):
        return self.position < other.position


class FakeChannel:
    def __init__(self, name, ident, *, category_id=None, position=0):
        self.name, self.id, self.category_id, self.position = name, ident, category_id, position
        self.delete = AsyncMock()


class CloneCleanupTests(unittest.IsolatedAsyncioTestCase):
    def make_command(self, owner_id=10):
        guild = SimpleNamespace(id=20, owner_id=owner_id)
        author = SimpleNamespace(id=owner_id)
        channel = SimpleNamespace(id=30)
        ctx = SimpleNamespace(guild=guild, author=author, channel=channel, reply=AsyncMock())
        ctx.reply.return_value = SimpleNamespace(edit=AsyncMock())
        source = SimpleNamespace(id=40, owner_id=owner_id, name="source")
        builder = SimpleNamespace(busy=set(), build=AsyncMock(return_value=(3, 0)))
        bot = SimpleNamespace(get_guild=lambda ident: source, get_cog=lambda name: builder,
                              wait_for=AsyncMock(), user=SimpleNamespace(name="bot"))
        cog = ReadyTemplates(bot)
        cog.apply = AsyncMock(return_value=True)
        channel_to_delete = FakeChannel("target", 1)
        role_to_delete = FakeRole("target-role", 1)
        return cog, ctx, bot, builder, source, [channel_to_delete], [role_to_delete]

    async def test_nonowner_never_deletes(self):
        cog, ctx, bot, _, _, channels, roles = self.make_command(owner_id=10)
        ctx.author.id = 11
        with patch("cogs.ready_templates.cleanup_plan", return_value=(channels, roles)), \
             patch("cogs.ready_templates.delete_cleanup_plan", new_callable=AsyncMock) as delete:
            await ReadyTemplates.clone.callback(cog, ctx, 40, "--cleanup")
        delete.assert_not_awaited()
        channels[0].delete.assert_not_awaited()
        bot.wait_for.assert_not_awaited()

    async def test_rejection_of_either_confirmation_never_deletes(self):
        for answers in (["لا"], ["نعم امسح", "لا"]):
            with self.subTest(answers=answers):
                cog, ctx, bot, _, _, channels, roles = self.make_command()
                bot.wait_for.side_effect = [SimpleNamespace(content=a) for a in answers]
                with patch("cogs.ready_templates.cleanup_plan", return_value=(channels, roles)), \
                     patch("cogs.ready_templates.delete_cleanup_plan", new_callable=AsyncMock) as delete:
                    await ReadyTemplates.clone.callback(cog, ctx, 40, "--cleanup")
                delete.assert_not_awaited()
                channels[0].delete.assert_not_awaited()
                roles[0].delete.assert_not_awaited()

    async def test_timeout_at_either_confirmation_never_deletes(self):
        for side_effect in ([asyncio.TimeoutError()], [SimpleNamespace(content="نعم امسح"), asyncio.TimeoutError()]):
            with self.subTest(side_effect=side_effect):
                cog, ctx, bot, _, _, channels, roles = self.make_command()
                bot.wait_for.side_effect = side_effect
                with patch("cogs.ready_templates.cleanup_plan", return_value=(channels, roles)), \
                     patch("cogs.ready_templates.delete_cleanup_plan", new_callable=AsyncMock) as delete:
                    await ReadyTemplates.clone.callback(cog, ctx, 40, "--cleanup")
                delete.assert_not_awaited()
                channels[0].delete.assert_not_awaited()
                roles[0].delete.assert_not_awaited()

    async def test_deletion_only_after_two_confirmations_and_apply_is_preconfirmed(self):
        cog, ctx, bot, builder, source, channels, roles = self.make_command()
        events = []
        bot.wait_for.side_effect = [SimpleNamespace(content="نعم امسح"), SimpleNamespace(content="نعم انسخ")]

        async def delete_plan(chs, rs):
            events.append("delete")
            return 1, 1, None

        async def apply(*args, **kwargs):
            events.append("apply")
            self.assertTrue(kwargs["preconfirmed"])
            self.assertTrue(kwargs["lock_held"])
            self.assertIn(20, cog.busy)
            self.assertIn(20, builder.busy)
            return True

        cog.apply.side_effect = apply
        with patch("cogs.ready_templates.cleanup_plan", return_value=(channels, roles)), \
             patch("cogs.ready_templates.snapshot", return_value={"roles": [], "channels": []}), \
             patch("cogs.ready_templates.delete_cleanup_plan", side_effect=delete_plan):
            await ReadyTemplates.clone.callback(cog, ctx, 40, "--cleanup")
        self.assertEqual(bot.wait_for.await_count, 2)
        self.assertEqual(events, ["delete", "apply"])
        cog.apply.assert_awaited_once()
        self.assertNotIn(20, cog.busy)
        self.assertNotIn(20, builder.busy)

    async def test_delete_failure_stops_and_keeps_partial_report_without_applying(self):
        cog, ctx, bot, _, _, channels, roles = self.make_command()
        bot.wait_for.side_effect = [SimpleNamespace(content="نعم امسح"), SimpleNamespace(content="نعم انسخ")]
        with patch("cogs.ready_templates.cleanup_plan", return_value=(channels, roles)), \
             patch("cogs.ready_templates.delete_cleanup_plan", new_callable=AsyncMock, return_value=(1, 0, "channel: failed (RuntimeError)")) as delete:
            await ReadyTemplates.clone.callback(cog, ctx, 40, "--cleanup")
        delete.assert_awaited_once()
        cog.apply.assert_not_awaited()
        self.assertIn("حُذف 1 قناة و0 رتبة", ctx.reply.return_value.edit.call_args.kwargs["content"])

    def test_plan_skips_protected_channels_and_roles_without_permissions(self):
        ordinary = FakeChannel("ordinary", 1, position=1)
        system = FakeChannel("system", 2, position=2)
        role = FakeRole("manageable", 1)
        default = FakeRole("everyone", 0, default=True)
        managed = FakeRole("integration", 1, managed=True)
        high = FakeRole("above bot", 4)
        bot_role = FakeRole("bot", 3)
        guild = SimpleNamespace(
            me=SimpleNamespace(guild_permissions=SimpleNamespace(manage_channels=True, manage_roles=True), top_role=bot_role),
            system_channel=system, rules_channel=None, public_updates_channel=None, safety_alerts_channel=None,
            channels=[ordinary, system], roles=[default, role, managed, high, bot_role],
        )
        channels, roles = cleanup_plan(guild)
        self.assertEqual(channels, [ordinary])
        self.assertEqual(roles, [role])

    def test_missing_permission_excludes_resource_type(self):
        guild = SimpleNamespace(
            me=SimpleNamespace(guild_permissions=SimpleNamespace(manage_channels=False, manage_roles=False),
                               top_role=FakeRole("bot", 5)),
            system_channel=None, rules_channel=None, public_updates_channel=None, safety_alerts_channel=None,
            channels=[FakeChannel("x", 1)], roles=[FakeRole("y", 1)],
        )
        self.assertEqual(cleanup_plan(guild), ([], []))

    async def test_delete_stops_at_first_failure_and_never_calls_later_targets(self):
        first = FakeChannel("first", 1)
        failed = FakeChannel("failed", 2)
        later_channel = FakeChannel("later", 3)
        role = FakeRole("role", 1)
        failed.delete.side_effect = RuntimeError("mock failure")
        # Non-HTTP exceptions also stop safely; no real Discord objects or transport are used.
        counts = await delete_cleanup_plan([first, failed, later_channel], [role])
        self.assertEqual(counts[:2], (1, 0))
        self.assertIn("failed", counts[2])
        first.delete.assert_awaited_once()
        failed.delete.assert_awaited_once()
        later_channel.delete.assert_not_awaited()
        role.delete.assert_not_awaited()

    async def test_full_plan_deletes_channels_then_roles(self):
        channel = FakeChannel("channel", 1)
        role = FakeRole("role", 1)
        deleted = []

        async def record(name):
            deleted.append(name)

        async def delete_channel(**kwargs):
            await record("channel")

        async def delete_role(**kwargs):
            await record("role")

        channel.delete.side_effect = delete_channel
        role.delete.side_effect = delete_role
        self.assertEqual(await delete_cleanup_plan([channel], [role]), (1, 1, None))
        self.assertEqual(deleted, ["channel", "role"])


if __name__ == "__main__":
    unittest.main()
