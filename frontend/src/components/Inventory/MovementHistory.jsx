
import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db.js';

export default function MovementHistory({
  tiendaId, productos = []
}) {
  const [busqueda, setBusqueda] = useState('');
  const [tipo, setTipo] = useState('');
  const [limite, setLimite] = useState(25);

  const operaciones = useLiveQuery(
    () => tiendaId
      ? db.operacionesInventario
          .where('tiendaId')
          .equals(tiendaId)
          .toArray()
      : [],
    [tiendaId]
  ) ?? [];

  const catalogo = new Map(
    productos.map(p => [p.id, p.nombre])
  );

  const filtradas = operaciones
    .filter(op => {
      const nombre = catalogo.get(op.productoId)
        || op.productoId;

      const texto = [
        nombre, op.motivo, op.id
      ].join(' ').toLowerCase();

      return (!tipo || op.tipo === tipo) &&
        texto.includes(busqueda.toLowerCase());
    })
    .sort((a, b) =>
      new Date(b.fecha) - new Date(a.fecha)
    );

  if (!tiendaId) return null;

  return (
    <section className="corporate-panel"
      style={{ padding: 20, marginTop: 20 }}>

      <h3>Historial de ajustes de inventario</h3>

      <p style={{
        color: 'var(--text-muted)',
        fontSize: '0.85rem',
        margin: '8px 0 16px'
      }}>
        Entradas y salidas de almacen
        registradas en esta tienda.
      </p>

      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 12,
        marginBottom: 16
      }}>
        <input
          className="input-field"
          placeholder="Buscar producto o motivo"
          value={busqueda}
          style={{ flex: 1, minWidth: 180 }}
          onChange={e => {
            setBusqueda(e.target.value);
            setLimite(25);
          }}
        />

        <select
          className="input-field"
          value={tipo}
          onChange={e => {
            setTipo(e.target.value);
            setLimite(25);
          }}
        >
          <option value="">Todos los ajustes</option>
          <option value="ENTRADA">Entradas</option>
          <option value="SALIDA">Salidas</option>
        </select>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: '0.85rem'
        }}>
          <thead>
            <tr style={{
              textAlign: 'left',
              borderBottom: '1px solid #cbd5e1'
            }}>
              {[
                'Fecha', 'Producto', 'Tipo',
                'Cantidad', 'Anterior', 'Nuevo',
                'Motivo', 'Estado'
              ].map(h => (
                <th key={h} style={{ padding: 12 }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {filtradas.slice(0, limite).map(op => (
              <tr key={op.id} style={{
                borderBottom: '1px solid #e2e8f0'
              }}>
                <td style={{ padding: 12 }}>
                  {new Date(op.fecha)
                    .toLocaleString('es-MX')}
                </td>

                <td style={{ padding: 12 }}>
                  {catalogo.get(op.productoId)
                    || op.productoId}
                </td>

                <td style={{ padding: 12 }}>
                  <span className={
                    op.tipo === 'ENTRADA'
                      ? 'badge badge-online'
                      : 'badge badge-offline'
                  }>
                    {op.tipo}
                  </span>
                </td>

                <td style={{
                  padding: 12,
                  fontWeight: 600,
                  color: op.tipo === 'ENTRADA'
                    ? '#059669' : '#dc2626'
                }}>
                  {op.tipo === 'ENTRADA' ? '+' : '-'}
                  {op.cantidad}
                </td>

                <td style={{ padding: 12 }}>
                  {op.stockAnterior}
                </td>

                <td style={{ padding: 12 }}>
                  {op.stockNuevo}
                </td>

                <td style={{ padding: 12 }}>
                  {op.motivo}
                </td>

                <td style={{ padding: 12 }}>
                  <span className={
                    op.syncStatus === 1
                      ? 'badge badge-online'
                      : 'badge badge-warning'
                  }>
                    {op.syncStatus === 1
                      ? 'Confirmado'
                      : 'Pendiente'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {!filtradas.length && (
          <p style={{
            padding: 24,
            textAlign: 'center'
          }}>
            No hay ajustes registrados.
          </p>
        )}
      </div>

      {filtradas.length > limite && (
        <button
          className="btn btn-secondary"
          style={{ marginTop: 16 }}
          onClick={() => setLimite(n => n + 25)}
        >
          Mostrar mas movimientos
        </button>
      )}
    </section>
  );
}
