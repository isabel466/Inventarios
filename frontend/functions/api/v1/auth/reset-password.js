
import bcrypt from 'bcryptjs';
import { checkResetLimit } from '../../../lib/loginLimit.js';
import { readLimitedJson } from '../../../lib/requestValidation.js';
import { validatePassword } from '../../../lib/passwordValidation.js';

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB || !env.JWT_SECRET ||
        env.JWT_SECRET.length < 32) {
      return Response.json(
        { error: 'Servidor no configurado' },
        { status: 503 }
      );
    }

    const limit = await checkResetLimit(env, request);

    if (!limit.allowed) {
      return Response.json(
        { error: 'Demasiados intentos' },
        { status: 429 }
      );
    }

    const parsed = await readLimitedJson(request);

    if (!parsed.ok) {
      return Response.json(
        { error: parsed.error },
        { status: parsed.status }
      );
    }

    const { token, password } = parsed.data;

    const invalido = () => Response.json(
      { error: 'Codigo invalido, utilizado o expirado' },
      { status: 400 }
    );

    if (typeof token !== 'string' ||
        !/^[a-f0-9]{64}$/.test(token)) {
      return invalido();
    }

    const passwordError = validatePassword(password);

    if (passwordError) {
      return Response.json(
        { error: passwordError },
        { status: 400 }
      );
    }

    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(token)
    );

    const hash = Array.from(new Uint8Array(digest))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');

    const now = Math.floor(Date.now() / 1000);

    const registro = await env.DB.prepare(`
      SELECT usuario_id
      FROM password_reset_tokens
      WHERE token_hash = ?
      AND usado_en IS NULL
      AND expira_en > ?
    `).bind(hash, now).first();

    if (!registro) return invalido();

    const passwordHash = await bcrypt.hash(password, 12);
    const momento = Math.floor(Date.now() / 1000);

    const results = await env.DB.batch([
      env.DB.prepare(`
        UPDATE usuarios
        SET password_hash = ?,
            session_version = session_version + 1
        WHERE id = ?
        AND EXISTS (
          SELECT 1 FROM password_reset_tokens
          WHERE token_hash = ?
          AND usuario_id = usuarios.id
          AND usado_en IS NULL
          AND expira_en > ?
        )
      `).bind(
        passwordHash,
        registro.usuario_id,
        hash,
        momento
      ),

      env.DB.prepare(`
        UPDATE password_reset_tokens
        SET usado_en = ?
        WHERE usuario_id = ?
        AND usado_en IS NULL
        AND EXISTS (
          SELECT 1 FROM password_reset_tokens
          WHERE token_hash = ?
          AND usuario_id = ?
          AND usado_en IS NULL
          AND expira_en > ?
        )
      `).bind(
        momento,
        registro.usuario_id,
        hash,
        registro.usuario_id,
        momento
      )
    ]);

    if (results[0].meta.changes !== 1) {
      return invalido();
    }

    return Response.json({
      success: true,
      message: 'Contrasena actualizada. Inicia sesion nuevamente.'
    });

  } catch {
    console.error('Error restableciendo contrasena');

    return Response.json(
      { error: 'No se pudo actualizar la contrasena' },
      { status: 500 }
    );
  }
}
