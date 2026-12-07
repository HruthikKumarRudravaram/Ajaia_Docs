import { createContext, useContext, useEffect, useState } from 'react';
import { api, session } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = still checking the stored session

  useEffect(() => {
    const onSignedOut = () => setUser(null);
    window.addEventListener('ajaia:signed-out', onSignedOut);
    if (!session.token) setUser(null);
    else api.me().then((r) => setUser(r.user)).catch(() => setUser(null));
    return () => window.removeEventListener('ajaia:signed-out', onSignedOut);
  }, []);

  const value = {
    user,
    async signIn(email, password) {
      const r = await api.login(email, password);
      session.token = r.token;
      setUser(r.user);
    },
    async signOut() {
      await api.logout().catch(() => {});
      session.token = null;
      setUser(null);
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
