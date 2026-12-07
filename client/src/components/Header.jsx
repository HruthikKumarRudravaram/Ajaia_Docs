import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

export default function Header({ children }) {
  const { user, signOut } = useAuth();
  return (
    <header className="topbar">
      <Link to="/" className="brand"><span className="logo" />Ajaia Docs</Link>
      <div className="topbar-middle">{children}</div>
      <div className="me">
        <span className="avatar" title={user.email}>{user.name[0]}</span>
        <span className="me-name">{user.name}</span>
        <button className="btn ghost small" onClick={signOut}>Sign out</button>
      </div>
    </header>
  );
}
