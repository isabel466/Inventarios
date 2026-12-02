
import React, { useState } from 'react';
import TicketModal from '../Ticket/TicketModal.jsx';
import { exportarVentasCSV } from '../../services/exportService.js';

export default function SalesHistory({
  ventas = [], detalles = []
}) {
  const [busqueda, setBusqueda] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [seleccionada, setSeleccionada] = useState(null);
  const [limite, setLimite] = useState(25);

  const moneda = valor => new Intl.NumberFormat(
    'es-MX', {
      style: 'currency',
      currency: 'MXN'
    }
  ).format(valor);

  const fechaLocal = fecha => {
    const d = new Date(fecha);
    if (!Number.isFinite(d.getTime())) return '';
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0')
    ].join('-');
  };

  const filtradas = ventas.filter(v => {
    const texto = [
      v.id, v.clienteNombre,
      v.usuarioNombre, v.usuarioId
    ].join(' ').toLowerCase();

    const fecha = fechaLocal(v.fecha);

    return texto.includes(busqueda.toLowerCase()) &&
      (!desde || fecha >= desde) &&
      (!hasta || fecha <= hasta);
  }).sort((a, b) =>
    new Date(b.fecha) - new Date(a.fecha)
  );

  const total = filtradas.reduce(
    (acc, v) => acc + Math.round(v.total * 100), 0
  ) / 100;

  const ids = new Set(filtradas.map(v => v.id));

  const detallesFiltrados = detalles.filter(
    d => ids.has(d.ventaId)
  );

  return (
    <section className="corporate-panel"
      style={{ padding: 20 }}>

      <h3>Historial de ventas</h3>

      <div style={{
        display: 'flex',
        gap: 12,
        flexWrap: 'wrap',
        margin: '16px 0'
      }}>
        <input
          className="input-field"
          placeholder="Buscar folio, cliente o vendedor"
          value={busqueda}
          onChange={e => {
            setBusqueda(e.target.value);
            setLimite(25);
          }}
          style={{ flex: 1, minWidth: 180 }}
        />

        <label>
          Desde
          <input type="date"
            className="input-field"
            value={desde}
            onChange={e => {
              setDesde(e.target.value);
              setLimite(25);
            }}
          />
        </label>

        <label>
          Hasta
          <input type="date"
            className="input-field"
            value={hasta}
            onChange={e => {
              setHasta(e.target.value);
              setLimite(25);
            }}
          />
        </label>

        <button className="btn btn-secondary"
          onClick={() => {
            setBusqueda('');
            setDesde('');
            setHasta('');
            setLimite(25);
          }}>
          Limpiar filtros
        </button>
      </div>

      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 12,
        marginBottom: 16
      }}>
        <strong>
          {filtradas.length} ventas | {moneda(total)}
        </strong>

        <button className="btn btn-secondary"
          disabled={!filtradas.length}
          onClick={() => exportarVentasCSV(
            filtradas, detallesFiltrados
          )}>
          Exportar resultados
        </button>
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
                'Folio', 'Fecha', 'Cliente',
                'Vendedor', 'Total', 'Estado',
                'Ticket'
              ].map(h => (
                <th key={h} style={{ padding: 12 }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {filtradas.slice(0, limite).map(v => (
              <tr key={v.id} style={{
                borderBottom: '1px solid #e2e8f0'
              }}>
                <td style={{ padding: 12 }}>
                  {v.id.slice(0, 8)}
                </td>
                <td style={{ padding: 12 }}>
                  {new Date(v.fecha).toLocaleString('es-MX')}
                </td>
                <td style={{ padding: 12 }}>
                  {v.clienteNombre || 'General'}
                </td>
                <td style={{ padding: 12 }}>
                  {v.usuarioNombre || 'Vendedor'}
                </td>
                <td style={{ padding: 12 }}>
                  <strong>{moneda(v.total)}</strong>
                </td>
                <td style={{ padding: 12 }}>
                  <span className={
                    v.syncStatus === 1
                      ? 'badge badge-online'
                      : 'badge badge-warning'
                  }>
                    {v.syncStatus === 1
                      ? 'Confirmada' : 'Pendiente'}
                  </span>
                </td>
                <td style={{ padding: 12 }}>
                  <button
                    className="btn btn-secondary"
                    disabled={!detalles.some(d =>
                      d.ventaId === v.id &&
                      d.tiendaId === v.tiendaId
                    )}
                    onClick={() => setSeleccionada(v)}
                  >
                    Ver ticket
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {!filtradas.length && (
          <p style={{
            padding: 30,
            textAlign: 'center'
          }}>
            No hay ventas para los filtros seleccionados.
          </p>
        )}
      </div>

      {filtradas.length > limite && (
        <button className="btn btn-secondary"
          style={{ marginTop: 16 }}
          onClick={() => setLimite(n => n + 25)}>
          Mostrar mas ventas
        </button>
      )}

      {seleccionada && (
        <TicketModal
          venta={seleccionada}
          detalles={detalles.filter(d =>
            d.ventaId === seleccionada.id &&
            d.tiendaId === seleccionada.tiendaId
          )}
          onClose={() => setSeleccionada(null)}
        />
      )}
    </section>
  );
}
