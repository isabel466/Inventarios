
import { db } from '../db/db.js';

export async function descargarVentas(
  tiendaId, peticion, verificarSesion
) {
  let cursor = '';
  let descargadas = 0;

  do {
    await verificarSesion();

    const datos = await peticion(
      '/api/v1/ventas?cursor=' + encodeURIComponent(cursor)
    );

    if (!Array.isArray(datos.ventas)) {
      throw new Error('Historial remoto invalido');
    }

    await db.transaction(
      'rw',
      db.ventas,
      db.ventasDetalle, db.backgroundSync,
      async () => {
        await verificarSesion();

        for (const registro of datos.ventas) {
          const { detalles, ...venta } = registro;

          if (
            venta.tiendaId !== tiendaId ||
            !venta.id ||
            !Number.isFinite(venta.total) ||
            venta.total < 0 ||
            !Array.isArray(detalles) ||
            detalles.length === 0 ||
            detalles.some(d =>
              d.tiendaId !== tiendaId ||
              d.ventaId !== venta.id ||
              !d.id ||
              !Number.isSafeInteger(d.cantidad) ||
              d.cantidad <= 0 ||
              !Number.isFinite(d.precioUnitario) ||
              d.precioUnitario < 0
            )
          ) {
            throw new Error('Venta remota invalida');
          }

          const existente = await db.ventas.get(venta.id);

          if (existente) {
            if (existente.tiendaId !== tiendaId) {
              throw new Error('Conflicto de tienda');
            }

            // Conservar las ventas locales existentes.
            continue;
          }

          for (const d of detalles) {
            if (await db.ventasDetalle.get(d.id)) {
              throw new Error('Conflicto de detalle');
            }
          }

          await db.ventas.add({
            ...venta,
            syncStatus: 1
          });

          await db.ventasDetalle.bulkAdd(detalles);

          descargadas++;
        }

        await verificarSesion();
      }
    );

    const siguiente = datos.siguiente;

    if (
      siguiente !== null &&
      (typeof siguiente !== 'string' || siguiente <= cursor)
    ) {
      throw new Error('Paginacion invalida');
    }

    cursor = siguiente;

  } while (cursor);

  return { ventasDescargadas: descargadas };
}
