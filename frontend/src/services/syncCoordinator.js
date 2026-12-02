
import { db } from '../db/db.js';
import { apiUrl, permiteSincronizacion } from '../config/api.js';
import { loadEncryptedSession } from '../utils/cryptoStorage.js';
import { descargarProductos } from './syncPull.js';
import { descargarVentas } from './syncVentasPull.js';
import { descargarMovimientos } from './syncMovimientosPull.js';

let ejecutando = false;

export async function sincronizarCola(online) {
  let count = 0;
  let productos = 0;

  const resultado = (status, message) => ({
    status,
    count,
    message,
    sincronizados: productos,
    ok: ['success', 'idle'].includes(status)
  });

  if (ejecutando) {
    return resultado('busy', 'Sincronizacion en curso');
  }

  if (!permiteSincronizacion()) {
    return resultado('disabled', 'Entorno no autorizado');
  }

  if (!online || !navigator.onLine) {
    return resultado('offline', 'Sin conexion');
  }

  const sesion = loadEncryptedSession();
  const token = sesion?.token;
  const tiendaId = sesion?.user?.tienda_id;
  const usuarioId = sesion?.user?.id;
  const role = sesion?.user?.role;

  if (!token || !tiendaId || !usuarioId) {
    return resultado('unauthorized', 'Sesion invalida');
  }

  const verificarSesion = () => {
    const actual = loadEncryptedSession();

    if (
      actual?.token !== token ||
      actual?.user?.tienda_id !== tiendaId ||
      actual?.user?.id !== usuarioId ||
      actual?.user?.role !== role
    ) {
      throw new Error('La sesion cambio');
    }
  };

  const peticion = async (ruta, datos) => {
    verificarSesion();

    const res = await fetch(apiUrl(ruta), {
      method: datos ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      ...(datos ? { body: JSON.stringify(datos) } : {})
    });

    if (!res.ok) {
      const error = new Error(`Servidor HTTP ${res.status}`);
      error.httpStatus = res.status;
      throw error;
    }

    const respuesta = await res.json();
    verificarSesion();
    return respuesta;
  };

  const pendientes = tabla => tabla
    .where('tiendaId')
    .equals(tiendaId)
    .filter(r => r.syncStatus === 0)
    .toArray();

  ejecutando = true;

  try {
    const catalogo = await peticion('/api/v1/productos');

    if (!Array.isArray(catalogo)) {
      throw new Error('Catalogo remoto invalido');
    }

    const remotos = new Map(
      catalogo.map(p => [p.id, p])
    );

    const locales = await pendientes(db.productos);

    const campos = [
      'nombre', 'codigoBarras', 'precio',
      'categoria', 'stockMinimo'
    ];

    for (const p of locales) {
      verificarSesion();

      const remoto = remotos.get(p.id);

      if (remoto) {
        if (campos.some(c => p[c] !== remoto[c])) {
          return resultado(
            'conflict',
            'Diferencias en catalogo: ' + p.nombre
          );
        }

        continue;
      }

      if (!['admin', 'almacen'].includes(role)) {
        return resultado(
          'blocked',
          'Un administrador debe registrar los productos'
        );
      }

      if (
        !Number.isSafeInteger(p.stockInicial) ||
        p.stockInicial < 0 ||
        p.stockInicial > 1000000
      ) {
        throw new Error('Stock inicial invalido: ' + p.nombre);
      }

      await peticion('/api/v1/productos', {
        id: p.id,
        nombre: p.nombre,
        codigoBarras: p.codigoBarras,
        precio: p.precio,
        categoria: p.categoria,
        stockMinimo: p.stockMinimo,
        stock: p.stockInicial
      });

      remotos.set(p.id, p);
      productos++;
    }

    const ventas = await pendientes(db.ventas);
    const ajustes = await pendientes(db.operacionesInventario);

    const cola = [
      ...ventas.map(v => ({
        tipo: 'venta',
        registro: v
      })),
      ...ajustes.map(a => ({
        tipo: 'ajuste',
        registro: a
      }))
    ];

    if (cola.some(o =>
      !Number.isFinite(Date.parse(o.registro.fecha))
    )) {
      throw new Error('Fecha invalida en operaciones pendientes');
    }

    cola.sort((a, b) =>
      Date.parse(a.registro.fecha) -
      Date.parse(b.registro.fecha) ||
      a.registro.id.localeCompare(b.registro.id)
    );

    for (const entrada of cola) {
      verificarSesion();

      const r = entrada.registro;
      let tabla;
      let respuesta;

      if (entrada.tipo === 'venta') {
        if (
          !['admin', 'vendedor'].includes(role) ||
          r.usuarioId !== usuarioId
        ) {
          return resultado(
            'blocked',
            'Debe sincronizar el vendedor original'
          );
        }

        const detalles = await db.ventasDetalle
          .where('ventaId')
          .equals(r.id)
          .toArray();

        if (
          !detalles.length ||
          detalles.some(d =>
            d.tiendaId !== tiendaId ||
            !remotos.has(d.productoId)
          )
        ) {
          throw new Error('Detalles de venta invalidos');
        }

        tabla = db.ventas;

        respuesta = await peticion(
          '/api/v1/sincronizar-ventas',
          { venta: r, detalles }
        );
      } else {
        if (!['admin', 'almacen'].includes(role)) {
          return resultado(
            'blocked',
            'Se requiere permiso de inventario'
          );
        }

        if (!remotos.has(r.productoId)) {
          throw new Error('Producto no registrado en D1');
        }

        tabla = db.operacionesInventario;

        respuesta = await peticion(
          '/api/v1/operaciones-inventario',
          {
            id: r.id,
            productoId: r.productoId,
            tipo: r.tipo,
            cantidad: r.cantidad,
            stockAnterior: r.stockAnterior,
            stockNuevo: r.stockNuevo,
            motivo: r.motivo,
            fecha: r.fecha
          }
        );
      }

      if (
        respuesta.status !== 'confirmed' ||
        !Array.isArray(respuesta.processedIds) ||
        !respuesta.processedIds.includes(r.id)
      ) {
        throw new Error('D1 no confirmo la operacion');
      }

      verificarSesion();

      await db.transaction('rw', tabla, async () => {
        verificarSesion();

        const actual = await tabla.get(r.id);

        if (!actual || actual.tiendaId !== tiendaId) {
          throw new Error('Registro local invalido');
        }

        await tabla.update(r.id, {
          syncStatus: 1,
          sincronizadoEn: new Date().toISOString()
        });
      });

      count++;
    }

    await db.transaction(
      'rw',
      db.productos,
      db.operacionesInventario,
      async () => {
        verificarSesion();

        for (const p of locales) {
          const actual = await db.productos.get(p.id);
          const remoto = remotos.get(p.id);

          if (
            !actual ||
            !remoto ||
            actual.tiendaId !== tiendaId ||
            campos.some(c => actual[c] !== remoto[c])
          ) {
            continue;
          }

          const ajustesPendientes = await db.operacionesInventario
            .where('productoId')
            .equals(p.id)
            .filter(o =>
              o.tiendaId === tiendaId &&
              o.syncStatus === 0
            )
            .count();

          if (!ajustesPendientes) {
            await db.productos.update(p.id, {
              syncStatus: 1
            });
          }
        }
      }
    );
const descarga = await descargarProductos(
  tiendaId, peticion, verificarSesion
);

const historial = role === 'admin'
  ? await descargarVentas(
      tiendaId, peticion, verificarSesion
    )
  : { ventasDescargadas: 0 };

const movimientos = ['admin', 'almacen'].includes(role)
  ? await descargarMovimientos(
      tiendaId, peticion, verificarSesion
    )
  : { movimientosDescargados: 0 };
return {
  ...resultado(
    'success',
    'Operaciones confirmadas por D1'
  ),
  ...descarga,
  ...historial,
  ...movimientos
};
  } catch (error) {
    console.error('Error de sincronizacion:', error);

    return {
      ...resultado(
        error.httpStatus === 409 ? 'conflict' : 'error',
        error.message
      ),
      httpStatus: error.httpStatus
    };
  } finally {
    ejecutando = false;
  }
}
