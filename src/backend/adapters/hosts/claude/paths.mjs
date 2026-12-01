// Claude Code directory layout, derived from configuration (config/hosts/claude.toml) and the
// environment. CLAUDE_CONFIG_DIR relocates everything Claude Code keeps per user; this manager
// follows it for both what it reads (Skills, plugin cache) and what it writes (its own data).
import path from 'node:path';
import os from 'node:os';

/** Values mirrored from config/hosts/claude.toml for callers that run before configuration loads (doctor). */
export const CLAUDE_DEFAULTS = Object.freeze({ homeEnv: 'CLAUDE_CONFIG_DIR', homeDefault: '~/.claude', dataSubdir: 'plugin-skill-manager/data-v1', archiveSubdir: 'plugin-skill-manager/archive' });

const expand = (value, home) => value === '~' ? home : value.startsWith('~/') ? path.join(home, value.slice(2)) : value;
const within = (root, target) => { const rel = path.relative(root, target); return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)); };

/**
 * @param {{host?: object, paths?: {dataDir?: string}}|null} config  loaded configuration (null = shipped defaults)
 * @param {Record<string,string|undefined>} [env]
 * @param {string} [userHome]
 */
export function claudeLayout(config, env = process.env, userHome = os.homedir()) {
  const host = config?.host ?? CLAUDE_DEFAULTS;
  const configured = host.homeEnv ? env[host.homeEnv] : '';
  const home = configured || expand(host.homeDefault, userHome);
  if (!path.isAbsolute(home)) throw new Error(`${host.homeEnv || 'Claude 配置目录'} 必须是绝对路径`);
  const root = path.normalize(home);
  const dataDir = path.normalize(config?.paths?.dataDir || path.join(root, host.dataSubdir));
  if (!path.isAbsolute(dataDir)) throw new Error('数据目录必须是绝对路径');
  const roots = { skills: path.join(root, 'skills'), cache: path.join(root, 'plugins', 'cache') };
  const archiveRoot = path.join(root, host.archiveSubdir);
  // Writable state must never sit where Claude Code discovers Skills or installs plugins.
  for (const [name, target] of [['数据目录', dataDir], ['归档目录', archiveRoot]]) {
    for (const scanned of Object.values(roots)) if (within(scanned, target)) throw new Error(`${name}不能位于技能或插件缓存目录内`);
  }
  return { home: root, roots, dataDir, archiveRoot };
}
