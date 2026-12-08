
import { buildPushPayload } from '@block65/webcrypto-web-push';
import { requireAuth } from '../../../lib/auth.js';
import { readLimitedJson } from '../../../lib/requestValidation.js';
import { checkPushLimit } from '../../../lib/loginLimit.js';
export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env);

  if (auth.error) return auth.error;

  if (auth.user.role !== 'admin') {
    return Response.json(
      { error: 'Acceso no autorizado' },
      { status: 403 }
    );
  }
let etapa = 'inicio';
  try {
    etapa = 'limite';
    const limit = await checkPushLimit(
  env, request, auth.user.id
);

    if (!limit.allowed) {
      return Response.json(
        { error: 'Limite de solicitudes alcanzado' },
        { status: 429 }
      );
    }
    etapa = 'validacion';
    const parsed = await readLimitedJson(request);

    if (!parsed.ok) {
      return Response.json(
        { error: parsed.error },
        { status: parsed.status }
      );
    }

    const subscription = parsed.data?.subscription;

    if (!subscription ||
        typeof subscription.endpoint !== 'string' ||
        subscription.endpoint.length > 2048 ||
        !/^[A-Za-z0-9_-]{87}$/.test(
          subscription.keys?.p256dh || ''
        ) ||
        !/^[A-Za-z0-9_-]{22}$/.test(
          subscription.keys?.auth || ''
        )) {
      return Response.json(
        { error: 'Suscripcion invalida' },
        { status: 400 }
      );
    }

    const endpoint = new URL(subscription.endpoint);

    // Solo se permiten proveedores Push autorizados.
    const autorizado =
      endpoint.hostname === 'fcm.googleapis.com' ||
      endpoint.hostname === 'updates.push.services.mozilla.com' ||
      endpoint.hostname === 'web.push.apple.com';

    if (endpoint.protocol !== 'https:' ||
        endpoint.username ||
        endpoint.password ||
        endpoint.port ||
        !autorizado) {
      return Response.json(
        { error: 'Proveedor Push no autorizado' },
        { status: 400 }
      );
    }

    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
      return Response.json(
        { error: 'Notificaciones no configuradas' },
        { status: 503 }
      );
    }

    etapa = 'cifrado';
    const payload = await buildPushPayload(
      {
        data: 'Notificacion de prueba de Inventarios POS',
        options: { ttl: 60 }
      },
      subscription,
      {
        subject: 'https://inventarios-test.pages.dev',
        publicKey: env.VAPID_PUBLIC_KEY.trim(),
        privateKey: env.VAPID_PRIVATE_KEY.trim()
      }
    );
    etapa = 'envio';

const headers = new Headers(payload.headers);

headers.delete('content-length');

const response = await fetch(endpoint.href, {
  method: 'POST',
  headers,
  body: new Uint8Array(payload.body),
  redirect: 'manual'
});
    if (!response.ok) {
      return Response.json(
        { error: 'El proveedor rechazo la notificacion' },
        { status: 502 }
      );
    }

    return Response.json({
      success: true,
      message: 'Notificacion enviada'
    });

 } catch (error) {
  console.error('PUSH_ETAPA:', etapa);
console.error('PUSH_ERROR:', error.name);
console.error('PUSH_STACK:', error.stack?.split('\n').slice(1, 5).join('\n'));    return Response.json(
      { error: 'No se pudo enviar la notificacion' },
      { status: 500 }
    );
  }
}
