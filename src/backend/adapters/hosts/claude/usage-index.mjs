// Claude Code has no historical-signal importer: this manager does not parse Claude Code transcripts
// and never reads Codex session logs on behalf of Claude. Queries report "no index" (null) so
// callers show unknown rather than zero; refresh refuses explicitly.
export const unsupportedUsageIndex = Object.freeze({
  supported: false,
  options: null,
  async query() { return null; },
  async refresh() { throw Object.assign(new Error('当前宿主不支持导入历史使用信号'), { code: 'EUNSUPPORTED' }); },
});
