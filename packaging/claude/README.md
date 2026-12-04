# Plugin & Skill Manager for Claude Code

**English** | [中文](README.zh-CN.md)

Native Claude Code plugin: a local stdio MCP server (`plugin-skill-manager`) plus the `skill-manager` and `setup` Skills. Requires Node.js 20.18+ and Claude Code CLI 2.1.329+ (`claude plugin list --json`).

This directory is a **self-built local marketplace**. Adding it to Claude Code is self-distribution; it is not an official Claude plugin directory listing.

## Install

```bash
claude plugin marketplace add /absolute/path/to/claude-plugin-<version>
claude plugin install plugin-skill-manager@plugin-skill-manager-local
claude plugin list --json        # expect plugin-skill-manager@plugin-skill-manager-local, enabled
```

Restart Claude Code, then ask: "Run the Plugin & Skill Manager setup check." For a single session without installing: `claude --plugin-dir /absolute/path/to/claude-plugin-<version>/plugins/plugin-skill-manager`.

Diagnose without starting MCP: `node plugins/plugin-skill-manager/server/src/server.mjs --host claude --diagnose`.

Uninstall (local data is kept): `claude plugin uninstall plugin-skill-manager@plugin-skill-manager-local`.

## What it reads and writes

- Reads `$CLAUDE_CONFIG_DIR/skills/*/SKILL.md` (default `~/.claude`) and `$CLAUDE_CONFIG_DIR/plugins/cache/<marketplace>/<plugin>/<version>/`; installed/enabled state comes from `claude plugin list --json`.
- Writes only `$CLAUDE_CONFIG_DIR/plugin-skill-manager/data-v1` and `…/plugin-skill-manager/archive`. Codex data is never read or migrated, and Claude Code transcripts are not parsed.
- Usage evidence is caller-reported (`record_skill_use`, `record_plugin_calls`). There is no automatic capture and no dashboard in Claude Code; results are returned as JSON text.
- Archive moves run only on platforms that passed acceptance (Windows); elsewhere previews work and execution is refused.
