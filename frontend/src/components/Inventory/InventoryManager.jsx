import { apiUrl, permiteSincronizacion } from '../../config/api.js';
import React, { useState, useRef } from 'react';
import { validateProduct, validateMovement, validStock, MAX_STOCK, MAX_PRICE } from '../../../functions/lib/productValidation.js';
import { loadEncryptedSession } from '../../utils/cryptoStorage.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db.js';
import { triggerLowStockNotification } from '../../services/syncService.js';
import { exportarInventarioCSV } from '../../services/exportService.js';
import BarcodeLabelModal from './BarcodeLabelModal.jsx';
import MovementHistory from './MovementHistory.jsx';
import {
  Package,
  Plus,
  ArrowUpRight,
  ArrowDownLeft,
  AlertTriangle,
  Search,
  CheckCircle2,
  Boxes,
  Layers,
  X,
  FileSpreadsheet,
  Trash2,
  Tag
} from 'lucide-react';

export default function InventoryManager() {
  const { tiendaId, user, token, isAuthenticated } = useAuth();
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const canWrite = Boolean(isAuthenticated && tiendaId && ['admin', 'almacen'].includes(user?.role));
  const sessionMatches = () => {
    const session = loadEncryptedSession();
    return canWrite && session?.token === token &&
      session?.user?.id === user?.id && session?.user?.tienda_id === tiendaId &&
      ['admin', 'almacen'].includes(session?.user?.role);
  };

  // Los registros anteriores sin tiendaId quedan intactos pero no se muestran.
  const productos = useLiveQuery(
    () => tiendaId
      ? db.productos.where('tiendaId').equals(tiendaId).toArray()
      : [],
    [tiendaId]
  ) ?? [];

  const movimientos = useLiveQuery(
    () => tiendaId
      ? db.movimientos.where('tiendaId').equals(tiendaId)
          .sortBy('fecha').then(items => items.reverse().slice(0, 15))
      : [],
    [tiendaId]
  ) ?? [];

  const [searchTerm, setSearchTerm] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showMovementModal, setShowMovementModal] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [labelProduct, setLabelProduct] = useState(null);

  // Form para nuevo producto
  const [newProd, setNewProd] = useState({
    nombre: '',
    codigoBarras: '',
    categoria: 'Bebidas',
    precio: '',
    stock: '',
    stockMinimo: ''
  });

  // Form para ajuste de stock
  const [movForm, setMovForm] = useState({
    tipo: 'ENTRADA',
    cantidad: '',
    motivo: 'Compra de proveedor'
  });

  const handleAddProduct = async (e) => {
    e.preventDefault();
    if (busyRef.current) return;
    if (!sessionMatches()) {
      window.alert('Sesion o permisos de inventario invalidos.');
      return;
    }
    if (![newProd.stock, newProd.stockMinimo, newProd.precio].every(v => v.trim() !== '')) {
      window.alert('Completa precio y cantidades.');
      return;
    }
    const id = crypto.randomUUID();
    const stock = Number(newProd.stock);
    const productoObj = {
      id, tiendaId, syncStatus: 0,
      nombre: newProd.nombre.trim(),
      codigoBarras: newProd.codigoBarras.trim() || `INT-${id}`,
      categoria: newProd.categoria,
      precio: Number(newProd.precio),
      stock, stockInicial: stock,
      stockMinimo: Number(newProd.stockMinimo)
    };
    const validationError = validateProduct({ ...productoObj,
      nombre: newProd.nombre,
      codigoBarras: newProd.codigoBarras === '' ? productoObj.codigoBarras : newProd.codigoBarras
    });
    if (validationError) {
      window.alert(validationError);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await db.transaction('rw', db.productos, db.movimientos, async () => {
        if (!sessionMatches()) throw new Error('Sesion modificada.');
        const duplicado = await db.productos.where('tiendaId').equals(tiendaId)
          .filter(p => p.codigoBarras === productoObj.codigoBarras).first();
        if (duplicado) throw new Error('Esta tienda ya tiene ese codigo de barras.');
        if (!sessionMatches()) throw new Error('Sesion modificada.');
        await db.productos.add(productoObj);

        await db.movimientos.add({
          id: crypto.randomUUID(),
          tiendaId,
          productoId: id,
          tipo: 'ENTRADA',
          cantidad: stock,
          fecha: new Date().toISOString(),
          motivo: 'Inventario Inicial'
        });
      });

      // 2. Intentar registrar el producto en Cloudflare D1
      try {
        const sesion = loadEncryptedSession();

        if (
          navigator.onLine &&
          permiteSincronizacion() && sessionMatches() &&
          sesion?.token &&
          sesion?.user?.tienda_id === tiendaId
        ) {
          const respuesta = await fetch(apiUrl('/api/v1/productos'), {
            method: 'POST',
            signal: AbortSignal.timeout(20000),
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sesion.token}`
            },
            body: JSON.stringify({
              ...productoObj,
              stock: productoObj.stockInicial
            })
          });

          if (respuesta.ok && sessionMatches()) {
            await db.transaction(
              'rw',
              db.productos,
              db.operacionesInventario,
              async () => {
                const actual = await db.productos.get(id);

                const pendientes = await db.operacionesInventario
                  .where('productoId')
                  .equals(id)
                  .filter(o => o.syncStatus === 0)
                  .count();

                if (
                  sessionMatches() && actual &&
                  actual.tiendaId === tiendaId &&
                  actual.stock === productoObj.stockInicial &&
                  pendientes === 0
                ) {
                  await db.productos.update(id, {
                    syncStatus: 1
                  });
                }
              }
            );

            console.log('Producto registrado en D1');
          } else {
            console.warn(
              'Producto pendiente de sincronización:',
              respuesta.status
            );
            window.alert('Producto guardado localmente; sincronizacion pendiente (HTTP ' + respuesta.status + ').');
          }
        }
      } catch (syncError) {
        console.warn(
          'Producto guardado localmente, sincronización pendiente:',
          syncError
        );
      }

      // 3. Cerrar y limpiar el formulario
      setShowAddModal(false);

      setNewProd({
        nombre: '',
        codigoBarras: '',
        categoria: 'Bebidas',
        precio: '',
        stock: '',
        stockMinimo: ''
      });

    } catch (error) {
      console.error('Error guardando producto:', error);
      window.alert(error.message || 'No se pudo guardar el producto localmente.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };


  const handleStockMovement = async (e) => {
    e.preventDefault();
    if (busyRef.current) return;
    if (!sessionMatches() || !selectedProduct || selectedProduct.tiendaId !== tiendaId) {
      window.alert('Producto o tienda no válidos.');
      return;
    }

    const cantidadNum = Number(movForm.cantidad);
    const validationError = validateMovement({ ...movForm, cantidad: cantidadNum });
    if (validationError) {
      window.alert(validationError);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    let stockActualizado;
    try {
      await db.transaction(
        'rw',
        db.productos,
        db.movimientos,
        db.operacionesInventario,
        async () => {
        if (!sessionMatches()) throw new Error('Sesion modificada.');
        const productoActual = await db.productos.get(selectedProduct.id);
        if (!productoActual || productoActual.tiendaId !== tiendaId) {
          throw new Error('El producto no pertenece a la tienda actual.');
        }
        const nuevoStock = movForm.tipo === 'ENTRADA'
          ? productoActual.stock + cantidadNum
          : productoActual.stock - cantidadNum;
        if (!validStock(productoActual.stock) || !validStock(nuevoStock)) {
          throw new Error('Existencias insuficientes o fuera del limite permitido.');
        }
        if (!sessionMatches()) throw new Error('Sesion modificada.');
        await db.productos.update(productoActual.id, {
          stock: nuevoStock,
          syncStatus: 0
        });
        await db.operacionesInventario.add({
          id: crypto.randomUUID(),
          tiendaId,
          productoId: productoActual.id,
          tipo: movForm.tipo,
          cantidad: cantidadNum,
          stockAnterior: productoActual.stock,
          stockNuevo: nuevoStock,
          motivo: movForm.motivo.trim(),
          fecha: new Date().toISOString(),
          syncStatus: 0
        });
        await db.movimientos.add({
          id: crypto.randomUUID(),
          tiendaId,
          productoId: productoActual.id,
          tipo: movForm.tipo,
          cantidad: cantidadNum,
          fecha: new Date().toISOString(),
          motivo: movForm.motivo.trim()
        });
        stockActualizado = { ...productoActual, stock: nuevoStock };
      });
    } catch (error) {
      window.alert(error.message || 'No se pudo modificar el stock.');
      return;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }

    if (stockActualizado.stock <= stockActualizado.stockMinimo) {
      triggerLowStockNotification(stockActualizado);
    }
    setShowMovementModal(false);
    setSelectedProduct(null);
  };

  // Se deshabilita temporalmente para no perder eliminaciones offline ni
  // desincronizar el inventario local del inventario de D1.
  const handleEliminarProducto = () => {
    window.alert('La eliminación está temporalmente deshabilitada hasta implementar la cola de sincronización de productos.');
  };

  const filtered = productos.filter(p => p.nombre.toLowerCase().includes(searchTerm.toLowerCase()) || p.codigoBarras.includes(searchTerm));
  const lowStockCount = productos.filter(p => p.stock <= p.stockMinimo).length;
  const totalUnits = productos.reduce((acc, p) => acc + (p.stock || 0), 0);

  return (
    <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* HEADER & RESUMEN DE INVENTARIO */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
        <div className="corporate-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
            <span>Catálogo Registrado</span>
            <Boxes size={18} color="var(--text-muted)" />
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-main)', marginTop: '8px' }}>
            {productos.length}
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Productos activos en base local</span>
        </div>

        <div className="corporate-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
            <span>Unidades en Existencia</span>
            <Package size={18} color="var(--text-muted)" />
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-main)', marginTop: '8px' }}>
            {totalUnits}
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Stock acumulado en almacén</span>
        </div>

        <div className="corporate-card" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
            <span>Alertas de Stock Bajo</span>
            <AlertTriangle size={18} color="var(--accent-amber)" />
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: lowStockCount > 0 ? 'var(--accent-amber)' : 'var(--accent-emerald)', marginTop: '8px' }}>
            {lowStockCount}
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Por debajo del umbral mínimo</span>
        </div>
      </div>

      {/* ACCIONES Y TABLA DE PRODUCTOS */}
      <div className="corporate-panel" style={{ padding: '20px' }}>
        
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: '260px' }}>
            <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              className="input-field"
              placeholder="Filtrar por nombre o código de barras..."
              style={{ paddingLeft: '38px', height: '38px' }}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              className="btn btn-secondary"
              onClick={() => exportarInventarioCSV(filtered)}
              style={{ height: '38px', gap: '6px' }}
              title="Descargar tabla en formato CSV compatible con Microsoft Excel"
            >
              <FileSpreadsheet size={16} color="var(--accent-emerald)" />
              <span>Exportar Excel / CSV</span>
            </button>

            <button className="btn btn-primary" disabled={!canWrite || busy} onClick={() => setShowAddModal(true)} style={{ height: '38px' }}>
              <Plus size={16} />
              <span>Registrar Producto</span>
            </button>
          </div>
        </div>

        <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-subtle)', borderBottom: '1px solid var(--border-color)', color: 'var(--text-main)' }}>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Código</th>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Descripción</th>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Categoría</th>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Precio</th>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Stock Actual</th>                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Mínimo</th>
                <th style={{ padding: '10px 14px', fontWeight: 600, textAlign: 'right' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    No se encontraron productos en el inventario.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const isLow = p.stock <= p.stockMinimo;
                  const isOut = p.stock <= 0;
                  return (
                    <tr key={p.id} style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: '#ffffff' }}>
                      <td style={{ padding: '10px 14px', fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                        #{p.codigoBarras}
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 600, color: 'var(--text-main)' }}>
                        {p.nombre}
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--text-muted)' }}>                        <span className="badge badge-neutral">{p.categoria}</span>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 600, color: 'var(--text-main)' }}>
                        ${p.precio.toFixed(2)}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {isOut ? (
                          <span className="badge badge-offline">Agotado (0)</span>
                        ) : isLow ? (
                          <span className="badge badge-warning">
                            <AlertTriangle size={11} /> {p.stock} unidades
                          </span>
                        ) : (
                          <span className="badge badge-online">
                            {p.stock} unidades
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--text-muted)' }}>                        {p.stockMinimo}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '0.78rem', gap: '4px' }}
                            title="Generar e imprimir etiqueta de código de barras"
                            onClick={() => setLabelProduct(p)}
                          >
                            <Tag size={13} color="var(--accent-primary)" />
                            <span>Etiqueta</span>
                          </button>
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                            onClick={() => {
                              if (!canWrite || busy) return;
                              setSelectedProduct(p);
                              setShowMovementModal(true);
                            }}
                          >
                            Ajustar Stock
                          </button>
                          <button
                            className="btn"
                            style={{
                              padding: '4px 8px',
                              fontSize: '0.78rem',
                              color: 'var(--accent-rose)',
                              backgroundColor: 'var(--accent-rose-subtle)',
                              border: '1px solid var(--accent-rose-border)',
                              borderRadius: 'var(--radius-xs)'
                            }}
                            title="Eliminar producto"
                            onClick={() => handleEliminarProducto(p)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

      </div>

      {/* MODAL NUEVO PRODUCTO */}
      {canWrite && (
  <MovementHistory
    key={tiendaId}
    tiendaId={tiendaId}
    productos={productos}
  />
)}
      {showAddModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          zIndex: 1000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px'
        }}>
          <form style={{
            width: '100%',
            maxWidth: '480px',
            backgroundColor: '#ffffff',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-modal)'
          }} onSubmit={handleAddProduct}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-main)' }}>Registrar Nuevo Producto</h3>
              <button type="button" className="btn btn-secondary" style={{ padding: '4px 8px' }} disabled={busy} onClick={() => setShowAddModal(false)}>
                <X size={16} />
              </button>
            </div>
            
            <div style={{ padding: '20px' }}>
              <div className="input-group" style={{ marginBottom: '14px' }}>
                <label className="input-label">Descripción del Producto:</label>
                <input type="text" required maxLength={200} className="input-field" placeholder="Ej. Agua Mineral 600ml" disabled={busy} value={newProd.nombre} onChange={e => setNewProd({ ...newProd, nombre: e.target.value })} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div className="input-group">
                  <label className="input-label">Código de Barras:</label>
                  <input type="text" maxLength={150} className="input-field" placeholder="Autogenerado" disabled={busy} value={newProd.codigoBarras} onChange={e => setNewProd({ ...newProd, codigoBarras: e.target.value })} />
                </div>
                <div className="input-group">
                  <label className="input-label">Categoría:</label>
                  <select className="input-field" disabled={busy} value={newProd.categoria} onChange={e => setNewProd({ ...newProd, categoria: e.target.value })}>
                    <option value="Bebidas">Bebidas</option>
                    <option value="Alimentos">Alimentos</option>
                    <option value="Snacks">Snacks</option>
                    <option value="Limpieza">Limpieza</option>
                    <option value="General">General</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px', marginBottom: '10px' }}>
                <div className="input-group">
                  <label className="input-label">Precio ($):</label>
                  <input type="number" min="0" max={MAX_PRICE} step="0.01" required className="input-field" placeholder="0.00" disabled={busy} value={newProd.precio} onChange={e => setNewProd({ ...newProd, precio: e.target.value })} />
                </div>
                <div className="input-group">
                  <label className="input-label">Stock Inicial:</label>
                  <input type="number" min="0" max={MAX_STOCK} step="1" required className="input-field" placeholder="0" disabled={busy} value={newProd.stock} onChange={e => setNewProd({ ...newProd, stock: e.target.value })} />
                </div>
                <div className="input-group">
                  <label className="input-label">Stock Mínimo:</label>
                  <input type="number" min="0" max={MAX_STOCK} step="1" required className="input-field" placeholder="5" disabled={busy} value={newProd.stockMinimo} onChange={e => setNewProd({ ...newProd, stockMinimo: e.target.value })} />
                </div>
              </div>
            </div>

            <div style={{ padding: '14px 20px', backgroundColor: 'var(--bg-subtle)', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setShowAddModal(false)}>Cancelar</button>
              <button type="submit" disabled={busy || !canWrite} className="btn btn-primary">Guardar en Base Local</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL AJUSTE DE STOCK */}
      {showMovementModal && selectedProduct && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          zIndex: 1000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px'
        }}>
          <form style={{
            width: '100%',
            maxWidth: '440px',
            backgroundColor: '#ffffff',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-modal)'
          }} onSubmit={handleStockMovement}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-main)' }}>Ajuste de Stock</h3>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{selectedProduct.nombre} (Existencias: {selectedProduct.stock})</p>
              </div>
              <button type="button" className="btn btn-secondary" style={{ padding: '4px 8px' }} disabled={busy} onClick={() => setShowMovementModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '20px' }}>
              <div className="input-group" style={{ marginBottom: '14px' }}>
                <label className="input-label">Tipo de Movimiento:</label>
                <select className="input-field" disabled={busy} value={movForm.tipo} onChange={e => setMovForm({ ...movForm, tipo: e.target.value })}>
                  <option value="ENTRADA">Entrada de Almacén (+ Aumentar)</option>
                  <option value="SALIDA">Salida de Almacén (- Disminuir)</option>
                </select>
              </div>

              <div className="input-group" style={{ marginBottom: '14px' }}>
                <label className="input-label">Cantidad a modificar:</label>
                <input type="number" min="1" max={MAX_STOCK} step="1" required className="input-field" placeholder="1" disabled={busy} value={movForm.cantidad} onChange={e => setMovForm({ ...movForm, cantidad: e.target.value })} />
              </div>

              <div className="input-group" style={{ marginBottom: '10px' }}>
                <label className="input-label">Motivo o Referencia:</label>
                <input type="text" required maxLength={250} className="input-field" placeholder="Ej. Reabastecimiento de proveedor" disabled={busy} value={movForm.motivo} onChange={e => setMovForm({ ...movForm, motivo: e.target.value })} />
              </div>
            </div>

            <div style={{ padding: '14px 20px', backgroundColor: 'var(--bg-subtle)', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setShowMovementModal(false)}>Cancelar</button>
              <button type="submit" disabled={busy || !canWrite} className="btn btn-primary">Aplicar Movimiento</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL GENERADOR E IMPRESOR DE ETIQUETAS DE CÓDIGOS DE BARRAS */}
      {labelProduct && (
        <BarcodeLabelModal
          producto={labelProduct}
          onClose={() => setLabelProduct(null)}
        />
      )}

    </div>
  );
}