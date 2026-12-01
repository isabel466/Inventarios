
import { decodeJwt } from 'jose';

/**
 * Almacenamiento provisional de sesiones.
 *
 * Valida la caducidad del JWT y la identidad del usuario.
 * La ofuscacion XOR no constituye cifrado seguro.
 *
 * Pendiente:
 * - Android Keystore para aplicaciones nativas.
 * - Cookies HttpOnly para la version web.
 */

const CIPHER_KEY = 'POS_ENTERPRISE_KEY_AES_2026';
const VAULT_KEY = 'pos_secure_session_vault';

function encryptData(text) {
  try {
    const jsonStr = JSON.stringify(text);
    let result = '';

    for (let i = 0; i < jsonStr.length; i++) {
      const charCode =
        jsonStr.charCodeAt(i) ^
        CIPHER_KEY.charCodeAt(i % CIPHER_KEY.length);

      result += String.fromCharCode(charCode);
    }

    return 'ENC_VAULT_v2::' +
      btoa(unescape(encodeURIComponent(result)));

  } catch {
    console.error('No se pudo guardar la sesion.');
    return null;
  }
}

function decryptData(encryptedPayload) {
  try {
    if (
      !encryptedPayload ||
      !encryptedPayload.startsWith('ENC_VAULT_v2::')
    ) {
      return null;
    }

    const cleanBase64 = encryptedPayload.replace(
      'ENC_VAULT_v2::',
      ''
    );

    const decoded = decodeURIComponent(
      escape(atob(cleanBase64))
    );

    let result = '';

    for (let i = 0; i < decoded.length; i++) {
      const charCode =
        decoded.charCodeAt(i) ^
        CIPHER_KEY.charCodeAt(i % CIPHER_KEY.length);

      result += String.fromCharCode(charCode);
    }

    return JSON.parse(result);

  } catch {
    return null;
  }
}

/**
 * Comprobar la estructura y vigencia de una sesion.
 * La firma del JWT debe verificarse en el servidor.
 */
function isValidSession(user, token) {
  try {
    if (
      !user?.id ||
      !user?.tienda_id ||
      typeof token !== 'string' ||
      !['admin', 'vendedor', 'almacen'].includes(user.role)
    ) {
      return false;
    }

    const claims = decodeJwt(token);
    const now = Math.floor(Date.now() / 1000);

    if (
      !Number.isFinite(claims.exp) ||
      claims.exp <= now ||
      claims.sub !== user.id
    ) {
      return false;
    }

    if (
      claims.nbf !== undefined &&
      (
        !Number.isFinite(claims.nbf) ||
        claims.nbf > now
      )
    ) {
      return false;
    }

    return true;

  } catch {
    return false;
  }
}

/**
 * Guardar solamente sesiones validas.
 */
export function saveEncryptedSession(user, token) {
  if (!isValidSession(user, token)) {
    clearEncryptedSession();
    return;
  }

  const payload = {
    user,
    token,
    encryptedAt: new Date().toISOString()
  };

  const cipherText = encryptData(payload);

  if (!cipherText) {
    clearEncryptedSession();
    return;
  }

  try {
    localStorage.setItem(VAULT_KEY, cipherText);

    localStorage.removeItem('pos_user');
    localStorage.removeItem('pos_jwt_token');

  } catch {
    clearEncryptedSession();
    console.error('Almacenamiento de sesion no disponible.');
  }
}

/**
 * Recuperar una sesion vigente.
 * Nunca devolver tokens caducados o invalidos.
 */
export function loadEncryptedSession() {
  try {
    const cipherText = localStorage.getItem(VAULT_KEY);

    if (!cipherText) {
      clearEncryptedSession();
      return null;
    }

    const session = decryptData(cipherText);

    if (
      !session ||
      !isValidSession(session.user, session.token)
    ) {
      clearEncryptedSession();
      return null;
    }

    return session;

  } catch {
    clearEncryptedSession();
    return null;
  }
}

/**
 * Eliminar exclusivamente los datos de autenticacion.
 * No eliminar productos, ventas ni registros de IndexedDB.
 */
export function clearEncryptedSession() {
  try {
    localStorage.removeItem(VAULT_KEY);
    localStorage.removeItem('pos_user');
    localStorage.removeItem('pos_jwt_token');

  } catch {
    console.error('No se pudo limpiar la sesion local.');
  }
}
