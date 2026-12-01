// Claude Code plugin package: a local marketplace directory containing one native plugin.
//
//   <root>/.claude-plugin/marketplace.json                  local marketplace "plugin-skill-manager-local"
//   <root>/plugins/plugin-skill-manager/.claude-plugin/plugin.json
//   <root>/plugins/plugin-skill-manager/.mcp.json            stdio server: node …/server.mjs --host claude
//   <root>/plugins/plugin-skill-manager/skills/{skill-manager,setup}/
//   <root>/plugins/plugin-skill-manager/server/src/server.mjs (self-contained bundle)
//
// Usage: pnpm run build:claude [destination]   (default dist/claude-plugin-<version>)
// The destination must not exist. A self-built local marketplace is not an official listing.
import { mkdir, readFile, writeFile, cp, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { bundleServer } from './bundle-server.mjs';

const CLAUDE_MARKETPLACE = 'plugin-skill-manager-local';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const root = path.resolve(process.argv[2] || path.join('dist', `claude-plugin-${pkg.version}`));
await mkdir(root); // Fail closed if the destination already exists.
const plugin = path.join(root, 'plugins', pkg.name);
for (const dir of [path.join(root, '.claude-plugin'), path.join(plugin, '.claude-plugin')]) await mkdir(dir, { recursive: true });
await bundleServer(plugin);
await copyFile('assets/brand/orbit-color.png', path.join(plugin, '.claude-plugin/icon.png'));

const author = { name: 'Zishen Wang' };
const repository = 'https://github.com/zz11ss11zz/plugin-skill-manager';
const manifest = {
  name: pkg.name, version: pkg.version, description: pkg.description, author,
  homepage: repository, repository, license: 'Apache-2.0',
  keywords: ['skills', 'plugins', 'inventory', 'redundancy', 'usage', 'mcp'],
};
// ${CLAUDE_PLUGIN_ROOT} is expanded by Claude Code to the installed plugin copy.
const mcp = { mcpServers: { [pkg.name]: { type: 'stdio', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/server/src/server.mjs', '--host', 'claude'] } } };
const marketplace = {
  name: CLAUDE_MARKETPLACE, owner: author,
  metadata: { description: 'Local build of Plugin & Skill Manager for Claude Code (self-distributed, not an official directory listing).', version: pkg.version },
  plugins: [{ name: pkg.name, source: `./plugins/${pkg.name}`, description: pkg.description, version: pkg.version, author, license: 'Apache-2.0', homepage: repository, category: 'productivity' }],
};
for (const [file, data] of [
  [path.join(plugin, '.claude-plugin/plugin.json'), manifest],
  [path.join(plugin, '.mcp.json'), mcp],
  [path.join(root, '.claude-plugin/marketplace.json'), marketplace],
]) await writeFile(file, JSON.stringify(data, null, 2) + '\n');
await cp('skills/skill-manager', path.join(plugin, 'skills/skill-manager'), { recursive: true });
await cp('skills/setup', path.join(plugin, 'skills/setup'), { recursive: true });
for (const [source, name] of [['packaging/claude/README.md', 'README.md'], ['packaging/claude/README.zh-CN.md', 'README.zh-CN.md']]) {
  await copyFile(source, path.join(plugin, name));
  await copyFile(source, path.join(root, name));
}
console.log(`Built Claude Code marketplace ${root}\n  plugin: ${plugin}`);
