
export async function onRequestGet() {
  const fecha = new Date().toISOString();

  return new Response(`
    <!DOCTYPE html>
    <html lang="es-MX">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Inventarios POS - SSR</title>
      <style>
        body {
          font-family: system-ui, sans-serif;
          background: #f1f5f9;
          color: #0f172a;
          padding: 24px;
        }
        main {
          max-width: 700px;
          margin: 40px auto;
          background: white;
          padding: 32px;
          border-radius: 12px;
        }
        a {
          display: inline-block;
          padding: 12px 24px;
          background: #0f172a;
          color: white;
          text-decoration: none;
          border-radius: 8px;
        }
      </style>
    </head>
    <body>
      <main>
        <h1>Inventarios POS</h1>
        <h2>Renderizado SSR</h2>
        <p>Sistema de inventarios y punto de venta.</p>
        <p>Fecha del servidor: ${fecha}</p>
        <p>Esta pagina se genera directamente en Cloudflare.</p>
        <p>Arquitectura hibrida CSR + SSR.</p>
        <a href="/">Abrir Inventarios</a>
      </main>
    </body>
    </html>
  `, {
    headers: {
      'Content-Type': 'text/html; charset=UTF-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"
    }
  });
}
