
import { checkForgotLimit } from '../../../lib/loginLimit.js';
import { readLimitedJson } from '../../../lib/requestValidation.js';

export async function onRequestPost(context) {
  const { request, env } = context;

  const respuesta = () => Response.json({
    message: 'Si el correo esta registrado, recibiras instrucciones para recuperar tu contrasena.'
  });

  try {
    if (!env.DB || !env.JWT_SECRET ||
        env.JWT_SECRET.length < 32 ||
        !env.BREVO_API_KEY || !env.BREVO_FROM) {
      return Response.json(
        { error: 'Recuperacion temporalmente no disponible' },
        { status: 503 }
      );
    }

    const parsed = await readLimitedJson(request);

    if (!parsed.ok) {
      return Response.json(
        { error: parsed.error },
        { status: parsed.status }
      );
    }

    const email = typeof parsed.data.email === 'string'
      ? parsed.data.email.trim().toLowerCase()
      : '';

    if (email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json(
        { error: 'Correo invalido' },
        { status: 400 }
      );
    }

    const limit = await checkForgotLimit(
      env, email, request
    );

    if (!limit.allowed) {
      return respuesta();
    }

    const procesar = async () => {
      try {
        const user = await env.DB.prepare(`
          SELECT id, email
          FROM usuarios
          WHERE email = ?
          AND tienda_id IS NOT NULL
        `).bind(email).first();

        if (!user) return;

        const bytes = crypto.getRandomValues(
          new Uint8Array(32)
        );

        const token = Array.from(bytes)
          .map(b => b.toString(16).padStart(2, '0'))
          .join('');

        const digest = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(token)
        );

        const hash = Array.from(new Uint8Array(digest))
          .map(b => b.toString(16).padStart(2, '0'))
          .join('');

        const now = Math.floor(Date.now() / 1000);

        await env.DB.prepare(`
          INSERT INTO password_reset_tokens
          (token_hash, usuario_id, creado_en, expira_en)
          VALUES (?, ?, ?, ?)
        `).bind(hash, user.id, now, now + 900).run();

        try {
          const res = await fetch(
            'https://api.brevo.com/v3/smtp/email',
            {
              method: 'POST',
              headers: {
                'api-key': env.BREVO_API_KEY,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                sender: { name: "Inventarios POS", email: env.BREVO_FROM },
                to: [{ email: user.email }],
                subject: 'Recuperar acceso a Inventarios',
                textContent:
                  'Tu codigo de recuperacion es:\n\n' +
                  token +
                  '\n\nCaduca en 15 minutos. ' +
                  'Si no solicitaste este cambio, ignora este correo.'
              })
            }
          );

          if (!res.ok) {
            throw new Error('Fallo de correo');
          }
        } catch {
          await env.DB.prepare(`
            DELETE FROM password_reset_tokens
            WHERE token_hash = ?
          `).bind(hash).run();

          console.error('Error enviando recuperacion');
        }

      } catch {
        console.error('Error procesando recuperacion');
      }
    };

    context.waitUntil(procesar());

    return respuesta();

  } catch {
    return Response.json(
      { error: 'Recuperacion temporalmente no disponible' },
      { status: 503 }
    );
  }
}
