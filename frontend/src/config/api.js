
import { Capacitor } from '@capacitor/core';

const TEST_API = 'https://inventarios-test.pages.dev';
const PROD_API = 'https://inventarios-b60.pages.dev';

const allowedApis = new Set([
  TEST_API,
  PROD_API
]);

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
    if (!allowedApis.has(API_URL)) {
      throw new Error('API Android no autorizada');
    }
  }

  return `${API_URL}${path}`;
}

export function permiteSincronizacion() {
  if (Capacitor.isNativePlatform()) {
    return Capacitor.getPlatform() === 'android' &&
      allowedApis.has(API_URL);
  }

  return allowedApis.has(window.location.origin) ||
    ['localhost', '127.0.0.1'].includes(
      window.location.hostname
    );
}
