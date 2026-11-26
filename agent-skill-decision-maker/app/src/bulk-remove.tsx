import { useState } from 'react';
import { json, useRequest, type Installation, type RemoveResult } from './api';
import { useLocale } from './locale';
import { Icon, Modal, ToolMark } from './ui';
import './bulk-remove.css';

type Outcome = { backup: string } | { error: string };

export function BulkRemoveDialog({ installations, onClose, onComplete }: {
  installations: Installation[];
  onClose: () => void;
  onComplete: () => void;
}) {
  const { copy } = useLocale();
  const request = useRequest();
  // Keep exactly the locations and revisions presented for confirmation, even after a refresh.
  const [candidates] = useState(() => installations.filter((item) => item.removable && item.revision));
  const [selected, setSelected] = useState(() => new Set(candidates.map((item) => item.id)));
  const [phase, setPhase] = useState<'review' | 'working' | 'done'>('review');
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const targets = candidates.filter((item) => selected.has(item.id));
  const reviewing = phase === 'review';
  const busy = phase === 'working';
  const errors = outcomes.filter((result) => 'error' in result).length;

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function uninstall() {
    if (!reviewing || !targets.length) return;
    setPhase('working');
    for (const { id, revision } of targets) {
      let result: Outcome;
      try {
        const { backup } = await request<RemoveResult>(`/installs/${id}`, json('DELETE', { revision }));
        result = { backup };
      } catch (error) {
        result = { error: error instanceof Error ? error.message : copy.errors.retry };
      }
      setOutcomes((current) => [...current, result]);
    }
    setPhase('done');
    onComplete();
  }

  return <Modal title={phase === 'done' ? copy.bulk.results : copy.bulk.enter} busy={busy} onClose={onClose}
    description={reviewing ? copy.bulk.instructions : undefined}>
    <div className="modal-body bulk-remove-body">
      {!reviewing && <div className="bulk-remove-status" role="status">
        <strong>{busy ? copy.bulk.progress(outcomes.length, targets.length) : copy.bulk.summary(outcomes.length - errors, errors)}</strong>
        {busy && <progress value={outcomes.length} max={targets.length} aria-label={copy.remove.removing}/>}
      </div>}
      <ul className="bulk-remove-list">
        {(reviewing ? candidates : targets).map((item, index) => {
          const result = outcomes[index];
          const identity = <span className="bulk-remove-identity">
            <span className="bulk-remove-name">{item.name}</span>
            <span className="bulk-remove-tool"><ToolMark tool={item.tool} small/>{item.toolName}</span>
          </span>;
          return <li key={item.id}>
            {reviewing ? <label className="bulk-remove-choice">
              <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)}/>
              <span className="bulk-remove-entry">{identity}<code>{item.location}</code></span>
            </label> : <div className="bulk-remove-outcome">
              <span className="bulk-remove-symbol" data-state={result ? ('error' in result ? 'error' : 'success') : 'pending'}>
                {result && <Icon name={'error' in result ? 'alert' : 'check'} size={17}/>}
              </span>
              <div className="bulk-remove-entry">
                {identity}<code>{item.location}</code>
                {result && ('error' in result ? <p className="bulk-remove-error">{result.error}</p>
                  : <div className="bulk-remove-backup"><span>{copy.bulk.backup}</span><code>{result.backup}</code></div>)}
              </div>
            </div>}
          </li>;
        })}
      </ul>
    </div>
    <footer className="modal-actions">
      {phase === 'done' ? <button type="button" className="button primary" onClick={onClose}>{copy.bulk.done}</button> : <>
        <button type="button" className="button secondary" disabled={busy} autoFocus onClick={onClose}>{copy.common.cancel}</button>
        <button type="button" className="button danger" disabled={busy || !targets.length} onClick={() => void uninstall()}>
          <Icon name="trash" size={16}/>{busy ? copy.remove.removing : copy.bulk.confirm(targets.length)}
        </button>
      </>}
    </footer>
  </Modal>;
}
