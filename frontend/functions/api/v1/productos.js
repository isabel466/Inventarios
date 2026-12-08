
import { requireSyncAuth } from '../../lib/syncAuth.js';
import { validateProduct } from '../../lib/productValidation.js';
import { readLimitedJson } from '../../lib/requestValidation.js';

// GET: consultar productos de la tienda autenticada.
export async function onRequestGet({ request, env }) {
  const auth = await requireSyncAuth(request, env);

  if (auth.error) return auth.error;

  if (!auth.user.tienda_id) {
    return Response.json(
      { error: 'El usuario no tiene una tienda asignada' },
      { status: 403 }
    );
  }

  try {
    const { results } = await env.DB.prepare(`
      SELECT *
      FROM productos
      WHERE tienda_id = ?
      ORDER BY nombre ASC
    `).bind(auth.user.tienda_id).all();

    return Response.json(results ?? []);

  } catch {
    console.error('Error consultando productos');

    return Response.json(
      { error: 'No se pudieron obtener productos' },
      { status: 500 }
    );
  }
}

// POST: crear productos o actualizar datos descriptivos.
// El stock existente NO se sobrescribe.
export async function onRequestPost({ request, env }) {
  const auth = await requireSyncAuth(request, env);

  if (auth.error) return auth.error;

  if (!['admin', 'almacen'].includes(auth.user.role)) {
    return Response.json(
      { error: 'No tienes permisos para gestionar productos' },
      { status: 403 }
    );
  }

  const tiendaId = auth.user.tienda_id;

  if (!tiendaId) {
    return Response.json(
      { error: 'El usuario no tiene una tienda asignada' },
      { status: 403 }
    );
  }

  // Validar formato JSON y tamaño de la solicitud.
  const parsed = await readLimitedJson(request);

  if (!parsed.ok) {
    return Response.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  // Validar estrictamente los datos del producto.
  const data = parsed.data;
  const validationError = validateProduct(data);

  if (validationError) {
    return Response.json(
      { error: validationError },
      { status: 400 }
    );
  }

  const id = data.id;
  const codigoBarras = data.codigoBarras.trim();
  const nombre = data.nombre.trim();
  const categoria = data.categoria.trim();
  const stock = data.stock;
  const stockMinimo = data.stockMinimo;
  const precio = data.precio;

  try {
    // Conservar el ID generado localmente.
    // No modificar el stock de productos existentes.
    const resultado = await env.DB.prepare(`
      INSERT INTO productos (
        id,
        codigoBarras,
        nombre,
        stock,
        stockMinimo,
        precio,
        categoria,
        tienda_id
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)

      ON CONFLICT(id) DO UPDATE SET
        codigoBarras = excluded.codigoBarras,
        nombre = excluded.nombre,
        stockMinimo = excluded.stockMinimo,
        precio = excluded.precio,
        categoria = excluded.categoria,
        actualizado_en = CURRENT_TIMESTAMP

      WHERE productos.tienda_id = excluded.tienda_id
    `).bind(
      id,
      codigoBarras,
      nombre,
      stock,
      stockMinimo,
      precio,
      categoria,
      tiendaId
    ).run();

    if (resultado.meta?.changes !== 1) {
      return Response.json(
        {
          error:
            'No se pudo guardar el producto. ' +
            'Verifica su identificador y tienda.'
        },
        { status: 409 }
      );
    }

    const producto = await env.DB.prepare(`
      SELECT *
      FROM productos
      WHERE id = ?
        AND tienda_id = ?
    `).bind(id, tiendaId).first();

    if (!producto) {
      return Response.json(
        { error: 'Producto no disponible para esta tienda' },
        { status: 409 }
      );
    }

    return Response.json({
      message: 'Producto guardado correctamente',
      producto
    });

  } catch (error) {
    const mensaje = String(error?.message ?? '');

    if (
      mensaje.includes('UNIQUE constraint failed') ||
      mensaje.includes('PRIMARY KEY constraint failed')
    ) {
      return Response.json(
        {
          error:
            'Ya existe un producto con ese identificador ' +
            'o código de barras.'
        },
        { status: 409 }
      );
    }

    console.error('Error interno guardando producto');

    return Response.json(
      { error: 'No se pudo guardar el producto' },
      { status: 500 }
    );
  }
}
