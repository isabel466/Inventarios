
import {
  validPrice,
  validStock,
  validText
} from '../../functions/lib/productValidation.js';

import { sincronizarCola } from './syncCoordinator.js';

import {
  registrarBackgroundSync
} from './backgroundSyncClient.js';

import { db } from '../db/db.js';

import {
  loadEncryptedSession
} from '../utils/cryptoStorage.js';

// Estado de red para simulacion desde la interfaz.
// null = conexion real, true = online, false = offline.
let simulatedNetworkStatus = null;

export function setSimulatedNetworkStatus(status) {
  simulatedNetworkStatus = status;
}

export function getIsOnline() {
  if (simulatedNetworkStatus !== null) {
    return simulatedNetworkStatus;
  }

  return navigator.onLine;
}

/**
 * Notificacion de existencias bajas.
 */
export function triggerLowStockNotification(producto) {
  if (
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    new Notification('Alerta de Stock Bajo', {
      body: `El producto "${producto.nombre}" tiene solo ${producto.stock} unidades disponibles.`,
      icon: '/icon-192.png',
      badge: '/icon-192.png'
    });
  }
}

/**
 * Registrar una venta local en IndexedDB.
 *
 * Cada venta, detalle y movimiento pertenece a una tienda.
 * syncStatus = 0: pendiente de sincronizacion.
 * syncStatus = 1: confirmada por el servidor.
 *
 * Background Sync se registra despues de confirmar
 * la transaccion local.
 */
export async function registrarVentaLocal(
  itemsVenta,
  totalVenta,
  usuario,
  clienteNombre = 'Cliente General',
  tiendaId
) {
  const sesion = loadEncryptedSession();

  const sesionValida = () => {
    const actual = loadEncryptedSession();

    return (
      !!sesion?.token &&
      actual?.token === sesion.token &&
      actual?.user?.id === usuario?.id &&
      actual?.user?.tienda_id === tiendaId &&
      ['admin', 'vendedor'].includes(actual?.user?.role)
    );
  };

  if (
    !tiendaId ||
    !usuario?.id ||
    usuario.tienda_id !== tiendaId ||
    !sesionValida()
  ) {
    throw new Error('Sesion no autorizada para vender.');
  }

  if (
    !Array.isArray(itemsVenta) ||
    !itemsVenta.length ||
    itemsVenta.length > 100 ||
    !validText(clienteNombre, 200) ||
    typeof totalVenta !== 'number' ||
    !Number.isFinite(totalVenta) ||
    totalVenta < 0 ||
    Number(totalVenta.toFixed(2)) !== totalVenta ||
    !Number.isSafeInteger(
      Math.round(totalVenta * 100)
    )
  ) {
    throw new Error('Datos de venta invalidos.');
  }

  const ventaId = crypto.randomUUID();
  const fecha = new Date().toISOString();
  const alertas = [];

  const resultado = await db.transaction(
    'rw',
    db.ventas,
    db.ventasDetalle,
    db.productos,
    db.movimientos,

    async () => {
      if (!sesionValida()) {
        throw new Error('La sesion cambio.');
      }

      const agrupados = new Map();

      for (const item of itemsVenta) {
        if (
          !item ||
          typeof item.productoId !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,100}$/.test(item.productoId) ||
          !validStock(item.cantidad) ||
          item.cantidad === 0 ||
          !validPrice(item.precio)
        ) {
          throw new Error('Carrito invalido.');
        }

        const previo = agrupados.get(item.productoId);

        const cantidad =
          (previo?.cantidad ?? 0) + item.cantidad;

        if (
          !validStock(cantidad) ||
          (previo && previo.precio !== item.precio)
        ) {
          throw new Error(
            'Cantidad o precio inconsistente.'
          );
        }

        agrupados.set(item.productoId, {
          cantidad,
          precio: item.precio
        });
      }

      const detalles = [];
      const cambios = [];

      let centavos = 0;

      for (const [productoId, item] of agrupados) {
        const p = await db.productos.get(productoId);

        if (
          !p ||
          p.tiendaId !== tiendaId ||
          !validStock(p.stock) ||
          p.stock < item.cantidad
        ) {
          throw new Error(
            'Existencias insuficientes o producto invalido.'
          );
        }

        if (
          !validPrice(p.precio) ||
          p.precio !== item.precio
        ) {
          throw new Error(
            'El precio cambio. Retira el producto del carrito y agregalo nuevamente.'
          );
        }

        const subtotal =
          Math.round(p.precio * 100) * item.cantidad;

        if (
          !Number.isSafeInteger(subtotal) ||
          !Number.isSafeInteger(centavos + subtotal)
        ) {
          throw new Error('Total fuera de rango.');
        }

        centavos += subtotal;

        detalles.push({
          id: crypto.randomUUID(),
          tiendaId,
          ventaId,
          productoId,
          nombre: p.nombre,
          cantidad: item.cantidad,
          precioUnitario: p.precio
        });

        cambios.push({
          producto: p,
          cantidad: item.cantidad
        });
      }

      if (
        centavos !== Math.round(totalVenta * 100)
      ) {
        throw new Error(
          'El total cambio. Revisa el carrito.'
        );
      }

      if (!sesionValida()) {
        throw new Error('La sesion cambio.');
      }

      const venta = {
        id: ventaId,
        tiendaId,
        fecha,
        total: centavos / 100,
        syncStatus: 0,
        usuarioId: usuario.id,
        usuarioNombre: sesion.user.nombre || 'Vendedor',
        clienteNombre: clienteNombre.trim()
      };

      await db.ventas.add(venta);
      await db.ventasDetalle.bulkAdd(detalles);

      for (const { producto, cantidad } of cambios) {
        const stock = producto.stock - cantidad;

        await db.productos.update(producto.id, {
          stock
        });

        await db.movimientos.add({
          id: crypto.randomUUID(),
          tiendaId,
          productoId: producto.id,
          tipo: 'SALIDA',
          cantidad,
          fecha,
          motivo: `Venta POS #${ventaId.slice(0, 8)}`
        });

        if (stock <= producto.stockMinimo) {
          alertas.push({
            ...producto,
            stock
          });
        }
      }

      if (!sesionValida()) {
        throw new Error('La sesion cambio.');
      }

      return {
        success: true,
        ventaId,
        syncStatus: 0,
        venta,
        detalles
      };
    }
  );

  // La transaccion local ya fue confirmada.
  for (const p of alertas) {
    try {
      triggerLowStockNotification(p);
    } catch {
      // No revertir una venta confirmada localmente.
    }
  }

  // Registrar una tarea de Background Sync.
  // Un fallo en el registro no elimina la venta local.
  try {
    if (sesionValida()) {
      await registrarBackgroundSync();
    }
  } catch (error) {
    console.warn(
      'No se pudo programar Background Sync:',
      error.name
    );
  }

  return resultado;
}

/**
 * Sincronizar la cola de operaciones pendientes.
 *
 * No modificar syncStatus hasta recibir
 * confirmacion real del servidor.
 */
export async function sincronizarVentasPendientes() {
  return sincronizarCola(getIsOnline());
}

/**
 * Escuchar cambios de conexion.
 */
export function initSyncListeners(onStatusChange) {
  const handleOnline = async () => {
    console.log('Conexion restablecida.');

    if (onStatusChange) {
      onStatusChange(true);
    }

    // El coordinador procesa la cola de operaciones
    // y utiliza el bloqueo compartido de sincronizacion.
    try {
      const resultado =
        await sincronizarVentasPendientes();

      console.log(
        'Sincronizacion automatica:',
        resultado
      );
    } catch (error) {
      console.error(
        'Error sincronizando operaciones pendientes:',
        error
      );
    }
  };

  const handleOffline = () => {
    console.log(
      'Sin conexion. Los datos permanecen en IndexedDB.'
    );

    if (onStatusChange) {
      onStatusChange(false);
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}

/**
 * Solicitar sincronizacion de operaciones de inventario.
 */
export async function sincronizarOperacionesInventario() {
  return sincronizarCola(getIsOnline());
}

/**
 * Solicitar sincronizacion de productos pendientes.
 */
export async function sincronizarProductosPendientes() {
  return sincronizarCola(getIsOnline());
}
