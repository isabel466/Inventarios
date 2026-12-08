
import { SignJWT } from 'jose';
import { requireAuth } from '../../../lib/auth.js';
import {
  checkBackgroundSyncLimit
} from '../../../lib/loginLimit.js';

const ORIGENES_AUTORIZADOS = new Set([
  'https://inventarios-test.pages.dev',
  'https://inventarios-b60.pages.dev'
]);
const DURACION_MAXIMA = 3600;

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;

  // Exclusivamente en el entorno academico.
  if (
!ORIGENES_AUTORIZADOS.has(origin) ||    request.headers.get('Origin') !== origin
  ) {
    return Response.json(
      { error: 'Origen no autorizado' },
      { status: 403 }
    );
  }

  const auth = await requireAuth(request, env);

  if (auth.error) {
    return auth.error;
  }

  const { user, sessionInfo } = auth;

  // Limitar la generacion excesiva de autorizaciones.
  const limite = await checkBackgroundSyncLimit(
    env,
    request,
    user.id
  );

  if (!limite.allowed) {
    return Response.json(
      {
        error: 'Demasiadas solicitudes de autorizacion',
        retryAfter: limite.retryAfter
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(limite.retryAfter),
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  const ahora = Math.floor(Date.now() / 1000);

// Limpieza limitada de autorizaciones expiradas.
if (Math.random() < 0.02) {
  try {
    await env.DB.prepare(`
      DELETE FROM background_sync_authorizations
      WHERE id IN (
        SELECT id
        FROM background_sync_authorizations
        WHERE expira_en <= ?
        ORDER BY expira_en
        LIMIT 100
      )
      AND expira_en <= ?
    `).bind(ahora, ahora).run();

  } catch {
    console.error(
      'Error de limpieza de autorizaciones expiradas'
    );
  }
}


// Limpieza limitada de autorizaciones expiradas.
if (Math.random() < 0.02) {
  try {
    await env.DB.prepare(`
      DELETE FROM background_sync_authorizations
      WHERE id IN (
        SELECT id
        FROM background_sync_authorizations
        WHERE expira_en <= ?
        ORDER BY expira_en
        LIMIT 100
      )
      AND expira_en <= ?
    `).bind(ahora, ahora).run();

  } catch {
    console.error(
      'Error de limpieza de autorizaciones expiradas'
    );
  }
}


  if (
    !Number.isSafeInteger(sessionInfo?.version) ||
    !Number.isSafeInteger(sessionInfo?.expiresAt) ||
    sessionInfo.expiresAt <= ahora
  ) {
    return Response.json(
      { error: 'Sesion invalida o expirada' },
      { status: 401 }
    );
  }

  // Verificar nuevamente la version de sesion
  // y los permisos actuales.
  const record = await env.DB.prepare(`
    SELECT session_version, role
    FROM usuarios
    WHERE id = ? AND tienda_id = ?
  `).bind(
    user.id,
    user.tienda_id
  ).first();

  if (
    !record ||
    record.session_version !== sessionInfo.version ||
    record.role !== user.role
  ) {
    return Response.json(
      { error: 'Sesion modificada o revocada' },
      { status: 401 }
    );
  }

  // La autorizacion nunca puede superar la
  // expiracion del JWT principal.
  const expiraEn = Math.min(
    ahora + DURACION_MAXIMA,
    sessionInfo.expiresAt
  );

  const duracion = expiraEn - ahora;

  const authorizationId = crypto.randomUUID();

  const token = await new SignJWT({
    scope: 'background-sync',
    tienda_id: user.tienda_id,
    role: user.role,
    sv: sessionInfo.version
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setAudience('inventarios-background-sync')
    .setIssuer(origin)
    .setJti(authorizationId)
    .setIssuedAt(ahora)
    .setExpirationTime(expiraEn)
    .sign(
      new TextEncoder().encode(
        'background-sync:' + env.JWT_SECRET
      )
    );

  // Registrar la autorizacion solamente si
  // la sesion y el rol siguen siendo validos.
  const resultado = await env.DB.prepare(`
    INSERT INTO background_sync_authorizations (
      id,
      usuario_id,
      tienda_id,
      session_version,
      creado_en,
      expira_en
    )
    SELECT ?, id, tienda_id, session_version, ?, ?
    FROM usuarios
    WHERE id = ?
      AND tienda_id = ?
      AND session_version = ?
      AND role = ?
  `).bind(
    authorizationId,
    ahora,
    expiraEn,
    user.id,
    user.tienda_id,
    sessionInfo.version,
    user.role
  ).run();

  if (resultado.meta?.changes !== 1) {
    return Response.json(
      { error: 'No se pudo autorizar la sincronizacion' },
      { status: 401 }
    );
  }

  const vigenciaRestante =
    expiraEn - Math.floor(Date.now() / 1000);

  if (vigenciaRestante <= 0) {
    return Response.json(
      { error: 'Sesion expirada' },
      { status: 401 }
    );
  }

  return Response.json(
    {
      success: true,
      authorizationId,
      usuarioId: user.id,
      tiendaId: user.tienda_id,
      role: user.role,
      expiraEn
    },
    {
      headers: {
        'Cache-Control': 'no-store',
        'Set-Cookie':
          `__Host-inventarios-sync=${token}; ` +
          `Max-Age=${vigenciaRestante}; Path=/; ` +
          'HttpOnly; Secure; SameSite=Strict'
      }
    }
  );
}
