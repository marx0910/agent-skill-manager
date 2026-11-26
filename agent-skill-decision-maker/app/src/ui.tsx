import { useEffect, useId, useRef, type ReactNode } from 'react';
import { ApiError } from './api';
import { useLocale } from './locale';
import { toolIcons } from './tool-icons';

const icons = {
  history: <><path d="M3.5 5.5v5h5"/><path d="M4.1 10a8 8 0 1 1 .6 6.1M12 7.5v5l3.3 2"/></>,
  checklist: <><path d="m3 6 1.5 1.5L7 4.5M10 6h10M3 12l1.5 1.5L7 10.5m3 1.5h10M3 18l1.5 1.5L7 16.5m3 1.5h10"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
  grid: <><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
  moon: <path d="M20.9 14A9 9 0 0 1 10 3.1 9 9 0 1 0 20.9 14Z"/>,
  monitor: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>,
  refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.8 8a7 7 0 0 1 11.6-2L20 9m-16 6 2.6 3A7 7 0 0 0 18.2 16"/></>,
  skill: <><path d="M6 3.5h8.5L19 8v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1-1.5Z"/><path d="M14 4v5h5M8.5 13h7m-7 3.5h5"/></>,
  right: <path d="m10 6 6 6-6 6"/>,
  skillPackage: <>
    <path d="M13 5H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M7 10l3 3-3 3m6 0h4"/>
    <path d="m18.5 2.5 1.05 2.95 2.95 1.05-2.95 1.05-1.05 2.95-1.05-2.95-2.95-1.05 2.95-1.05Z" fill="currentColor" stroke="none"/>
  </>,
  left: <path d="m14 6-6 6 6 6"/>,
  down: <path d="m6 9 6 6 6-6"/>,
  globe: <><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="3.6" ry="9"/><path d="M3 12h18"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  folder: <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>,
  zip: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M10 3v3h3v3h-3v3h3v3"/><rect x="9.5" y="15" width="5" height="3" rx="1"/></>,
  upload: <><path d="M12 16V4m-4 4 4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></>,
  edit: <><path d="m15.5 5.5 3 3M4 20l4-.8L20 7a1.4 1.4 0 0 0 0-2l-1-1a1.4 1.4 0 0 0-2 0L5 16Z"/><path d="M12 20h8"/></>,
  trash: <><path d="M4 7h16M9 7V4h6v3m3 0-.7 13H6.7L6 7m4 4v5m4-5v5"/></>,
  check: <path d="m5 12 4.5 4.5L19 7"/>,
  alert: <><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></>,
  link: <><path d="m10 13 4-4m-7 6-1 1a3.5 3.5 0 0 0 5 5l4-4a3.5 3.5 0 0 0 0-5m2-3 1-1a3.5 3.5 0 0 0-5-5L9 7a3.5 3.5 0 0 0 0 5"/></>,
  terminal: <><rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
} satisfies Record<string, ReactNode>;
type IconName = keyof typeof icons;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}

export function ToolMark({ tool, small = false }: { tool: string; small?: boolean }) {
  const mark = toolIcons[tool];
  if (!mark) return null;
  return <span className={`tool-mark${small ? ' mark-small' : ''}`} data-tool={tool} data-appearance={mark.appearance} aria-hidden="true">
    <img src={mark.src} alt="" className={mark.dark ? 'mark-light-image' : undefined}/>
    {mark.dark && <img src={mark.dark} alt="" className="mark-dark-image"/>}
  </span>;
}

export function ErrorNotice({ error }: { error: unknown }) {
  const { copy } = useLocale();
  const message = error instanceof Error ? error.message : copy.errors.retry;
  const details = error instanceof ApiError ? error.details : [];
  return <div className="error-notice" role="alert">
    <Icon name="alert"/><div>{message}
      {details.length > 0 && <ul>{details.map((detail, i) => <li key={i}>{detail}</li>)}</ul>}
    </div>
  </div>;
}

export function Modal({ title, description, children, onClose, busy = false, wide = false }: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
}) {
  const { copy } = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  return <dialog ref={ref} className={`modal${wide ? ' modal-wide' : ''}`} aria-labelledby={id} aria-busy={busy}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="modal-heading">
      <div><h2 id={id}>{title}</h2>{description && <p>{description}</p>}</div>
      <button type="button" className="icon-button" aria-label={copy.common.close} title={copy.common.close} disabled={busy} onClick={onClose}><Icon name="close"/></button>
    </header>
    {children}
  </dialog>;
}
