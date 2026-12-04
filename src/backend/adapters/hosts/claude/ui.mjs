// Claude Code presentation. The terminal host does not render MCP Apps dashboards, and the model only
// sees text content, so tools carry no UI metadata and structured results are mirrored as JSON text.
export const claudeUi = Object.freeze({
  toolMeta: () => ({}),
  appOnlyMeta: () => ({}),
  resourceDomains: Object.freeze([]),
  structuredContentText: true,
});

// MCP Apps metadata for the graphical client. Claude Code uses the text profile above.
export const claudeDesktopUi = Object.freeze({
  toolMeta: resourceUri => ({ ui: { resourceUri } }),
  appOnlyMeta: resourceUri => ({ ui: { resourceUri, visibility: ['app'] } }),
  resourceDomains: Object.freeze([]),
  structuredContentText: false,
});
