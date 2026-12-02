
import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';

export default function SalesCharts({
  ventas = [],
  detalles = [],
  productos = []
}) {
  const ingresos = new Map();
  const vendidos = new Map();

  for (const v of ventas) {
    const fecha = new Date(v.fecha);

    if (!Number.isFinite(fecha.getTime())) continue;
    if (!Number.isFinite(v.total)) continue;

    const dia = [
      fecha.getFullYear(),
      String(fecha.getMonth() + 1).padStart(2, '0'),
      String(fecha.getDate()).padStart(2, '0')
    ].join('-');

    ingresos.set(
      dia,
      (ingresos.get(dia) || 0) +
      Math.round(v.total * 100)
    );
  }

  const idsVentas = new Set(ventas.map(v => v.id));
  const catalogo = new Map(
    productos.map(p => [p.id, p.nombre])
  );

  for (const d of detalles) {
    if (!idsVentas.has(d.ventaId)) continue;
    if (!Number.isSafeInteger(d.cantidad)) continue;
    if (d.cantidad <= 0) continue;

    const anterior = vendidos.get(d.productoId);

    vendidos.set(d.productoId, {
      id: d.productoId,
      nombre: d.nombre ||
        catalogo.get(d.productoId) || 'Producto',
      cantidad: (anterior?.cantidad || 0) + d.cantidad
    });
  }

  const datosIngresos = [...ingresos.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30)
    .map(([fecha, centavos]) => ({
      fecha,
      ingresos: centavos / 100
    }));

  const datosProductos = [...vendidos.values()]
    .sort((a, b) => b.cantidad - a.cantidad)
    .slice(0, 10);

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns:
        'repeat(auto-fit, minmax(min(100%, 350px), 1fr))',
      gap: 20
    }}>
      <section className="corporate-panel"
        style={{ padding: 20, minWidth: 0 }}>

        <h3>Ingresos por dia</h3>

        <p style={{
          fontSize: '0.8rem',
          color: 'var(--text-muted)',
          marginBottom: 16
        }}>
          Ultimos 30 dias con ventas registradas
        </p>

        {datosIngresos.length ? (
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={datosIngresos}>
              <CartesianGrid strokeDasharray="3 3"
                vertical={false} />
              <XAxis dataKey="fecha"
                tickFormatter={v => v.slice(5)}
                fontSize={11} />
              <YAxis fontSize={11}
                tickFormatter={v => `$${v}`} />
              <Tooltip formatter={v => [
                `$${Number(v).toFixed(2)}`,
                'Ingresos'
              ]} />
              <Bar dataKey="ingresos"
                fill="#0f172a"
                radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p>No hay ventas registradas.</p>
        )}
      </section>

      <section className="corporate-panel"
        style={{ padding: 20, minWidth: 0 }}>

        <h3>Productos mas vendidos</h3>

        <p style={{
          fontSize: '0.8rem',
          color: 'var(--text-muted)',
          marginBottom: 16
        }}>
          Top 10 por unidades vendidas
        </p>

        {datosProductos.length ? (
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={datosProductos}
              layout="vertical">
              <CartesianGrid strokeDasharray="3 3"
                horizontal={false} />
              <XAxis type="number"
                allowDecimals={false} />
              <YAxis type="category"
                dataKey="nombre"
                width={100}
                fontSize={11} />
              <Tooltip formatter={v => [
                v, 'Unidades vendidas'
              ]} />
              <Bar dataKey="cantidad"
                fill="#059669"
                radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p>No hay productos vendidos.</p>
        )}
      </section>
    </div>
  );
}
