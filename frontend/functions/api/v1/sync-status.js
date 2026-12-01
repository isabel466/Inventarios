import { requireAuth } from '../../lib/auth.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);
  if (auth.error) return auth.error;

  if (auth.user.role !== 'admin') {
    return Response.json(
      { error: 'Permiso denegado' },
      { status: 403 }
    );
  }

  try {
    const tiendaId = auth.user.tienda_id;

    const ventas = await env.DB.prepare(`
      SELECT COUNT(*) AS total
      FROM ventas WHERE tienda_id = ?
    `).bind(tiendaId).first();

    const productos = await env.DB.prepare(`
      SELECT COUNT(*) AS total
      FROM productos WHERE tienda_id = ?
    `).bind(tiendaId).first();

    return Response.json({
      serverOnline: true,
      databaseType: 'Cloudflare D1',
      totalVentasServidor: ventas.total,
      productosTotal: productos.total
    });
  } catch {
    return Response.json(
      { error: 'Error consultando servidor' },
      { status: 500 }
    );
  }
}
