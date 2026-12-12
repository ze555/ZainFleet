import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { get, post, tokenStore } from './api';
import { closeLive } from './hooks';
import { can as canDo, type Permission, type Role } from '../../shared/domain';

export interface User {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  branch_id: number | null;
  branch_name?: string | null;
  merchant_id: number | null;
  merchant_name?: string | null;
}

interface AuthCtx {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => void;
  refresh: () => Promise<void>;
  can: (p: Permission) => boolean;
}

const Ctx = createContext<AuthCtx>(null as any);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) {
      setUser(null);
      setReady(true);
      return;
    }
    try {
      const r = await get<{ user: User }>('/auth/me');
      setUser(r.user);
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    refresh();
    const onLogout = () => setUser(null);
    window.addEventListener('zf:logout', onLogout);
    return () => window.removeEventListener('zf:logout', onLogout);
  }, [refresh]);

  const login = async (email: string, password: string) => {
    const r = await post<{ token: string; user: User }>('/auth/login', { email, password });
    tokenStore.set(r.token);
    setUser(r.user);
    return r.user;
  };
  const logout = () => {
    tokenStore.clear();
    closeLive();
    setUser(null);
  };
  return <Ctx.Provider value={{ user, ready, login, logout, refresh, can: (p) => canDo(user?.role, p) }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
