
import { useState } from 'react';
import { Bell } from 'lucide-react';
import { apiUrl } from '../../config/api.js';
import { loadEncryptedSession } from '../../utils/cryptoStorage.js';

export default function PushNotifications() {
  const [mensaje, setMensaje] = useState('');
  const [loading, setLoading] = useState(false);

  async function activar() {
    if (loading) return;

    setLoading(true);
    setMensaje('');

    try {
      if (
        !('serviceWorker' in navigator) ||
        !('PushManager' in window) ||
        !('Notification' in window)
      ) {
        throw new Error('Navegador no compatible con Web Push.');
      }

      if (!navigator.onLine) {
        throw new Error('Se requiere conexion a Internet.');
      }

      const permiso = await Notification.requestPermission();

      if (permiso !== 'granted') {
        throw new Error('Permiso de notificaciones no concedido.');
      }

      const sesion = loadEncryptedSession();

      if (!sesion?.token || sesion.user?.role !== 'admin') {
        throw new Error('Se requiere una sesion de administrador.');
      }

      const registro = await navigator.serviceWorker.ready;

      const res = await fetch(
        apiUrl('/api/v1/push/public-key'),
        { cache: 'no-store' }
      );

      if (!res.ok) {
        throw new Error('No se pudo obtener la clave publica.');
      }

      const { publicKey } = await res.json();

      const base64 = publicKey
        .replace(/-/g, '+')
        .replace(/_/g, '/');

      const padding = '='.repeat(
        (4 - base64.length % 4) % 4
      );

      const key = Uint8Array.from(
        atob(base64 + padding),
        c => c.charCodeAt(0)
      );

      let subscription =
        await registro.pushManager.getSubscription();

      if (!subscription) {
        subscription = await registro.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key
        });
      }

      const respuesta = await fetch(
        apiUrl('/api/v1/push/test'),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sesion.token}`
          },
          body: JSON.stringify({
            subscription: subscription.toJSON()
          }),
          cache: 'no-store',
          signal: AbortSignal.timeout(20000)
        }
      );

      const data = await respuesta.json();

      if (!respuesta.ok || !data.success) {
        throw new Error(
          data.error || 'No se pudo enviar la notificacion.'
        );
      }

      setMensaje('Notificacion enviada. Revisa tu dispositivo.');

    } catch (error) {
      setMensaje(error.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ padding: 12 }}>
      <button
        type="button"
        disabled={loading}
        onClick={activar}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          background: '#0f172a',
          color: '#ffffff',
          padding: '10px 16px',
          border: 'none',
          borderRadius: 8,
          cursor: 'pointer'
        }}
      >
        <Bell size={18} />

        {loading
          ? 'Procesando...'
          : 'Probar notificaciones Push'}
      </button>

      {mensaje && (
        <p role="status" style={{ fontSize: 13 }}>
          {mensaje}
        </p>
      )}
    </div>
  );
}
