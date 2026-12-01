# Plugin & Skill Manager（Claude Code 版）

[English](README.md) | **中文**

Claude Code 原生插件：本地 stdio MCP 服务（`plugin-skill-manager`）及 `skill-manager`、`setup` 两个 Skill。需要 Node.js 20.18+ 与 Claude Code CLI 2.1.329+（支持 `claude plugin list --json`）。

本目录是**自建的本地插件市场**。添加到 Claude Code 属于自行分发，不是 Claude 官方插件目录上架。

## 安装

```bash
claude plugin marketplace add /绝对路径/claude-plugin-<版本>
claude plugin install plugin-skill-manager@plugin-skill-manager-local
claude plugin list --json        # 应看到 plugin-skill-manager@plugin-skill-manager-local 且已启用
```

重启 Claude Code 后可以说：“运行 Plugin & Skill Manager 的 setup 检查。”仅在单次会话试用、不安装：`claude --plugin-dir /绝对路径/claude-plugin-<版本>/plugins/plugin-skill-manager`。

不启动 MCP 的诊断：`node plugins/plugin-skill-manager/server/src/server.mjs --host claude --diagnose --zh`。

卸载（保留本地数据）：`claude plugin uninstall plugin-skill-manager@plugin-skill-manager-local`。

## 读取与写入范围

- 读取 `$CLAUDE_CONFIG_DIR/skills/*/SKILL.md`（默认 `~/.claude`）与 `$CLAUDE_CONFIG_DIR/plugins/cache/<市场>/<插件>/<版本>/`；安装与启用状态以 `claude plugin list --json` 为准。
- 只写入 `$CLAUDE_CONFIG_DIR/plugin-skill-manager/data-v1` 与 `…/plugin-skill-manager/archive`。不读取或迁移 Codex 数据，不解析 Claude Code 会话记录。
- 使用证据均为调用方上报（`record_skill_use`、`record_plugin_calls`）。Claude Code 中没有自动采集与管理面板，结果以 JSON 文本返回。
- 归档移动仅在已验收平台（Windows）执行；其他平台可预览，执行会被拒绝。
