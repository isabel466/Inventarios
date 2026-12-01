import bcrypt from 'bcryptjs';
import { requireAuth } from '../../lib/auth.js';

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

  let data;

  try {
    data = await request.json();
  } catch {
    return Response.json(
      { error: 'JSON invalido' },
      { status: 400 }
    );
  }

  const { nombre, email, password, role } = data ?? {};

  if (
    typeof nombre !== 'string' ||
    !nombre.trim() ||
    nombre.trim().length > 120 ||
    typeof email !== 'string' ||
    email.trim().length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    typeof password !== 'string' ||
    password.length < 12 ||
    new TextEncoder().encode(password).length > 72 ||
    !['admin', 'vendedor', 'almacen'].includes(role)
  ) {
    return Response.json(
      { error: 'Datos invalidos. La contrasena debe tener al menos 12 caracteres y un maximo de 72 bytes.' },
      { status: 400 }
    );
  }

  try {
    const usuario = {
      id: crypto.randomUUID(),
      nombre: nombre.trim(),
      email: email.trim().toLowerCase(),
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
    if (String(error?.message).includes('UNIQUE constraint')) {
      return Response.json(
        { error: 'Correo no disponible' },
        { status: 409 }
      );
    }

    return Response.json(
      { error: 'No se pudo crear el colaborador' },
      { status: 500 }
    );
  }
}
