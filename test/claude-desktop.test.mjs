import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { createContainer } from '../src/backend/container.mjs';
import { createActivityViewModel } from '../src/frontend/viewmodels/activity.vm.mjs';

test('the Claude Desktop configuration offers a standard MCP Apps panel', () => {
  const env = { CLAUDE_CONFIG_DIR: path.join(os.tmpdir(), 'claude-desktop-fixture'), PSM__APP__HOST: 'claude', PSM__FEATURES__DASHBOARD: 'true' };
  const desktop = createContainer({ env });
  const uri = 'ui://plugin-skill-manager/dashboard-test.html';
  assert.ok(desktop.capabilities.has('dashboard'));
  assert.deepEqual(desktop.host.ui.toolMeta(uri), { ui: { resourceUri: uri } });
  assert.deepEqual(desktop.host.ui.appOnlyMeta(uri), { ui: { resourceUri: uri, visibility: ['app'] } });
  assert.equal(desktop.host.ui.structuredContentText, false);
});

test('a host with no automatic capture opens activity on assistant reports', async () => {
  const activity = createActivityViewModel({ loadViews: async () => [] });
  await activity.setInventory({ captureStatus: { supported: false } });
  assert.equal(activity.state.source, 'assistant-report');
});
