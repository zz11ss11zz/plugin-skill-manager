// Process entry for the backend: CLI flags → configuration → data preparation → MCP over stdio.
//   --host <id> | --host=<id>   select the AI host (codex | claude); default from configuration
//   --diagnose [--json] [--zh]  read-only environment health report, then exit
//   --initialize-data           initialize the data directory, print the receipt, then exit
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createContainer, createCapture } from './container.mjs';
import { createServer } from './inbound/mcp/server.mjs';
import { runDoctor } from './adapters/diagnostics/environment.mjs';
import { initializeData } from './adapters/storage/json-file/migration.mjs';
import { claudeDiagnosticProfile } from './adapters/hosts/claude/diagnostics.mjs';
import { loadConfig } from './config/loader.mjs';
import { selectPlatform } from './adapters/platform/index.mjs';

/** @returns {string|undefined} */
export function hostArgument(argv) {
  const index = argv.indexOf('--host');
  if (index >= 0) {
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error('--host requires a host id (codex | claude)');
    return value;
  }
  return argv.find(arg => arg.startsWith('--host='))?.slice('--host='.length) || undefined;
}

// The doctor must work even when configuration is unreadable; it then falls back to defaults.
// null selects the Codex profile, which is derived from the environment alone.
function doctorProfile(hostId) {
  const platform = selectPlatform(process.platform, process.env);
  let config = null;
  try { config = loadConfig({ platform, env: process.env, host: hostId }); } catch { /* shipped defaults + environment */ }
  if ((config?.app.host ?? hostId) !== 'claude') return null;
  return claudeDiagnosticProfile({ config, spawnOptions: platform.spawnOptions });
}

export async function runMain(argv = process.argv) {
  const hostId = hostArgument(argv);
  if (argv.includes('--diagnose')) {
    process.exitCode = await runDoctor({ json: argv.includes('--json'), locale: argv.includes('--zh') ? 'zh' : 'en', profile: doctorProfile(hostId) });
    return;
  }
  const container = createContainer({ hostId });
  const data = await initializeData({ target: container.host.dataDir, trustedLinks: container.platform.trustedSystemLinks, ...container.host.dataInitialization });
  if (argv.includes('--initialize-data')) { console.log(JSON.stringify(data, null, 2)); return; }
  container.capture = createCapture(container);
  const stop = container.capture?.start() ?? (() => {});
  const server = createServer(undefined, { container });
  server.server.onclose = stop;
  await server.connect(new StdioServerTransport());
}
