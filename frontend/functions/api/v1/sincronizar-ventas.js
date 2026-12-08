import { requireSyncAuth } from '../../lib/syncAuth.js';
import { readLimitedJson } from '../../lib/requestValidation.js';
import { validPrice, validStock, validText } from '../../lib/productValidation.js';

const validId = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
const validDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v && Date.parse(v) <= Date.now() + 300000;
const validTotal = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && Number.isSafeInteger(Math.round(v * 100)) && Number(v.toFixed(2)) === v;

const dinero = (valor) => Math.round(valor * 100);

export async function onRequestPost({ request, env }) {
  const auth = await requireSyncAuth(request, env);
  if (auth.error) return auth.error;

  if (!['admin', 'vendedor'].includes(auth.user.role)) {
    return Response.json(
      { error: 'Sin permiso para sincronizar ventas' },
      { status: 403 }
    );
  }

  const parsed = await readLimitedJson(request, 65536);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: parsed.status });
  const { venta, detalles } = parsed.data;
  const tiendaId = auth.user.tienda_id;

  if (
    !tiendaId ||
    !venta ||
    !validId(venta.id) ||
    !validDate(venta.fecha) ||
    !validText(venta.clienteNombre, 200) ||
    !Array.isArray(detalles) ||
    detalles.length < 1 ||
    detalles.length > 100 ||
    !validTotal(venta.total) ||
    venta.tiendaId !== tiendaId ||
    venta.usuarioId !== auth.user.id
  ) {
    return Response.json(
      { error: 'Datos de venta inválidos' },
      { status: 400 }
    );
  }

  const ids = new Set();
  let totalCentavos = 0;

  for (const d of detalles) {
    if (
      !d ||
      !validId(d.id) ||
      ids.has(d.id) ||
      d.ventaId !== venta.id ||
      d.tiendaId !== tiendaId ||
      !validId(d.productoId) ||
      !validStock(d.cantidad) ||
      d.cantidad === 0 ||
      !validPrice(d.precioUnitario)
    ) {
      return Response.json(
        { error: 'Detalle de venta inválido' },
        { status: 400 }
      );
    }

    ids.add(d.id);
    const subtotalCentavos = dinero(d.precioUnitario) * d.cantidad;
    if (!Number.isSafeInteger(subtotalCentavos) || !Number.isSafeInteger(totalCentavos + subtotalCentavos)) {
      return Response.json({ error: 'Total fuera de rango' }, { status: 400 });
    }
    totalCentavos += subtotalCentavos;
  }

  if (
    !Number.isSafeInteger(totalCentavos) ||
    totalCentavos !== dinero(venta.total)
  ) {
    return Response.json(
      { error: 'El total no coincide con los detalles' },
      { status: 400 }
    );
  }

  const confirmarExistente = async () => {
    const existente = await env.DB.prepare(`
      SELECT id, fecha, total, usuarioId, clienteNombre, tienda_id
      FROM ventas WHERE id = ?
    `).bind(venta.id).first();

    if (!existente) return null;

    if (
      existente.tienda_id !== tiendaId ||
      existente.usuarioId !== auth.user.id ||
      existente.fecha !== venta.fecha ||
      dinero(existente.total) !== totalCentavos ||
      existente.clienteNombre !==
        venta.clienteNombre
    ) {
      return Response.json(
        { error: 'Conflicto: el folio pertenece a otra venta' },
        { status: 409 }
      );
    }

    const { results } = await env.DB.prepare(`
      SELECT id, ventaId, productoId, cantidad,
             precioUnitario, subtotal, tienda_id
      FROM ventas_detalle WHERE ventaId = ?
    `).bind(venta.id).all();

    const guardados = new Map(results.map(d => [d.id, d]));

    const coinciden =
      guardados.size === detalles.length &&
      detalles.every(d => {
        const g = guardados.get(d.id);
        return g &&
          g.ventaId === venta.id &&
          g.tienda_id === tiendaId &&
          g.productoId === d.productoId &&
          g.cantidad === d.cantidad &&
          dinero(g.precioUnitario) === dinero(d.precioUnitario) &&
          dinero(g.subtotal) ===
            dinero(d.precioUnitario) * d.cantidad;
      });

    if (!coinciden) {
      return Response.json(
        { error: 'Conflicto: detalles diferentes' },
        { status: 409 }
      );
    }

    return Response.json({
      status: 'confirmed',
      alreadyProcessed: true,
      processedIds: [venta.id]
    });
  };

  try {
    const anterior = await confirmarExistente();
    if (anterior) return anterior;

    const statements = [
      env.DB.prepare(`
        INSERT INTO ventas
          (id, fecha, total, usuarioId, clienteNombre, tienda_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(
        venta.id,
        venta.fecha,
        totalCentavos / 100,
        auth.user.id,
        venta.clienteNombre,
        tiendaId
      )
    ];

    for (const d of detalles) {
      const subtotal =
        dinero(d.precioUnitario) * d.cantidad / 100;

      statements.push(
        env.DB.prepare(`
          INSERT INTO ventas_detalle
            (id, ventaId, productoId, cantidad,
             precioUnitario, subtotal, tienda_id)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          d.id,
          venta.id,
          d.productoId,
          d.cantidad,
          dinero(d.precioUnitario) / 100,
          subtotal,
          tiendaId
        )
      );
    }

    await env.DB.batch(statements);

    return Response.json({
      status: 'confirmed',
      alreadyProcessed: false,
      processedIds: [venta.id]
    });

  } catch (error) {
    // Una petición concurrente podría haber registrado
    // el mismo folio. Comprobar antes de responder.
    try {
      const anterior = await confirmarExistente();
      if (anterior) return anterior;
    } catch (verificacionError) {
      console.error('Error verificando venta');
    }

    console.error('Error registrando venta en D1');

    return Response.json(
      {
        error: 'No se pudo confirmar la venta',
        processedIds: []
      },
      { status: 409 }
    );
  }
}
