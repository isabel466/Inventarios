
import React, { useState, useRef } from 'react';
import { apiUrl } from '../../config/api.js';

export default function PasswordRecovery({ onBack }) {
  const [paso, setPaso] = useState(1);
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);

  async function enviar(e) {
    e.preventDefault();

    if (busy.current) return;

    setError('');
    setMensaje('');

    if (paso === 2) {
      if (!/^[a-f0-9]{64}$/.test(token.trim())) {
        setError('Introduce el codigo recibido por correo.');
        return;
      }

      if ([...password].length < 12 ||
          new TextEncoder().encode(password).length > 72) {
        setError('Usa al menos 12 caracteres y maximo 72 bytes.');
        return;
      }

      if (password !== confirmacion) {
        setError('Las contrasenas no coinciden.');
        return;
      }
    }

    busy.current = true;
    setLoading(true);

    try {
      const ruta = paso === 1
        ? '/api/v1/auth/forgot-password'
        : '/api/v1/auth/reset-password';

      const body = paso === 1
        ? { email: email.trim().toLowerCase() }
        : { token: token.trim(), password };

      const res = await fetch(apiUrl(ruta), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(20000)
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.error || 'No se pudo completar la solicitud.'
        );
      }

      if (paso === 1) {
        setMensaje(
          'Si tu correo esta registrado, recibiras un codigo. Revisa tambien el correo no deseado.'
        );
        setPaso(2);
      } else {
        if (data.success !== true) {
          throw new Error('No se confirmo el cambio.');
        }

        setPassword('');
        setConfirmacion('');
        setToken('');
        setMensaje('Contrasena actualizada correctamente.');
        setPaso(3);
      }

    } catch (err) {
      setError(err.message || 'Verifica tu conexion.');
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  return (
    <div style={{
      padding: 24,
      display: 'flex',
      flexDirection: 'column',
      gap: 16
    }}>
      <h2>Recuperar contraseña</h2>

      {mensaje && (
        <div role="status" style={{
          padding: 12,
          background: '#ecfdf5',
          color: '#065f46',
          borderRadius: 8
        }}>
          {mensaje}
        </div>
      )}

      {error && (
        <div role="alert" style={{
          padding: 12,
          background: '#fef2f2',
          color: '#991b1b',
          borderRadius: 8
        }}>
          {error}
        </div>
      )}

      {paso !== 3 && (
        <form onSubmit={enviar} style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 14
        }}>
          {paso === 1 ? (
            <>
              <label htmlFor="recovery-email">
                Correo registrado
              </label>

              <input
                id="recovery-email"
                type="email"
                className="input-field"
                autoComplete="email"
                value={email}
                maxLength={254}
                required
                disabled={loading}
                onChange={e => setEmail(e.target.value)}
              />
            </>
          ) : (
            <>
              <label htmlFor="recovery-token">
                Código recibido por correo
              </label>

              <input
                id="recovery-token"
                className="input-field"
                autoComplete="one-time-code"
                autoCapitalize="none"
                spellCheck={false}
                value={token}
                maxLength={64}
                required
                disabled={loading}
                onChange={e => setToken(e.target.value)}
              />

              <label htmlFor="recovery-password">
                Nueva contraseña
              </label>

              <input
                id="recovery-password"
                type="password"
                className="input-field"
                autoComplete="new-password"
                minLength={12}
                required
                disabled={loading}
                value={password}
                onChange={e => setPassword(e.target.value)}
              />

              <label htmlFor="recovery-confirm">
                Confirmar contraseña
              </label>

              <input
                id="recovery-confirm"
                type="password"
                className="input-field"
                autoComplete="new-password"
                required
                disabled={loading}
                value={confirmacion}
                onChange={e => setConfirmacion(e.target.value)}
              />

              <small>
                El código caduca en 15 minutos.
              </small>
            </>
          )}

          <button
            className="btn btn-primary"
            type="submit"
            disabled={loading}
          >
            {loading
              ? 'Procesando...'
              : paso === 1
                ? 'Enviar código'
                : 'Cambiar contraseña'}
          </button>
        </form>
      )}

      <button
        type="button"
        className="btn btn-secondary"
        disabled={loading}
        onClick={onBack}
      >
        Volver a iniciar sesión
      </button>
    </div>
  );
}
