// Claude Code Skill inventory: personal Skills ($CLAUDE_CONFIG_DIR/skills/<name>/SKILL.md) and Skills
// inside the local plugin cache ($CLAUDE_CONFIG_DIR/plugins/cache/<marketplace>/<plugin>/<version>/).
// A cached copy is only a candidate; installation and enablement come from `claude plugin list`.
import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { createSkillScan, inside } from '../../skill-files/skill-scan.mjs';

export const CLAUDE_SOURCES = Object.freeze({ personal: '用户技能', plugin: '插件缓存技能' });

const LIMITS = Object.freeze([
  '仅扫描个人技能目录与插件缓存中技能目录的直接子目录；不递归扫描示例。',
  '符号链接跳过并记录。',
  '未扫描项目级 .claude/skills、--plugin-dir 会话插件、旧式 commands/ 与 agents/。',
  '插件缓存不证明安装或启用；安装与启用状态以 claude plugin list --json 核对。',
  '不读取 Claude Code 会话记录；使用情况只来自调用方上报的账本。',
]);

/** Skill directories a cached plugin declares: the default ./skills plus manifest `skills` entries. */
function skillLocations(manifest, manifestPath, issue) {
  const locations = ['./skills'];
  const declared = manifest?.skills;
  if (declared === undefined) return locations;
  for (const location of Array.isArray(declared) ? declared : [declared]) {
    if (typeof location !== 'string' || !location) { issue(manifestPath, '不支持的 skills 字段'); continue; }
    locations.push(location);
  }
  return locations;
}

/** @param {{skills: string, cache: string}} roots */
export async function scanClaudeInventory(roots) {
  const scan = createSkillScan();
  const { issue, entries, safeText, exists } = scan;
  await scan.skillRoot(roots.skills, CLAUDE_SOURCES.personal);
  scan.coverage.push({ path: roots.cache, source: '插件缓存（不等于安装清单）' });
  for (const market of await entries(roots.cache)) {
    if (!market.isDirectory() || market.isSymbolicLink() || market.name.startsWith('.')) continue;
    const marketPath = path.join(roots.cache, market.name);
    for (const plugin of await entries(marketPath)) {
      if (!plugin.isDirectory() || plugin.isSymbolicLink() || plugin.name.startsWith('.')) continue;
      const pluginPath = path.join(marketPath, plugin.name);
      for (const version of await entries(pluginPath)) {
        if (!version.isDirectory() || version.isSymbolicLink() || version.name.startsWith('.')) continue;
        const versionPath = path.join(pluginPath, version.name);
        // The manifest is optional for Claude Code plugins; without it the directory name is the plugin name.
        const manifestPath = path.join(versionPath, '.claude-plugin', 'plugin.json');
        let manifest = null;
        try {
          manifest = JSON.parse(await safeText(manifestPath, versionPath));
          if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('manifest 不是对象');
        } catch (error) {
          if (error.code !== 'ENOENT') { issue(manifestPath, `manifest 无法读取：${error.message}`); continue; }
          manifest = null;
        }
        const owner = {
          name: typeof manifest?.name === 'string' && manifest.name ? manifest.name : plugin.name,
          directory: plugin.name, marketplace: market.name, version: version.name,
          manifest: manifest ? manifestPath : null, installPath: versionPath,
        };
        const seen = new Set();
        for (const location of skillLocations(manifest, manifestPath, issue)) {
          const root = path.resolve(versionPath, location);
          if (!inside(versionPath, root)) { issue(manifestPath, 'skills 路径超出插件目录'); continue; }
          if (seen.has(root)) continue;
          seen.add(root);
          if (!await exists(root)) { if (location !== './skills') issue(root, '声明的技能目录不存在'); continue; }
          const resolved = await realpath(root).catch(() => null);
          if (!resolved || !inside(await realpath(versionPath), resolved)) { issue(root, '技能目录超出插件目录或不可读取'); continue; }
          // A declared path may name one Skill directory instead of a directory of Skills.
          if (location !== './skills' && await exists(path.join(root, 'SKILL.md'))) {
            scan.coverage.push({ path: root, source: CLAUDE_SOURCES.plugin });
            await scan.skillAt(root, CLAUDE_SOURCES.plugin, versionPath, owner);
          } else await scan.skillRoot(root, CLAUDE_SOURCES.plugin, owner, versionPath);
        }
      }
    }
  }
  return scan.finish([...LIMITS]);
}
