
import { requireSyncAuth } from '../../lib/syncAuth.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireSyncAuth(request, env);
  if (auth.error) return auth.error;

  if (auth.user.role !== 'admin') {
    return Response.json(
      { error: 'Acceso no autorizado' },
      { status: 403 }
    );
  }

  const tiendaId = auth.user.tienda_id;

  if (!tiendaId) {
    return Response.json(
      { error: 'Tienda invalida' },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  const cursor = url.searchParams.get('cursor') || '';

  if (cursor && !/^[a-zA-Z0-9_-]{1,100}$/.test(cursor)) {
    return Response.json(
      { error: 'Cursor invalido' },
      { status: 400 }
    );
  }

  try {
    const { results: filas } = await env.DB.prepare(`
      WITH pagina AS (
        SELECT id, fecha, total, usuarioId,
               clienteNombre, tienda_id, sincronizadoEn
        FROM ventas
        WHERE tienda_id = ? AND id > ?
        ORDER BY id
        LIMIT 25
      )
      SELECT
        v.id AS ventaId,
        v.fecha,
        v.total,
        v.usuarioId,
        v.clienteNombre,
        v.tienda_id,
        v.sincronizadoEn,
        u.nombre AS usuarioNombre,
        d.id AS detalleId,
        d.productoId,
        d.cantidad,
        d.precioUnitario,
        p.nombre AS productoNombre
      FROM pagina v
      LEFT JOIN usuarios u
        ON u.id = v.usuarioId
        AND u.tienda_id = v.tienda_id
      LEFT JOIN ventas_detalle d
        ON d.ventaId = v.id
        AND d.tienda_id = v.tienda_id
      LEFT JOIN productos p
        ON p.id = d.productoId
        AND p.tienda_id = v.tienda_id
      ORDER BY v.id, d.id
    `).bind(tiendaId, cursor).all();

    const mapa = new Map();

    for (const r of filas) {
      if (!mapa.has(r.ventaId)) {
        mapa.set(r.ventaId, {
          id: r.ventaId,
          tiendaId: r.tienda_id,
          fecha: r.fecha,
          total: r.total,
          usuarioId: r.usuarioId,
          usuarioNombre: r.usuarioNombre || 'Vendedor',
          clienteNombre: r.clienteNombre || 'Cliente General',
          sincronizadoEn: r.sincronizadoEn,
          syncStatus: 1,
          detalles: []
        });
      }

      if (r.detalleId) {
        mapa.get(r.ventaId).detalles.push({
          id: r.detalleId,
          ventaId: r.ventaId,
          tiendaId: r.tienda_id,
          productoId: r.productoId,
          nombre: r.productoNombre || 'Producto',
          cantidad: r.cantidad,
          precioUnitario: r.precioUnitario
        });
      }
    }

    const ventas = [...mapa.values()];

    return Response.json({
      ventas,
      siguiente: ventas.length === 25
        ? ventas[ventas.length - 1].id
        : null
    }, {
      headers: { 'Cache-Control': 'no-store' }
    });

  } catch (error) {
    console.error('Error consultando ventas:', error);

    return Response.json(
      { error: 'No se pudo consultar el historial' },
      { status: 500 }
    );
  }
}
