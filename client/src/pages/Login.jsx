import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

const DEMO_PASSWORD = 'ajaia-demo';
const DEMO_USERS = [
  { email: 'alice@ajaia.test', name: 'Alice', note: 'owns the welcome doc' },
  { email: 'bob@ajaia.test', name: 'Bob', note: 'has editor access to it' },
  { email: 'carol@ajaia.test', name: 'Carol', note: 'no access yet' },
];

export default function Login() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function submit(e, creds = { email, password }) {
    e?.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signIn(creds.email, creds.password);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="brand big"><span className="logo" />Ajaia Docs</div>
        <p className="muted">Write, format and share documents with your team.</p>

        <form onSubmit={submit} className="stack">
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
          {error && <div className="error" role="alert">{error}</div>}
          <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>

        <div className="demo">
          <div className="demo-title">Demo accounts <span className="muted">(password: <code>{DEMO_PASSWORD}</code>)</span></div>
          {DEMO_USERS.map((u) => (
            <button key={u.email} className="demo-user" disabled={busy}
              onClick={() => submit(null, { email: u.email, password: DEMO_PASSWORD })}>
              <span className="avatar">{u.name[0]}</span>
              <span><strong>Sign in as {u.name}</strong><br /><span className="muted small">{u.email} · {u.note}</span></span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
