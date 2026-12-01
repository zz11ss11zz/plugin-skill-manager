// End-to-end: the source server started with --host claude over stdio, against a synthetic
// CLAUDE_CONFIG_DIR and a fake `claude plugin list --json`. Codex paths and legacy data are present
// in the environment on purpose and must stay untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CLAUDE_TOOLS, claudeEnvironment } from './helpers/claude.mjs';

const source = fileURLToPath(new URL('..', import.meta.url));

test('Claude host over stdio: native tool set, JSON text results, plugin-list evidence and Claude-only storage', { timeout: 60000 }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'psm-claude-protocol-'));
  const { env, data } = await claudeEnvironment(root);
  const client = new Client({ name: 'claude-protocol-test', version: '1' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(source, 'src', 'server.mjs'), '--host', 'claude'], cwd: source, stderr: 'pipe', env });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name), CLAUDE_TOOLS);
    for (const tool of tools) assert.ok(!tool._meta?.ui && !tool._meta?.['openai/ui'], `${tool.name} carries no dashboard metadata`);
    assert.match(tools.find(t => t.name === 'check_plugin_status').description, /claude plugin list --json/);

    const opened = await client.callTool({ name: 'open_skill_manager', arguments: {} });
    assert.equal(opened.isError, undefined);
    assert.equal(opened.content.length, 2, 'summary plus JSON text for a text-only host');
    const mirrored = JSON.parse(opened.content[1].text);
    assert.equal(mirrored.mode, 'inventory');
    assert.deepEqual(mirrored.host, { id: 'claude', capabilities: process.platform === 'win32' ? ['archive'] : [] });
    assert.deepEqual(opened.structuredContent.skills.map(s => s.name).sort(), ['alpha', 'personal']);
    assert.equal(opened.structuredContent.usage, null);
    assert.equal(opened.structuredContent.pluginRegistry.evidence, 'claude plugin list --json');
    const alpha = opened.structuredContent.skills.find(s => s.name === 'alpha');
    assert.equal(alpha.pluginStatus.enabled, true);
    assert.deepEqual(alpha.pluginStatus.scopes, ['user']);

    const call = { id: 'claude-protocol-call-0001', plugin: 'github', tool: 'mcp__plugin_github_github__get_repo' };
    assert.equal((await client.callTool({ name: 'record_plugin_calls', arguments: { calls: [call] } })).isError, undefined);
    assert.equal((await client.callTool({ name: 'record_skill_use', arguments: { id: 'claude-protocol-batch-01', skills: ['personal'] } })).isError, undefined);
    const usage = (await client.callTool({ name: 'query_usage', arguments: {} })).structuredContent;
    assert.equal(usage.usage, null, 'no historical signal index on Claude Code');
    assert.equal(usage.adoptions.total, 1);

    const status = (await client.callTool({ name: 'check_recording_status', arguments: {} })).structuredContent;
    assert.equal(status.health.host.id, 'claude');
    assert.equal(status.health.checks.find(c => c.id === 'capture').code, 'not-supported');
    assert.equal(status.health.checks.find(c => c.id === 'registration').code, 'registered');
    assert.equal(status.health.checks.find(c => c.id === 'migration').code, 'valid');
    assert.equal(status.pluginCalls.count, 1);

    const report = await client.callTool({ name: 'generate_redundancy_report', arguments: { days: 30 } });
    assert.equal(report.isError, undefined);
    assert.equal(report.structuredContent.redundancy.days, 30);

    assert.equal((await client.callTool({ name: 'import_usage', arguments: {} })).isError, true, 'session import is not offered');
    await assert.rejects(client.readResource({ uri: 'ui://plugin-skill-manager/dashboard-0000000000000000.html' }));

    const receipt = JSON.parse(await readFile(path.join(data, 'migration.json'), 'utf8'));
    assert.equal(receipt.host, 'claude');
    assert.equal(receipt.source, null);
    assert.deepEqual(receipt.files, [], 'Codex legacy data is never imported');
    assert.equal(JSON.parse(await readFile(path.join(data, 'plugin-calls.json'), 'utf8')).calls[0].id, call.id);
    await assert.rejects(readdir(path.join(root, 'codex-data')), { code: 'ENOENT' });
    await assert.rejects(readdir(path.join(root, 'codex')), { code: 'ENOENT' });
  } finally {
    await client.close();
    await rm(root, { recursive: true, force: true });
  }
});
