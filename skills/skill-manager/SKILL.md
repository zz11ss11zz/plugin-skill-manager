---
name: skill-manager
description: Manage local Codex or Claude Code plugins and Skills with Plugin & Skill Manager. Use for plugin inventory, skill management, usage tracking, activity summaries, installation diagnostics, notes, and reversible skill archiving. Requires the local MCP service; not a catalog for finding or installing unrelated skills.
---

# Plugin & Skill Manager

Use the connected Plugin & Skill Manager tools when available. Tool namespace prefixes vary by host; discover the actual tools instead of inventing a full name. Installing this Skill alone does not install its MCP service. If the service is absent, explain the missing dependency and use the [complete plugin installation guide](https://github.com/zz11ss11zz/plugin-skill-manager/blob/main/docs/DISTRIBUTION.md); do not manufacture records or silently modify configuration.

## Host differences

Check `host.id` in inventory or `health.host` in `check_recording_status`; only use tools that are actually listed.

- **Codex**: dashboard, `import_usage` (Codex session logs) and optional `configure_auto_capture`; installation evidence from the Codex app-server.
- **Claude Code**: no dashboard, no `import_usage`, no automatic capture. Results arrive as JSON text. Installation evidence is `claude plugin list --json` (with scopes); Skill adoptions and plugin calls exist only if they were reported with `record_skill_use` / `record_plugin_calls`. Data lives under `$CLAUDE_CONFIG_DIR/plugin-skill-manager/` and is separate from Codex data; never offer to migrate or read Codex data or Claude Code transcripts.

## Inspect and explain

When assessing redundancy or explaining source/ownership, read [redundancy assessment principles](references/redundancy-principles.md). Distinguish document author, verified upstream collection, actual installation parent and individual capability. Compare independent installation units, not internal siblings; shared author/repository alone is neither evidence of redundancy nor an exemption. Explicit role separation can indicate complementary capabilities rather than redundant functions.

- `open_skill_manager` opens the panel and scans the inventory. A cached plugin is not proof of installation or enablement. Use `check_plugin_status` when the user requests verification; it invokes the CLI and may consult configured marketplaces.
- `generate_redundancy_report` (days 30/60/90) verifies installation state and returns the grouped redundancy candidates and inactivity review. Candidates never authorize removal. `check_plugin_status` with `includeReport` remains as a deprecated alias.
- `query_usage` reads the existing index. Use offset-bearing ISO timestamps with an inclusive start and exclusive end; convert the user's local dates and timezone. Skill queries do not import new Skill signals. When automatic plugin capture is enabled, inventory/query refreshes also receive host MCP events. Invoke `import_usage` when the user requests refreshing historical signals, and report pending bytes, read issues and coverage.
- Keep Skill adoptions, plugin call attempts, historical mentions and read requests distinct. A read request is not proof of adoption; a failed tool attempt still counts as an attempt. Missing/unreadable records and uncovered dates are unknown, not zero. Same-name file instances and ambiguous attribution must remain separate.

## Record actual activity

When recording is enabled by the user's task or standing instructions, record actual activity near the event. This Skill does not enable background monitoring or authorize retroactive reconstruction.

- `record_skill_use`: one array item per adoption; retain repeated items for repeated adoptions. Use an accurate path or plugin-qualified name when names are ambiguous. A batch ID must be unique, 16–80 letters/digits/underscores/hyphens; retry the same batch with the same ID and unchanged items. At most 32 items per batch. A file read solely for audit is not adoption.
- `record_plugin_calls`: one item per actual tool attempt, including failed attempts. Use the actual plugin namespace, full tool name and a unique 16–160-character ID. Retry recording with the same ID; a new actual call needs a new ID. At most 32 items per batch. Do not record discovery or plans, and do not recursively record the recording calls themselves.
- Send only identifiers, never task text, tool arguments, results or credentials. If a write fails, preserve the ID for an appropriate retry and disclose missing records when they affect the answer; do not let accounting block the user's task.

## Notes and reversible archives

Save user-requested notes with the current instance ID, fingerprint and note revision returned by inventory. A conflict requires rereading current state; never overwrite it blindly. A low count is not authorization to archive.

For a requested archive or restore, use `preview_skill_archive` or `preview_skill_restore` to inspect the exact scope and impact, then execute its token with `execute_skill_plan` when that action is authorized. Existing authorization for that same scope is sufficient. System/plugin-owned skills are read-only; restore must not overwrite existing content. Inspect the returned result before claiming completion.

## Troubleshooting boundaries

Use `check_recording_status` for the unified environment report when available: diagnose dependencies, local installation/registration, data access and capture freshness together. Preserve `null`/unknown states and partial results; failed reads are not zero usage and invalid settings do not mean capture is disabled. A recent scan does not establish continuous or host-wide coverage. For startup failures, current source includes `node scripts/doctor.mjs --json`; see `docs/ENVIRONMENT_HEALTH.md` for the development-source boundary and bundled entry. Do not infer that the published v0.4.6 ZIP has this new doctor.

On Codex the default data directory is `$CODEX_HOME/skill-manager/data-v1` (or `~/.codex/skill-manager/data-v1`); an explicit absolute `CODEX_SKILL_MANAGER_DATA_DIR` may override it. On Claude Code it is `$CLAUDE_CONFIG_DIR/plugin-skill-manager/data-v1` (or `~/.claude/...`); the bundled doctor is `node server/src/server.mjs --host claude --diagnose --json` from the plugin root. Do not delete data, break locks, change access controls, or reinstall automatically to resolve an error. Stop the relevant service before migration or backup restoration. MCP registration, marketplace installation, and a working native sidebar are separate checks.

## Automatic plugin capture

Codex only; on Claude Code explain that calls must be reported. Use configure_auto_capture only when the user requests activation, deactivation or an interval change (5–3600 seconds, default 10). Settings persist across local chats/restarts; inspect check_recording_status for effective configuration, pending bytes and issues. Capture reads local host McpToolCall completion events without interpreting prose or wrapper code. It makes no model calls; MCP statistics returned to a chat may enter context. Avoid manual double reporting. Skill adoption remains caller-reported. Refer to docs/AUTO_CAPTURE.md for upgrade boundaries.
