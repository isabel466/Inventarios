
import { jwtVerify } from 'jose';

export async function requireBackgroundSync(request, env) {
  const rechazar = (status = 401) => ({
    error: Response.json(
      { error: 'Autorizacion Background Sync invalida' },
      { status }
    )
  });

  const origin = new URL(request.url).origin;

const requestOrigin = request.headers.get('Origin');
const fetchSite = request.headers.get('Sec-Fetch-Site');

if (
![
  'https://inventarios-test.pages.dev',
  'https://inventarios-b60.pages.dev'
].includes(origin) ||  fetchSite !== 'same-origin' ||
  (
    requestOrigin !== origin &&
    !(request.method === 'GET' && requestOrigin === null)
  )
) {
  return rechazar(403);
}

  if (!env.DB || !env.JWT_SECRET ||
      env.JWT_SECRET.length < 32) {
    return rechazar(503);
  }

  const cookie = request.headers.get('Cookie') || '';

  const token = cookie
    .split(';')
    .map(c => c.trim())
    .find(c => c.startsWith('__Host-inventarios-sync='))
    ?.slice('__Host-inventarios-sync='.length);

  if (!token) return rechazar();

  try {
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(
        'background-sync:' + env.JWT_SECRET
      ),
      {
        algorithms: ['HS256'],
        audience: 'inventarios-background-sync',
        issuer: origin,
        requiredClaims: ['sub', 'iat', 'exp', 'jti']
      }
    );

    if (
      payload.scope !== 'background-sync' ||
      !Number.isSafeInteger(payload.sv) ||
      request.headers.get('X-Sync-Authorization') !==
        payload.jti
    ) {
      return rechazar();
    }

    const user = await env.DB.prepare(`
      SELECT id, nombre, role, tienda_id, session_version
      FROM usuarios
      WHERE id = ?
    `).bind(payload.sub).first();

    if (
      !user ||
      user.tienda_id !== payload.tienda_id ||
      user.role !== payload.role ||
      user.session_version !== payload.sv ||
      !['admin', 'vendedor', 'almacen'].includes(user.role)
    ) {
      return rechazar(403);
    }

    const autorizacion = await env.DB.prepare(`
  SELECT id
  FROM background_sync_authorizations
  WHERE id = ?
    AND usuario_id = ?
    AND tienda_id = ?
    AND session_version = ?
    AND revocado_en IS NULL
    AND expira_en > ?
`).bind(
  payload.jti,
  user.id,
  user.tienda_id,
  user.session_version,
  Math.floor(Date.now() / 1000)
).first();

if (!autorizacion) {
  return rechazar(401);
}

    delete user.session_version;

    return {
      user,
      authorizationId: payload.jti,
      expiraEn: payload.exp
    };

  } catch {
    return rechazar();
  }
}
