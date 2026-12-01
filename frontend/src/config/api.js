
import { Capacitor } from '@capacitor/core';

const TEST_API = 'https://inventarios-test.pages.dev';

const configuredApi =
  (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export const API_URL = Capacitor.isNativePlatform()
  ? configuredApi
  : '';

export function apiUrl(path) {
  if (
    typeof path !== 'string' ||
    !path.startsWith('/api/')
  ) {
    throw new Error('Ruta de API invalida');
  }

  if (Capacitor.isNativePlatform()) {
    if (API_URL !== TEST_API) {
      throw new Error('API Android no autorizada');
    }
  }

  return `${API_URL}${path}`;
}

export function permiteSincronizacion() {
  if (Capacitor.isNativePlatform()) {
    return Capacitor.getPlatform() === 'android' &&
      API_URL === TEST_API;
  }

  return window.location.origin === TEST_API ||
    ['localhost', '127.0.0.1'].includes(
      window.location.hostname
    );
}
