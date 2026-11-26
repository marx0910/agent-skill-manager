import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRequest, type Detail, type Installation, type Skill } from './api';
import { useLocale } from './locale';
import { readSession, saveSession } from './session';
import { ErrorNotice, Icon, ToolMark } from './ui';

type InspectorView = {
  context: string;
  locationId: string;
  showSource: boolean;
  position: { source: string; scrollTop: number };
};

export function Inspector({ skill, activeTool, canModify, onBack, onEdit, onRemove, onCopy }: {
  skill: Skill;
  activeTool: string;
  canModify: boolean;
  onBack: () => void;
  onEdit: (detail: Detail) => void;
  onRemove: (detail: Detail) => void;
  onCopy: (value: string) => void;
}) {
  const { copy, locale } = useLocale();
  const request = useRequest();
  const locations = skill.installations;
  const context = `${activeTool}/${skill.key}`;
  const [savedView] = useState(() => {
    const saved = readSession<InspectorView | null>('inspector', null);
    return saved?.context === context ? saved : null;
  });
  const [locationId, setLocationId] = useState(savedView?.locationId ?? '');
  const [showSource, setShowSource] = useState(savedView?.showSource ?? false);
  const [response, setResponse] = useState<{ key: string; data?: Detail; error?: unknown }>();
  const [lastRead, setLastRead] = useState<Detail>();
  const [retry, setRetry] = useState(0);
  const sourcePane = useRef<HTMLDivElement>(null);
  const position = useRef(savedView?.position ?? { source: '', scrollTop: 0 });

  const location = locations.find((entry) => entry.id === locationId)
    ?? locations.find((entry) => entry.scope === 'native')
    ?? locations[0];
  const { id, revision } = location;
  const requestKey = `${locale}:${id}:${revision}`;
  const detail = response?.key === requestKey ? response.data : undefined;
  const failure = response?.key === requestKey ? response.error : undefined;
  const displayed = detail ?? (revision && lastRead?.installation.revision === revision ? lastRead : undefined);
  const sourceKey = displayed?.installation.revision ?? (displayed ? displayed.installation.id : '');
  const pending = !detail && !failure;
  const description = (detail?.installation ?? location).description || copy.library.noDescription;

  useEffect(() => {
    const controller = new AbortController();
    request<Detail>(`/installs/${id}`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setLastRead(data);
        setResponse({ key: requestKey, data });
      })
      .catch((error) => { if (!controller.signal.aborted) setResponse({ key: requestKey, error }); });
    return () => controller.abort();
  }, [id, requestKey, retry, request]);

  useLayoutEffect(() => {
    if (!showSource || !sourceKey || !sourcePane.current) return;
    const scrollTop = position.current.source === sourceKey ? position.current.scrollTop : 0;
    sourcePane.current.scrollTop = scrollTop;
    position.current = { source: sourceKey, scrollTop: sourcePane.current.scrollTop };
  }, [showSource, sourceKey]);

  useEffect(() => {
    const save = () => saveSession('inspector', { context, locationId: id, showSource, position: position.current });
    save();
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [context, id, showSource]);

  function retryRead() {
    setResponse(undefined);
    setRetry((attempt) => attempt + 1);
  }

  function installationLabel(location: Installation) {
    return location.linked && location.scope === 'native' ? copy.detail.symlink : copy.detail.scope[location.scope];
  }

  const toolCounts = new Map<string, number>();
  for (const entry of locations) toolCounts.set(entry.tool, (toolCounts.get(entry.tool) ?? 0) + 1);
  return <aside className="inspector" aria-label={copy.detail.heading}>
    <div className="inspector-heading">
      <button type="button" className="button quiet back-button" onClick={onBack}><Icon name="left" size={16}/> {copy.detail.back}</button>
      <div className="inspector-ident">
        <span className="skill-mark detail-mark"><Icon name="skill" size={24}/></span>
        <div><h2>{skill.name}</h2>
          <div className="version-slot">{location.version && <span className="version" title={location.version}>{copy.common.version(location.version)}</span>}</div>
        </div>
      </div>
      <p className="inspector-description" title={description}>{description}</p>
    </div>
    <div className="segment inspector-tabs" role="group" aria-label={copy.detail.view}>
      <button type="button" aria-pressed={!showSource} onClick={() => setShowSource(false)}>{copy.detail.installation}</button>
      <button type="button" aria-pressed={showSource} onClick={() => setShowSource(true)}><Icon name="skill" size={15}/> {copy.common.skillFile}</button>
    </div>
    <div className="inspector-body">
      {locations.length > 1 && <div className="installation-choices" role="group" aria-label={copy.detail.switchInstallation}>
        {locations.map((entry) => <button key={entry.id} type="button" title={entry.location} aria-pressed={entry.id === id}
          onClick={() => setLocationId(entry.id)}>
          <ToolMark tool={entry.tool} small/>
          <span>{entry.toolName}{(toolCounts.get(entry.tool) ?? 0) > 1 && <small>{installationLabel(entry)}</small>}</span>
        </button>)}
      </div>}

      {!showSource ? <>
        {failure != null && <ErrorNotice error={failure}/>}
        <div className="location-card">
          <div className="location-heading"><ToolMark tool={location.tool} small/><strong>{location.toolName}</strong><span className="tag">{installationLabel(location)}</span></div>
          <div className="path-row">
            <code title={location.location}>{location.displayLocation}</code>
            <button type="button" className="icon-button" title={copy.detail.copyPath} aria-label={copy.detail.copyPath} onClick={() => onCopy(location.location)}><Icon name="copy" size={16}/></button>
          </div>
          {location.updatedAt && <p className="modified">{copy.detail.modified(location.updatedAt)}</p>}
        </div>
        {location.errors.length > 0 && <div className="format-warning">
          <div><Icon name="alert" size={17}/> {copy.detail.formatWarning}</div>
          <ul>{location.errors.map((error, index) => <li key={index}>{error}</li>)}</ul>
        </div>}
      </> : <div className="source-view">
        <div className="source-bar">
          <span title={location.toolName}>{location.toolName}</span>
          <span className="source-status" role="status">
            {pending ? copy.detail.readingTool(location.toolName) : failure ? copy.detail.toolReadFailed(location.toolName) : ''}
          </span>
          {failure != null && <button type="button" className="icon-button" title={failure instanceof Error ? failure.message : copy.detail.retrySource}
            aria-label={copy.detail.retrySource} onClick={retryRead}><Icon name="refresh" size={15}/></button>}
        </div>
        <div className="source-document" ref={sourcePane} aria-busy={pending}
          onScroll={(event) => { if (sourceKey) position.current = { source: sourceKey, scrollTop: event.currentTarget.scrollTop }; }}>
          {displayed?.content ? <pre>{displayed.content}</pre>
            : <p>{displayed ? copy.detail.sourceEmpty : failure ? copy.detail.sourceFailed : copy.detail.sourceLoading}</p>}
        </div>
      </div>}

      {(showSource || location.editable || location.removable) && <div className="inspection-actions">
        {location.editable && <button type="button" className="button secondary" disabled={!detail || !canModify} onClick={() => detail && onEdit(detail)}>
          <Icon name="edit" size={16}/> {copy.detail.edit}
        </button>}
        {location.removable && <button type="button" className="button quiet remove-button" disabled={!detail || !canModify} onClick={() => detail && onRemove(detail)}>
          <Icon name="trash" size={16}/> {copy.detail.uninstall}
        </button>}
      </div>}
    </div>
  </aside>;
}
