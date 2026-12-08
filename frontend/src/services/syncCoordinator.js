
import { db } from '../db/db.js';
import { descargarProductos } from './syncPull.js';
import { descargarVentas } from './syncVentasPull.js';
import { descargarMovimientos } from './syncMovimientosPull.js';
import { ejecutarConBloqueoSync } from './syncLock.js';

let ejecutando = false;

export async function sincronizarCola(online, opciones = {}) {
  return ejecutarConBloqueoSync(
    () => ejecutarCola(online, opciones),
    opciones.background === true ||
    opciones.requiereBloqueo === true
  );
}

async function ejecutarCola(online, opciones = {}) {
  let count = 0;
  let productos = 0;

  const esBackground = opciones.background === true;

  const resultado = (status, message) => ({
    status,
    count,
    message,
    sincronizados: productos,
    ok: ['success', 'idle'].includes(status)
  });

  if (ejecutando) {
    return resultado(
      'busy',
      'Sincronizacion en curso'
    );
  }

  ejecutando = true;

  try {
    // Evitar ejecutar dependencias del navegador
    // cuando se utiliza Background Sync.
    const config = esBackground
      ? null
      : await import('../config/api.js');

    const storage = esBackground
      ? null
      : await import('../utils/cryptoStorage.js');

    const apiUrl = config?.apiUrl;

    const permiteSincronizacion =
      opciones.permiteSincronizacion ??
      config?.permiteSincronizacion;

    const cargarSesion =
      opciones.cargarSesion ??
      storage?.loadEncryptedSession;

    if (
      typeof permiteSincronizacion !== 'function' ||
      !permiteSincronizacion()
    ) {
      return resultado(
        'disabled',
        'Entorno no autorizado'
      );
    }

    if (!online || !navigator.onLine) {
      return resultado(
        'offline',
        'Sin conexion'
      );
    }

    if (typeof cargarSesion !== 'function') {
      return resultado(
        'unauthorized',
        'Autenticacion no disponible'
      );
    }

    const sesion = await cargarSesion();

    const token = sesion?.token;
    const authorizationId = sesion?.authorizationId;
    const tiendaId = sesion?.user?.tienda_id;
    const usuarioId = sesion?.user?.id;
    const role = sesion?.user?.role;

    if (
      !tiendaId ||
      !usuarioId ||
      !['admin', 'vendedor', 'almacen'].includes(role) ||
      (esBackground ? !authorizationId : !token)
    ) {
      return resultado(
        'unauthorized',
        'Sesion invalida'
      );
    }

    // Verificar la identidad y vigencia de la sesion.
    const verificarSesion = async () => {
      const actual = await cargarSesion();

      if (
        (esBackground
          ? actual?.authorizationId !== authorizationId
          : actual?.token !== token) ||
        actual?.user?.tienda_id !== tiendaId ||
        actual?.user?.id !== usuarioId ||
        actual?.user?.role !== role
      ) {
        throw new Error('La sesion cambio');
      }
    };

    // REST API: autenticacion habitual o Background Sync.
    const peticion = async (ruta, datos) => {
      await verificarSesion();

      if (
        typeof ruta !== 'string' ||
        !ruta.startsWith('/api/v1/')
      ) {
        throw new Error('Ruta de API invalida');
      }

      const res = await fetch(
        esBackground ? ruta : apiUrl(ruta),
        {
          method: datos ? 'POST' : 'GET',

          credentials: esBackground
            ? 'same-origin'
            : 'omit',

          headers: {
            ...(esBackground
              ? {
                  'X-Sync-Authorization':
                    authorizationId
                }
              : {
                  Authorization: `Bearer ${token}`
                }),

            'Content-Type': 'application/json'
          },

          cache: 'no-store',
          redirect: 'error',

          signal: AbortSignal.timeout(20000),

          ...(datos
            ? { body: JSON.stringify(datos) }
            : {})
        }
      );

      if (!res.ok) {
        const error = new Error(
          `Servidor HTTP ${res.status}`
        );

        error.httpStatus = res.status;

        throw error;
      }

      const respuesta = await res.json();

      await verificarSesion();

      return respuesta;
    };

    // Consultar pendientes exclusivamente de la tienda.
    const pendientes = tabla => tabla
      .where('tiendaId')
      .equals(tiendaId)
      .filter(r => r.syncStatus === 0)
      .toArray();

    // Obtener catalogo remoto.
    const catalogo = await peticion(
      '/api/v1/productos'
    );

    if (!Array.isArray(catalogo)) {
      throw new Error('Catalogo remoto invalido');
    }

    const remotos = new Map(
      catalogo.map(p => [p.id, p])
    );

    const locales = await pendientes(db.productos);

    const campos = [
      'nombre',
      'codigoBarras',
      'precio',
      'categoria',
      'stockMinimo'
    ];

    // Sincronizar productos pendientes.
    for (const p of locales) {
      await verificarSesion();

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
        throw new Error(
          'Stock inicial invalido: ' + p.nombre
        );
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

    // Obtener ventas y ajustes pendientes.
    const ventas = await pendientes(db.ventas);

    const ajustes = await pendientes(
      db.operacionesInventario
    );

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

    if (
      cola.some(o =>
        !Number.isFinite(
          Date.parse(o.registro.fecha)
        )
      )
    ) {
      throw new Error(
        'Fecha invalida en operaciones pendientes'
      );
    }

    // Respetar el orden cronologico.
    cola.sort((a, b) =>
      Date.parse(a.registro.fecha) -
      Date.parse(b.registro.fecha) ||
      a.registro.id.localeCompare(b.registro.id)
    );

    // Procesar operaciones pendientes.
    for (const entrada of cola) {
      await verificarSesion();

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
          throw new Error(
            'Detalles de venta invalidos'
          );
        }

        tabla = db.ventas;

        respuesta = await peticion(
          '/api/v1/sincronizar-ventas',
          {
            venta: r,
            detalles
          }
        );

      } else {
        if (!['admin', 'almacen'].includes(role)) {
          return resultado(
            'blocked',
            'Se requiere permiso de inventario'
          );
        }

        if (!remotos.has(r.productoId)) {
          throw new Error(
            'Producto no registrado en D1'
          );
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

      // Exigir confirmacion real de D1.
      if (
        respuesta.status !== 'confirmed' ||
        !Array.isArray(respuesta.processedIds) ||
        !respuesta.processedIds.includes(r.id)
      ) {
        throw new Error(
          'D1 no confirmo la operacion'
        );
      }

      await verificarSesion();

      // Actualizar IndexedDB solo tras confirmacion.
      await db.transaction(
        'rw',
        tabla,
        db.backgroundSync,

        async () => {
          await verificarSesion();

          const actual = await tabla.get(r.id);

          if (
            !actual ||
            actual.tiendaId !== tiendaId
          ) {
            throw new Error(
              'Registro local invalido'
            );
          }

          await tabla.update(r.id, {
            syncStatus: 1,

            sincronizadoEn:
              new Date().toISOString()
          });
        }
      );

      count++;
    }

    // Confirmar productos sincronizados.
    await db.transaction(
      'rw',
      db.productos,
      db.operacionesInventario,
      db.backgroundSync,

      async () => {
        await verificarSesion();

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

          const ajustesPendientes =
            await db.operacionesInventario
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

    // Descargar catalogo actualizado.
    const descarga = await descargarProductos(
      tiendaId,
      peticion,
      verificarSesion
    );

    // Descargar historial segun permisos.
    const historial = role === 'admin'
      ? await descargarVentas(
          tiendaId,
          peticion,
          verificarSesion
        )
      : {
          ventasDescargadas: 0
        };

    const movimientos =
      ['admin', 'almacen'].includes(role)
        ? await descargarMovimientos(
            tiendaId,
            peticion,
            verificarSesion
          )
        : {
            movimientosDescargados: 0
          };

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
    console.error(
      'Error de sincronizacion:',
      error
    );

    let status = 'error';

    if (error.httpStatus === 409) {
      status = 'conflict';
    } else if (
      error.httpStatus === 401 ||
      error.httpStatus === 403
    ) {
      status = 'unauthorized';
    }

    return {
      ...resultado(
        status,
        error.message
      ),

      httpStatus: error.httpStatus
    };

  } finally {
    ejecutando = false;
  }
}
