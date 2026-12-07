import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Header from '../components/Header.jsx';
import { api, SUPPORTED_UPLOADS, timeAgo } from '../api.js';

function DocRow({ doc, shared }) {
  return (
    <li>
      <Link to={`/d/${doc.id}`} className="doc-row">
        <span className="doc-icon" aria-hidden />
        <span className="doc-title">{doc.title}</span>
        {shared && <span className="muted small">Owner: {doc.owner_name}</span>}
        <span className={`badge ${doc.role}`}>{doc.role === 'owner' ? 'Owner' : doc.role === 'editor' ? 'Can edit' : 'View only'}</span>
        <span className="muted small when">Edited {timeAgo(doc.updated_at)}</span>
      </Link>
    </li>
  );
}

export default function DocList() {
  const navigate = useNavigate();
  const fileInput = useRef(null);
  const [docs, setDocs] = useState(null);
  const [tab, setTab] = useState('owned');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    api.listDocs().then(setDocs).catch((e) => setError(e.message));
  }, []);

  async function create() {
    setBusy('create');
    setError('');
    try {
      const { document } = await api.createDoc();
      navigate(`/d/${document.id}`, { state: { focusTitle: true } });
    } catch (e) {
      setError(e.message);
      setBusy('');
    }
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (file.size > 2 * 1024 * 1024) return setError('That file is larger than 2 MB.');
    setBusy('import');
    try {
      const { document } = await api.importDoc(file);
      navigate(`/d/${document.id}`);
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  }

  const list = docs?.[tab] ?? [];

  return (
    <>
      <Header />
      <main className="page">
        <section className="actions">
          <button className="card-action" onClick={create} disabled={!!busy}>
            <span className="plus">+</span>
            <span><strong>{busy === 'create' ? 'Creating…' : 'New document'}</strong><br /><span className="muted small">Start from a blank page</span></span>
          </button>
          <button className="card-action" onClick={() => fileInput.current.click()} disabled={!!busy}>
            <span className="plus">↑</span>
            <span><strong>{busy === 'import' ? 'Importing…' : 'Import a file'}</strong><br />
              <span className="muted small">.txt, .md or .docx (max 2 MB) → new editable doc</span></span>
          </button>
          <input ref={fileInput} type="file" accept={SUPPORTED_UPLOADS} hidden onChange={onFile} data-testid="file-input" />
        </section>

        {error && <div className="error" role="alert">{error}</div>}

        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'owned'} className={tab === 'owned' ? 'active' : ''} onClick={() => setTab('owned')}>
            My documents {docs && <span className="count">{docs.owned.length}</span>}
          </button>
          <button role="tab" aria-selected={tab === 'shared'} className={tab === 'shared' ? 'active' : ''} onClick={() => setTab('shared')}>
            Shared with me {docs && <span className="count">{docs.shared.length}</span>}
          </button>
        </div>

        {!docs && !error && <p className="muted">Loading documents…</p>}
        {docs && list.length === 0 && (
          <p className="empty muted">
            {tab === 'owned' ? 'You have no documents yet. Create one or import a file above.' : 'Nothing has been shared with you yet.'}
          </p>
        )}
        <ul className="doc-list">
          {list.map((d) => <DocRow key={d.id} doc={d} shared={tab === 'shared'} />)}
        </ul>
      </main>
    </>
  );
}
