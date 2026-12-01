
import { Capacitor, registerPlugin } from '@capacitor/core';

const SecureStorage = registerPlugin('SecureStorage');

export function isAndroidNative() {
  return Capacitor.getPlatform() === 'android' &&
    Capacitor.isNativePlatform();
}

function verificarDisponibilidad() {
  if (
    !isAndroidNative() ||
    !Capacitor.isPluginAvailable('SecureStorage')
  ) {
    throw new Error('Almacenamiento nativo no disponible');
  }
}

export async function saveNativeSession(session) {
  verificarDisponibilidad();

  if (!session?.user || !session?.token) {
    throw new Error('Sesion invalida');
  }

  await SecureStorage.save({
    value: JSON.stringify(session)
  });
}

export async function loadNativeSession() {
  verificarDisponibilidad();

  const result = await SecureStorage.load();

  if (!result.found) {
    return null;
  }

  if (typeof result.value !== 'string') {
    throw new Error('Respuesta de almacenamiento invalida');
  }

  return JSON.parse(result.value);
}

export async function clearNativeSession() {
  verificarDisponibilidad();

  await SecureStorage.clear();
}
