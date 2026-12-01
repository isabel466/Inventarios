const allowedOrigins = new Set([
  'https://localhost',
  'https://inventarios-b60.pages.dev'
]);

export async function onRequest(context) {
  const { request } = context;
  const origin = request.headers.get('Origin');

  const allowed = origin && (
    allowedOrigins.has(origin) ||
    origin === new URL(request.url).origin
  );

  if (origin && !allowed) {
    return Response.json(
      { error: 'Origen no autorizado' },
      { status: 403 }
    );
  }

  const headers = new Headers();

  headers.set('Vary', 'Origin');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');

  if (allowed) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );
    headers.set(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type'
    );
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers
    });
  }

  const response = await context.next();
  const result = new Response(response.body, response);

  headers.forEach((value, key) => {
    result.headers.set(key, value);
  });

  return result;
}
