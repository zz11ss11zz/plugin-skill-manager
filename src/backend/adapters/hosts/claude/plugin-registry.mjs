// Installed-plugin evidence for Claude Code: `claude plugin list --json` (Claude Code CLI 2.1.329+).
// The command reports local installation state; it is run without a shell, with a timeout and an
// output cap. Records the parser does not understand fail the whole read instead of being guessed.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { ownerId } from '../../../domain/redundancy/installation-unit.mjs';

export const CLAUDE_PLUGIN_EVIDENCE = 'claude plugin list --json';
const unsupported = message => Object.assign(new Error(message), { code: 'EFORMAT' });

/** Runs `<cli> plugin list --json` and returns its parsed JSON output. */
export async function queryClaudePlugins({ cli = 'claude', env = process.env, timeoutMs = 10000, maxOutputBytes = 8 * 1024 * 1024, spawnOptions = {} } = {}) {
  return parseJsonOutput(await runCli({ cli, args: ['plugin', 'list', '--json'], env, timeoutMs, maxOutputBytes, spawnOptions }));
}

/** Runs the CLI without a shell; resolves stdout on exit code 0. Bounded in time and output size. */
export function runCli({ cli = 'claude', args, env = process.env, timeoutMs = 10000, maxOutputBytes = 8 * 1024 * 1024, spawnOptions = {} }) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn(cli, args, { env, ...spawnOptions, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (error) { reject(error); return; }
    const chunks = [];
    let received = 0, done = false;
    const finish = (error, value) => {
      if (done) return;
      done = true; clearTimeout(timer);
      if (child.exitCode === null && child.signalCode === null) child.kill();
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => finish(Object.assign(new Error('本地插件状态查询超时'), { code: 'ETIMEDOUT' })), timeoutMs);
    child.on('error', error => finish(error));
    child.stderr.resume();
    child.stdout.on('data', chunk => {
      received += chunk.length;
      if (received > maxOutputBytes) return finish(Object.assign(new Error('插件状态响应过大'), { code: 'EOUTPUTLIMIT' }));
      chunks.push(chunk);
    });
    child.on('close', code => {
      if (done) return;
      if (code !== 0) return finish(Object.assign(new Error(`本地 CLI 退出码 ${code}`), { code: 'EEXIT' }));
      finish(null, Buffer.concat(chunks).toString('utf8'));
    });
  });
}

/** Accepts the JSON document, tolerating informational lines printed before it. */
export function parseJsonOutput(text) {
  const trimmed = text.replace(/^﻿/, '').trim();
  try { return JSON.parse(trimmed); }
  catch {
    const start = trimmed.search(/^[[{]/m);
    if (start > 0) { try { return JSON.parse(trimmed.slice(start)); } catch { /* fall through */ } }
    throw unsupported('插件清单不是有效 JSON');
  }
}

const text = (value, max) => typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : undefined;

function enabledOf(raw) {
  for (const key of ['enabled', 'isEnabled']) if (typeof raw[key] === 'boolean') return raw[key];
  if (raw.status === 'enabled') return true;
  if (raw.status === 'disabled') return false;
  return null;
}

/**
 * Normalizes the CLI document. Accepted shapes: an array of records, `{plugins: [...]}`,
 * `{installed: [...]}`, or the installed-plugins map `{plugins: {"name@market": [record, ...]}}`.
 * @returns {Array<{id: string, version: string, enabled: boolean|null, scope?: string, installPath?: string, displayName?: string}>}
 */
export function parseClaudePluginList(data) {
  let items = null;
  if (Array.isArray(data)) items = data;
  else if (data && typeof data === 'object') {
    if (Array.isArray(data.plugins)) items = data.plugins;
    else if (Array.isArray(data.installed)) items = data.installed;
    else if (data.plugins && typeof data.plugins === 'object') {
      items = Object.entries(data.plugins).flatMap(([id, value]) => (Array.isArray(value) ? value : [value]).map(entry => entry && typeof entry === 'object' ? { id, ...entry } : entry));
    }
  }
  if (!items) throw unsupported('插件清单格式不受支持');
  const records = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw unsupported('插件清单记录格式不受支持');
    if (raw.installed === false) continue;
    const id = text(raw.id, 300) ?? text(raw.pluginId, 300)
      ?? (text(raw.name, 200) && text(raw.marketplace, 200) ? `${raw.name.trim()}@${raw.marketplace.trim()}` : undefined)
      ?? (text(raw.name, 300)?.includes('@') ? text(raw.name, 300) : undefined);
    if (!id || /\s/.test(id)) throw unsupported('插件清单缺少可识别的插件 ID');
    if (raw.version !== undefined && raw.version !== null && typeof raw.version !== 'string') throw unsupported('插件版本字段不受支持');
    const record = { id, version: text(raw.version, 200) ?? 'unknown', enabled: enabledOf(raw) };
    const scope = text(raw.scope, 40);
    if (scope && /^[a-z-]+$/.test(scope)) record.scope = scope;
    const installPath = text(raw.installPath, 4096) ?? text(raw.path, 4096);
    if (installPath && path.isAbsolute(installPath)) record.installPath = path.normalize(installPath);
    const displayName = text(raw.displayName, 120) ?? (typeof raw.name === 'string' && !raw.name.includes('@') ? text(raw.name, 120) : undefined);
    if (displayName) record.displayName = displayName;
    records.push(record);
  }
  return records;
}

export async function loadClaudePluginStatus(options = {}) {
  const plugins = parseClaudePluginList(await queryClaudePlugins(options));
  return { checkedAt: new Date().toISOString(), evidence: CLAUDE_PLUGIN_EVIDENCE, plugins };
}

const samePath = (a, b, caseInsensitive) => {
  const key = value => { const resolved = path.resolve(value); return caseInsensitive ? resolved.toLowerCase() : resolved; };
  return key(a) === key(b);
};

/**
 * Attaches installation evidence to cached plugin Skills. A record matches a cached copy when its
 * install path is that copy's directory or its version equals the cached version directory. The
 * same plugin may be installed in several scopes; enablement is only reported when they all agree.
 */
export function applyClaudePluginStatus(inventory, status, { caseInsensitive = process.platform === 'win32' } = {}) {
  const skills = inventory.skills.map(skill => {
    if (!skill.owner) return skill;
    const id = ownerId(skill.owner);
    const records = status.plugins.filter(p => p.id === id);
    const matches = records.filter(p => p.version === skill.owner.version || Boolean(p.installPath && skill.owner.installPath && samePath(p.installPath, skill.owner.installPath, caseInsensitive)));
    const states = [...new Set(matches.map(p => p.enabled))];
    const enabled = matches.length && states.length === 1 ? states[0] : null;
    const scopes = [...new Set(matches.map(p => p.scope).filter(Boolean))].sort();
    const pluginStatus = { id, evidence: status.evidence, checkedAt: status.checkedAt, installedVersions: records.map(p => p.version), enabled, ...(scopes.length ? { scopes } : {}) };
    const scopeText = scopes.length ? `（范围：${scopes.join('、')}）` : '';
    const state = matches.length
      ? `所属插件同版本已安装${scopeText}，${enabled === true ? '插件已启用' : enabled === false ? '插件已停用' : '插件启用状态未知或各范围不一致'}；技能是否被本次会话加载未核实`
      : records.length ? '所属插件其他版本已安装；此文件仍为缓存候选' : '安装清单未匹配；此文件仍为缓存候选';
    return { ...skill, state, pluginStatus };
  });
  return { ...inventory, skills, pluginRegistry: status };
}
