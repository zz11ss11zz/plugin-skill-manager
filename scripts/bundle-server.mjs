// Shared by scripts/build-plugin.mjs (Codex) and scripts/build-claude-plugin.mjs (Claude Code):
// bundles src/server.mjs into <root>/server/src/server.mjs with the dashboard, bundle-relative
// locations and shipped TOML configuration inlined, copies the runtime brand assets, and writes
// THIRD_PARTY_NOTICES.md for every bundled dependency. Run from the repository root.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile, copyFile, readdir } from 'node:fs/promises';
import path from 'node:path';

/** @param {string} root  package root (must already exist) */
export async function bundleServer(root) {
  await mkdir(path.join(root, 'server/src/assets'), { recursive: true });
  const html = await readFile('dist/dashboard.html', 'utf8');
  const embeddedModule = path.resolve('src/backend/runtime/bundled-dashboard.mjs');
  const locationsModule = path.resolve('src/backend/runtime/locations.mjs');
  const configModule = path.resolve('src/backend/config/files.mjs');
  // Shipped TOML configuration is inlined so the bundle needs no files beside it.
  const configFiles = {};
  for (const entry of await readdir('config', { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.toml')) continue;
    const file = path.join(entry.parentPath ?? entry.path, entry.name);
    configFiles[path.relative('config', file).split(path.sep).join('/')] = await readFile(file, 'utf8');
  }
  const bundleConfig = `const files = ${JSON.stringify(configFiles)};\nexport function readShippedConfig(relativePath) { return Object.hasOwn(files, relativePath) ? files[relativePath] : null; }`;
  // Inside the bundle every module shares server/src/server.mjs as import.meta.url.
  const bundleLocations = `import { fileURLToPath } from 'node:url';
const here = new URL('./', import.meta.url);
export const locations = Object.freeze({ mode: 'bundle', root: fileURLToPath(new URL('../../', here)), entry: fileURLToPath(new URL('server.mjs', here)), dashboardFile: fileURLToPath(new URL('../dist/dashboard.html', here)), legacyDataDir: fileURLToPath(new URL('../.local', here)), configDir: fileURLToPath(new URL('../config/', here)), brandAsset: name => new URL('assets/' + name, here) });`;
  const bundle = await build({
    entryPoints: ['src/server.mjs'], outfile: path.join(root, 'server/src/server.mjs'),
    bundle: true, platform: 'node', target: 'node20', format: 'esm', metafile: true,
    banner: { js: "import { createRequire as bundleCreateRequire } from 'node:module'; const require = bundleCreateRequire(import.meta.url);" },
    plugins: [{ name: 'bundle-dashboard', setup(builder) {
      builder.onLoad({ filter: /bundled-dashboard\.mjs$/ }, ({ path: file }) => {
        if (file !== embeddedModule) return;
        return { contents: `export const bundledDashboard = ${JSON.stringify(html)};`, loader: 'js' };
      });
      builder.onLoad({ filter: /locations\.mjs$/ }, ({ path: file }) => file === locationsModule ? { contents: bundleLocations, loader: 'js' } : undefined);
      builder.onLoad({ filter: /files\.mjs$/ }, ({ path: file }) => file === configModule ? { contents: bundleConfig, loader: 'js' } : undefined);
    } }],
  });
  await copyFile('assets/brand/orbit-color.png', path.join(root, 'server/src/assets/orbit-color.png'));
  await copyFile('assets/brand/sidebar-wrench.png', path.join(root, 'server/src/assets/sidebar-wrench.png'));
  const dependencies = new Set(Object.keys(bundle.metafile.inputs).flatMap(file => {
    const match = file.replaceAll('\\', '/').match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
    return match ? [match[1]] : [];
  }));
  const notices = [];
  for (const dependency of [...dependencies].sort()) {
    const info = JSON.parse(await readFile(path.join(dependency, 'package.json'), 'utf8'));
    const files = (await readdir(dependency)).filter(name => /^(license|notice|copying)(\.|$)/i.test(name));
    if (!files.length) throw new Error(`Missing license notice: ${info.name}`);
    notices.push(`${info.name}@${info.version}\n${(await Promise.all(files.map(file => readFile(path.join(dependency, file), 'utf8')))).join('\n')}`);
  }
  await writeFile(path.join(root, 'THIRD_PARTY_NOTICES.md'), notices.join('\n\n---\n\n'));
  for (const name of ['LICENSE', 'NOTICE']) await copyFile(name, path.join(root, name));
  return bundle;
}
