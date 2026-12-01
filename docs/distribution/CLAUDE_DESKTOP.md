# Plugin & Skill Manager for Claude Desktop

Open the `.mcpb` file with Claude Desktop, select the Claude Code configuration directory (usually `~/.claude`), then open a new conversation and ask Claude to open Plugin & Skill Manager. The extension starts a local Node.js MCP server. For installed-plugin and enablement checks, the server process needs access to the same Claude Code CLI and configuration as your terminal.

在 Claude Desktop 中打开 `.mcpb`，选择 Claude Code 配置目录（通常为 `~/.claude`），然后在新对话中输入「打开 Plugin & Skill Manager」。桌面扩展读取所选目录中的技能和插件，并通过本地 Claude Code CLI 核对安装与启用状态。桌面端和 CLI 分属不同容器时，服务需要能访问目标配置目录和 CLI。

To build from the repository, run `node scripts/build.mjs`, then `node scripts/build-plugin.mjs <new-plugin-directory>` and `node scripts/build-mcpb.mjs <new-plugin-directory> <new-extension-directory> --claude`. Pack the extension directory with `mcpb pack`. Install the Claude Code plugin separately if you also want its companion Skills in the terminal.
