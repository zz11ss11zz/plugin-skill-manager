// Claude Code host adapter: implements the Host port (src/backend/ports/host.mjs).
//
// Evidence sources: personal Skill files, the local plugin cache, and `claude plugin list --json`
// for installation/enablement. Usage evidence is caller-reported only (record_skill_use /
// record_plugin_calls): no Claude Code transcripts or Codex session logs are read, and no Codex
// data is migrated. Storage lives under $CLAUDE_CONFIG_DIR (default ~/.claude).
import { claudeLayout } from './paths.mjs';
import { claudeUi, claudeDesktopUi } from './ui.mjs';
import { CAPABILITIES } from '../../../ports/platform.mjs';
import { scanClaudeInventory } from './skill-source.mjs';
import { loadClaudePluginStatus, applyClaudePluginStatus } from './plugin-registry.mjs';
import { unsupportedUsageIndex } from './usage-index.mjs';
import { claudeDiagnosticProfile } from './diagnostics.mjs';
import { discoverComponents } from '../../skill-files/components.mjs';
import { createProtection } from '../../../domain/redundancy/protection.mjs';

/**
 * @param {object} options
 * @param {import('../../../config/schema.mjs').Config} options.config
 * @param {import('../../../ports/platform.mjs').Platform} options.platform
 * @param {Record<string,string|undefined>} [options.env]
 * @param {object} [options.roots]   override Skill roots (tests, previews)
 * @returns {import('../../../ports/host.mjs').Host}
 */
export function createClaudeHost({ config, platform, env = process.env, roots }) {
  const layout = claudeLayout(config, env);
  const skillRoots = roots ?? layout.roots;
  const cli = { cli: config.hostCli.command || 'claude', env, timeoutMs: config.hostCli.timeoutMs, maxOutputBytes: config.hostCli.maxOutputBytes, spawnOptions: platform.spawnOptions };
  return {
    id: 'claude',
    capabilities: new Set(config.features.dashboard ? [CAPABILITIES.dashboard] : []),
    roots: skillRoots,
    dataDir: layout.dataDir,
    archiveRoot: layout.archiveRoot,
    scanSkills: () => scanClaudeInventory(skillRoots),
    discoverComponents: (parents, limits = config.components) => discoverComponents(parents, limits),
    installedPlugins: () => loadClaudePluginStatus(cli),
    applyPluginStatus: (inventory, status) => applyClaudePluginStatus(inventory, status, { caseInsensitive: platform.id === 'win32' }),
    isProtected: createProtection(config.redundancy.protected),
    ui: config.features.dashboard ? claudeDesktopUi : claudeUi,
    usageIndex: unsupportedUsageIndex,
    createToolEventCapture: () => null,
    // Claude data starts empty: the Codex legacy directory is never imported.
    dataInitialization: { host: 'claude', source: null },
    diagnosticProfile: claudeDiagnosticProfile({ config, env, roots: skillRoots, spawnOptions: platform.spawnOptions }),
  };
}
