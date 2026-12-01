
import { db } from '../db/db.js';
import { API_URL, apiUrl } from '../config/api.js';
import { loadEncryptedSession } from '../utils/cryptoStorage.js';

let ejecutando = false;

export async function enviarVentasPendientes(online) {
  const resultado = (status, count, message) => ({
    status, count, message
  });

  if (ejecutando) {
    return resultado('busy', 0, 'Sincronizacion en curso');
  }

  if (
    API_URL !== '' ||
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
  ) {
    return resultado('disabled', 0, 'Solo pruebas locales');
  }

  if (!online || !navigator.onLine) {
    return resultado('offline', 0, 'Sin conexion');
  }

  const sesion = loadEncryptedSession();
  const token = sesion?.token;
  const tiendaId = sesion?.user?.tienda_id;
  const usuarioId = sesion?.user?.id;

  if (
    !token ||
    !tiendaId ||
    !usuarioId ||
    !['admin', 'vendedor'].includes(sesion.user.role)
  ) {
    return resultado('unauthorized', 0, 'Sesion no autorizada');
  }

  const sesionValida = () => {
    const actual = loadEncryptedSession();

    return actual?.token === token &&
      actual?.user?.tienda_id === tiendaId &&
      actual?.user?.id === usuarioId;
  };

  ejecutando = true;
  let confirmadas = 0;

  try {
    const ventas = await db.ventas
      .where('tiendaId')
      .equals(tiendaId)
      .filter(v => v.syncStatus === 0)
      .toArray();

    if (!ventas.length) {
      return resultado('idle', 0, 'Sin ventas pendientes');
    }

    const ajustes = await db.operacionesInventario
      .where('tiendaId')
      .equals(tiendaId)
      .filter(o => o.syncStatus === 0)
      .count();

    const productos = await db.productos
      .where('tiendaId')
      .equals(tiendaId)
      .filter(p => p.syncStatus === 0)
      .count();

    if (ajustes || productos) {
      return resultado(
        'blocked', 0,
        'Existen productos o ajustes pendientes'
      );
    }

    ventas.sort((a, b) =>
      String(a.fecha).localeCompare(String(b.fecha)) ||
      String(a.id).localeCompare(String(b.id))
    );

    for (const venta of ventas) {
      if (!sesionValida()) {
        return resultado(
          'unauthorized', confirmadas, 'La sesion cambio'
        );
      }

      if (venta.usuarioId !== usuarioId) {
        return resultado(
          'blocked', confirmadas,
          'Venta pendiente de otro colaborador'
        );
      }

      const detalles = await db.ventasDetalle
        .where('ventaId')
        .equals(venta.id)
        .toArray();

      if (
        !detalles.length ||
        detalles.some(d => d.tiendaId !== tiendaId)
      ) {
        return resultado(
          'conflict', confirmadas, 'Detalles invalidos'
        );
      }

      const respuesta = await fetch(
        apiUrl('/api/v1/sincronizar-ventas'),
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({ venta, detalles })
        }
      );

      if (!respuesta.ok) {
        return {
          status: respuesta.status === 409
            ? 'conflict' : 'error',
          count: confirmadas,
          httpStatus: respuesta.status,
          ventaId: venta.id,
          message: 'La venta permanece pendiente'
        };
      }

      const data = await respuesta.json();

      if (
        data.status !== 'confirmed' ||
        !Array.isArray(data.processedIds) ||
        !data.processedIds.includes(venta.id)
      ) {
        return resultado(
          'error', confirmadas,
          'Confirmacion invalida'
        );
      }

      if (!sesionValida()) {
        return resultado(
          'unauthorized', confirmadas, 'La sesion cambio'
        );
      }

      await db.transaction('rw', db.ventas, async () => {
        const actual = await db.ventas.get(venta.id);

        if (
          actual?.tiendaId !== tiendaId ||
          actual?.usuarioId !== usuarioId
        ) {
          throw new Error('Venta local invalida');
        }

        await db.ventas.update(venta.id, {
          syncStatus: 1,
          sincronizadoEn: new Date().toISOString()
        });
      });

      confirmadas++;
    }

    return resultado(
      'success', confirmadas,
      'Ventas confirmadas por D1'
    );

  } catch (error) {
    console.error('Error sincronizando ventas:', error);

    return resultado(
      'error', confirmadas,
      'Las ventas no confirmadas siguen pendientes'
    );
  } finally {
    ejecutando = false;
  }
}
