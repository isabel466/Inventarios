
async function consumeLimit(env, identifier, max, seconds) {
  const now = Math.floor(Date.now() / 1000);
  const encoder = new TextEncoder();

  // Limpieza limitada de intentos expirados.
  if (Math.random() < 0.02) {
    try {
      await env.DB.prepare(`
        DELETE FROM login_attempts
        WHERE account_key IN (
          SELECT account_key
          FROM login_attempts
          WHERE expires_at <= ?
          ORDER BY expires_at
          LIMIT 100
        )
        AND expires_at <= ?
      `).bind(now, now).run();
    } catch {
      console.error('Error de limpieza de intentos');
    }
  }

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.JWT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const digest = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(identifier)
  );

  const accountKey = Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  const record = await env.DB.prepare(`
    INSERT INTO login_attempts
      (account_key, attempts, expires_at)
    VALUES (?, 1, ?)

    ON CONFLICT(account_key) DO UPDATE SET
      attempts = CASE
        WHEN expires_at <= ? THEN 1
        ELSE MIN(attempts + 1, ?)
      END,
      expires_at = CASE
        WHEN expires_at <= ? THEN excluded.expires_at
        ELSE expires_at
      END

    RETURNING attempts, expires_at
  `).bind(
    accountKey,
    now + seconds,
    now,
    max + 1,
    now
  ).first();

  return {
    allowed: record.attempts <= max,
    retryAfter: Math.max(1, record.expires_at - now)
  };
}

function getClientIP(request) {
  return request.headers.get('CF-Connecting-IP')
    ?.trim() || 'unknown';
}

export async function checkLoginLimit(env, email, request) {
  const ip = getClientIP(request);

  const ipLimit = await consumeLimit(
    env, `login:ip:${ip}`, 30, 300
  );

  if (!ipLimit.allowed) {
    return ipLimit;
  }

  return consumeLimit(
    env, `login:email:${email}`, 5, 300
  );
}

export async function checkRegisterLimit(env, request) {
  const ip = getClientIP(request);

  return consumeLimit(
    env, `register:ip:${ip}`, 5, 3600
  );
}

export async function checkForgotLimit(env, email, request) {
  const ip = getClientIP(request);

  const ipLimit = await consumeLimit(
    env, `forgot:ip:${ip}`, 10, 3600
  );

  if (!ipLimit.allowed) return ipLimit;

  return consumeLimit(
    env, `forgot:email:${email}`, 3, 3600
  );
}

export async function checkResetLimit(env, request) {
  return consumeLimit(
    env, `reset:ip:${getClientIP(request)}`, 10, 900
  );
}

export async function checkPushLimit(env, request, userId) {
  const ip = getClientIP(request);

  const ipLimit = await consumeLimit(
    env, `push:ip:${ip}`, 20, 300
  );

  if (!ipLimit.allowed) return ipLimit;

  return consumeLimit(
    env, `push:user:${userId}`, 5, 300
  );
}


export async function checkBackgroundSyncLimit(
  env,
  request,
  userId
) {
  const ip = getClientIP(request);

  const ipLimit = await consumeLimit(
    env,
    `background-sync:ip:${ip}`,
    20,
    300
  );

  if (!ipLimit.allowed) {
    return ipLimit;
  }

  return consumeLimit(
    env,
    `background-sync:user:${userId}`,
    5,
    300
  );
}
