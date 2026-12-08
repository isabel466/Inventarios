import { apiUrl } from '../config/api.js';
import { sincronizarCola } from '../services/syncCoordinator.js';
import { getIsOnline } from '../services/syncService.js';
import {
  loadEncryptedSession as loadSharedWebSession
} from '../utils/webSessionStorage.js';

import {
  activarBackgroundSync,
  desactivarBackgroundSync,
  registrarBackgroundSync
} from '../services/backgroundSyncClient.js';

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
  clearEncryptedSession,
  invalidateLocalSession
} from '../utils/cryptoStorage.js';

const AuthContext = createContext();
const ACADEMIC_ORIGINS = new Set([
  'https://inventarios-test.pages.dev',
  'https://inventarios-b60.pages.dev'
]);
const SESSION_LOCK = 'inventarios-web-session-lock';
const VAULT_KEY = 'pos_secure_session_vault';

function isAcademicWeb() {
  return ACADEMIC_ORIGINS.has(window.location.origin);
}

function withSessionLock(operation) {
  if (isAcademicWeb() && navigator.locks) {
    return navigator.locks.request(
      SESSION_LOCK,
      { mode: 'exclusive' },
      operation
    );
  }
  return operation();
}

function sessionSnapshot() {
  return isAcademicWeb() ? localStorage.getItem(VAULT_KEY) : null;
}

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  const busy = useRef(false);
  const generation = useRef(0);
  const closing = useRef(false);

  const user = session?.user || null;
  const token = session?.token || null;
  const tiendaId = user?.tienda_id || null;

  // Cerrar sesion y desactivar Background Sync.
  const logout = async (expectedToken = session?.token) => {
    if (closing.current) return;

    // Un manejador onClick puede recibir un evento en lugar del JWT.
    if (typeof expectedToken !== 'string') {
      expectedToken = session?.token;
    }

    closing.current = true;
    generation.current++;
    setSession(null);
    if (isAcademicWeb()) invalidateLocalSession();

    try {
      await withSessionLock(async () => {
        if (isAcademicWeb()) {
          const shared = loadSharedWebSession();
          if (shared && shared.token !== expectedToken) {
            return;
          }
        }

        try {
          await clearEncryptedSession();
        } catch {
          console.error('No se pudo eliminar la sesion persistente.');
        }

        const revocado = await desactivarBackgroundSync();
        if (!revocado) {
          console.warn('Revocacion de Background Sync pendiente.');
        }
      });
    } catch {
      console.error('No se pudo completar el cierre de sesion.');
    } finally {
      closing.current = false;
    }
  };

  // Activar o renovar Background Sync.
  useEffect(() => {
    if (!token || !tiendaId) return;

    let cancelado = false;
    let activando = false;

    const activar = async () => {
      if (
        cancelado ||
        activando ||
        closing.current ||
        !navigator.onLine
      ) {
        return;
      }

      const sesionActual = loadEncryptedSession();

      if (
        !sesionActual ||
        sesionActual.token !== token
      ) {
        return;
      }

      activando = true;

      try {
        const autorizado = await withSessionLock(async () => {
          if (cancelado || closing.current ||
              loadEncryptedSession()?.token !== token) {
            return false;
          }
          return activarBackgroundSync(sesionActual);
        });

        if (
          autorizado &&
          !cancelado &&
          !closing.current &&
          loadEncryptedSession()?.token === token
        ) {
          await registrarBackgroundSync();
        }

      } catch (error) {
        console.error(
          'Background Sync:',
          error.name
        );

      } finally {
        activando = false;
      }
    };

    activar();

    const timer = setInterval(activar, 60000);

    window.addEventListener('online', activar);

    return () => {
      cancelado = true;
      clearInterval(timer);

      window.removeEventListener(
        'online',
        activar
      );
    };
  }, [token, tiendaId]);

  // Sincronizacion periodica con la app abierta.
  useEffect(() => {
    if (!token || !tiendaId) return;

    const actualizar = () => {
      if (
        !closing.current &&
        loadEncryptedSession()?.token === token &&
        getIsOnline() &&
        navigator.onLine
      ) {
        sincronizarCola(true).catch(console.error);
      }
    };

    actualizar();

    const timer = setInterval(
      actualizar,
      30000
    );

    window.addEventListener(
      'focus',
      actualizar
    );

    return () => {
      clearInterval(timer);

      window.removeEventListener(
        'focus',
        actualizar
      );
    };
  }, [token, tiendaId]);

  // Recuperar y validar la sesion almacenada.
  useEffect(() => {
    let cancelled = false;

    async function initialize() {
      const currentGeneration = generation.current;

      const isCurrent = () =>
        !cancelled &&
        generation.current === currentGeneration;

      try {
        const stored =
          await initializeSessionStorage();

        if (!isCurrent()) return;

        if (!stored) {
          await logout();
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

          // Una sesion rechazada por el servidor
          // debe desactivar tambien Background Sync.
          if (
            res.status === 401 ||
            res.status === 403
          ) {
            await logout(stored.token);
            return;
          }

          if (res.ok) {
            const data = await res.json();

            if (!isCurrent()) return;

            const refreshed = await withSessionLock(async () => {
              if (!isCurrent() || closing.current) return null;
              if (isAcademicWeb() &&
                  loadEncryptedSession()?.token !== stored.token) {
                return null;
              }
              return saveEncryptedSession(data.user, stored.token);
            });

            if (!refreshed) {
              if (isCurrent()) {
                invalidateLocalSession();
                setSession(null);
              }
              return;
            }
          }

        } catch {
          // Permitir una sesion local vigente
          // cuando no existe conexion.
        }

        if (isCurrent()) {
          const vigente = loadEncryptedSession();

          if (!vigente) {
            await logout(stored.token);
            return;
          }

          setSession(vigente);
        }

      } finally {
        if (!cancelled) {
          setAuthChecked(true);
        }
      }
    }

    initialize().catch(async () => {
      if (!cancelled) {
        try {
          await logout();
        } finally {
          setAuthChecked(true);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Detectar cambios de sesion entre pestanas.
  useEffect(() => {
    if (!ACADEMIC_ORIGINS.has(window.location.origin)) {
      return;
    }

    const handleStorage = (event) => {
      if (
        event.storageArea !== localStorage ||
        (
          event.key !== 'pos_secure_session_vault' &&
          event.key !== null
        )
      ) {
        return;
      }

      if (!session) return;

      const actual = loadEncryptedSession();

      if (
        !actual ||
        actual.token !== token ||
        actual.user?.id !== user?.id ||
        actual.user?.tienda_id !== tiendaId ||
        actual.user?.role !== user?.role
      ) {
        generation.current++;

        invalidateLocalSession();

        setSession(null);
      }
    };

    window.addEventListener(
      'storage',
      handleStorage
    );

    return () => {
      window.removeEventListener(
        'storage',
        handleStorage
      );
    };
  }, [session, token, tiendaId, user?.id, user?.role]);

  // Cerrar sesiones que caduquen con la app abierta.
  useEffect(() => {
    if (!session) return;

    const checkExpiration = () => {
      if (
        !closing.current &&
        !busy.current &&
        !loadEncryptedSession()
      ) {
        void logout();
      }
    };

    checkExpiration();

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

  // Autenticacion de usuarios.
  const authenticate = async (endpoint, body) => {
    if (
      busy.current ||
      closing.current ||
      !authChecked
    ) {
      return {
        success: false,
        error: 'Autenticacion en curso'
      };
    }

    busy.current = true;

    const currentGeneration =
      ++generation.current;

    try {
      const originalSnapshot = sessionSnapshot();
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
          error:
            data.error || 'Autenticacion rechazada'
        };
      }

      if (
        closing.current ||
        generation.current !== currentGeneration
      ) {
        return {
          success: false,
          error: 'Operacion cancelada'
        };
      }

      const savedSession = await withSessionLock(async () => {
        if (closing.current || generation.current !== currentGeneration) {
          return null;
        }

        if (isAcademicWeb()) {
          if (sessionSnapshot() !== originalSnapshot) return null;

          // Retirar primero la sesion anterior de todas las pestanas.
          invalidateLocalSession();
          await clearEncryptedSession();
          setSession(null);
          const revocado = await desactivarBackgroundSync();
          if (!revocado) {
            console.warn('Revocacion de Background Sync pendiente.');
          }

          if (closing.current || generation.current !== currentGeneration ||
              sessionSnapshot() !== null) {
            return null;
          }
        }

        return saveEncryptedSession(data.user, data.token);
      });

      if (
        !savedSession || closing.current ||
        generation.current !== currentGeneration ||
        loadEncryptedSession()?.token !== savedSession.token
      ) {
        return {
          success: false,
          error: 'Operacion cancelada'
        };
      }

      setSession(savedSession);

      return {
        success: true
      };

    } catch {
      if (
        !closing.current &&
        generation.current === currentGeneration
      ) {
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

  // Inicio de sesion.
  const login = (email, password) =>
    authenticate('/api/v1/auth/login', {
      email,
      password
    });

  // Registro de usuario.
  const register = (nombre, email, password) =>
    authenticate('/api/v1/auth/register', {
      nombre,
      email,
      password
    });

  // Control de permisos segun el rol.
  const hasPermission = (permission) => {
    const actual = loadEncryptedSession();

    if (
      closing.current ||
      !user ||
      !actual ||
      actual.token !== token ||
      actual.user?.id !== user.id ||
      actual.user?.tienda_id !== tiendaId ||
      actual.user?.role !== user.role
    ) {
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
        return (
          user.role === 'vendedor' ||
          user.role === 'almacen'
        );

      default:
        return false;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        tiendaId,
        isAuthenticated: !!user && !!token,
        authChecked,
        login,
        register,
        logout,
        hasPermission
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () =>
  useContext(AuthContext);
