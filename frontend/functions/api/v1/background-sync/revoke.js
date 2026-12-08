
import { requireBackgroundSync } from '../../../lib/backgroundSyncAuth.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireBackgroundSync(request, env);

  if (auth.error) return auth.error;

  await env.DB.prepare(`
    UPDATE background_sync_authorizations
    SET revocado_en = ?
    WHERE id = ?
      AND usuario_id = ?
      AND tienda_id = ?
      AND revocado_en IS NULL
  `).bind(
    Math.floor(Date.now() / 1000),
    auth.authorizationId,
    auth.user.id,
    auth.user.tienda_id
  ).run();

  return Response.json(
    { success: true },
    {
      headers: {
        'Cache-Control': 'no-store',
        'Set-Cookie':
          '__Host-inventarios-sync=; Max-Age=0; ' +
          'Path=/; HttpOnly; Secure; SameSite=Strict'
      }
    }
  );
}
