import { useEffect, useMemo, useRef, useState } from 'react';
import { json, useRequest, type HistoryRecord } from './api';
import { AgentOrigin } from './history-origin';
import { useLocale } from './locale';
import { ErrorNotice, Icon, Modal } from './ui';

type ClearResult = { id: string; cleared?: boolean; error?: string; code?: string };

export function ClearHistoryDialog({ targets: records, names, onClose, onComplete }: {
  targets: HistoryRecord[];
  names: Map<string, string>;
  onClose: () => void;
  onComplete: (clearedIds: string[]) => void;
}) {
  const { copy, locale } = useLocale();
  const labels = copy.history;
  const request = useRequest();
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Map<string, ClearResult> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const submitted = useRef(false);
  const focusButton = useRef<HTMLButtonElement>(null);
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3,
  }), [locale]);
  const clearedCount = records.filter(record => results?.get(record.id)?.cleared).length;

  useEffect(() => { focusButton.current?.focus(); }, [results]);

  async function clearRecords() {
    if (submitted.current || !records.length) return;
    submitted.current = true;
    setBusy(true);
    const ids = records.map(record => record.id);
    let outcomes = new Map<string, ClearResult>();
    try {
      const data = await request<{ results: ClearResult[] }>('/history/clear', json('POST', { ids, confirmed: true }));
      outcomes = new Map(data.results.map(item => [item.id, item]));
    } catch (cause) {
      setError(cause);
    }
    setResults(outcomes);
    setBusy(false);
    onComplete(ids.filter(id => outcomes.get(id)?.cleared));
  }

  return <Modal title={results ? labels.clearResults : labels.clearTitle} description={results ? undefined : labels.clearHint}
    busy={busy} onClose={onClose} wide>
    <div className="modal-body history-review">
      {results && <p className="history-summary" role="status">{labels.clearSummary(clearedCount, records.length)}</p>}
      {error != null && <ErrorNotice error={error}/>}
      <ul className="history-destinations">{records.map(record => {
        const outcome = results?.get(record.id);
        return <li key={record.id}>
          <div className="history-identity">
            <strong>{record.name}</strong>
            <code>{record.backup}</code>
            <time dateTime={record.removedAt}>{labels.removedAt} {dates.format(new Date(record.removedAt))}</time>
          </div>
          <div>
            <AgentOrigin record={record} names={names}/>
            {!results && <small className="history-status" data-state={record.status}>{labels.status[record.status]}</small>}
          </div>
          {results && (outcome?.cleared
            ? <p className="history-outcome success"><Icon name="check" size={15}/>{labels.cleared}</p>
            : <p className="history-outcome failure"><Icon name="alert" size={15}/>{outcome?.error ?? labels.clearUnknown}</p>)}
        </li>;
      })}</ul>
    </div>
    <footer className="modal-actions">
      {results ? <button ref={focusButton} type="button" className="button primary" onClick={onClose}>{copy.bulk.done}</button> : <>
        <button ref={focusButton} type="button" className="button secondary" disabled={busy} onClick={onClose}>{copy.common.cancel}</button>
        <button type="button" className="button danger" disabled={busy || !records.length} onClick={() => void clearRecords()}>
          <Icon name="trash" size={16}/>{busy ? labels.clearing : labels.confirmClear(records.length)}
        </button>
      </>}
    </footer>
  </Modal>;
}
