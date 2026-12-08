
import { db } from '../db/db.js';

export async function descargarMovimientos(
  tiendaId, peticion, verificarSesion
) {
  let cursor = '';
  let descargados = 0;

  const idValido = v =>
    typeof v === 'string' &&
    /^[a-zA-Z0-9_-]{1,100}$/.test(v);

  const stockValido = v =>
    Number.isSafeInteger(v) &&
    v >= 0 && v <= 1000000;

  do {
    await verificarSesion();

    const datos = await peticion(
      '/api/v1/operaciones-inventario?cursor=' +
      encodeURIComponent(cursor)
    );

    if (!Array.isArray(datos.operaciones) ||
        datos.operaciones.length > 100) {
      throw new Error('Historial de inventario invalido');
    }

    const siguiente = datos.siguiente;

    if (siguiente !== null && (
      !idValido(siguiente) ||
      siguiente <= cursor ||
      siguiente !== datos.operaciones.at(-1)?.id
    )) {
      throw new Error('Paginacion invalida');
    }

    await db.transaction(
      'rw',
      db.operacionesInventario, db.backgroundSync,
      async () => {
        await verificarSesion();

        for (const op of datos.operaciones) {
          if (
            op.tiendaId !== tiendaId ||
            !idValido(op.id) ||
            !idValido(op.productoId) ||
            !['ENTRADA', 'SALIDA'].includes(op.tipo) ||
            !Number.isSafeInteger(op.cantidad) ||
            op.cantidad <= 0 ||
            op.cantidad > 1000000 ||
            !stockValido(op.stockAnterior) ||
            !stockValido(op.stockNuevo) ||
            typeof op.motivo !== 'string' ||
            !op.motivo.trim() ||
            op.motivo.length > 250 ||
            typeof op.fecha !== 'string' ||
            !Number.isFinite(Date.parse(op.fecha))
          ) {
            throw new Error('Movimiento remoto invalido');
          }

          const esperado = op.stockAnterior +
            (op.tipo === 'ENTRADA'
              ? op.cantidad : -op.cantidad);

          if (esperado !== op.stockNuevo) {
            throw new Error('Movimiento inconsistente');
          }

          const existente =
            await db.operacionesInventario.get(op.id);

          if (existente) {
            if (existente.tiendaId !== tiendaId) {
              throw new Error('Conflicto de tienda');
            }

            const campos = [
              'productoId', 'tipo', 'cantidad',
              'stockAnterior', 'stockNuevo',
              'motivo', 'fecha'
            ];

            if (campos.some(c =>
              existente[c] !== op[c]
            )) {
              throw new Error('Conflicto de movimiento');
            }

            // No sobrescribir operaciones locales.
            continue;
          }

          await db.operacionesInventario.add({
            id: op.id,
            tiendaId,
            productoId: op.productoId,
            tipo: op.tipo,
            cantidad: op.cantidad,
            stockAnterior: op.stockAnterior,
            stockNuevo: op.stockNuevo,
            motivo: op.motivo,
            fecha: op.fecha,
            syncStatus: 1
          });

          descargados++;
        }

        await verificarSesion();
      }
    );

    cursor = siguiente;

  } while (cursor);

  return {
    movimientosDescargados: descargados
  };
}
