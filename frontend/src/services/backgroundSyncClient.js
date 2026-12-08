
import { Capacitor } from '@capacitor/core';

import {
  guardarAutorizacionSync,
  obtenerAutorizacionSync,
  eliminarAutorizacionSync,
  guardarRevocacionPendiente,
  eliminarRevocacionPendiente,
  obtenerRevocacionesPendientes
} from './backgroundSyncStorage.js';

import {
  loadEncryptedSession
} from '../utils/cryptoStorage.js';

const ORIGENES_AUTORIZADOS = new Set([
  'https://inventarios-test.pages.dev',
  'https://inventarios-b60.pages.dev'
]);

const AUTH_LOCK = 'inventarios-bg-auth-lock';

// Verificar compatibilidad con Background Sync.
export function backgroundSyncDisponible() {
  return (
    !Capacitor.isNativePlatform() &&
    ORIGENES_AUTORIZADOS.has(window.location.origin) &&
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'SyncManager' in window &&
    !!navigator.locks
  );
}

// Comprobar que la sesion original sigue activa.
function sesionSigueActiva(sesion) {
  const actual = loadEncryptedSession();

  return (
    !!actual?.token &&
    actual.token === sesion?.token &&
    actual.user?.id === sesion?.user?.id &&
    actual.user?.tienda_id === sesion?.user?.tienda_id &&
    actual.user?.role === sesion?.user?.role
  );
}

// Registrar una tarea de sincronizacion.
export async function registrarBackgroundSync() {
  if (!backgroundSyncDisponible()) {
    return false;
  }

  try {
    const registro =
      await navigator.serviceWorker.getRegistration();

    if (!registro?.active || !registro.sync) {
      return false;
    }

    await registro.sync.register('inventarios-sync');

    return true;

  } catch (error) {
    console.error(
      'No se pudo registrar Background Sync:',
      error.name
    );

    return false;
  }
}

// Activar la autorizacion con bloqueo exclusivo.
export async function activarBackgroundSync(sesion) {
  if (
    !backgroundSyncDisponible() ||
    !sesionSigueActiva(sesion)
  ) {
    return false;
  }

  return navigator.locks.request(
    AUTH_LOCK,
    { mode: 'exclusive' },
    () => ejecutarActivacionBackgroundSync(sesion)
  );
}

// Obtener o renovar la autorizacion del servidor.
async function ejecutarActivacionBackgroundSync(sesion) {
  if (
    !backgroundSyncDisponible() ||
    !navigator.onLine ||
    !sesion?.token ||
    !sesion?.user?.id ||
    !sesion?.user?.tienda_id ||
    !sesionSigueActiva(sesion)
  ) {
    return false;
  }

  try {
    const pendientes =
      await obtenerRevocacionesPendientes();

    // No reemplazar una cookie pendiente de revocacion.
    if (pendientes.length > 0) {
      await registrarBackgroundSync();
      return false;
    }

    const actual = await obtenerAutorizacionSync();

    if (
      actual &&
      actual.usuarioId === sesion.user.id &&
      actual.tiendaId === sesion.user.tienda_id &&
      actual.role === sesion.user.role &&
      actual.expiraEn >
        Math.floor(Date.now() / 1000) + 300
    ) {
      return sesionSigueActiva(sesion);
    }

    // Revocar la autorizacion anterior antes de renovarla.
    if (actual) {
      await ejecutarDesactivacionBackgroundSync();

      const revocaciones =
        await obtenerRevocacionesPendientes();

      if (revocaciones.length > 0) {
        return false;
      }
    } else {
      await eliminarAutorizacionSync();
    }

    if (!sesionSigueActiva(sesion)) {
      return false;
    }

    const respuesta = await fetch(
      '/api/v1/background-sync/authorize',
      {
        method: 'POST',
        credentials: 'same-origin',

        headers: {
          Authorization: `Bearer ${sesion.token}`
        },

        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15000)
      }
    );

    if (!respuesta.ok) {
      return false;
    }

    const data = await respuesta.json();

    if (
      !data.success ||
      data.usuarioId !== sesion.user.id ||
      data.tiendaId !== sesion.user.tienda_id ||
      data.role !== sesion.user.role
    ) {
      return false;
    }

    await guardarAutorizacionSync(data);

    // Comprobar nuevamente la sesion.
    // Si cambio, desactivar la autorizacion recibida.
    if (!sesionSigueActiva(sesion)) {
      await guardarRevocacionPendiente();
      await registrarBackgroundSync();

      return false;
    }

    return true;

  } catch (error) {
    console.error(
      'Error activando Background Sync:',
      error.name
    );

    return false;
  }
}

// Desactivar la autorizacion al cerrar sesion.
export async function desactivarBackgroundSync() {
  if (
    Capacitor.isNativePlatform() ||
    !ORIGENES_AUTORIZADOS.has(window.location.origin)
  ) {
    return true;
  }

  if (!navigator.locks) {
    await guardarRevocacionPendiente();
    return false;
  }

  return navigator.locks.request(
    AUTH_LOCK,
    { mode: 'exclusive' },
    () => ejecutarDesactivacionBackgroundSync()
  );
}

// Revocar localmente y solicitar confirmacion a D1.
async function ejecutarDesactivacionBackgroundSync() {
  // Eliminar la autorizacion activa y guardar
  // la revocacion pendiente en IndexedDB.
  const auth = await guardarRevocacionPendiente();

  if (!auth) {
    return true;
  }

  // Una autorizacion vencida ya no es utilizable.
  if (
    auth.expiraEn <= Math.floor(Date.now() / 1000)
  ) {
    await eliminarRevocacionPendiente(
      auth.authorizationId
    );

    return true;
  }

  // Programar la revocacion cuando vuelva Internet.
  await registrarBackgroundSync();

  if (!navigator.onLine) {
    return false;
  }

  try {
    const respuesta = await fetch(
      '/api/v1/background-sync/revoke',
      {
        method: 'POST',
        credentials: 'same-origin',

        headers: {
          'X-Sync-Authorization':
            auth.authorizationId
        },

        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(10000)
      }
    );

    if (respuesta.ok) {
      await eliminarRevocacionPendiente(
        auth.authorizationId
      );

      return true;
    }

    return false;

  } catch {
    return false;
  }
}
