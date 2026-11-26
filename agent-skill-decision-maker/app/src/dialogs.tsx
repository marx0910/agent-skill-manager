import { useRef, useState } from 'react';
import { json, useRequest, type Detail, type InstallResult, type Preview, type RemoveResult, type Tool } from './api';
import { useLocale } from './locale';
import { ErrorNotice, Icon, Modal, ToolMark } from './ui';

const IGNORED = new Set(['.git', 'node_modules', '.DS_Store', '__MACOSX', 'Thumbs.db']);
const MAX_UPLOAD = 32 * 1024 * 1024;
const sourceModes = [
  { id: 'zip', icon: 'zip' },
  { id: 'folder', icon: 'folder' },
  { id: 'path', icon: 'terminal' },
] as const;
type SourceMode = typeof sourceModes[number]['id'];

export function ImportDialog({ tools, defaultTool, onClose, onInstall }: {
  tools: Tool[];
  defaultTool: string;
  onClose: () => void;
  onInstall: (result: InstallResult) => void;
}) {
  const { copy } = useLocale();
  const request = useRequest();
  const [mode, setMode] = useState<SourceMode>('zip');
  const [files, setFiles] = useState<File[]>([]);
  const [path, setPath] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [targetIds, setTargets] = useState<string[]>(defaultTool && tools.some((tool) => tool.id === defaultTool && tool.root) ? [defaultTool] : []);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);

  const filename = mode === 'folder' ? files[0]?.webkitRelativePath.split('/')[0] : files[0]?.name;
  const fileLabel = mode === 'zip' ? copy.import.selectZip : copy.import.selectFolder;

  function discard() {
    if (preview) void request(`/import/preview/${preview.token}`, { method: 'DELETE' }).catch(() => {});
  }

  function selectFiles(incoming: File[]) {
    setError(null);
    if (mode === 'folder') {
      setFiles(incoming.filter((file) => !file.webkitRelativePath.split('/').some((part) => IGNORED.has(part))));
    } else if (incoming.length !== 1 || !incoming[0].name.toLowerCase().endsWith('.zip')) {
      setError(new Error(copy.import.invalidZipSelection));
      setFiles([]);
    } else {
      setFiles(incoming);
    }
  }

  async function validate() {
    setError(null);
    if (mode !== 'path' && files.reduce((total, file) => total + file.size, 0) > MAX_UPLOAD) {
      setError(new Error(copy.import.uploadLimit));
      return;
    }

    setBusy(true);
    try {
      let options: RequestInit;
      if (mode === 'path') {
        options = json('POST', { path: path.trim() });
      } else if (mode === 'zip') {
        options = { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: files[0] };
      } else {
        const form = new FormData();
        form.append('paths', JSON.stringify(files.map((file) => file.webkitRelativePath)));
        for (const file of files) form.append('files', file, file.name);
        options = { method: 'POST', body: form };
      }
      setPreview(await request<Preview>('/import/preview', options));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function install() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const result = await request<InstallResult>('/import', json('POST', { token: preview.token, tools: targetIds }));
      onInstall(result);
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  }

  function changeMode(value: SourceMode) {
    setMode(value);
    setFiles([]);
    setError(null);
  }

  return <Modal title={copy.common.importSkill} description={preview ? copy.import.chooseTargets : copy.import.chooseSource}
    busy={busy} onClose={() => { discard(); onClose(); }}>
    <form onSubmit={(event) => { event.preventDefault(); if (preview) void install(); else void validate(); }}>
      <div className="modal-body import-body">
        {!preview ? <>
          <div className="segment source-modes" role="group" aria-label={copy.import.sourceLabel}>
            {sourceModes.map(({ id, icon }) =>
              <button type="button" key={id} aria-pressed={mode === id} disabled={busy} onClick={() => changeMode(id)}>
                <Icon name={icon} size={16}/>{copy.import.modes[id]}
              </button>,
            )}
          </div>
          {mode === 'path' ? <div className="path-entry">
            <label htmlFor="source-path">{copy.import.pathLabel}</label>
            <input className="text-input" id="source-path" value={path} type="text" placeholder={copy.import.pathExample}
              onChange={(event) => setPath(event.target.value)} disabled={busy} autoComplete="off" spellCheck={false}/>
            <p>{copy.import.pathHint}</p>
          </div> : <>
            <input key={mode} type="file" hidden ref={input} aria-label={fileLabel}
              {...(mode === 'folder' ? { webkitdirectory: '' } : { accept: '.zip,application/zip' })}
              onChange={(event) => selectFiles(Array.from(event.target.files ?? []))} />
            <button type="button" className={`drop-zone${dragging ? ' drag-active' : ''}`} disabled={busy}
              onClick={() => input.current?.click()}
              onDragOver={(event) => { if (mode === 'zip' && !busy) { event.preventDefault(); setDragging(true); } }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (mode === 'zip' && !busy) selectFiles(Array.from(event.dataTransfer.files));
              }}>
              <span className="drop-icon"><Icon name={filename ? 'check' : mode === 'zip' ? 'upload' : 'folder'} size={25}/></span>
              <strong>{filename || fileLabel}</strong>
              <span>{filename ? (mode === 'zip' ? copy.import.replaceZip : copy.import.replaceFolder(files.length)) :
                mode === 'zip' ? copy.import.dropZip : copy.import.folderHint}</span>
            </button>
          </>}
        </> : <>
          <div className="preview-heading"><Icon name="check" size={18}/><strong>{copy.import.validated(preview.skills.length)}</strong></div>
          <ul className="preview-bundles">
            {preview.skills.map((skill) => <li key={skill.name}><Icon name="skill"/><span><strong>{skill.name}</strong>
              <small>{skill.description}</small></span>{skill.version && <span className="tag">{copy.common.version(skill.version)}</span>}</li>)}
          </ul>
          <fieldset className="target-choices" disabled={busy}>
            <legend>{copy.import.installTo}</legend>
            <div className="target-grid">
              {tools.map((tool) => <label key={tool.id} className={targetIds.includes(tool.id) ? 'checked' : ''} title={tool.root ?? copy.tools.unavailable}>
                <input type="checkbox" value={tool.id} checked={targetIds.includes(tool.id)} disabled={!tool.root}
                  onChange={(event) => setTargets((current) => event.target.checked ? [...current, tool.id] : current.filter((id) => id !== tool.id))}/>
                <ToolMark tool={tool.id} small/><span>{tool.name}</span>
              </label>)}
            </div>
          </fieldset>
        </>}
        {error != null && <ErrorNotice error={error}/>}
      </div>
      <footer className="modal-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={() => {
          discard();
          if (!preview) onClose();
          else { setPreview(null); setError(null); }
        }}>{preview ? copy.import.back : copy.common.cancel}</button>
        <button type="submit" className="button primary" disabled={busy || (preview ? !targetIds.length : mode === 'path' ? !path.trim() : !files.length)}>
          <Icon name={preview ? 'plus' : 'check'} size={17}/>
          {preview ? (busy ? copy.import.installing : copy.import.installCount(targetIds.length)) : (busy ? copy.import.validating : copy.import.validate)}
        </button>
      </footer>
    </form>
  </Modal>;
}

export function EditDialog({ detail, onClose, onSave }: {
  detail: Detail;
  onClose: () => void;
  onSave: (result: Detail) => void;
}) {
  const { copy } = useLocale();
  const request = useRequest();
  const [content, setContent] = useState(detail.content);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { installation } = detail;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSave(await request<Detail>(`/installs/${installation.id}`, json('PUT', { content, revision: installation.revision })));
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  }

  return <Modal title={copy.edit.title} description={installation.toolName} onClose={onClose} busy={busy} wide>
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="modal-body editor-body">
        {installation.linked && <p className="inline-notice"><Icon name="link"/> {copy.edit.linked}</p>}
        <label className="sr-only" htmlFor="skill-editor">{copy.edit.content}</label>
        <textarea id="skill-editor" className="editor" value={content} spellCheck={false} disabled={busy}
          autoFocus onChange={(event) => setContent(event.target.value)}/>
        {error != null && <ErrorNotice error={error}/>}
      </div>
      <footer className="modal-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>{copy.common.cancel}</button>
        <button type="submit" className="button primary" disabled={busy || content === detail.content || !content.trim()}>{busy ? copy.edit.saving : copy.edit.save}</button>
      </footer>
    </form>
  </Modal>;
}

export function RemoveDialog({ detail, onClose, onRemove }: {
  detail: Detail;
  onClose: () => void;
  onRemove: (result: RemoveResult) => void;
}) {
  const { copy } = useLocale();
  const request = useRequest();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { installation } = detail;

  async function remove() {
    setBusy(true);
    try {
      onRemove(await request<RemoveResult>(`/installs/${installation.id}`, json('DELETE', { revision: installation.revision })));
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  }

  return <Modal title={copy.remove.title} onClose={onClose} busy={busy}>
    <div className="modal-body">
      <p className="delete-copy">{copy.remove.confirm(installation.name, installation.toolName)}</p>
      <code className="location-path">{installation.location}</code>
      {error != null && <ErrorNotice error={error}/>}
    </div>
    <footer className="modal-actions">
      <button type="button" className="button secondary" disabled={busy} autoFocus onClick={onClose}>{copy.common.cancel}</button>
      <button type="button" className="button danger" disabled={busy} onClick={() => void remove()}>{busy ? copy.remove.removing : copy.remove.title}</button>
    </footer>
  </Modal>;
}
