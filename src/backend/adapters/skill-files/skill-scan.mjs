// Host-neutral building blocks for reading local SKILL.md files safely. A host adapter decides
// which directories to visit and what source label/owner to attach; this module enforces the
// read boundaries: no symbolic links, regular files only, 1 MiB cap, and no escape from the root.
import { readdir, lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseYaml } from '../../vendor/yaml.mjs';
import { compareInstances } from '../../domain/skills/compare.mjs';

const MAX_FILE = 1024 * 1024;
export const digest = value => createHash('sha256').update(value).digest('hex');
export const inside = (root, target) => { const rel = path.relative(root, target); return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel)); };

/** Collects skills, issues and coverage for one scan. */
export function createSkillScan() {
  const skills = [], issues = [], coverage = [];
  const seenFiles = new Set();
  const issue = (file, reason) => issues.push({ path: file, reason });

  async function entries(dir) {
    try {
      if ((await lstat(dir)).isSymbolicLink()) { issue(dir, '跳过符号链接目录'); return []; }
      return await readdir(dir, { withFileTypes: true });
    } catch (error) { issue(dir, error.code === 'ENOENT' ? '目录不存在' : `无法读取目录：${error.code}`); return []; }
  }

  async function safeText(file, boundary) {
    const info = await lstat(file);
    if (info.isSymbolicLink() || !info.isFile()) throw new Error('不读取符号链接或非普通文件');
    if (info.size > MAX_FILE) throw new Error('文件超过 1 MiB 限制');
    if (!inside(await realpath(boundary), await realpath(file))) throw new Error('路径超出扫描根目录');
    return readFile(file, 'utf8');
  }

  async function exists(target) {
    try { await lstat(target); return true; }
    catch (error) { if (error.code === 'ENOENT') return false; issue(target, `无法检查路径：${error.code}`); return false; }
  }

  /** Reads <dir>/SKILL.md; a missing file is silently skipped. */
  async function skillAt(dir, source, boundary, owner = null) {
    const file = path.join(dir, 'SKILL.md');
    if (seenFiles.has(file)) return;
    let raw;
    try { raw = await safeText(file, boundary); }
    catch (error) { if (error.code !== 'ENOENT') issue(file, error.message); return; }
    const match = raw.replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    let meta = {};
    try {
      meta = match ? (parseYaml(match[1], { maxAliasCount: 20 }) ?? {}) : {};
      if (typeof meta !== 'object' || Array.isArray(meta)) throw new Error('frontmatter 需要键值映射');
    } catch (error) { issue(file, `技能元数据无效：${error.message}`); meta = {}; }
    const author = meta.metadata?.['skill-author'] ?? meta.metadata?.author ?? meta.author;
    const firstLine = raw.slice(match ? match.index + match[0].length : 0).trimStart().split(/\r?\n/, 1)[0].trim();
    seenFiles.add(file);
    skills.push({
      id: digest(path.resolve(file)), path: file,
      name: typeof meta.name === 'string' && meta.name.trim() || path.basename(dir),
      description: typeof meta.description === 'string' && meta.description.trim() || firstLine.slice(0, 1536),
      source, state: owner ? '缓存候选，安装/启用状态未核实' : '本地存在，启用状态未核实',
      fingerprint: digest(raw), entryFingerprint: digest(raw.replace(/^﻿/, '').replace(/\r\n/g, '\n').trimEnd()), owner, evidence: '本地 SKILL.md 文件',
      declaredAuthor: typeof author === 'string' ? author.slice(0, 160) : null,
    });
  }

  /** Visits the direct, non-hidden, non-link child directories of a Skill root. */
  async function skillRoot(root, source, owner = null, boundary = root) {
    coverage.push({ path: root, source });
    for (const entry of await entries(root)) {
      if (entry.name.startsWith('.')) continue;
      const target = path.join(root, entry.name);
      if (entry.isSymbolicLink()) { issue(target, '跳过符号链接，避免越界或重复扫描'); continue; }
      if (entry.isDirectory()) await skillAt(target, source, boundary, owner);
    }
  }

  function finish(limits) {
    skills.sort((a, b) => a.path.localeCompare(b.path));
    return { mode: 'inventory', scannedAt: new Date().toISOString(), coverage, skills, issues, comparisons: compareInstances(skills), usage: null, limits };
  }

  return { skills, issues, coverage, issue, entries, safeText, exists, skillAt, skillRoot, finish };
}
