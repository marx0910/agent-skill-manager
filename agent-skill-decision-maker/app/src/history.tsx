import { useEffect, useMemo, useRef, useState } from 'react';
import { json, useRequest, type HistoryRecord, type Tool } from './api';
import { BatchCheckbox } from './bulk-selection';
import { ClearHistoryDialog } from './clear-history';
import { AgentOrigin } from './history-origin';
import { desktopShell, useLocale } from './locale';
import { Pagination, usePagination } from './pagination';
import { ErrorNotice, Icon, Modal } from './ui';
import './history.css';

type RestoreResult = { id: string; record?: HistoryRecord; error?: string; code?: string; warning?: string };
type HistoryResponse = { records: HistoryRecord[]; legacySkipped: number; issueCount: number };
const HistoryTitle = desktopShell ? 'h1' : 'h2';

function RestoreDialog({ targets, names, onClose, onComplete }: {
  targets: HistoryRecord[];
  names: Map<string, string>;
  onClose: () => void;
  onComplete: (results: RestoreResult[]) => void;
}) {
  const { copy, locale } = useLocale();
  const labels = copy.history;
  const request = useRequest();
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<Map<string, RestoreResult> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [versions, setVersions] = useState<Record<string, string>>({});
  const destination = (record: HistoryRecord) => record.destinationKey ?? record.path;
  const destinations = new Set<string>();
  const repeated = new Set<string>();
  for (const record of targets) {
    const key = destination(record);
    if (destinations.has(key)) repeated.add(key);
    destinations.add(key);
  }
  const chosen = targets.filter(record => !repeated.has(destination(record)) || versions[destination(record)] === record.id);
  const ready = chosen.length === destinations.size;
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3,
  }), [locale]);

  async function restore() {
    if (busy || outcomes || !ready) return;
    setBusy(true);
    let results: RestoreResult[] = [];
    try {
      const data = await request<{ results: RestoreResult[] }>('/history/restore', json('POST', { ids: chosen.map((item) => item.id) }));
      results = data.results;
    } catch (cause) {
      setError(cause);
    }
    setOutcomes(new Map(results.map((item) => [item.id, item])));
    setBusy(false);
    onComplete(results);
  }

  const restored = chosen.filter((item) => outcomes?.get(item.id)?.record?.status === 'restored' && !outcomes.get(item.id)?.error);
  return <Modal title={outcomes ? labels.results : labels.reviewTitle} description={outcomes ? undefined : labels.reviewHint}
    onClose={onClose} busy={busy} wide>
    <div className="modal-body history-review">
      {outcomes && <p className="history-summary" role="status">{labels.summary(restored.length, chosen.length)}</p>}
      {!outcomes && repeated.size > 0 && <p className="history-version-hint">{labels.chooseVersion}</p>}
      {error != null && <ErrorNotice error={error}/>}
      <ul className="history-destinations">{(outcomes ? chosen : targets).map((record) => {
        const outcome = outcomes?.get(record.id);
        const key = destination(record);
        const when = dates.format(new Date(record.removedAt));
        return <li key={record.id}>
          <div className="history-identity"><strong>{record.name}</strong><code>{record.path}</code>
            {!outcomes && repeated.has(key) ? <label className="history-version-choice">
              <input type="radio" name={key} checked={versions[key] === record.id} disabled={busy}
                onChange={() => setVersions(current => ({ ...current, [key]: record.id }))}/>
              <time dateTime={record.removedAt}>{labels.removedAt} {when}</time>
            </label> : <time dateTime={record.removedAt}>{labels.removedAt} {when}</time>}
          </div>
          <AgentOrigin record={record} names={names}/>
          {outcomes && (outcome?.error || outcome?.record?.status !== 'restored'
            ? <p className="history-outcome failure"><Icon name="alert" size={15}/>{outcome?.error ?? labels.unknown}</p>
            : <p className="history-outcome success"><Icon name="check" size={15}/>{labels.status.restored}</p>)}
          {outcome?.warning && <p className="history-outcome"><Icon name="alert" size={15}/>{outcome.warning}</p>}
        </li>;
      })}</ul>
    </div>
    <footer className="modal-actions">
      {outcomes ? <button type="button" className="button primary" onClick={onClose}>{copy.bulk.done}</button> : <>
        <button type="button" className="button secondary" autoFocus disabled={busy} onClick={onClose}>{copy.common.cancel}</button>
        <button type="button" className="button primary" disabled={busy || !ready} onClick={() => void restore()}>
          {busy ? labels.restoring : labels.confirm(destinations.size)}
        </button>
      </>}
    </footer>
  </Modal>;
}

export function UninstallHistory({ tools, onRestored }: { tools: Tool[]; onRestored: () => void }) {
  const { copy, locale } = useLocale();
  const labels = copy.history;
  const request = useRequest();
  const [data, setData] = useState<HistoryResponse>();
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState('');
  const [agent, setAgent] = useState('');
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<{ kind: 'restore' | 'clear'; targets: HistoryRecord[] } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }), [locale]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    request<HistoryResponse>('/history', { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const records = [...result.records].sort((a, b) => Date.parse(b.removedAt) - Date.parse(a.removedAt));
        setData({ ...result, records });
        setSelected((current) => new Set(records.filter((r) => current.has(r.id)).map((r) => r.id)));
        if (!records.length) setEditing(false);
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request, reload]);

  const records = data?.records ?? [];
  const names = new Map(tools.map((tool) => [tool.id, tool.name]));
  const owners = Array.from(new Set(records.flatMap((record) => [record.tool, ...record.tools])));
  if (agent && !owners.includes(agent)) owners.push(agent);
  owners.sort((a, b) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b, locale));
  const term = query.trim().normalize('NFC').toLowerCase();
  const matches = records.filter((record) => {
    if (agent && record.tool !== agent && !record.tools.includes(agent)) return false;
    if (!term) return true;
    const toolIds = [record.tool, ...record.tools];
    return [record.name, record.path, ...toolIds, ...toolIds.map((id) => names.get(id) ?? id)].some(
      (value) => value.normalize('NFC').toLowerCase().includes(term),
    );
  });
  const pagination = usePagination(data ? matches.length : undefined, 1, 'skill-dock-history-page-size');
  const visible = matches.slice(pagination.offset, pagination.end);
  const chosen = records.filter(record => selected.has(record.id));
  const restorable = chosen.filter(record => record.status === 'available');
  const checkedOnPage = visible.filter(record => selected.has(record.id)).length;
  const disabled = loading || error != null;

  function toggle(items: HistoryRecord[], checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const item of items) {
        if (checked) next.add(item.id);
        else next.delete(item.id);
      }
      return next;
    });
  }

  function finishRestore(results: RestoreResult[]) {
    const updated = new Map(results.flatMap((item) => item.record ? [[item.id, item.record] as const] : []));
    setData((current) => current && { ...current, records: current.records.map((item) => updated.get(item.id) ?? item) });
    setSelected((current) => new Set([...current].filter((id) => !updated.has(id) || updated.get(id)?.status === 'available')));
    setLoading(true);
    setReload((n) => n + 1);
    // A lost response can follow a completed move. Read the installed catalog in either case.
    onRestored();
  }

  function finishClear(ids: string[]) {
    const cleared = new Set(ids);
    setData(current => current && { ...current, records: current.records.filter(record => !cleared.has(record.id)) });
    setSelected(current => new Set([...current].filter(id => !cleared.has(id))));
    setLoading(true);
    setReload(n => n + 1);
  }

  const changePage: typeof pagination.setPage = (page) => {
    pagination.setPage(page);
    if (title.current && title.current.getBoundingClientRect().top < 65) {
      title.current.focus({ preventScroll: true });
      title.current.scrollIntoView({ block: 'start' });
    }
  };

  return <section className="history-view" aria-labelledby="history-title">
    <div className="history-toolbar">
      <div className="library-title"><HistoryTitle id="history-title" ref={title} tabIndex={-1}>{labels.history}</HistoryTitle>
        {data && <span className="count-badge" aria-label={copy.library.resultCount(matches.length)}>{matches.length}</span>}
      </div>
      <div className="history-filters">
        <div className="history-search-actions">
          <div className="search"><Icon name="search" size={17}/>
            <input type="search" aria-label={labels.search} placeholder={labels.placeholder} value={query}
              onChange={(event) => { setQuery(event.target.value); setSelected(new Set()); pagination.setPage(1); }}/>
          </div>
          <button type="button" className="button batch-toggle" aria-pressed={editing}
            disabled={!editing && (disabled || !records.length)} onClick={() => {
              setSelected(new Set());
              setEditing(!editing);
            }}><Icon name={editing ? 'check' : 'edit'} size={16}/>{editing ? labels.finishEditing : labels.edit}</button>
        </div>
        <select aria-label={labels.toolFilter} value={agent} onChange={(event) => { setAgent(event.target.value); setSelected(new Set()); pagination.setPage(1); }}>
          <option value="">{copy.tools.all}</option>
          {owners.map((tool) => <option key={tool} value={tool}>{names.get(tool) ?? tool}</option>)}
        </select>
        <button type="button" className="icon-button refresh-button" aria-label={labels.refresh} title={labels.refresh}
          disabled={loading} onClick={() => setReload((n) => n + 1)}><Icon name="refresh" size={17}/></button>
      </div>
    </div>
    {error != null && <div className="fetch-error"><ErrorNotice error={error}/>
      <button type="button" className="button secondary" onClick={() => setReload((n) => n + 1)}>{labels.retry}</button>
    </div>}
    {editing && <div className="history-selection">
      <strong role="status">{labels.selected(chosen.length)}</strong>
      <button type="button" className="button remove-button" disabled={disabled || !chosen.length}
        onClick={() => setAction({ kind: 'clear', targets: chosen })}><Icon name="trash" size={15}/>{labels.clearRecords}</button>
      <button type="button" className="button primary" disabled={disabled || !restorable.length}
        onClick={() => setAction({ kind: 'restore', targets: restorable })}>{labels.batchRestore(restorable.length)}</button>
    </div>}
    {visible.length > 0 ? <>
      <div className="history-table-shell"><table className="history-table" data-editing={editing} aria-label={labels.history} aria-busy={loading}>
        <thead><tr>
          {editing && <th scope="col" className="history-check"><BatchCheckbox label={labels.selectPage} disabled={disabled}
            checked={checkedOnPage === visible.length} mixed={checkedOnPage > 0 && checkedOnPage < visible.length}
            onChange={(checked) => toggle(visible, checked)}/><span className="history-select-label" aria-hidden="true">{labels.selectPage}</span></th>}
          <th scope="col" className="history-skill">{labels.skill}</th><th scope="col" className="history-agent">{labels.agent}</th>
          <th scope="col" className="history-date">{labels.removedAt}</th><th scope="col" className="history-state">{labels.state}</th>
          {!editing && <th scope="col" className="history-action"><span className="sr-only">{labels.restore}</span></th>}
        </tr></thead>
        <tbody>{visible.map((record) => <tr key={record.id} data-selected={selected.has(record.id)}>
          {editing && <td className="history-check"><BatchCheckbox label={labels.selectRecord(record.name, names.get(record.tool) ?? record.tool)}
            checked={selected.has(record.id)} mixed={false} disabled={disabled} onChange={(checked) => toggle([record], checked)}/></td>}
          <td className="history-skill"><div className="history-identity"><strong>{record.name}</strong><code>{record.path}</code></div></td>
          <td className="history-agent"><AgentOrigin record={record} names={names}/></td>
          <td className="history-date"><time dateTime={record.removedAt}>{dates.format(new Date(record.removedAt))}</time></td>
          <td className="history-state"><span className="history-status" data-state={record.status}
            title={record.restoredAt ? dates.format(new Date(record.restoredAt)) : undefined}>{labels.status[record.status]}</span></td>
          {!editing && <td className="history-action">{record.status === 'available' && <button type="button" className="button secondary"
            disabled={disabled} onClick={() => setAction({ kind: 'restore', targets: [record] })}>{labels.restore}</button>}</td>}
        </tr>)}</tbody>
      </table></div>
      <Pagination kind="history" pagination={{ ...pagination, setPage: changePage }}/>
    </> : (data || loading) && <div className="library-empty">
      <span className="empty-mark"><Icon name={records.length ? 'search' : 'folder'} size={29}/></span>
      <h3>{!data && loading ? labels.loading : records.length ? labels.noMatches : labels.empty}</h3>
      {records.length ? <button type="button" className="button secondary"
        onClick={() => { setQuery(''); setAgent(''); pagination.setPage(1); }}>{labels.clearFilters}</button>
        : data && <p>{labels.emptyHint}</p>}
    </div>}
    {data && data.legacySkipped > 0 && <p className="history-legacy">{labels.legacySkipped(data.legacySkipped)}</p>}
    {data && data.issueCount > 0 && <p className="history-legacy">{labels.partialHistory}</p>}
    {action?.kind === 'restore' && <RestoreDialog targets={action.targets} names={names} onClose={() => setAction(null)} onComplete={finishRestore}/>}
    {action?.kind === 'clear' && <ClearHistoryDialog targets={action.targets} names={names} onClose={() => setAction(null)} onComplete={finishClear}/>}
  </section>;
}
