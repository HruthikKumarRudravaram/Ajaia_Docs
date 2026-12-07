import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import Header from '../components/Header.jsx';
import Toolbar from '../components/Toolbar.jsx';
import ShareDialog from '../components/ShareDialog.jsx';
import { api, timeAgo } from '../api.js';

const AUTOSAVE_MS = 800;
const POLL_MS = 5000;

const STATUS_TEXT = {
  saved: 'All changes saved',
  dirty: 'Unsaved changes…',
  saving: 'Saving…',
  error: 'Couldn’t save',
  conflict: 'Conflict',
};

export default function Editor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [doc, setDoc] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [title, setTitle] = useState('');
  const [titleError, setTitleError] = useState('');
  const [status, setStatus] = useState('saved');
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(null);
  const [notice, setNotice] = useState('');
  const [sharing, setSharing] = useState(false);

  // Refs hold the save pipeline's state so async callbacks always see current values.
  const versionRef = useRef(null);
  const contentDirty = useRef(false);
  const pendingTitle = useRef(null);
  const saving = useRef(false);
  const queued = useRef(false);
  const timer = useRef(null);
  const statusRef = useRef('saved');
  const titleInput = useRef(null);
  const saveRef = useRef(() => {}); // lets editor callbacks (created once) reach the latest save()
  const setStatusBoth = (s) => { statusRef.current = s; setStatus(s); };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false } }),
      Placeholder.configure({ placeholder: 'Start writing…' }),
    ],
    content: '',
    editable: false,
    onUpdate: () => {
      contentDirty.current = true;
      setStatusBoth('dirty');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => saveRef.current(), AUTOSAVE_MS);
    },
  });

  const applyServerDoc = useCallback((d, { replaceContent = true } = {}) => {
    versionRef.current = d.version;
    setDoc(d);
    if (replaceContent && editor) editor.commands.setContent(d.content || '', { emitUpdate: false });
    if (document.activeElement !== titleInput.current) setTitle(d.title);
  }, [editor]);

  // ---------- load ----------
  useEffect(() => {
    if (!editor) return;
    let cancelled = false;
    setDoc(null);
    setLoadError('');
    api.getDoc(id)
      .then(({ document: d }) => {
        if (cancelled) return;
        applyServerDoc(d);
        setTitle(d.title);
        editor.setEditable(d.role !== 'viewer', false); // false = don't emit an update (would trigger a spurious autosave)
        setStatusBoth('saved');
        if (location.state?.focusTitle) setTimeout(() => titleInput.current?.select(), 0);
      })
      .catch((e) => !cancelled && setLoadError(e.status === 404 ? 'This document doesn’t exist or you don’t have access to it.' : e.message));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, editor]);

  // ---------- save pipeline (serialized: never two PATCHes in flight) ----------
  const save = useCallback(async () => {
    if (!editor || versionRef.current == null) return;
    if (saving.current) { queued.current = true; return; }
    if (!contentDirty.current && pendingTitle.current == null) return;

    clearTimeout(timer.current);
    saving.current = true;
    setStatusBoth('saving');
    const patch = { baseVersion: versionRef.current };
    const sentContent = contentDirty.current;
    const sentTitle = pendingTitle.current;
    if (sentContent) { patch.content = editor.getHTML(); contentDirty.current = false; }
    if (sentTitle != null) { patch.title = sentTitle; pendingTitle.current = null; }

    try {
      const { document: d } = await api.updateDoc(id, patch);
      applyServerDoc(d, { replaceContent: false });
      setSaveError('');
      setStatusBoth(contentDirty.current ? 'dirty' : 'saved');
    } catch (e) {
      // put the unsaved work back so nothing is lost
      if (sentContent) contentDirty.current = true;
      if (sentTitle != null && pendingTitle.current == null) pendingTitle.current = sentTitle;
      if (e.status === 409) {
        setConflict(e.body.document);
        setStatusBoth('conflict');
      } else {
        if (e.status === 400 && sentTitle != null) { pendingTitle.current = null; setTitleError(e.message); }
        setSaveError(e.message);
        setStatusBoth('error');
      }
    } finally {
      saving.current = false;
      if (queued.current && statusRef.current !== 'conflict') { queued.current = false; save(); }
    }
  }, [editor, id, applyServerDoc]);
  saveRef.current = save;
  const closeShare = useCallback(() => setSharing(false), []);

  // ---------- poll for other people's changes when we have nothing unsaved ----------
  useEffect(() => {
    if (!doc) return;
    const t = setInterval(async () => {
      if (document.hidden || saving.current || contentDirty.current || pendingTitle.current != null) return;
      if (statusRef.current !== 'saved') return;
      try {
        const { document: d } = await api.getDoc(id);
        if (d.version > versionRef.current && !contentDirty.current && !saving.current) {
          applyServerDoc(d);
          editor.setEditable(d.role !== 'viewer', false); // false = don't emit an update (would trigger a spurious autosave)
          setNotice(`${d.updatedBy || 'Someone'} just updated this document.`);
          setTimeout(() => setNotice(''), 4000);
        } else if (d.role !== doc.role) {
          setDoc(d);
          editor.setEditable(d.role !== 'viewer', false); // false = don't emit an update (would trigger a spurious autosave)
        }
      } catch (e) {
        if (e.status === 404) setLoadError('Your access to this document was removed.');
      }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [doc, id, editor, applyServerDoc]);

  // ---------- don't lose work on tab close / navigation ----------
  useEffect(() => {
    const warn = (e) => {
      if (contentDirty.current || saving.current || pendingTitle.current != null) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); save(); };
  }, [save]);

  function commitTitle() {
    const next = title.trim().replace(/\s+/g, ' ');
    setTitleError('');
    if (!next) { setTitle(doc.title); setTitleError('Title can’t be empty — kept the previous name.'); return; }
    if (next.length > 200) { setTitleError('Title must be 200 characters or fewer.'); return; }
    if (next === doc.title) return;
    pendingTitle.current = next;
    setTitle(next);
    save();
  }

  function resolveConflict(keepMine) {
    const latest = conflict;
    setConflict(null);
    if (keepMine) {
      versionRef.current = latest.version; // rebase onto the latest version, then overwrite
      contentDirty.current = true;
      setStatusBoth('dirty');
      save();
    } else {
      contentDirty.current = false;
      pendingTitle.current = null;
      applyServerDoc(latest);
      setTitle(latest.title);
      setStatusBoth('saved');
    }
  }

  async function remove() {
    if (!window.confirm(`Delete “${doc.title}”? This can’t be undone.`)) return;
    try {
      contentDirty.current = false;
      pendingTitle.current = null;
      await api.deleteDoc(id);
      navigate('/', { replace: true });
    } catch (e) {
      setSaveError(e.message);
    }
  }

  if (loadError) {
    return (
      <>
        <Header />
        <main className="page center-col">
          <div className="error">{loadError}</div>
          <Link to="/" className="btn">Back to documents</Link>
        </main>
      </>
    );
  }

  const readOnly = doc?.role === 'viewer';

  return (
    <>
      <Header>
        {doc && (
          <div className="doc-head">
            <input ref={titleInput} className="title-input" value={title} disabled={readOnly} aria-label="Document title"
              onChange={(e) => setTitle(e.target.value)} onBlur={commitTitle}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTitle(doc.title); e.currentTarget.blur(); } }} />
            <span className={`save-status ${readOnly ? "readonly" : status}`} aria-live="polite">
              {readOnly ? 'View only' : STATUS_TEXT[status]}
              {status === 'error' && <button className="linkish" onClick={save}>Retry</button>}
            </span>
          </div>
        )}
      </Header>

      {doc && (
        <div className="doc-bar">
          <Link to="/" className="btn ghost small">← All documents</Link>
          <span className="muted small">
            {doc.role === 'owner' ? 'You own this document' : `Owned by ${doc.owner.name}`}
            {' · '}Last edited {timeAgo(doc.updatedAt)}{doc.updatedBy ? ` by ${doc.updatedBy}` : ''}
          </span>
          <span className="grow" />
          <span className={`badge ${doc.role}`}>{doc.role === 'owner' ? 'Owner' : doc.role === 'editor' ? 'Can edit' : 'View only'}</span>
          {doc.role === 'owner' && <button className="btn ghost small danger" onClick={remove}>Delete</button>}
          <button className="btn primary small" onClick={() => setSharing(true)}>{doc.role === 'owner' ? 'Share' : 'People'}</button>
        </div>
      )}

      {editor && doc && !readOnly && <Toolbar editor={editor} />}

      {titleError && <div className="banner warn">{titleError}</div>}
      {saveError && status === 'error' && <div className="banner error-banner">{saveError} Your changes are kept in this tab.</div>}
      {notice && <div className="banner info">{notice}</div>}
      {conflict && (
        <div className="banner warn" role="alert">
          {conflict.updatedBy || 'Someone'} saved a newer version while you were editing.
          <button className="btn small" onClick={() => resolveConflict(false)}>Load their version</button>
          <button className="btn small" onClick={() => resolveConflict(true)}>Keep mine (overwrite)</button>
        </div>
      )}
      {readOnly && <div className="banner info">You have view-only access. Ask {doc.owner.name} for edit access.</div>}

      <main className="paper-wrap">
        {!doc && <p className="muted center">Loading document…</p>}
        <div className="paper" hidden={!doc}><EditorContent editor={editor} /></div>
      </main>

      {sharing && doc && <ShareDialog doc={doc} onClose={closeShare} />}
    </>
  );
}
