
function textoCSV(valor) {
  let texto = String(valor ?? '');

  if (/^[\s\uFEFF]*[=+\-@]/.test(texto) ||
      /^[\t\r\n]/.test(texto)) {
    texto = "'" + texto;
  }

  return '"' + texto.replace(/"/g, '""') + '"';
}

function moneda(valor) {
  return Number.isFinite(valor)
    ? valor.toFixed(2)
    : '';
}

function downloadCSV(headers, rows, filename) {
  const contenido = [
    headers.map(textoCSV).join(','),
    ...rows.map(row => row.join(','))
  ].join('\r\n');

  const blob = new Blob(
    ['\uFEFF' + contenido],
    { type: 'text/csv;charset=utf-8;' }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportarInventarioCSV(productos = []) {
  const headers = [
    'Codigo de Barras',
    'Producto',
    'Categoria',
    'Stock Actual',
    'Stock Minimo',
    'Precio Unitario ($)',
    'Valor Total ($)',
    'Estado'
  ];

  const rows = productos.map(p => [
    textoCSV(p.codigoBarras),
    textoCSV(p.nombre),
    textoCSV(p.categoria || 'General'),
    p.stock,
    p.stockMinimo,
    moneda(p.precio),
    moneda(p.stock * p.precio),
    textoCSV(
      p.stock <= 0 ? 'Agotado' :
      p.stock <= p.stockMinimo ? 'Stock Bajo' :
      'Normal'
    )
  ]);

  downloadCSV(
    headers,
    rows,
    `inventario_${new Date().toISOString().slice(0,10)}.csv`
  );
}

export function exportarVentasCSV(
  ventas = [], detalles = []
) {
  const headers = [
    'Folio',
    'Fecha',
    'Cliente',
    'Vendedor',
    'Total ($)',
    'Articulos',
    'Estado de sincronizacion'
  ];

  const cantidades = new Map();

  for (const d of detalles) {
    if (!Number.isSafeInteger(d.cantidad) ||
        d.cantidad <= 0) continue;

    cantidades.set(
      d.ventaId,
      (cantidades.get(d.ventaId) || 0) + d.cantidad
    );
  }

  const rows = ventas.map(v => [
    textoCSV(v.id),
    textoCSV(v.fecha),
    textoCSV(v.clienteNombre || 'Cliente General'),
    textoCSV(v.usuarioNombre || v.usuarioId),
    moneda(v.total),
    cantidades.get(v.id) ?? '',
    textoCSV(
      v.syncStatus === 1
        ? 'Sincronizado'
        : 'Pendiente'
    )
  ]);

  downloadCSV(
    headers,
    rows,
    `ventas_${new Date().toISOString().slice(0,10)}.csv`
  );
}
