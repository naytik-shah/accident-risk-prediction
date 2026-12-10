import { useCallback, useEffect, useState } from 'react';
import { getMe, login as apiLogin, logout as apiLogout, signup as apiSignup } from '../api/client';

/**
 * v3 accounts (TRD §21): who is logged in. The session lives in an httpOnly cookie, so the
 * page only ever sees { id, name, email, isAdmin }. Viewing the map never needs a login.
 */
export function useAuth() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    getMe()
      .then((r) => setUser(r.user))
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const login = useCallback(async (email, password) => setUser((await apiLogin(email, password)).user), []);
  const signup = useCallback(async (name, email, password) => setUser((await apiSignup(name, email, password)).user), []);
  const logout = useCallback(async () => {
    await apiLogout().catch(() => {});
    setUser(null);
  }, []);

  return { user, ready, login, signup, logout };
}
