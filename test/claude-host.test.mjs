import { PluginCalls } from '../src/backend/adapters/storage/json-file/plugin-calls.mjs';
// Claude Code host: layout, Skill scan, plugin-list parsing, configuration isolation, capabilities,
// data initialization and diagnostics. Every test uses synthetic temporary directories.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { claudeLayout } from '../src/backend/adapters/hosts/claude/paths.mjs';
import { scanClaudeInventory } from '../src/backend/adapters/hosts/claude/skill-source.mjs';
import { parseClaudePluginList, applyClaudePluginStatus, parseJsonOutput } from '../src/backend/adapters/hosts/claude/plugin-registry.mjs';
import { parseClaudeVersion, claudeDiagnosticProfile } from '../src/backend/adapters/hosts/claude/diagnostics.mjs';
import { loadConfig } from '../src/backend/config/loader.mjs';
import { createContainer, createCapture } from '../src/backend/container.mjs';
import { linux } from '../src/backend/adapters/platform/linux.mjs';
import { win32 } from '../src/backend/adapters/platform/win32.mjs';
import { resolveCapabilities, CAPABILITIES } from '../src/backend/ports/platform.mjs';
import { initializeData } from '../src/backend/adapters/storage/json-file/migration.mjs';
import { diagnoseEnvironment, claudeRegistrationCheck } from '../src/backend/adapters/diagnostics/environment.mjs';
import { structuredText } from '../src/backend/inbound/mcp/router.mjs';
import { hostArgument } from '../src/backend/main.mjs';

const skill = (name, description = 'synthetic fixture') => `---\nname: ${name}\ndescription: ${description}\n---\nbody\n`;
async function temp(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'psm-claude-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
async function put(file, text) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, text); }
async function claudeFixture(t) {
  const root = await temp(t), home = path.join(root, 'claude-config');
  const cache = path.join(home, 'plugins', 'cache');
  const demo = path.join(cache, 'mkt', 'demo', '1.0.0');
  await put(path.join(home, 'skills', 'personal', 'SKILL.md'), skill('personal'));
  await put(path.join(demo, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'demo', skills: ['./extra', './single', '../../../../escape'] }));
  await put(path.join(demo, 'skills', 'alpha', 'SKILL.md'), skill('alpha'));
  await put(path.join(demo, 'extra', 'beta', 'SKILL.md'), skill('beta'));
  await put(path.join(demo, 'single', 'SKILL.md'), skill('single'));
  await put(path.join(cache, 'mkt', 'bare', 'abc123', 'skills', 'gamma', 'SKILL.md'), skill('gamma'));
  await put(path.join(cache, 'mkt', 'broken', '1', '.claude-plugin', 'plugin.json'), '{');
  await put(path.join(cache, 'mkt', 'broken', '1', 'skills', 'hidden', 'SKILL.md'), skill('hidden'));
  return { root, home, cache, demo };
}
const claudeConfig = (overrides = {}) => loadConfig({ platform: linux({}), env: {}, userFile: null, host: 'claude', overrides });

test('Claude metadata defaults and overlapping declared Skill paths yield one entry', async t => {
  const f = await claudeFixture(t);
  const file = path.join(f.demo, 'skills', 'plain', 'SKILL.md');
  await put(file, '\nSummarize the local fixture.\n\nUse the fixture.\n');
  await put(path.join(f.demo, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'demo', skills: './skills/plain' }));
  const inventory = await scanClaudeInventory({ skills: path.join(f.home, 'skills'), cache: f.cache });
  const matches = inventory.skills.filter(s => s.path === file);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].name, 'plain');
  assert.equal(matches[0].description, 'Summarize the local fixture.');
  assert.ok(!inventory.issues.some(i => i.path === file));
});

test('layout follows CLAUDE_CONFIG_DIR and keeps writable state out of scanned roots', () => {
  const home = path.resolve('/synthetic/claude');
  const layout = claudeLayout(claudeConfig(), { CLAUDE_CONFIG_DIR: home }, path.resolve('/synthetic/user'));
  assert.equal(layout.home, home);
  assert.deepEqual(layout.roots, { skills: path.join(home, 'skills'), cache: path.join(home, 'plugins', 'cache') });
  assert.equal(layout.dataDir, path.join(home, 'plugin-skill-manager', 'data-v1'));
  assert.equal(layout.archiveRoot, path.join(home, 'plugin-skill-manager', 'archive'));
  assert.equal(claudeLayout(null, {}, path.resolve('/synthetic/user')).home, path.join(path.resolve('/synthetic/user'), '.claude'));
  assert.throws(() => claudeLayout(null, { CLAUDE_CONFIG_DIR: 'relative' }), /绝对路径/);
  assert.throws(() => claudeLayout(claudeConfig({ paths: { dataDir: path.join(home, 'skills', 'data') } }), { CLAUDE_CONFIG_DIR: home }), /不能位于/);
});

test('scan reads personal Skills and cached plugin Skills, including manifest paths, without escaping', async t => {
  const f = await claudeFixture(t);
  const inventory = await scanClaudeInventory({ skills: path.join(f.home, 'skills'), cache: f.cache });
  const byName = Object.fromEntries(inventory.skills.map(s => [s.name, s]));
  assert.deepEqual(Object.keys(byName).sort(), ['alpha', 'beta', 'gamma', 'personal', 'single']);
  assert.equal(byName.personal.source, '用户技能');
  assert.equal(byName.personal.owner, null);
  for (const name of ['alpha', 'beta', 'single']) {
    assert.equal(byName[name].source, '插件缓存技能');
    assert.deepEqual({ ...byName[name].owner, manifest: undefined }, { name: 'demo', directory: 'demo', marketplace: 'mkt', version: '1.0.0', manifest: undefined, installPath: f.demo });
  }
  assert.equal(byName.gamma.owner.manifest, null, 'a manifest is optional for Claude Code plugins');
  assert.ok(inventory.issues.some(i => i.reason === 'skills 路径超出插件目录'));
  assert.ok(inventory.issues.some(i => /manifest 无法读取/.test(i.reason)), 'an unreadable manifest is reported, not guessed');
  assert.ok(!byName.hidden);
  assert.ok(inventory.limits.some(l => l.includes('claude plugin list --json')));
});

test('plugin list parser accepts documented shapes and fails closed on unknown ones', () => {
  const records = parseClaudePluginList([{ id: 'demo@mkt', version: '1.0.0', scope: 'user', enabled: true, installPath: path.resolve('/x/1.0.0') }, { name: 'other', marketplace: 'm' }]);
  assert.deepEqual(records[0], { id: 'demo@mkt', version: '1.0.0', enabled: true, scope: 'user', installPath: path.resolve('/x/1.0.0') });
  assert.deepEqual(records[1], { id: 'other@m', version: 'unknown', enabled: null, displayName: 'other' });
  assert.equal(parseClaudePluginList({ plugins: [{ pluginId: 'a@b', status: 'disabled' }] })[0].enabled, false);
  assert.equal(parseClaudePluginList({ version: 2, plugins: { 'a@b': [{ version: '2', scope: 'project' }, { version: '3' }] } }).length, 2);
  assert.equal(parseClaudePluginList([{ id: 'a@b', installed: false }]).length, 0);
  for (const bad of [{}, 'text', [{ version: '1' }], [{ id: 'a b@c' }], [{ id: 'a@b', version: 3 }], [null]]) assert.throws(() => parseClaudePluginList(bad), { code: 'EFORMAT' });
  assert.deepEqual(parseJsonOutput('Update available\n[{"id":"a@b"}]\n'), [{ id: 'a@b' }]);
  assert.throws(() => parseJsonOutput('not json'), { code: 'EFORMAT' });
  assert.equal(parseClaudeVersion('2.1.329 (Claude Code)\n'), '2.1.329');
  assert.throws(() => parseClaudeVersion('unexpected'));
});

test('installation evidence matches cached copies by version or install path and reports scope disagreement', async t => {
  const f = await claudeFixture(t);
  const inventory = await scanClaudeInventory({ skills: path.join(f.home, 'skills'), cache: f.cache });
  const status = { checkedAt: '2026-12-01T00:00:00.000Z', evidence: 'claude plugin list --json', plugins: [
    { id: 'demo@mkt', version: '1.0.0', enabled: true, scope: 'user', installPath: f.demo },
    { id: 'demo@mkt', version: '1.0.0', enabled: false, scope: 'project' },
    { id: 'bare@mkt', version: '0.9.0', enabled: true },
  ] };
  const applied = applyClaudePluginStatus(inventory, status);
  const byName = Object.fromEntries(applied.skills.map(s => [s.name, s]));
  assert.equal(byName.alpha.pluginStatus.enabled, null, 'scopes disagree: enablement is not guessed');
  assert.deepEqual(byName.alpha.pluginStatus.scopes, ['project', 'user']);
  assert.match(byName.alpha.state, /同版本已安装/);
  assert.match(byName.gamma.state, /其他版本已安装/);
  assert.equal(byName.personal.pluginStatus, undefined);
  assert.equal(applied.pluginRegistry, status);
  const single = applyClaudePluginStatus(inventory, { ...status, plugins: [status.plugins[0]] });
  assert.equal(single.skills.find(s => s.name === 'alpha').pluginStatus.enabled, true);
});

test('Claude configuration ignores Codex legacy aliases and Codex-specific shared user keys', async t => {
  const root = await temp(t), file = path.join(root, 'config.toml');
  await writeFile(file, `[paths]\ndata_dir = ${JSON.stringify(path.join(root, 'codex-data'))}\n[host_cli]\ncommand = "codex-bin"\n[capture]\ninterval_seconds = 30\n`);
  const env = { CODEX_SKILL_MANAGER_DATA_DIR: path.join(root, 'legacy'), CODEX_SKILL_MANAGER_CLI: 'legacy-codex' };
  const claude = loadConfig({ platform: linux({}), env, userFile: file, host: 'claude' });
  assert.equal(claude.app.host, 'claude');
  assert.equal(claude.paths.dataDir, '');
  assert.equal(claude.hostCli.command, 'claude');
  assert.equal(claude.capture.intervalSeconds, 30, 'host-neutral shared keys still apply');
  assert.equal(claude.features.toolEvents, false);
  const codex = loadConfig({ platform: linux({}), env, userFile: file, host: 'codex' });
  assert.equal(codex.paths.dataDir, path.join(root, 'legacy'), 'Codex keeps its legacy precedence');
  assert.equal(codex.hostCli.command, 'legacy-codex');
  await mkdir(path.join(root, 'hosts'));
  await writeFile(path.join(root, 'hosts', 'claude.toml'), `[paths]\ndata_dir = ${JSON.stringify(path.join(root, 'claude-data'))}\n[host_cli]\ncommand = "/opt/claude"\n`);
  const scoped = loadConfig({ platform: linux({}), env, userFile: file, host: 'claude' });
  assert.equal(scoped.paths.dataDir, path.join(root, 'claude-data'));
  assert.equal(scoped.hostCli.command, '/opt/claude');
  assert.equal(loadConfig({ platform: linux({}), env: { PSM__APP__HOST: 'claude' }, userFile: null }).host.id, 'claude');
  assert.equal(hostArgument(['node', 'server.mjs', '--host', 'claude']), 'claude');
  assert.equal(hostArgument(['node', 'server.mjs', '--host=codex']), 'codex');
  assert.equal(hostArgument(['node', 'server.mjs']), undefined);
  assert.throws(() => hostArgument(['node', 'server.mjs', '--host']));
});

test('capabilities require both host and platform support; Claude gets no capture, dashboard or session import', async t => {
  const root = await temp(t), env = { CLAUDE_CONFIG_DIR: path.join(root, 'claude'), CODEX_HOME: path.join(root, 'codex') };
  for (const platform of [linux({}), win32({ APPDATA: root })]) {
    const container = createContainer({ config: claudeConfig(), platform, env });
    assert.equal(container.host.id, 'claude');
    assert.ok(!container.capabilities.has(CAPABILITIES.toolEvents));
    assert.ok(!container.capabilities.has(CAPABILITIES.dashboard));
    assert.ok(!container.capabilities.has(CAPABILITIES.sessionSignals));
    assert.equal(container.capabilities.has(CAPABILITIES.archive), platform.id === 'win32');
    assert.equal(createCapture(container), null);
    assert.ok(container.host.dataDir.startsWith(env.CLAUDE_CONFIG_DIR + path.sep));
  }
  const codex = createContainer({ config: loadConfig({ platform: linux({}), env: {}, userFile: null }), platform: linux({}), env });
  assert.deepEqual([...codex.capabilities].sort(), ['dashboard', 'session_signals', 'tool_events']);
  assert.deepEqual([...resolveCapabilities(new Set(['tool_events']), new Set(['archive', 'tool_events']), { archive: false })], ['tool_events']);
  assert.deepEqual([...resolveCapabilities(new Set(), new Set(['tool_events', 'dashboard']))], []);
});

test('archive execution is refused when the effective capability is off, even after a valid preview', async t => {
  const root = await temp(t), home = path.join(root, 'claude');
  await put(path.join(home, 'skills', 'mine', 'SKILL.md'), skill('mine'));
  const container = createContainer({ config: claudeConfig({ features: { archive: false } }), platform: win32({ APPDATA: root }), env: { CLAUDE_CONFIG_DIR: home } });
  const inventory = await container.host.scanSkills();
  const plan = await container.archives.previewArchive(inventory.skills[0].id);
  await assert.rejects(container.archives.execute(plan.token), /未启用/);
  assert.ok((await readFile(path.join(home, 'skills', 'mine', 'SKILL.md'), 'utf8')).includes('mine'), 'files stay in place');
  await assert.rejects(readdir(path.join(home, 'plugin-skill-manager')), { code: 'ENOENT' }, 'refusal happens before any archive record is written');
});

test('Claude data starts empty, never imports Codex legacy data and refuses another host\'s directory', async t => {
  const root = await temp(t), legacy = path.join(root, 'legacy');
  await put(path.join(legacy, 'adoptions.json'), JSON.stringify({ version: 1, batches: {} }));
  const target = path.join(root, 'claude', 'plugin-skill-manager', 'data-v1');
  const first = await initializeData({ target, source: null, host: 'claude' });
  assert.equal(first.migrated, false);
  assert.deepEqual(first.receipt.files, []);
  assert.equal(first.receipt.source, null);
  assert.equal(first.receipt.host, 'claude');
  assert.deepEqual((await readdir(target)).sort(), ['migration-backup', 'migration.json']);
  assert.equal((await initializeData({ target, source: null, host: 'claude' })).migrated, false);
  await assert.rejects(initializeData({ target, source: legacy, explicitSource: false, host: 'codex' }), /其他宿主/);
  const codexOwned = path.join(root, 'codex-data');
  await put(path.join(codexOwned, 'migration.json'), JSON.stringify({ version: 1, source: null, files: [] }));
  await assert.rejects(initializeData({ target: codexOwned, source: null, host: 'claude' }), /其他宿主/);
});

test('Claude diagnostics are read-only, skip Codex-only checks and report caller-reported capture', async t => {
  const f = await claudeFixture(t);
  const env = { CLAUDE_CONFIG_DIR: f.home };
  const installed = [{ id: 'plugin-skill-manager@plugin-skill-manager-local', version: '0.5.0', enabled: true, scope: 'user' }];
  const profile = claudeDiagnosticProfile({ env, home: f.root });
  const cliProbe = async kind => kind === 'version' ? '2.1.329' : kind === 'plugins' ? installed : assert.fail(`unexpected probe ${kind}`);
  const result = await diagnoseEnvironment({ profile, env, home: f.root, platform: 'linux', cliProbe, capabilities: new Set() });
  const ids = result.health.checks.map(c => c.id);
  for (const absent of ['settings', 'usage', 'captureState', 'mcp', 'directory.sessions']) assert.ok(!ids.includes(absent), absent);
  for (const present of ['storage', 'migration', 'adoptions', 'pluginCalls', 'notes', 'locks', 'cli', 'plugins', 'registration', 'directory.claudeHome', 'directory.skills', 'directory.cache']) assert.ok(ids.includes(present), present);
  const item = id => result.health.checks.find(c => c.id === id);
  assert.equal(item('capture').code, 'not-supported');
  assert.equal(item('registration').code, 'registered');
  assert.equal(item('migration').code, 'not-initialized');
  assert.equal(result.automaticMonitoring, false);
  assert.equal(result.capture, 'caller-reported');
  assert.deepEqual(result.health.host, { id: 'claude', capabilities: [] });
  await assert.rejects(readdir(path.join(f.home, 'plugin-skill-manager')), { code: 'ENOENT' }, 'diagnostics never create data');
  assert.ok(!JSON.stringify(result).includes(f.root), 'diagnostics omit private absolute paths');
  await put(path.join(f.home, 'plugin-skill-manager', 'data-v1', 'migration.json'), JSON.stringify({ version: 1, source: null, files: [] }));
  assert.equal((await diagnoseEnvironment({ profile, env, home: f.root, cliProbe })).health.checks.find(c => c.id === 'migration').code, 'foreign-data');
  const failed = await diagnoseEnvironment({ profile, env, home: f.root, cliProbe: async () => { throw Object.assign(new Error('PRIVATE'), { code: 'ENOENT' }); } });
  assert.equal(failed.health.checks.find(c => c.id === 'registration').status, 'unknown');
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE/);
});

test('Claude registration distinguishes missing, disabled, unknown and duplicate installations', () => {
  const ok = value => ({ status: 'fulfilled', value });
  const base = { id: 'plugin-skill-manager@local', version: '0.5.0', enabled: true };
  assert.equal(claudeRegistrationCheck(ok([])).code, 'not-registered');
  assert.equal(claudeRegistrationCheck(ok([{ ...base, enabled: false }])).code, 'disabled');
  assert.equal(claudeRegistrationCheck(ok([{ ...base, enabled: null }])).code, 'enabled-unknown');
  assert.equal(claudeRegistrationCheck(ok([base, { ...base, scope: 'project', enabled: false }])).code, 'enabled-unknown');
  assert.equal(claudeRegistrationCheck(ok([base, { ...base, version: '0.4.0' }])).code, 'multiple-installations');
  assert.equal(claudeRegistrationCheck({ status: 'rejected', reason: new Error('x') }).code, 'incomplete-registry');
});

test('structured text stays complete when small and is explicitly marked when truncated', () => {
  assert.equal(structuredText({ a: 1 }), '{"a":1}');
  const shortened = structuredText({ text: 'x'.repeat(1000) }, 400);
  assert.ok(JSON.parse(shortened).text.includes('[+760 chars]'));
  const cut = structuredText({ items: Array.from({ length: 200 }, (_, i) => `item-${i}`) }, 200);
  assert.match(cut, /truncated: \d+ of \d+ characters omitted; the JSON above is incomplete/);
});

test('Claude MCP reports retain hyphenated server and tool names', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'claude-call-'));
  try {
    const calls = new PluginCalls(path.join(root, 'calls.json'));
    const report = {
      id: 'native-claude-call-0001',
      plugin: 'plugin_fixture_fixture-server',
      tool: 'mcp__plugin_fixture_fixture-server__read-item',
    };
    await calls.record([report]);
    assert.equal((await calls.read()).calls[0].tool, report.tool);
    await calls.record([{ ...report, id: 'native-claude-call-0002', plugin: 'fixture' }]);
    await assert.rejects(calls.record([{ ...report, id: 'native-claude-call-0003', plugin: 'unrelated' }]));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
