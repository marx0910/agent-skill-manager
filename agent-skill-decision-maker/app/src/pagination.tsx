import { useEffect, useId, useLayoutEffect, useState } from 'react';
import { useLocale } from './locale';
import { Icon } from './ui';
import './pagination.css';

const pageSizeKey = 'skill-dock-page-size';
const defaultPageSize = 10;
const positiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0;

function readPageSize(storageKey: string) {
  try {
    const size = Number(localStorage.getItem(storageKey));
    return positiveInteger(size) ? size : defaultPageSize;
  } catch {
    return defaultPageSize;
  }
}

export function usePagination(count: number | undefined, initialPage = 1, storageKey = pageSizeKey) {
  const [preferredSize, updateSize] = useState(() => readPageSize(storageKey));
  const [requestedPage, setPage] = useState(positiveInteger(initialPage) ? initialPage : 1);
  const pageSize = count ? Math.min(preferredSize, count) : preferredSize;
  const pageCount = Math.max(1, Math.ceil((count ?? 0) / pageSize));
  const page = count === undefined ? requestedPage : Math.min(requestedPage, pageCount);
  const offset = (page - 1) * pageSize;

  useEffect(() => {
    if (requestedPage !== page) setPage(page);
  }, [page, requestedPage]);

  function setPageSize(size: number) {
    if (!count || !positiveInteger(size) || size > count || size === preferredSize) return;
    updateSize(size);
    setPage(1);
    try {
      localStorage.setItem(storageKey, String(size));
    } catch { /* Keep the preference available in this view. */ }
  }

  return { page, pageCount, pageSize, count: count ?? 0, offset, end: Math.min(offset + pageSize, count ?? 0), setPage, setPageSize };
}

type PaginationControls = Omit<ReturnType<typeof usePagination>, 'setPage'> & { setPage: (page: number) => void };

export function Pagination({ pagination, kind = 'installed' }: { pagination: PaginationControls; kind?: 'installed' | 'history' }) {
  const { copy: { pagination: labels } } = useLocale();
  const { page, pageCount, pageSize, count, offset, end, setPage, setPageSize } = pagination;
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();

  useLayoutEffect(() => {
    setDraft(null);
    setInvalid(false);
  }, [count, pageSize]);

  function commit(input: HTMLInputElement) {
    if (draft === null) return;
    if (input.value === '') {
      setDraft(null);
      setInvalid(false);
      return;
    }
    const size = Math.min(input.valueAsNumber, count);
    if (!positiveInteger(size)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(null);
    setPageSize(size);
  }

  const range = kind === 'history' ? labels.historyRange : labels.range;
  return <nav className="skill-pagination" aria-label={kind === 'history' ? labels.historyLabel : labels.label}>
    <span className="pagination-range" aria-live="polite" aria-atomic="true">{range(count ? offset + 1 : 0, end, count)}</span>
    <div className="pagination-controls">
      <label className="pagination-size">
        {kind === 'history' ? labels.perPageHistory : labels.perPage}
        <input type="number" min="1" max={count} step="1" inputMode="numeric" value={draft ?? pageSize}
          aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
          onChange={event => {
            const input = event.currentTarget;
            setDraft(input.valueAsNumber > count ? String(count) : input.value);
            setInvalid(false);
          }} onBlur={event => commit(event.currentTarget)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit(event.currentTarget);
            } else if (event.key === 'Escape') {
              setDraft(null);
              setInvalid(false);
            }
          }}/>
      </label>
      <div className="pagination-pages">
        <button type="button" aria-label={labels.previous} title={labels.previous}
          disabled={page <= 1} onClick={() => setPage(page - 1)}><Icon name="left" size={16}/></button>
        <span>{labels.position(page, pageCount)}</span>
        <button type="button" aria-label={labels.next} title={labels.next}
          disabled={page >= pageCount} onClick={() => setPage(page + 1)}><Icon name="right" size={16}/></button>
      </div>
    </div>
    {invalid && <p className="pagination-error" id={errorId} role="alert">{labels.invalidSize}</p>}
  </nav>;
}
