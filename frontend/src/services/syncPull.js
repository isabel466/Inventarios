
import { db } from '../db/db.js';
import {
  validStock, validPrice, validText
} from '../../functions/lib/productValidation.js';

export async function descargarProductos(
  tiendaId, peticion, verificarSesion
) {
  const tablas = [
    db.productos,
    db.ventas,
    db.operacionesInventario
  ];

  const estadoLocal = async () => {
    const productos = await db.productos
      .where('tiendaId').equals(tiendaId).toArray();

    const ventas = await db.ventas
      .where('tiendaId').equals(tiendaId).toArray();

    const ajustes = await db.operacionesInventario
      .where('tiendaId').equals(tiendaId).toArray();

    return {
      pendiente: [...productos, ...ventas, ...ajustes]
        .some(r => r.syncStatus !== 1),
      firma: JSON.stringify([productos, ventas, ajustes])
    };
  };

  const antes = await db.transaction(
    'r', tablas, estadoLocal
  );

  if (antes.pendiente) {
    return { descargados: 0, omitido: true };
  }

  const catalogo = await peticion('/api/v1/productos');

  if (!Array.isArray(catalogo)) {
    throw new Error('Catalogo remoto invalido');
  }

  return db.transaction('rw', [...tablas, db.backgroundSync], async () => {
    await verificarSesion();

    const ahora = await estadoLocal();

    if (ahora.pendiente || ahora.firma !== antes.firma) {
      return { descargados: 0, omitido: true };
    }

    let descargados = 0;

    for (const p of catalogo) {
      if (
        p.tienda_id !== tiendaId ||
        typeof p.id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,100}$/.test(p.id) ||
        !validText(p.nombre, 200) ||
        !validText(p.codigoBarras, 150) ||
        !validText(p.categoria, 100) ||
        !validStock(p.stock) ||
        !validStock(p.stockMinimo) ||
        !validPrice(p.precio)
      ) {
        throw new Error('Producto remoto invalido');
      }

      const local = await db.productos.get(p.id);

      if (local && local.tiendaId !== tiendaId) {
        throw new Error('Conflicto de tienda');
      }

      const duplicado = await db.productos
        .where('codigoBarras')
        .equals(p.codigoBarras)
        .filter(x =>
          x.tiendaId === tiendaId && x.id !== p.id
        ).first();

      if (duplicado) {
        throw new Error('Conflicto de codigo de barras');
      }

      await db.productos.put({
        ...local,
        id: p.id,
        tiendaId,
        nombre: p.nombre,
        codigoBarras: p.codigoBarras,
        categoria: p.categoria,
        precio: p.precio,
        stock: p.stock,
        stockMinimo: p.stockMinimo,
        syncStatus: 1
      });

      descargados++;
    }

    await verificarSesion();

    return { descargados, omitido: false };
  });
}
