// Facts the environment health check needs about a Claude Code installation. Built from the loaded
// configuration when available, otherwise from shipped defaults and the environment (doctor).
// Only local, read-only CLI queries are used: `claude --version` and `claude plugin list --json`.
// `claude mcp list` is deliberately not called because it starts configured servers to check them.
import os from 'node:os';
import { claudeLayout } from './paths.mjs';
import { runCli, queryClaudePlugins, parseClaudePluginList } from './plugin-registry.mjs';

/** Parses `claude --version` output such as "2.1.329 (Claude Code)". */
export function parseClaudeVersion(stdout) {
  const version = /^(?:claude(?:-code)?\s+)?v?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)(?:\s+\(Claude Code\))?\s*$/im.exec(String(stdout).trim())?.[1];
  if (!version) throw Object.assign(new Error('Unrecognized CLI response'), { code: 'EFORMAT' });
  return version;
}

/**
 * @param {object} [options]
 * @param {object|null} [options.config]   loaded configuration; null = shipped defaults + environment
 * @param {Record<string,string|undefined>} [options.env]
 * @param {string} [options.home]          user home (for the ~/.claude default)
 * @param {object} [options.roots]         Skill roots override
 * @param {object} [options.spawnOptions]
 */
export function claudeDiagnosticProfile({ config = null, env = process.env, home = os.homedir(), roots, spawnOptions = {} } = {}) {
  const cli = config?.hostCli?.command || 'claude';
  let layout = null, error = null;
  try { layout = claudeLayout(config, env, home); } catch (failure) { error = failure; }
  return {
    id: 'claude',
    label: 'Claude Code',
    layout, error,
    directories: layout ? { claudeHome: layout.home, ...(roots || layout.roots) } : null,
    /** @param {'version'|'plugins'} kind */
    async probe(kind, { timeoutMs = 3000 } = {}) {
      if (kind === 'version') return parseClaudeVersion(await runCli({ cli, args: ['--version'], env, timeoutMs, maxOutputBytes: 64 * 1024, spawnOptions }));
      if (kind === 'plugins') return parseClaudePluginList(await queryClaudePlugins({ cli, env, timeoutMs, spawnOptions }));
      throw Object.assign(new Error('Unsupported probe'), { code: 'EINVAL' });
    },
  };
}
