import { runDoctor } from '../src/backend/adapters/diagnostics/environment.mjs';
import { claudeDiagnosticProfile } from '../src/backend/adapters/hosts/claude/diagnostics.mjs';

// Runs without npm dependencies and before MCP startup/data migration.
//   node scripts/doctor.mjs [--json] [--zh] [--host codex|claude]
// The Claude profile uses shipped defaults and CLAUDE_CONFIG_DIR (no configuration file is read).
const argv = process.argv;
const index = argv.indexOf('--host');
const host = index >= 0 ? argv[index + 1] : argv.find(arg => arg.startsWith('--host='))?.slice(7);
if (host && !['codex', 'claude'].includes(host)) { console.error('--host must be codex or claude'); process.exit(2); }
const profile = host === 'claude' ? claudeDiagnosticProfile({ spawnOptions: process.platform === 'win32' ? { windowsHide: true } : {} }) : null;
process.exitCode = await runDoctor({ json: argv.includes('--json'), locale: argv.includes('--zh') ? 'zh' : 'en', profile });
