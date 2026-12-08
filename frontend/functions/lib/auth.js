
import { jwtVerify } from 'jose';

export async function requireAuth(request, env) {
  if (
    !env.DB ||
    !env.JWT_SECRET ||
    env.JWT_SECRET.length < 32
  ) {
    return {
      error: Response.json(
        { error: 'Servidor no configurado' },
        { status: 503 }
      )
    };
  }

  const header =
    request.headers.get('Authorization');

  if (!header?.startsWith('Bearer ')) {
    return {
      error: Response.json(
        { error: 'No autorizado' },
        { status: 401 }
      )
    };
  }

  try {
    const { payload } = await jwtVerify(
      header.slice(7),
      new TextEncoder().encode(env.JWT_SECRET),
      {
        algorithms: ['HS256'],
        requiredClaims: ['sub', 'iat', 'exp']
      }
    );

    const user = await env.DB.prepare(`
      SELECT id, email, nombre, role,
             tienda_id, session_version
      FROM usuarios
      WHERE id = ?
    `).bind(payload.sub).first();

    if (
      !user ||
      !user.tienda_id ||
      !['admin', 'vendedor', 'almacen'].includes(user.role)
    ) {
      return {
        error: Response.json(
          { error: 'Acceso no autorizado' },
          { status: 403 }
        )
      };
    }

    if (
      !Number.isSafeInteger(payload.sv) ||
      payload.sv !== user.session_version
    ) {
      return {
        error: Response.json(
          {
            error:
              'Sesion revocada. Inicia sesion nuevamente.'
          },
          { status: 401 }
        )
      };
    }

    // Metadatos internos del JWT previamente verificado.
    const sessionInfo = {
      version: payload.sv,
      expiresAt: payload.exp,
      issuedAt: payload.iat
    };

    delete user.session_version;

    return {
      user,
      sessionInfo
    };

  } catch {
    return {
      error: Response.json(
        { error: 'Sesion invalida o expirada' },
        { status: 401 }
      )
    };
  }
}
