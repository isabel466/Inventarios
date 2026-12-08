
import { db } from '../db/db.js';

const AUTH_ID = 'active';

export async function guardarAutorizacionSync(data) {
  if (
    !data?.authorizationId ||
    !data?.usuarioId ||
    !data?.tiendaId ||
    !['admin', 'vendedor', 'almacen'].includes(data.role) ||
    !Number.isSafeInteger(data.expiraEn) ||
    data.expiraEn <= Math.floor(Date.now() / 1000)
  ) {
    throw new Error('Autorizacion invalida');
  }

  await db.backgroundSync.put({
    id: AUTH_ID,
    authorizationId: data.authorizationId,
    usuarioId: data.usuarioId,
    tiendaId: data.tiendaId,
    role: data.role,
    expiraEn: data.expiraEn
  });
}

export async function obtenerAutorizacionSync() {
  const data = await db.backgroundSync.get(AUTH_ID);

  if (
    !data ||
    data.expiraEn <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  return data;
}

export async function eliminarAutorizacionSync() {
  await db.backgroundSync.delete(AUTH_ID);
}



export async function guardarRevocacionPendiente() {
  return db.transaction(
    'rw',
    db.backgroundSync,
    async () => {
      const auth = await db.backgroundSync.get(AUTH_ID);

      if (!auth) return null;

      await db.backgroundSync.put({
        ...auth,
        id: 'revoke:' + auth.authorizationId
      });

      await db.backgroundSync.delete(AUTH_ID);

      return auth;
    }
  );
}

export async function obtenerRevocacionesPendientes() {
  return db.backgroundSync
    .filter(data =>
      data.id.startsWith('revoke:')
    )
    .toArray();
}

export async function eliminarRevocacionPendiente(
  authorizationId
) {
  await db.backgroundSync.delete(
    'revoke:' + authorizationId
  );
}
