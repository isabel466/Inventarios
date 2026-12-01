
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { checkRegisterLimit } from '../../../lib/loginLimit.js';
import { readLimitedJson } from '../../../lib/requestValidation.js';
import { validatePassword } from '../../../lib/passwordValidation.js';
export async function onRequestPost({ request, env }) {
  try {
    if (
      !env.DB ||
      !env.JWT_SECRET ||
      env.JWT_SECRET.length < 32
    ) {
      return Response.json(
        { error: 'Servidor no configurado' },
        { status: 503 }
      );
    }

    const limit = await checkRegisterLimit(env, request);

    if (!limit.allowed) {
      return Response.json(
        {
          error: 'Demasiados intentos de registro. Intenta mas tarde.'
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(limit.retryAfter),
            'Cache-Control': 'no-store'
          }
        }
      );
    }

const parsed = await readLimitedJson(request);

if (!parsed.ok) {
  return Response.json(
    { error: parsed.error },
    { status: parsed.status }
  );
}

const data = parsed.data;
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data)
    ) {
      return Response.json(
        { error: 'Datos invalidos' },
        { status: 400 }
      );
    }

    const { nombre, email, password } = data;

    if (
      typeof nombre !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string'
    ) {
      return Response.json(
        { error: 'Datos invalidos' },
        { status: 400 }
      );
    }

    const cleanName = nombre.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (
      !cleanName ||
      cleanName.length > 120 ||
      /[\u0000-\u001F\u007F]/.test(cleanName)
    ) {
      return Response.json(
        { error: 'Nombre invalido' },
        { status: 400 }
      );
    }

    if (
      cleanEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
      /[\u0000-\u001F\u007F]/.test(cleanEmail)
    ) {
      return Response.json(
        { error: 'Correo electronico invalido' },
        { status: 400 }
      );
    }

    const passwordError = validatePassword(password);

    if (passwordError) {
      return Response.json(
        { error: passwordError },
        { status: 400 }
      );
    }

    const existing = await env.DB
      .prepare('SELECT id FROM usuarios WHERE email = ?')
      .bind(cleanEmail)
      .first();

    if (existing) {
      return Response.json(
        { error: 'Este correo ya esta registrado' },
        { status: 409 }
      );
    }

    const tiendaId = crypto.randomUUID();

    const user = {
      id: crypto.randomUUID(),
      nombre: cleanName,
      email: cleanEmail,
      role: 'admin',
      tienda_id: tiendaId
    };

    const hash = await bcrypt.hash(password, 10);

    const secret = new TextEncoder().encode(
      env.JWT_SECRET
    );

    const token = await new SignJWT({
      role: user.role
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime('24h')
      .sign(secret);

    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO tiendas (id, nombre)
        VALUES (?, ?)
      `).bind(
        tiendaId,
        `Tienda de ${cleanName}`
      ),

      env.DB.prepare(`
        INSERT INTO usuarios
          (id, email, password_hash, nombre, role, tienda_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(
        user.id,
        user.email,
        hash,
        user.nombre,
        user.role,
        tiendaId
      )
    ]);

    return Response.json(
      { message: 'Cuenta creada', user, token },
      { status: 201 }
    );

  } catch {
    console.error('Error interno de registro');

    return Response.json(
      { error: 'No se pudo crear la cuenta' },
      { status: 500 }
    );
  }
}
