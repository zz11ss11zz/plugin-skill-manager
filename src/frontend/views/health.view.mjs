import { translator } from '../i18n/i18n.mjs';

// View: renders the health ViewModel (src/frontend/viewmodels/health.vm.mjs) and forwards clicks.
export function createHealthPanel(container, locale, vm) {
  let t = translator(locale);
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const details = element('details', '', 'environment-health');
  const heading = element('summary'), body = element('div');
  details.append(heading, body); container.append(details);
  const labels = () => ({ ok: t('正常'), info: t('说明'), warning: t('需留意'), error: t('需处理'), unknown: t('未确认') });
  const local = value => value?.[locale] || value?.en || '';
  // Readable local time; the raw timestamp stays available as a tooltip and for unparseable values.
  const when = value => {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return value || '—';
    try { return date.toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return String(value); }
  };
  function render() {
    const { report, pending, failed } = vm.state;
    container.setAttribute('aria-label', t('环境诊断'));
    // The summary stays readable while collapsed: status word plus a status mark styled from data-status.
    details.setAttribute('data-status', report?.status || 'none');
    heading.textContent = t('环境诊断') + (report ? ` · ${labels()[report.status]}` : '');
    const explanation = element('p', t('检查依赖、安装、数据与采集状态，不修改设置或写入测试记录。'));
    const button = element('button', pending ? t('检查中…') : report || failed ? t('重新检查') : t('检查环境'));
    button.type = 'button';
    button.disabled = pending;
    button.addEventListener('click', () => vm.run());
    const intro = element('div', '', 'health-intro');
    intro.append(explanation, button);
    const feedback = element('p', failed ? t('检查未完成；已有结果保留，可重试。服务无法启动时可使用独立诊断命令。') : pending ? t('正在检查，其他功能仍可使用。') : '', 'health-feedback');
    feedback.setAttribute('role', failed ? 'alert' : 'status');
    body.replaceChildren(intro, feedback);
    if (!report) return;
    const time = element('p', t('检查时间：{0}', when(report.checkedAt)), 'health-time');
    if (report.checkedAt) time.title = report.checkedAt;
    body.append(time);
    const counts = vm.counts(), tally = element('p', '', 'health-counts');
    for (const status of ['error', 'unknown', 'warning']) {
      const chip = element('span', `${labels()[status]} ${counts[status]}`, 'health-count');
      chip.setAttribute('data-status', counts[status] ? status : 'none');
      tally.append(chip);
    }
    body.append(tally);
    const list = element('ul', '', 'health-checks');
    for (const item of vm.orderedChecks()) {
      const row = element('li');
      row.setAttribute('data-status', item.status);
      row.append(element('strong', `${labels()[item.status]} · ${local(item.title)}`), element('p', local(item.message)));
      if (item.action) row.append(element('p', local(item.action), 'health-action'));
      list.append(row);
    }
    body.append(list);
  }
  vm.subscribe(render);
  render();
  return { receive: result => vm.receive(result), setLocale(value) { locale = value; t = translator(locale); render(); } };
}
