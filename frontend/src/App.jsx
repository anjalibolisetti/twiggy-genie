import { useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import AuthPage from './AuthPage.jsx';
import Genie from './Genie.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(getToken()));

  useEffect(() => {
    if (!getToken()) return;
    api('/me')
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  function onAuth({ token, user: u }) {
    setToken(token);
    setUser(u);
  }

  function logout() {
    setToken(null);
    localStorage.removeItem('tg_session');
    setUser(null);
  }

  if (checking) return <div className="center muted">Loading… (the server may take a few seconds to wake up)</div>;
  if (!user) return <AuthPage onAuth={onAuth} />;
  return <Genie key="genie-workspace" user={user} setUser={setUser} onLogout={logout} />;
}
