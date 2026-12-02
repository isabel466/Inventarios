
import { apiUrl } from '../config/api.js';
import { sincronizarCola } from '../services/syncCoordinator.js';
import { getIsOnline } from '../services/syncService.js';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef
} from 'react';

import {
  initializeSessionStorage,
  saveEncryptedSession,
  loadEncryptedSession,
  clearEncryptedSession
} from '../utils/cryptoStorage.js';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  const busy = useRef(false);
  const generation = useRef(0);

  const user = session?.user || null;
  const token = session?.token || null;
  const tiendaId = user?.tienda_id || null;
  useEffect(() => {
  if (!token || !tiendaId) return;

  const actualizar = () => {
    if (getIsOnline() && navigator.onLine) {
      sincronizarCola(true).catch(console.error);
    }
  };

  actualizar();

  const timer = setInterval(actualizar, 30000);

  window.addEventListener('focus', actualizar);

  return () => {
    clearInterval(timer);
    window.removeEventListener('focus', actualizar);
  };
}, [token, tiendaId]);

  useEffect(() => {
    let cancelled = false;

    async function initialize() {
      const currentGeneration = generation.current;

      const isCurrent = () =>
        !cancelled &&
        generation.current === currentGeneration;

      try {
        const stored = await initializeSessionStorage();

        if (!isCurrent()) return;

        if (!stored) {
          setSession(null);
          return;
        }

        try {
          const res = await fetch(
            apiUrl('/api/v1/auth/me'),
            {
              headers: {
                Authorization: `Bearer ${stored.token}`
              },
              cache: 'no-store',
              signal: AbortSignal.timeout(15000)
            }
          );

          if (!isCurrent()) return;

          if (res.status === 401 || res.status === 403) {
            await clearEncryptedSession();

            if (isCurrent()) {
              setSession(null);
            }

            return;
          }

          if (res.ok) {
            const data = await res.json();

            if (!isCurrent()) return;

            await saveEncryptedSession(
              data.user,
              stored.token
            );
          }

        } catch {
          // Permitir sesion local vigente sin conexion.
        }

        if (isCurrent()) {
          setSession(loadEncryptedSession());
        }

      } finally {
        if (!cancelled) {
          setAuthChecked(true);
        }
      }
    }

    initialize().catch(() => {
      if (!cancelled) {
        setSession(null);
        setAuthChecked(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Cerrar sesiones que caduquen con la app abierta.
  useEffect(() => {
    if (!session) return;

    const checkExpiration = () => {
      if (!loadEncryptedSession()) {
        generation.current++;
        setSession(null);
      }
    };

    const timer = setInterval(
      checkExpiration,
      5000
    );

    window.addEventListener(
      'focus',
      checkExpiration
    );

    document.addEventListener(
      'visibilitychange',
      checkExpiration
    );

    return () => {
      clearInterval(timer);

      window.removeEventListener(
        'focus',
        checkExpiration
      );

      document.removeEventListener(
        'visibilitychange',
        checkExpiration
      );
    };
  }, [session]);

  const authenticate = async (endpoint, body) => {
    if (busy.current || !authChecked) {
      return {
        success: false,
        error: 'Autenticacion en curso'
      };
    }

    busy.current = true;

    const currentGeneration = ++generation.current;

    try {
      const response = await fetch(
        apiUrl(endpoint),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify(body)
        }
      );

      const data = await response.json()
        .catch(() => ({}));

      if (!response.ok) {
        return {
          success: false,
          error: data.error || 'Autenticacion rechazada'
        };
      }

      if (generation.current !== currentGeneration) {
        return {
          success: false,
          error: 'Operacion cancelada'
        };
      }

      const savedSession = await saveEncryptedSession(
        data.user,
        data.token
      );

      if (generation.current !== currentGeneration) {
        return {
          success: false,
          error: 'Operacion cancelada'
        };
      }

      setSession(savedSession);

      return { success: true };

    } catch {
      if (generation.current === currentGeneration) {
        setSession(loadEncryptedSession());
      }

      return {
        success: false,
        error:
          'No se pudo iniciar o guardar la sesion. ' +
          'Verifica la conexion y el almacenamiento.'
      };

    } finally {
      busy.current = false;
    }
  };

  const login = (email, password) =>
    authenticate('/api/v1/auth/login', {
      email,
      password
    });

  const register = (nombre, email, password) =>
    authenticate('/api/v1/auth/register', {
      nombre,
      email,
      password
    });

  const logout = async () => {
    generation.current++;

    setSession(null);

    try {
      await clearEncryptedSession();
    } catch {
      console.error(
        'No se pudo eliminar la sesion persistente.'
      );
    }
  };

  const hasPermission = (permission) => {
    if (!user || !loadEncryptedSession()) {
      return false;
    }

    if (user.role === 'admin') {
      return true;
    }

    switch (permission) {
      case 'pos_sales':
        return user.role === 'vendedor';

      case 'inventory_stock':
        return user.role === 'almacen';

      case 'view_products':
        return user.role === 'vendedor' ||
          user.role === 'almacen';

      default:
        return false;
    }
  };

  return (
    <AuthContext.Provider value={{
      user,
      token,
      tiendaId,
      isAuthenticated: !!user && !!token,
      authChecked,
      login,
      register,
      logout,
      hasPermission
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
