
import { requireSyncAuth } from '../../lib/syncAuth.js';
import { validateMovement, validStock } from '../../lib/productValidation.js';
import { readLimitedJson } from '../../lib/requestValidation.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireSyncAuth(request, env);

  if (auth.error) return auth.error;

  if (!['admin', 'almacen'].includes(auth.user.role)) {
    return Response.json(
      { error: 'No tienes permiso para ajustar inventario' },
      { status: 403 }
    );
  }

  const tiendaId = auth.user.tienda_id;

  if (!tiendaId) {
    return Response.json(
      { error: 'Usuario sin tienda asignada' },
      { status: 403 }
    );
  }

  // Validar JSON y limitar el tamaño de la solicitud.
  const parsed = await readLimitedJson(request);

  if (!parsed.ok) {
    return Response.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const data = parsed.data;
  const validationError = validateMovement(data);

  if (validationError) {
    return Response.json(
      { error: validationError },
      { status: 400 }
    );
  }

  const {
    id,
    productoId,
    tipo,
    cantidad,
    stockAnterior
  } = data;

  // Validar identificadores y existencias anteriores.
  if (
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(id) ||
    typeof productoId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(productoId) ||
    !validStock(stockAnterior)
  ) {
    return Response.json(
      { error: 'Datos de operacion invalidos' },
      { status: 400 }
    );
  }

  const delta =
    tipo === 'ENTRADA' ? cantidad : -cantidad;

  const stockNuevo = stockAnterior + delta;

  // Impedir existencias negativas o superiores al limite.
  if (!validStock(stockNuevo)) {
    return Response.json(
      { error: 'El ajuste produciria un stock invalido' },
      { status: 400 }
    );
  }

  if (
    data.stockNuevo !== undefined &&
    data.stockNuevo !== stockNuevo
  ) {
    return Response.json(
      { error: 'El stock nuevo no coincide con la operacion' },
      { status: 400 }
    );
  }

  const motivo = data.motivo.trim();

  // Exigir una fecha ISO valida en UTC.
  if (
    typeof data.fecha !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(data.fecha) ||
    !Number.isFinite(Date.parse(data.fecha)) ||
    new Date(data.fecha).toISOString() !== data.fecha
  ) {
    return Response.json(
      { error: 'Fecha de movimiento invalida' },
      { status: 400 }
    );
  }

  const fecha = data.fecha;

  // Tolerancia de cinco minutos entre relojes.
  if (Date.parse(fecha) > Date.now() + 300000) {
    return Response.json(
      { error: 'La fecha del movimiento no puede estar en el futuro' },
      { status: 400 }
    );
  }

  // Verificar todos los datos de una operacion reenviada.
  const esMismaOperacion = (registro) =>
    registro &&
    registro.tienda_id === tiendaId &&
    registro.producto_id === productoId &&
    registro.tipo === tipo &&
    registro.cantidad === cantidad &&
    registro.stock_anterior === stockAnterior &&
    registro.stock_nuevo === stockNuevo &&
    registro.motivo === motivo &&
    registro.fecha === fecha;

  const buscarExistente = async () => {
    return env.DB.prepare(`
      SELECT
        id,
        tienda_id,
        producto_id,
        tipo,
        cantidad,
        stock_anterior,
        stock_nuevo,
        motivo,
        fecha
      FROM operaciones_inventario
      WHERE id = ?
    `).bind(id).first();
  };

  try {
    const existente = await buscarExistente();

    if (existente) {
      if (!esMismaOperacion(existente)) {
        return Response.json(
          { error: 'El ID pertenece a otra operacion' },
          { status: 409 }
        );
      }

      return Response.json({
        status: 'confirmed',
        processedIds: [id],
        alreadyProcessed: true,
        stockNuevo: existente.stock_nuevo
      });
    }

    // IMPORTANTE:
    // El trigger de D1 valida las existencias y aplica
    // el cambio automaticamente al insertar.
    // No realizar un UPDATE adicional.

    await env.DB.prepare(`
      INSERT INTO operaciones_inventario (
        id,
        tienda_id,
        producto_id,
        tipo,
        cantidad,
        stock_anterior,
        stock_nuevo,
        motivo,
        fecha
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      tiendaId,
      productoId,
      tipo,
      cantidad,
      stockAnterior,
      stockNuevo,
      motivo,
      fecha
    ).run();

    return Response.json({
      status: 'confirmed',
      processedIds: [id],
      stockNuevo
    });

  } catch (error) {

    // Comprobar si otra solicitud simultanea
    // ya confirmo esta misma operacion.
    try {
      const existente = await buscarExistente();

      if (existente) {
        if (!esMismaOperacion(existente)) {
          return Response.json(
            { error: 'El ID pertenece a otra operacion' },
            { status: 409 }
          );
        }

        return Response.json({
          status: 'confirmed',
          processedIds: [id],
          alreadyProcessed: true,
          stockNuevo: existente.stock_nuevo
        });
      }

    } catch {
      console.error('Error verificando operacion existente');

      return Response.json(
        { error: 'No se pudo verificar la operacion' },
        { status: 503 }
      );
    }

    const mensaje = String(error?.message ?? '');

    if (
      mensaje.includes('STOCK_CONFLICT') ||
      mensaje.includes('STOCK_UPDATE_FAILED')
    ) {
      return Response.json(
        {
          error:
            'Conflicto de inventario. ' +
            'Consulta el stock actualizado antes de reintentar.'
        },
        { status: 409 }
      );
    }

    console.error('Error interno procesando ajuste');

    return Response.json(
      { error: 'No se pudo confirmar el ajuste de inventario' },
      { status: 500 }
    );
  }
}


export async function onRequestGet({ request, env }) {
  const auth = await requireSyncAuth(request, env);

  if (auth.error) return auth.error;

  if (!['admin', 'almacen'].includes(auth.user.role)) {
    return Response.json(
      { error: 'Acceso no autorizado' },
      { status: 403 }
    );
  }

  const tiendaId = auth.user.tienda_id;

  if (!tiendaId) {
    return Response.json(
      { error: 'Usuario sin tienda asignada' },
      { status: 403 }
    );
  }

  const cursor = new URL(request.url)
    .searchParams.get('cursor') ?? '';

  if (!/^[a-zA-Z0-9_-]{0,100}$/.test(cursor)) {
    return Response.json(
      { error: 'Cursor invalido' },
      { status: 400 }
    );
  }

  try {
    const { results } = await env.DB.prepare(`
      SELECT
        id,
        tienda_id AS tiendaId,
        producto_id AS productoId,
        tipo,
        cantidad,
        stock_anterior AS stockAnterior,
        stock_nuevo AS stockNuevo,
        motivo,
        fecha,
        1 AS syncStatus
      FROM operaciones_inventario
      WHERE tienda_id = ? AND id > ?
      ORDER BY id
      LIMIT 100
    `).bind(tiendaId, cursor).all();

    return Response.json({
      operaciones: results,
      siguiente: results.length === 100
        ? results[results.length - 1].id
        : null
    }, {
      headers: {
        'Cache-Control': 'no-store'
      }
    });

  } catch {
    return Response.json(
      { error: 'No se pudo consultar el historial' },
      { status: 500 }
    );
  }
}
