// Synthetic Claude Code environment for stdio tests: a CLAUDE_CONFIG_DIR with one personal Skill and
// one cached plugin Skill, Codex paths/legacy data that must stay untouched, and a Node preload that
// answers `<node> plugin list --json` so the real `claude` CLI is never needed.
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

export const CLAUDE_TOOLS = ['open_skill_manager', 'check_recording_status', 'check_plugin_status', 'generate_redundancy_report', 'query_usage', 'record_plugin_calls', 'record_skill_use', 'save_skill_note', 'preview_skill_archive', 'preview_skill_restore', 'execute_skill_plan', 'cancel_skill_plan'];

const put = async (file, text) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, text); };
const skill = name => `---\nname: ${name}\ndescription: synthetic ${name}\n---\n`;

export async function claudeEnvironment(root, { pluginVersion = '0.5.0' } = {}) {
  const home = path.join(root, 'claude config');
  await put(path.join(home, 'skills', 'personal', 'SKILL.md'), skill('personal'));
  await put(path.join(home, 'plugins', 'cache', 'mkt', 'demo', '1.0.0', 'skills', 'alpha', 'SKILL.md'), skill('alpha'));
  const legacy = path.join(root, 'codex-legacy');
  await put(path.join(legacy, 'adoptions.json'), JSON.stringify({ version: 1, batches: {} }));
  const preload = path.join(root, 'fake-claude.mjs');
  await writeFile(preload, `import { writeSync } from 'node:fs'; import path from 'node:path';
if (path.basename(process.argv[1] || '') === 'plugin' && process.argv[2] === 'list' && process.argv[3] === '--json') { writeSync(1, process.env.FAKE_CLAUDE_PLUGINS); process.exit(0); }\n`);
  const plugins = [
    { id: 'demo@mkt', version: '1.0.0', scope: 'user', enabled: true },
    { id: 'plugin-skill-manager@plugin-skill-manager-local', version: pluginVersion, scope: 'user', enabled: true },
  ];
  const env = {
    CLAUDE_CONFIG_DIR: home, HOME: root, USERPROFILE: root, XDG_CONFIG_HOME: path.join(root, 'xdg'), APPDATA: path.join(root, 'appdata'),
    PSM__HOST_CLI__COMMAND: process.execPath, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`, FAKE_CLAUDE_PLUGINS: JSON.stringify(plugins),
    CODEX_HOME: path.join(root, 'codex'), CODEX_SKILL_MANAGER_DATA_DIR: path.join(root, 'codex-data'), CODEX_SKILL_MANAGER_LEGACY_DIR: legacy, CODEX_SKILL_MANAGER_CLI: path.join(root, 'missing-codex'),
    ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
  };
  return { home, env, data: path.join(home, 'plugin-skill-manager', 'data-v1') };
}
