import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export default function ShareDialog({ doc, onClose }) {
  const isOwner = doc.role === 'owner';
  const [shares, setShares] = useState(null);
  const [users, setUsers] = useState([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    api.shares(doc.id).then((r) => setShares(r.shares)).catch((e) => setError(e.message));
    if (isOwner) api.users().then((r) => setUsers(r.users)).catch(() => {});
    inputRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc.id, isOwner, onClose]);

  async function run(fn) {
    setError('');
    setBusy(true);
    try {
      const r = await fn();
      setShares(r.shares);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e) {
    e.preventDefault();
    if (await run(() => api.share(doc.id, email, role))) setEmail('');
  }

  const suggestions = users.filter((u) => !shares?.some((s) => s.user_id === u.id));

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <h2 id="share-title">Share “{doc.title}”</h2>

        {isOwner ? (
          <form onSubmit={add} className="share-form">
            <input ref={inputRef} type="email" list="share-users" placeholder="Add people by email"
              value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="Email" />
            <datalist id="share-users">
              {suggestions.map((u) => <option key={u.id} value={u.email}>{u.name}</option>)}
            </datalist>
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access level">
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
            <button className="btn primary" disabled={busy || !email.trim()}>Share</button>
          </form>
        ) : (
          <p className="muted small">Only the owner ({doc.owner.name}) can change who has access.</p>
        )}
        {isOwner && suggestions.length > 0 && (
          <p className="muted small">Demo users: {suggestions.map((u) => (
            <button key={u.id} type="button" className="linkish" onClick={() => setEmail(u.email)}>{u.email}</button>
          ))}</p>
        )}
        {error && <div className="error" role="alert">{error}</div>}

        <h3>People with access</h3>
        <ul className="people">
          <li>
            <span className="avatar">{doc.owner.name[0]}</span>
            <span className="grow">{doc.owner.name}<br /><span className="muted small">{doc.owner.email}</span></span>
            <span className="badge owner">Owner</span>
          </li>
          {shares?.map((s) => (
            <li key={s.user_id}>
              <span className="avatar">{s.name[0]}</span>
              <span className="grow">{s.name}<br /><span className="muted small">{s.email}</span></span>
              {isOwner ? (
                <>
                  <select value={s.role} disabled={busy} aria-label={`Access for ${s.name}`}
                    onChange={(e) => run(() => api.share(doc.id, s.email, e.target.value))}>
                    <option value="editor">Can edit</option>
                    <option value="viewer">Can view</option>
                  </select>
                  <button className="btn ghost small" disabled={busy} onClick={() => run(() => api.unshare(doc.id, s.user_id))}>Remove</button>
                </>
              ) : (
                <span className={`badge ${s.role}`}>{s.role === 'editor' ? 'Can edit' : 'View only'}</span>
              )}
            </li>
          ))}
        </ul>
        <div className="modal-actions"><button className="btn" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
