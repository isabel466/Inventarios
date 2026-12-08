
import { clientsClaim } from 'workbox-core';

import {
  sincronizarCola
} from './services/syncCoordinator.js';

import {
  obtenerAutorizacionSync,
  obtenerRevocacionesPendientes,
  eliminarRevocacionPendiente
} from './services/backgroundSyncStorage.js';

import {
  precacheAndRoute,
  cleanupOutdatedCaches,
  createHandlerBoundToURL
} from 'workbox-precaching';

import {
  registerRoute,
  NavigationRoute
} from 'workbox-routing';

import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

const ORIGENES_AUTORIZADOS = new Set([
  'https://inventarios-test.pages.dev',
  'https://inventarios-b60.pages.dev'
]);

const AUTH_LOCK = 'inventarios-bg-auth-lock';

const SYNC_TAG = 'inventarios-sync';

// Activacion del Service Worker.
self.skipWaiting();
clientsClaim();

// Limpiar caches anteriores.
cleanupOutdatedCaches();

// Precarga de los recursos de la PWA.
precacheAndRoute(self.__WB_MANIFEST);

// App Shell disponible sin conexion.
registerRoute(
  new NavigationRoute(
    createHandlerBoundToURL('/index.html'),
    {
      denylist: [
        /^\/api(?:\/|$)/,
        /^\/informacion(?:[/?]|$)/
      ]
    }
  )
);

// Cache de fuentes externas.
registerRoute(
  ({ url }) =>
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com',

  new CacheFirst({
    cacheName: 'inventarios-fonts',

    plugins: [
      new CacheableResponsePlugin({
        statuses: [0, 200]
      }),

      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 365
      })
    ]
  })
);

// Recepcion de notificaciones Push.
self.addEventListener('push', event => {
  event.waitUntil(
    self.registration.showNotification(
      'Inventarios POS',
      {
        body: 'Tienes una nueva alerta de inventario.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'inventarios-alerta',
        data: { url: '/' }
      }
    )
  );
});

// Abrir Inventarios al pulsar una notificacion.
self.addEventListener('notificationclick', event => {
  event.notification.close();

  event.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });

    for (const ventana of ventanas) {
      if ('focus' in ventana) {
        return ventana.focus();
      }
    }

    return self.clients.openWindow('/');
  })());
});

// Background Sync API.
self.addEventListener('sync', event => {
  if (event.tag !== SYNC_TAG) {
    return;
  }

  event.waitUntil(
    ejecutarBackgroundSync()
  );
});

// Ejecutar la sincronizacion en segundo plano.
async function ejecutarBackgroundSync() {
  // Exclusivamente en el entorno academico.
  if (
    !ORIGENES_AUTORIZADOS.has(self.location.origin)
  ) {
    return;
  }

  // Procesar primero las revocaciones pendientes.
  await procesarRevocacionesPendientes();

  // Recuperar solamente una autorizacion vigente.
  const cargarSesion = async () => {
    const auth = await obtenerAutorizacionSync();

    if (!auth) {
      return null;
    }

    return {
      authorizationId: auth.authorizationId,

      user: {
        id: auth.usuarioId,
        tienda_id: auth.tiendaId,
        role: auth.role
      }
    };
  };

  if (!(await cargarSesion())) {
    console.log(
      'BACKGROUND_SYNC: sin autorizacion'
    );

    return;
  }

  // Utilizar el coordinador compartido.
  const resultado = await sincronizarCola(true, {
    background: true,
    requiereBloqueo: true,

    permiteSincronizacion: () =>
      ORIGENES_AUTORIZADOS.has(self.location.origin),

    cargarSesion
  });

  console.log(
    'BACKGROUND_SYNC:',
    resultado.status,
    resultado.count
  );

  // Solicitar un reintento ante errores temporales.
  if (
    ['offline', 'error', 'busy'].includes(
      resultado.status
    )
  ) {
    throw new Error(
      'Sincronizacion pendiente de reintento'
    );
  }
}

// Coordinar las revocaciones con la aplicacion.
async function procesarRevocacionesPendientes() {
  if (!self.navigator.locks) {
    throw new Error(
      'Bloqueo compartido no disponible'
    );
  }

  return self.navigator.locks.request(
    AUTH_LOCK,
    { mode: 'exclusive' },
    () => ejecutarRevocacionesPendientes()
  );
}

// Procesar las revocaciones almacenadas en IndexedDB.
async function ejecutarRevocacionesPendientes() {
  const pendientes =
    await obtenerRevocacionesPendientes();

  for (const auth of pendientes) {
    const ahora = Math.floor(Date.now() / 1000);

    // Una autorizacion vencida ya no permite sincronizar.
    if (auth.expiraEn <= ahora) {
      await eliminarRevocacionPendiente(
        auth.authorizationId
      );

      continue;
    }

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

    // Eliminar el pendiente solamente cuando
    // el servidor confirme la revocacion.
    if (respuesta.ok) {
      await eliminarRevocacionPendiente(
        auth.authorizationId
      );

    } else {
      throw new Error(
        'Revocacion pendiente de confirmacion'
      );
    }
  }
}
