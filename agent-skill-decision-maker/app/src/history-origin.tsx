import type { HistoryRecord } from './api';
import { useLocale } from './locale';
import { ToolMark } from './ui';

export function AgentOrigin({ record, names }: { record: HistoryRecord; names: Map<string, string> }) {
  const { copy, locale } = useLocale();
  const others = record.tools.filter(tool => tool !== record.tool).map(tool => names.get(tool) ?? tool);
  return <div className="history-origin">
    <span><ToolMark tool={record.tool} small/>{names.get(record.tool) ?? record.tool}</span>
    {others.length > 0 && <small>{copy.history.sharedWith(new Intl.ListFormat(locale).format(others))}</small>}
  </div>;
}
