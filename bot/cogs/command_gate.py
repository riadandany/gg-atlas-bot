"""Lets a server switch slash commands off from the website."""
from __future__ import annotations

import discord
from discord import app_commands
from discord.ext import commands

PROTECTED = {"help", "setup"}


class CommandDisabled(app_commands.CheckFailure):
    pass


def command_list(tree: app_commands.CommandTree) -> list[dict]:
    return [{"name": c.qualified_name, "desc": c.description[:100], "group": c.callback.__module__.rsplit(".", 1)[-1]}
            for c in tree.walk_commands() if isinstance(c, app_commands.Command) and c.qualified_name not in PROTECTED][:300]


async def gate(interaction: discord.Interaction) -> bool:
    command = interaction.command
    if (interaction.type is discord.InteractionType.application_command and interaction.guild_id
            and isinstance(command, app_commands.Command) and command.qualified_name not in PROTECTED):
        if command.qualified_name in (await interaction.client.db.get(interaction.guild_id, "disabled_commands") or []):
            raise CommandDisabled()
    return True


async def setup(bot: commands.Bot) -> None:
    bot.tree.interaction_check = gate
