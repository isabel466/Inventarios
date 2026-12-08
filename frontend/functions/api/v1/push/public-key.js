
export async function onRequestGet({ env }) {
  if (!env.VAPID_PUBLIC_KEY) {
    return Response.json(
      { error: 'Notificaciones no configuradas' },
      { status: 503 }
    );
  }

  return Response.json(
    { publicKey: env.VAPID_PUBLIC_KEY.trim() },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
