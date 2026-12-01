// The dedicated Claude Code build: native plugin layout, local marketplace, stdio MCP via
// ${CLAUDE_PLUGIN_ROOT}, both Skills, and a bundled server that runs outside the source tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { parseYaml } from '../src/backend/vendor/yaml.mjs';
import { CLAUDE_TOOLS, claudeEnvironment } from './helpers/claude.mjs';

test('Claude Code package builds a native plugin inside a local marketplace and serves MCP from the bundle', { timeout: 90000 }, async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'psm-claude-package-'));
  const root = path.join(temporary, 'market with spaces');
  const source = fileURLToPath(new URL('..', import.meta.url));
  const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
  const client = new Client({ name: 'claude-package-test', version: '1' });
  try {
    execFileSync(process.execPath, ['scripts/build-claude-plugin.mjs', root], { cwd: source, stdio: 'pipe' });
    const marketplace = JSON.parse(await readFile(path.join(root, '.claude-plugin/marketplace.json'), 'utf8'));
    assert.equal(marketplace.name, 'plugin-skill-manager-local');
    assert.equal(marketplace.plugins.length, 1);
    const entry = marketplace.plugins[0];
    assert.equal(entry.name, pkg.name);
    assert.ok(entry.source.startsWith('./'));
    const plugin = path.resolve(root, entry.source);
    assert.ok(plugin.startsWith(root + path.sep));

    const manifest = JSON.parse(await readFile(path.join(plugin, '.claude-plugin/plugin.json'), 'utf8'));
    assert.equal(manifest.name, pkg.name);
    assert.equal(manifest.version, pkg.version);
    assert.equal(manifest.description, pkg.description);
    assert.equal(typeof manifest.author.name, 'string');
    assert.ok(!('extensions' in manifest) && !('interface' in manifest), 'no Codex-only manifest fields');
    assert.deepEqual((await readdir(plugin)).sort(), ['.claude-plugin', '.mcp.json', 'LICENSE', 'NOTICE', 'README.md', 'README.zh-CN.md', 'THIRD_PARTY_NOTICES.md', 'server', 'skills']);
    assert.deepEqual((await readdir(path.join(plugin, 'skills'))).sort(), ['setup', 'skill-manager']);
    for (const name of ['setup', 'skill-manager']) {
      const text = await readFile(path.join(plugin, 'skills', name, 'SKILL.md'), 'utf8');
      const meta = parseYaml(text.split('---')[1]);
      assert.equal(meta.name, name);
      assert.match(meta.description, /\S/);
      assert.equal(text, await readFile(path.join(source, 'skills', name, 'SKILL.md'), 'utf8'));
    }

    const mcp = JSON.parse(await readFile(path.join(plugin, '.mcp.json'), 'utf8'));
    const server = mcp.mcpServers[pkg.name];
    assert.equal(server.type, 'stdio');
    assert.equal(server.command, 'node');
    assert.deepEqual(server.args, ['${CLAUDE_PLUGIN_ROOT}/server/src/server.mjs', '--host', 'claude']);
    const args = server.args.map(value => value.replaceAll('${CLAUDE_PLUGIN_ROOT}', plugin));
    assert.ok((await stat(args[0])).isFile());
    const bundle = await readFile(args[0], 'utf8');
    assert.ok(!bundle.includes(source), 'bundle carries no source-tree paths');

    const { env, data } = await claudeEnvironment(temporary, { pluginVersion: pkg.version });
    let doctor;
    try { doctor = JSON.parse(execFileSync(process.execPath, [...args, '--diagnose', '--json'], { cwd: temporary, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })); }
    catch (error) { doctor = JSON.parse(error.stdout); }
    assert.equal(doctor.health.host.id, 'claude');
    assert.equal(doctor.health.checks.find(c => c.id === 'dependencies').status, 'ok');
    assert.equal(doctor.health.checks.find(c => c.id === 'registration').code, 'registered');
    await assert.rejects(readdir(data), { code: 'ENOENT' }, 'the doctor does not initialize data');

    // Claude Code starts plugin servers from an arbitrary working directory.
    const transport = new StdioClientTransport({ command: process.execPath, args, cwd: temporary, stderr: 'pipe', env });
    await client.connect(transport);
    assert.equal(client.getServerVersion().version, pkg.version);
    assert.deepEqual((await client.listTools()).tools.map(t => t.name), CLAUDE_TOOLS);
    const opened = await client.callTool({ name: 'open_skill_manager', arguments: {} });
    assert.equal(JSON.parse(opened.content.at(-1).text).host.id, 'claude');
    assert.equal(JSON.parse(await readFile(path.join(data, 'migration.json'), 'utf8')).host, 'claude');

    // A second build refuses an existing destination and preserves it.
    assert.throws(() => execFileSync(process.execPath, ['scripts/build-claude-plugin.mjs', root], { cwd: source, stdio: 'pipe' }));
    assert.equal(JSON.parse(await readFile(path.join(plugin, '.claude-plugin/plugin.json'), 'utf8')).version, pkg.version);
  } finally {
    await client.close();
    await rm(temporary, { recursive: true, force: true });
  }
});
