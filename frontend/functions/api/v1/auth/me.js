
import { requireAuth } from '../../../lib/auth.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);

  if (auth.error) return auth.error;

  return Response.json(
    { user: auth.user },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
