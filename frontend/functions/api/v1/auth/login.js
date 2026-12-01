import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { checkLoginLimit } from '../../../lib/loginLimit.js';

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB || !env.JWT_SECRET ||
        env.JWT_SECRET.length < 32) {
      return Response.json(
        { error: 'Servidor no configurado' },
        { status: 503 }
      );
    }

    let data;

    try {
      data = await request.json();
    } catch {
      return Response.json(
        { error: 'JSON invalido' },
        { status: 400 }
      );
    }

    const { email, password } = data ?? {};

    if (
      typeof email !== 'string' ||
      email.trim().length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' ||
      !password ||
      new TextEncoder().encode(password).length > 72
    ) {
      return Response.json(
        { error: 'Credenciales invalidas' },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();

    const limit = await checkLoginLimit(env, cleanEmail);

    if (!limit.allowed) {
      return Response.json(
        { error: 'Demasiados intentos. Intenta mas tarde.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(limit.retryAfter),
            'Cache-Control': 'no-store'
          }
        }
      );
    }

    const user = await env.DB.prepare(`
      SELECT id, nombre, email, role,
             tienda_id, password_hash
      FROM usuarios
      WHERE email = ?
    `).bind(cleanEmail).first();

    const dummyHash =
      '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

    const valid = await bcrypt.compare(
      password,
      user?.password_hash || dummyHash
    );

    if (!user || !valid || !user.tienda_id ||
        !['admin', 'vendedor', 'almacen'].includes(user.role)) {
      return Response.json(
        { error: 'Correo o contrasena incorrectos' },
        { status: 401 }
      );
    }

    const userData = {
      id: user.id,
      nombre: user.nombre,
      email: user.email,
      role: user.role,
      tienda_id: user.tienda_id
    };

    const token = await new SignJWT({
      role: user.role
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime('24h')
      .sign(new TextEncoder().encode(env.JWT_SECRET));

    return Response.json({
      message: 'Inicio de sesion exitoso',
      token,
      user: userData
    });

  } catch (error) {
    console.error('Error interno de autenticacion');

    return Response.json(
      { error: 'No se pudo iniciar sesion' },
      { status: 500 }
    );
  }
}
