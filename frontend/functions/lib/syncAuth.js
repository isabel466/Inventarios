
import { requireAuth } from './auth.js';
import { requireBackgroundSync } from './backgroundSyncAuth.js';

export async function requireSyncAuth(request, env) {
  if (request.headers.has('Authorization')) {
    return requireAuth(request, env);
  }

  if (request.headers.has('X-Sync-Authorization')) {
    return requireBackgroundSync(request, env);
  }

  return requireAuth(request, env);
}
