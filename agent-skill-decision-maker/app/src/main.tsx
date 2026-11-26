import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { descriptionForInstallations } from './skill-summary.mjs';
import { useRequest, type Catalog, type Detail, type Installation, type Skill, type Tool } from './api';
import { BulkRemoveDialog } from './bulk-remove';
import { BatchCheckbox, batchReview, locationKey } from './bulk-selection';
import { Pagination, usePagination } from './pagination';
import { EditDialog, ImportDialog, RemoveDialog } from './dialogs';
import { Inspector } from './inspector';
import { UninstallHistory } from './history';
import { desktopAppName, desktopShell, LocaleProvider, useLocale, type Copy, type Locale } from './locale';
import { locales, resolveLocale } from './locales/index.mjs';
import { readSession, saveSession } from './session';
import { ErrorNotice, Icon, Modal, ToolMark } from './ui';
import './styles.css';

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
const THEME_KEY = 'skill-dock-theme';
type Theme = 'system' | 'light' | 'dark';
const siteIcon = document.querySelector<HTMLLinkElement>('#site-icon')!;
const brandIcons = { light: siteIcon.dataset.light!, dark: siteIcon.dataset.dark! };

function loadTheme(): Theme {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (value === 'light' || value === 'dark') return value;
  } catch { /* Browser storage may be disabled. */ }
  return 'system';
}

function applyTheme(theme: Theme) {
  const active = theme === 'system' ? (systemTheme.matches ? 'dark' : 'light') : theme;
  document.documentElement.dataset.theme = active;
  const href = brandIcons[active];
  if (siteIcon.getAttribute('href') !== href) siteIcon.href = href;
}
applyTheme(loadTheme());
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

function Header({ status }: { status: 'connected' | 'connecting' | 'offline' }) {
  const { copy, locale, setLocale } = useLocale();
  const [theme, setTheme] = useState<Theme>(loadTheme);
  useEffect(() => {
    const update = () => applyTheme(theme);
    update();
    systemTheme.addEventListener('change', update);
    return () => systemTheme.removeEventListener('change', update);
  }, [theme]);

  const modes = [
    { id: 'light', icon: 'sun' },
    { id: 'dark', icon: 'moon' },
    { id: 'system', icon: 'monitor' },
  ] as const;
  return <header className="app-header">
    <div className="header-content">
      <div className="brand">
        <img className="mark-light-image" src={brandIcons.light} alt="" width={32} height={32}/>
        <img className="mark-dark-image" src={brandIcons.dark} alt="" width={32} height={32}/>
        <strong>{desktopShell ? desktopAppName : copy.app.brand}</strong>
      </div>
      <div className="header-actions">
        <span className="local-status" data-status={status}><i/>{copy.connection[status]}</span>
        <div className="language-control">
          <Icon name="globe" size={16}/>
          <span className="language-full" aria-hidden="true">{copy.language.name}</span>
          <span className="language-short" aria-hidden="true">{copy.language.shortName}</span>
          <Icon name="down" size={12}/>
          <select aria-label={copy.language.label} value={locale} onChange={(event) => setLocale(resolveLocale(event.target.value))}>
            {Object.values(locales).map(({ locale: value, copy: messages }) =>
              <option key={value} value={value} lang={value}>{messages.language.name}</option>,
            )}
          </select>
        </div>
        <div className="segment theme-control" role="group" aria-label={copy.appearance.label}>
          {modes.map((mode) => <button key={mode.id} type="button" title={copy.appearance[mode.id]} aria-label={copy.appearance[mode.id]}
            aria-pressed={theme === mode.id} onClick={() => {
              applyTheme(mode.id);
              setTheme(mode.id);
              try { localStorage.setItem(THEME_KEY, mode.id); } catch { /* Keep the in-memory preference. */ }
            }}><Icon name={mode.icon} size={17}/></button>)}
        </div>
      </div>
    </div>
  </header>;
}

function ToolDock({ tools, count, active, onSelect, onBrowse }: {
  tools: Tool[]; count: number; active: string; onSelect: (id: string) => void; onBrowse: () => void;
}) {
  const { copy } = useLocale();
  const ports = [{ id: '', name: copy.tools.all, installedCount: count }, ...tools];
  return <section className="tool-dock" aria-labelledby="dock-heading">
    <div className="dock-header">
      <div><h2 id="dock-heading">{copy.tools.heading}</h2>{tools.length > 0 && <span>{copy.tools.count(tools.length)}</span>}</div>
      <button type="button" className="button quiet directory-button" onClick={onBrowse} disabled={!tools.length}>{copy.tools.workspace} <Icon name="right" size={14}/></button>
    </div>
    <div className="dock-track" role="group" aria-label={copy.tools.filter}>
      {ports.map((tool) =>
        <button type="button" className="dock-port" key={tool.id} aria-pressed={tool.id === active}
          onClick={() => onSelect(tool.id)}>
          {tool.id ? <ToolMark tool={tool.id}/> : <span className="tool-mark mark-all"><Icon name="grid" size={22}/></span>}
          <span><strong>{tool.name}</strong><small>{copy.tools.skillCount(tool.installedCount)}</small></span>
        </button>,
      )}
    </div>
  </section>;
}

function ToolDirectory({ tools, onSelect, onClose }: { tools: Tool[]; onSelect: (id: string) => void; onClose: () => void }) {
  const { copy } = useLocale();
  return <Modal title={copy.tools.workspace} description={copy.tools.workspaceDescription} onClose={onClose} wide>
    <div className="modal-body tools-body">
      {tools.map((tool) => <button className="directory-row" type="button" key={tool.id}
        onClick={() => { onSelect(tool.id); onClose(); }}>
        <ToolMark tool={tool.id}/>
        <span><strong>{tool.name}</strong><code title={tool.root ?? ''}>{tool.displayRoot ?? copy.tools.unavailable}</code></span>
        <span className="directory-count">{tool.installedCount}</span><Icon name="right" size={16}/>
      </button>)}
    </div>
  </Modal>;
}

function SkillRow({ skill, selected, onSelect, selection, onCheck, connected }: {
  skill: Skill; selected: boolean; onSelect: () => void; selection: Map<string, Installation> | null;
  onCheck: (items: Installation[], checked: boolean) => void; connected: boolean;
}) {
  const { copy } = useLocale();
  const toolDescription = useId();
  const tools = new Map(skill.installations.map((item) => [item.tool, item.toolName]));
  const names = copy.library.installedIn([...tools.values()]);
  const removable = skill.installations.filter((item) => item.removable);
  const checkedCount = removable.filter((item) => selection?.has(locationKey(item))).length;
  const contents = <>
      <span className="skill-summary">
        {selection ? <BatchCheckbox label={copy.bulk.selectSkill(skill.name)} checked={checkedCount > 0 && checkedCount === removable.length}
          mixed={checkedCount > 0 && checkedCount < removable.length} disabled={!connected || !removable.length}
          onChange={(checked) => onCheck(removable, checked)}/> : <span className="skill-mark"><Icon name="skillPackage" size={20}/></span>}
        <span className="row-text"><strong>{skill.name}</strong><small>{skill.description || copy.library.noDescription}</small></span>
      </span>
      <span className="tool-chips" aria-hidden="true" title={names}>
        {[...tools.keys()].slice(0, 3).map((id) => <ToolMark key={id} tool={id} small/>)}
        {tools.size > 3 && <span className="tag overflow-chip">{copy.library.extraTools(tools.size - 3)}</span>}
      </span>
      {selection ? !removable.length && <small className="batch-readonly">{copy.bulk.readOnly}</small> : <Icon name="right" size={15}/>}
  </>;
  return <li>
    {selection ? <label className="skill-row batch-row" data-checked={checkedCount > 0} data-disabled={!connected || !removable.length}>
      {contents}
    </label> : <button type="button" className="skill-row" aria-pressed={selected} onClick={onSelect} aria-label={copy.library.viewSkill(skill.name)}
      aria-describedby={toolDescription}>{contents}</button>}
    <span className="sr-only" id={toolDescription}>{names}</span>
  </li>;
}

type ActiveModal =
  | { kind: 'import' | 'tools' }
  | { kind: 'bulk'; installations: Installation[] }
  | { kind: 'edit' | 'remove'; detail: Detail };

type Toast =
  | { kind: 'copiedPath' }
  | { kind: 'copyFailed'; path: string }
  | { kind: 'refreshFailed'; message?: string; locale: Locale }
  | { kind: 'imported'; count: number; tools: string[] }
  | { kind: 'saved'; backup?: string }
  | { kind: 'removed'; backup: string };

function toastText(toast: Toast, { feedback }: Copy, locale: Locale): { title: string; body?: string; warning?: boolean } {
  switch (toast.kind) {
    case 'copiedPath': return { title: feedback.copiedPath };
    case 'copyFailed': return { title: feedback.copyFailed, body: toast.path, warning: true };
    case 'refreshFailed': return { title: feedback.refreshFailed, body: toast.locale === locale ? toast.message : undefined, warning: true };
    case 'imported': return { title: feedback.imported(toast.count), body: feedback.installedIn(toast.tools) };
    case 'saved': return { title: feedback.saved, body: toast.backup ? feedback.linkBackup(toast.backup) : undefined };
    case 'removed': return { title: feedback.removed, body: feedback.backup(toast.backup) };
  }
}

const defaultView = { section: 'installed', query: '', toolId: '', skillKey: '', page: 1, mobileDetail: false, scrollTop: 0 };

function restoreCatalog(catalogSnapshot: string) {
  const cached = readSession<Catalog | null>(catalogSnapshot, null);
  return cached && Array.isArray(cached.skills) && Array.isArray(cached.tools) && Array.isArray(cached.issues) ? cached : null;
}

function App() {
  const { copy, locale } = useLocale();
  const request = useRequest();
  const catalogSnapshot = `catalog-own-roots-${locale}`;
  const [savedView] = useState(() => readSession('view', defaultView));
  const [showHistory, setShowHistory] = useState(savedView.section === 'history');
  const [catalog, setCatalog] = useState(() => restoreCatalog(catalogSnapshot));
  const [catalogConfirmed, setCatalogConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{ locale: Locale; error: unknown } | null>(null);
  const [query, setQuery] = useState(savedView.query);
  const [toolId, setToolId] = useState(savedView.toolId);
  const [skillKey, setSkillKey] = useState(savedView.skillKey);
  const [mobileDetail, setMobileDetail] = useState(savedView.mobileDetail);
  const [animateDetail, setAnimateDetail] = useState(false);
  const [modal, setModal] = useState<ActiveModal | null>(null);
  const [selection, setSelection] = useState<Map<string, Installation> | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const libraryTitle = useRef<HTMLHeadingElement>(null);
  const importedKey = useRef('');
  const sequence = useRef(0);
  const hasCatalog = useRef(Boolean(catalog));
  const restoreScroll = useRef<number | null>(savedView.scrollTop);
  const loadError = failure?.locale === locale ? failure.error : null;
  const connected = catalogConfirmed && loadError == null;
  const tools = catalog?.tools ?? [];
  const activeTool = tools.find((tool) => tool.id === toolId);
  const term = useDeferredValue(query).trim().normalize('NFC').toLowerCase();
  const skills = catalog?.skills ?? [];
  const scopedSkills = toolId ? skills.flatMap((skill) => {
    const installations = skill.installations.filter((entry) => entry.tool === toolId);
    return installations.length ? [{ ...skill, installations, description: descriptionForInstallations(installations) }] : [];
  }) : skills;
  const matches = scopedSkills.filter((skill) => !term || [skill.name, ...skill.installations.map((item) => item.description)].some(
    (field) => field.normalize('NFC').toLowerCase().includes(term),
  ));
  const pagination = usePagination(catalog ? matches.length : undefined, savedView.page ?? 1);
  const visibleSkills = matches.slice(pagination.offset, pagination.end);
  const selected = visibleSkills.find((skill) => skill.key === skillKey) ?? visibleSkills[0];
  const pageCopies = visibleSkills.flatMap((skill) => skill.installations.filter((item) => item.removable));
  const checkedOnPage = pageCopies.filter((item) => selection?.has(locationKey(item))).length;
  const shortcut = /Mac/i.test(navigator.platform) ? copy.library.searchShortcut.mac : copy.library.searchShortcut.other;
  const notice = toast && toastText(toast, copy, locale);

  const refresh = useCallback(async () => {
    const next = ++sequence.current;
    setLoading(true);
    setFailure(null);
    try {
      const data = await request<Catalog>('/catalog');
      if (next === sequence.current) {
        hasCatalog.current = true;
        saveSession(catalogSnapshot, data);
        setCatalog(data);
        setCatalogConfirmed(true);
      }
    } catch (error) {
      if (next === sequence.current) {
        setFailure({ locale, error });
        if (hasCatalog.current) setToast({ kind: 'refreshFailed', message: error instanceof Error ? error.message : undefined, locale });
      }
    } finally {
      if (next === sequence.current) setLoading(false);
    }
  }, [catalogSnapshot, locale, request]);

  useEffect(() => {
    void refresh();
    return () => { sequence.current += 1; };
  }, [refresh]);
  useLayoutEffect(() => {
    if (!catalog || restoreScroll.current === null) return;
    window.scrollTo(0, restoreScroll.current);
    restoreScroll.current = null;
  }, [catalog]);
  useLayoutEffect(() => {
    if (!importedKey.current) return;
    const index = matches.findIndex((skill) => skill.key === importedKey.current);
    if (index >= 0) {
      pagination.setPage(Math.floor(index / pagination.pageSize) + 1);
      importedKey.current = '';
    }
  });
  useEffect(() => {
    const save = () => saveSession('view', {
      section: showHistory ? 'history' : 'installed', query, toolId, skillKey, page: pagination.page, mobileDetail, scrollTop: restoreScroll.current ?? window.scrollY,
    });
    save();
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [showHistory, query, toolId, skillKey, pagination.page, mobileDetail]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        setMobileDetail(false);
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('main input[type="search"]')?.focus());
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  function filterByTool(id: string) {
    if (id !== toolId) {
      setSelection(null);
      pagination.setPage(1);
      importedKey.current = '';
    }
    setToolId(id);
    setMobileDetail(false);
  }

  function changeSearch(value: string) {
    setSelection(null);
    pagination.setPage(1);
    importedKey.current = '';
    setQuery(value);
  }

  function checkCopies(items: Installation[], checked: boolean) {
    setSelection((current) => {
      if (!current) return null;
      const next = new Map(current);
      for (const item of items) {
        const key = locationKey(item);
        if (!checked) next.delete(key);
        else if (!next.has(key)) next.set(key, item);
      }
      return next;
    });
  }

  async function copyPath(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setToast({ kind: 'copiedPath' });
    } catch {
      setToast({ kind: 'copyFailed', path: value });
    }
  }

  const closeModal = () => setModal(null);
  const workspaceSections = <nav className="workspace-sections" aria-label={desktopShell ? desktopAppName : copy.app.name}>
    {(['installed', 'history'] as const).map(section => <button key={section} type="button"
      aria-pressed={showHistory === (section === 'history')} onClick={() => {
        setShowHistory(section === 'history');
        setSelection(null);
        setMobileDetail(false);
        setToast(null);
      }}>
      <Icon name={section === 'installed' ? 'skillPackage' : 'history'} size={17}/>{copy.history[section]}
    </button>)}
  </nav>;
  const toolDock = <ToolDock tools={tools} count={catalog?.skills.length ?? 0} active={toolId} onSelect={filterByTool}
    onBrowse={() => setModal({ kind: 'tools' })}/>;

  return <>
    <Header status={connected ? 'connected' : loadError ? 'offline' : 'connecting'}/>
    <main className={`main${!showHistory && mobileDetail && selected ? ' main-with-detail' : ''}`}>
      {desktopShell && <div className="desktop-sidebar">{workspaceSections}{!showHistory && toolDock}</div>}
      {(!desktopShell || !showHistory) && <section className="page-heading" aria-labelledby="page-title">
        <div><h1 id="page-title">{desktopShell ? copy.app.desktopLibrary : copy.app.name}</h1>
          {!desktopShell && <p>{copy.app.subtitle}</p>}</div>
        {!showHistory && <button type="button" className="button primary import-button" disabled={!connected} onClick={() => setModal({ kind: 'import' })}>
          <Icon name="plus" size={20}/> {copy.common.importSkill}
        </button>}
      </section>}
      {!desktopShell && workspaceSections}
      {showHistory ? <UninstallHistory tools={tools} onRestored={refresh}/> : <>
      {!desktopShell && toolDock}
      {loadError != null && !catalog && <div className="fetch-error"><ErrorNotice error={loadError}/><button type="button" className="button secondary" onClick={() => void refresh()}>{copy.library.reconnect}</button></div>}
      {Boolean(catalog?.issues.length) && <details className="scan-issues">
        <summary>{copy.tools.scanIssues}</summary><ul>{catalog?.issues.map(({ tool, message }, i) => <li key={i}>
          {tool ? copy.tools.scanIssue(tools.find(({ id }) => id === tool)?.name ?? tool, message) : message}
        </li>)}</ul>
      </details>}

      <div className={`workspace${mobileDetail && selected ? ' show-mobile-detail' : ''}${animateDetail ? ' animate-detail' : ''}`}>
        <section className="library" aria-labelledby="library-title" aria-busy={loading}>
          <div className="library-header">
            <div className="library-title"><h2 id="library-title" ref={libraryTitle} tabIndex={-1}>{activeTool?.name ?? copy.library.heading}</h2>
              {catalog && <span className="count-badge" aria-label={copy.library.resultCount(matches.length)}>{matches.length}</span>}</div>
            <div className="library-actions">
              <div className="search">
                <Icon name="search" size={18}/>
                <input ref={searchRef} type="search" aria-label={copy.library.search} placeholder={copy.library.placeholder} value={query}
                  onChange={(event) => changeSearch(event.target.value)}/>
                {query ? <button type="button" className="clear-search" title={copy.library.clear} aria-label={copy.library.clear}
                  onClick={() => { changeSearch(''); searchRef.current?.focus(); }}><Icon name="close" size={15}/></button> : <kbd>{shortcut}</kbd>}
              </div>
              <button type="button" className="icon-button refresh-button" title={copy.library.refresh} aria-label={copy.library.refresh} disabled={loading} onClick={() => void refresh()}>
                <Icon name="refresh" size={19}/>
              </button>
              {(matches.length > 0 || selection) && <button type="button" className="button batch-toggle" aria-pressed={Boolean(selection)}
                disabled={!selection && (!connected || !matches.some((skill) => skill.installations.some((item) => item.removable)))}
                onClick={() => setSelection(selection ? null : new Map())}>
                <Icon name={selection ? 'close' : 'checklist'} size={16}/>{selection ? copy.bulk.cancel : copy.bulk.enter}
              </button>}
            </div>
          </div>

          {matches.length > 0 ? <>
            {selection && <div className="batch-toolbar">
              <label className="batch-page-choice">
                <BatchCheckbox label={copy.bulk.selectPage} checked={pageCopies.length > 0 && checkedOnPage === pageCopies.length}
                  mixed={checkedOnPage > 0 && checkedOnPage < pageCopies.length} disabled={!connected || !pageCopies.length}
                  onChange={(checked) => checkCopies(pageCopies, checked)}/>{copy.bulk.selectPage}
              </label>
              <span className="batch-count" role="status">{copy.bulk.selected(selection.size)}</span>
              <button type="button" className="button batch-review" disabled={!connected || !selection.size}
                onClick={() => setModal({ kind: 'bulk', installations: batchReview(selection, skills, locale) })}>
                {copy.bulk.review}<Icon name="right" size={14}/>
              </button>
            </div>}
            <div className="list-labels" aria-hidden="true"><span>{copy.library.nameColumn}</span><span>{copy.library.toolsColumn}</span><span/></div>
            <ul className="skill-list">{visibleSkills.map((skill) =>
              <SkillRow key={skill.key} skill={skill} selected={selected?.key === skill.key} selection={selection} connected={connected}
                onCheck={(items, checked) => { checkCopies(items, checked); setSkillKey(skill.key); }}
                onSelect={() => {
                  setSkillKey(skill.key);
                  setMobileDetail(true);
                  setAnimateDetail(true);
                  if (window.matchMedia('(max-width: 740px)').matches) window.scrollTo(0, 0);
                }}/>,
            )}</ul>
            <Pagination pagination={{ ...pagination, setPage: (page) => {
              pagination.setPage(page);
              if (libraryTitle.current && libraryTitle.current.getBoundingClientRect().top < 65) {
                libraryTitle.current.focus({ preventScroll: true });
                libraryTitle.current.scrollIntoView({ block: 'start' });
              }
            } }}/>
          </> : <div className="library-empty">
            <span className="empty-mark"><Icon name={term ? 'search' : 'folder'} size={32}/></span>
            <h3>{loading && !catalog ? copy.library.loading : loadError && !catalog ? copy.library.offline :
              term ? copy.library.noMatches : activeTool ? copy.library.emptyTool(activeTool.name) : copy.library.empty}</h3>
            <p>{catalog && (term ? copy.library.searchHint : copy.library.importHint)}</p>
            {catalog && (term ?
              <button type="button" className="button secondary" onClick={() => changeSearch('')}>{copy.library.clear}</button> :
              <button type="button" className="button secondary" disabled={!connected} onClick={() => setModal({ kind: 'import' })}><Icon name="plus" size={17}/> {copy.common.importSkill}</button>)}
          </div>}
        </section>

        {selected ? <Inspector key={`${toolId}/${selected.key}`} skill={selected} activeTool={toolId} canModify={connected && !selection} onBack={() => setMobileDetail(false)}
          onEdit={(detail) => setModal({ kind: 'edit', detail })} onRemove={(detail) => setModal({ kind: 'remove', detail })}
          onCopy={(value) => void copyPath(value)}/> : <aside className="inspector inspector-empty">
          <span className="skill-mark detail-mark"><Icon name="skill" size={25}/></span>
          <h2>{copy.detail.heading}</h2>
          <p>{copy.detail.empty}</p>
        </aside>}
      </div>
      </>}
      <footer className="workspace-footer"><span>{showHistory
        ? <>{copy.history.storage} <code>~/.skill-dock/history/</code></>
        : copy.app.localOnly}</span></footer>
    </main>

    {modal?.kind === 'tools' && <ToolDirectory tools={tools} onSelect={filterByTool} onClose={closeModal}/>}
    {modal?.kind === 'bulk' && <BulkRemoveDialog installations={modal.installations} onClose={closeModal} onComplete={() => {
      setSelection(null);
      setMobileDetail(false);
      void refresh();
    }}/>}
    {modal?.kind === 'import' && <ImportDialog tools={tools} defaultTool={toolId} onClose={closeModal} onInstall={({ installed }) => {
      const names = new Set(installed.map((item) => item.name));
      const toolNames = new Set(installed.map((item) => item.toolName));
      const first = installed[0];
      setQuery('');
      if (toolId && !installed.some((item) => item.tool === toolId)) setToolId(first.tool);
      importedKey.current = first.name.normalize('NFC').toLowerCase();
      setSkillKey(importedKey.current);
      setSelection(null);
      setMobileDetail(false);
      setToast({ kind: 'imported', count: names.size, tools: [...toolNames] });
      closeModal();
      void refresh();
    }}/>}
    {modal?.kind === 'edit' && <EditDialog detail={modal.detail} onClose={closeModal} onSave={({ backup }) => {
      setToast({ kind: 'saved', backup });
      closeModal();
      void refresh();
    }}/>}
    {modal?.kind === 'remove' && <RemoveDialog detail={modal.detail} onClose={closeModal} onRemove={({ backup }) => {
      setToast({ kind: 'removed', backup });
      closeModal();
      setMobileDetail(false);
      void refresh();
    }}/>}
    {notice && <aside className={`toast${notice.warning ? ' toast-warning' : ''}`} role="status"><Icon name={notice.warning ? 'alert' : 'check'} size={20}/>
      <div><strong>{notice.title}</strong>{notice.body && <p>{notice.body}</p>}</div>
      <button type="button" className="icon-button" aria-label={copy.feedback.dismiss} onClick={() => setToast(null)}><Icon name="close" size={16}/></button>
    </aside>}
  </>;
}

createRoot(document.getElementById('root')!).render(<LocaleProvider><App/></LocaleProvider>);
