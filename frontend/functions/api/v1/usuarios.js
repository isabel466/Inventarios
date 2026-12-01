
import bcrypt from 'bcryptjs';
import { requireAuth } from '../../lib/auth.js';
import { validatePassword } from '../../lib/passwordValidation.js';
import { readLimitedJson } from '../../lib/requestValidation.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireAuth(request, env);

  if (auth.error) return auth.error;

  if (auth.user.role !== 'admin') {
    return Response.json(
      { error: 'Permiso denegado' },
      { status: 403 }
    );
  }

  try {
    const { results } = await env.DB.prepare(`
      SELECT id, nombre, email, role, creado_en
      FROM usuarios
      WHERE tienda_id = ?
      ORDER BY creado_en DESC
    `).bind(auth.user.tienda_id).all();

    return Response.json(results ?? []);

  } catch {
    return Response.json(
      { error: 'Error consultando colaboradores' },
      { status: 500 }
    );
  }
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAuth(request, env);

  if (auth.error) return auth.error;

  if (auth.user.role !== 'admin') {
    return Response.json(
      { error: 'Permiso denegado' },
      { status: 403 }
    );
  }

  const parsed = await readLimitedJson(request);

  if (!parsed.ok) {
    return Response.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const { nombre, email, password, role } = parsed.data;

  if (
    typeof nombre !== 'string' ||
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    typeof role !== 'string'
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

  if (!['admin', 'vendedor', 'almacen'].includes(role)) {
    return Response.json(
      { error: 'Rol no permitido' },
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

  try {
    const usuario = {
      id: crypto.randomUUID(),
      nombre: cleanName,
      email: cleanEmail,
      role,
      tienda_id: auth.user.tienda_id
    };

    const hash = await bcrypt.hash(password, 12);

    await env.DB.prepare(`
      INSERT INTO usuarios
        (id, nombre, email, password_hash, role, tienda_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(
      usuario.id,
      usuario.nombre,
      usuario.email,
      hash,
      usuario.role,
      usuario.tienda_id
    ).run();

    return Response.json(
      { message: 'Colaborador creado', usuario },
      { status: 201 }
    );

  } catch (error) {
    if (
      String(error?.message).includes('UNIQUE constraint')
    ) {
      return Response.json(
        { error: 'Correo no disponible' },
        { status: 409 }
      );
    }

    console.error('Error interno creando colaborador');

    return Response.json(
      { error: 'No se pudo crear el colaborador' },
      { status: 500 }
    );
  }
}
