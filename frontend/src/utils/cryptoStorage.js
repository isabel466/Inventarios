
import { decodeJwt } from 'jose';
import { Capacitor } from '@capacitor/core';

import {
  saveEncryptedSession as saveWebSession,
  loadEncryptedSession as loadWebSession,
  clearEncryptedSession as clearWebSession
} from './webSessionStorage.js';

import {
  isAndroidNative,
  saveNativeSession,
  loadNativeSession,
  clearNativeSession
} from './nativeSecureStorage.js';

const ORIGENES_AUTORIZADOS = new Set([
  'https://inventarios-test.pages.dev',
  'https://inventarios-b60.pages.dev'
]);

let activeSession = null;
let initialized = false;
let pendingOperation = Promise.resolve();

// Serializar operaciones de almacenamiento.
function serialize(operation) {
  const result = pendingOperation.then(operation);

  pendingOperation = result.catch(() => {});

  return result;
}

// Identificar el entorno web academico.
function isAcademicWeb() {
  return (
    !Capacitor.isNativePlatform() &&
    typeof window !== 'undefined' &&
    ORIGENES_AUTORIZADOS.has(window.location.origin)
  );
}

// Validar estructura, identidad y vigencia del JWT.
function isValidSession(user, token) {
  try {
    if (
      !user?.id ||
      !user?.tienda_id ||
      typeof token !== 'string' ||
      !['admin', 'vendedor', 'almacen'].includes(user.role)
    ) {
      return false;
    }

    const claims = decodeJwt(token);
    const now = Math.floor(Date.now() / 1000);

    return (
      Number.isFinite(claims.exp) &&
      claims.exp > now &&
      claims.sub === user.id &&
      (
        claims.nbf === undefined ||
        (
          Number.isFinite(claims.nbf) &&
          claims.nbf <= now
        )
      )
    );

  } catch {
    return false;
  }
}

// Eliminar almacenamiento heredado.
function removeLegacySession() {
  localStorage.removeItem('pos_secure_session_vault');
  localStorage.removeItem('pos_user');
  localStorage.removeItem('pos_jwt_token');
}

// Recuperar la sesion inicial.
export async function initializeSessionStorage() {
  return serialize(async () => {
    if (initialized) {
      return loadEncryptedSession();
    }

    activeSession = null;

    try {
      if (isAndroidNative()) {
        // No recuperar tokens del antiguo almacenamiento XOR.
        removeLegacySession();

        activeSession = await loadNativeSession();

      } else if (!Capacitor.isNativePlatform()) {
        activeSession = loadWebSession();

      } else {
        // Plataformas nativas no implementadas.
        removeLegacySession();
      }

      if (
        activeSession &&
        !isValidSession(
          activeSession.user,
          activeSession.token
        )
      ) {
        activeSession = null;

        if (isAndroidNative()) {
          await clearNativeSession();
        } else {
          clearWebSession();
        }
      }

      initialized = true;

      return activeSession;

    } catch {
      activeSession = null;
      initialized = true;

      console.error(
        'No se pudo recuperar la sesion.'
      );

      return null;
    }
  });
}

// Guardar una sesion validada.
export async function saveEncryptedSession(user, token) {
  return serialize(async () => {
    if (!isValidSession(user, token)) {
      throw new Error(
        'Sesion invalida o caducada'
      );
    }

    const session = {
      user,
      token,
      encryptedAt: new Date().toISOString()
    };

    activeSession = null;

    if (isAndroidNative()) {
      removeLegacySession();

      // No utilizar localStorage como alternativa.
      await saveNativeSession(session);

    } else if (!Capacitor.isNativePlatform()) {
      saveWebSession(user, token);

      const stored = loadWebSession();

      if (
        stored?.token !== token ||
        stored?.user?.id !== user.id ||
        stored?.user?.tienda_id !== user.tienda_id
      ) {
        throw new Error(
          'No se pudo guardar la sesion'
        );
      }

    } else {
      throw new Error(
        'Plataforma no compatible'
      );
    }

    activeSession = session;
    initialized = true;

    return session;
  });
}

// Recuperar exclusivamente una sesion vigente.
export function loadEncryptedSession() {
  if (!initialized || !activeSession) {
    return null;
  }

  // Comprobar la sesion compartida entre pestanas.
  // Exclusivamente en el entorno web academico.
  if (isAcademicWeb()) {
    const stored = loadWebSession();

    if (
      !stored ||
      stored.token !== activeSession.token ||
      stored.user?.id !== activeSession.user?.id ||
      stored.user?.tienda_id !==
        activeSession.user?.tienda_id ||
      stored.user?.role !== activeSession.user?.role
    ) {
      // Invalidar solamente la copia en memoria.
      // No eliminar la sesion de otra pestana.
      activeSession = null;

      return null;
    }
  }

  // Comprobar la vigencia de la sesion.
  if (
    !isValidSession(
      activeSession.user,
      activeSession.token
    )
  ) {
    activeSession = null;

    // En la PWA academica, evitar eliminar una
    // nueva sesion creada desde otra pestana.
    if (!isAcademicWeb()) {
      clearEncryptedSession().catch(() => {
        console.error(
          'No se pudo limpiar la sesion'
        );
      });
    }

    return null;
  }

  return activeSession;
}

// Invalidar solamente la sesion de esta pestana.
export function invalidateLocalSession() {
  activeSession = null;
  initialized = true;
}

// Eliminar la sesion persistente.
export async function clearEncryptedSession() {
  activeSession = null;

  return serialize(async () => {
    activeSession = null;

    if (isAndroidNative()) {
      removeLegacySession();

      await clearNativeSession();

    } else if (!Capacitor.isNativePlatform()) {
      clearWebSession();

    } else {
      removeLegacySession();
    }

    initialized = true;
  });
}
