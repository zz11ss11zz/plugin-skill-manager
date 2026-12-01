// Codex plugin package. The Claude Code package is built by scripts/build-claude-plugin.mjs.
import { mkdir, readFile, writeFile, copyFile, cp } from 'node:fs/promises';
import path from 'node:path';
import { releaseNotes } from './release-notes.mjs';
import { bundleServer } from './bundle-server.mjs';

// A fresh directory avoids retaining private state from an earlier test run.
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const root = path.resolve(process.argv[2] || path.join('dist', `plugin-${pkg.version}`));
await mkdir(root); // Fail closed if the destination already exists.
for (const dir of ['.codex-plugin', 'assets', 'server/src/assets']) await mkdir(path.join(root, dir), { recursive: true });
await bundleServer(root);
const manifest = {
  $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
  name: pkg.name, version: pkg.version, description: pkg.description,
  author: { name: 'Zishen Wang' },
  license: 'Apache-2.0', repository: 'https://github.com/zz11ss11zz/plugin-skill-manager',
  extensions: { 'com.openai': {
    onboardingSkill: './skills/setup/SKILL.md',
    interface: JSON.parse(await readFile('packaging/interface.json', 'utf8')),
    publication: { release_notes: releaseNotes(await readFile('CHANGELOG.md', 'utf8'), pkg.version) },
  } },
};
const cases = JSON.parse(await readFile('packaging/review-cases.json', 'utf8'));
const reviewCase = item => ({ description: item.description, userPrompt: item.prompt, expectedOutput: item.expected_behavior,
  ...(item.tools_triggered ? { toolsTriggered: item.tools_triggered } : {}) });
const review = { testCases: cases.positive.map(reviewCase), negativeTestCases: cases.negative.map(reviewCase) };
const mcp = { $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json', mcpServers: { [pkg.name]: { type: 'stdio', command: 'node', args: ['${PLUGIN_ROOT}/server/src/server.mjs'], cwd: '${PLUGIN_ROOT}',
  extensions: { 'com.openai': { review } } } } };
const { $schema, extensions, ...identity } = manifest;
const { interface: listing, ...settings } = extensions['com.openai'];
const legacy = { ...identity, skills: './skills', interface: listing, extensions: { 'com.openai': settings } };
for (const [name, data] of [['plugin.json', manifest], ['.codex-plugin/plugin.json', legacy], ['mcp.json', mcp]]) await writeFile(path.join(root, name), JSON.stringify(data, null, 2) + '\n');
for (const dest of ['assets/icon.png', 'assets/plugin-skill-manager-wrench.png']) await copyFile('assets/brand/orbit-color.png', path.join(root, dest));
await copyFile('docs/PLUGIN_TESTING.md', path.join(root, 'README.md'));
await copyFile('docs/PLUGIN_TESTING.zh-CN.md', path.join(root, 'README.zh-CN.md'));
await copyFile('docs/DATA_MIGRATION.md', path.join(root, 'DATA_MIGRATION.md'));
await cp('skills/skill-manager', path.join(root, 'skills/skill-manager'), { recursive: true });
await cp('skills/setup', path.join(root, 'skills/setup'), { recursive: true });
console.log(`Built ${root}`);
