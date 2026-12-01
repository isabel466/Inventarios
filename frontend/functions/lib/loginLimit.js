export async function checkLoginLimit(env, email) {
  const now = Math.floor(Date.now() / 1000);
  const windowSeconds = 300;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.JWT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const digest = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(email)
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
        ELSE MIN(attempts + 1, 6)
      END,
      expires_at = CASE
        WHEN expires_at <= ? THEN excluded.expires_at
        ELSE expires_at
      END

    RETURNING attempts, expires_at
  `).bind(
    accountKey,
    now + windowSeconds,
    now,
    now
  ).first();

  return {
    allowed: record.attempts <= 5,
    retryAfter: Math.max(1, record.expires_at - now)
  };
}
