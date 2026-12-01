import { requireAuth } from '../../../lib/auth.js';

export async function onRequestDelete({
  request, env, params
}) {
  const auth = await requireAuth(request, env);
  if (auth.error) return auth.error;

  if (auth.user.role !== 'admin') {
    return Response.json(
      { error: 'Permiso denegado' },
      { status: 403 }
    );
  }

  const id = params.id;

  if (id === auth.user.id) {
    return Response.json(
      { error: 'No puedes eliminar tu propia cuenta' },
      { status: 400 }
    );
  }

  try {
    const resultado = await env.DB.prepare(`
      DELETE FROM usuarios
      WHERE id = ?
        AND tienda_id = ?
        AND role IN ('vendedor', 'almacen')
    `).bind(id, auth.user.tienda_id).run();

    if (resultado.meta?.changes !== 1) {
      return Response.json(
        { error: 'Usuario no disponible para eliminar' },
        { status: 404 }
      );
    }

    return Response.json({
      message: 'Colaborador eliminado'
    });
  } catch {
    return Response.json(
      { error: 'No se pudo eliminar el colaborador' },
      { status: 500 }
    );
  }
}
