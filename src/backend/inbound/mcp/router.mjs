// Router: registers the route table on an MCP server and runs each call through a small middleware
// pipeline. It knows nothing about individual tools beyond what routes.mjs declares.
import { CAPABILITIES } from '../../ports/platform.mjs';

/** Unexpected failures never leak paths or stack traces to the caller. */
const unexpectedError = () => ({ isError: true, content: [{ type: 'text', text: '操作未完成，请重试；如持续失败，请运行环境诊断。' }] });

function withErrorBoundary(name, handler, log) {
  return async args => {
    try { return await handler(args); }
    catch (error) { log(`[${name}] ${error?.stack || error}`); return unexpectedError(); }
  };
}

/** Output contract check: violations are reported on stderr (stdout carries the protocol). */
function withOutputCheck(name, handler, outputs, log) {
  return async args => {
    const result = await handler(args);
    const data = result?.structuredContent;
    if (data && !result.isError) {
      const matched = Object.values(outputs).some(schema => schema.safeParse(data).success);
      if (!matched) log(`[${name}] structuredContent does not match any output contract`);
    }
    return result;
  };
}

// Claude Code limits MCP output (MAX_MCP_OUTPUT_TOKENS, 25k tokens by default); stay well below it.
export const STRUCTURED_TEXT_MAX_CHARS = 60000;

/**
 * JSON text for hosts that pass only text content to the model. Oversized results first shorten long
 * strings, then are cut with an explicit marker; the text never claims to be complete when it is not.
 * @param {unknown} data
 * @param {number} [maxChars]
 */
export function structuredText(data, maxChars = STRUCTURED_TEXT_MAX_CHARS) {
  const full = JSON.stringify(data);
  if (full.length <= maxChars) return full;
  const compact = JSON.stringify(data, (_key, value) => typeof value === 'string' && value.length > 240 ? `${value.slice(0, 240)}…[+${value.length - 240} chars]` : value);
  if (compact.length <= maxChars) return compact;
  return `${compact.slice(0, maxChars)}\n…[truncated: ${compact.length - maxChars} of ${compact.length} characters omitted; the JSON above is incomplete]`;
}

function withStructuredText(handler) {
  return async args => {
    const result = await handler(args);
    if (!result?.structuredContent || result.isError) return result;
    return { ...result, content: [...(result.content || []), { type: 'text', text: structuredText(result.structuredContent) }] };
  };
}

/**
 * @param {import('@modelcontextprotocol/sdk/server/mcp.js').McpServer} server
 * @param {object} options
 * @param {import('./routes.mjs').Route[]} options.routes
 * @param {Record<string, Record<string, Function>>} options.controllers
 * @param {Set<string>} options.capabilities
 * @param {import('../../ports/host.mjs').HostUi} options.hostUi
 * @param {string} options.dashboardUri
 * @param {object} options.config
 * @param {boolean} options.captureEnabled
 * @param {string} [options.hostId]           selects a route's host-specific description, if any
 * @param {Record<string, import('zod').ZodTypeAny>} [options.outputs]
 * @param {(line: string) => void} [options.log]
 * @returns {string[]} registered tool names
 */
export function mountRoutes(server, { routes, controllers, capabilities, hostUi, dashboardUri, config, captureEnabled, hostId, outputs = {}, log = line => process.stderr.write(line + '\n') }) {
  const registered = [];
  const dashboard = capabilities.has(CAPABILITIES.dashboard) && Boolean(dashboardUri);
  for (const route of routes) {
    if (route.requires?.some(capability => !capabilities.has(capability))) continue;
    const [controllerName, method] = route.handler.split('.');
    const handler = controllers[controllerName]?.[method];
    if (typeof handler !== 'function') throw new Error(`Route ${route.name} points to missing handler ${route.handler}`);
    const annotations = typeof route.annotations === 'function' ? route.annotations({ captureEnabled }) : route.annotations;
    // UI metadata only when a dashboard is actually served; otherwise it would point at nothing.
    const _meta = !dashboard ? undefined : route.ui === 'dashboard' ? hostUi.toolMeta(dashboardUri) : route.ui === 'app-only' ? hostUi.appOnlyMeta(dashboardUri) : undefined;
    const description = (hostId && route.hostDescriptions?.[hostId]) || route.description;
    const definition = { title: route.title, description, inputSchema: route.input(config).shape, annotations, ...(_meta && Object.keys(_meta).length ? { _meta } : {}) };
    const core = withOutputCheck(route.name, args => handler(args), outputs, log);
    server.registerTool(route.name, definition, withErrorBoundary(route.name, hostUi.structuredContentText ? withStructuredText(core) : core, log));
    registered.push(route.name);
  }
  return registered;
}
