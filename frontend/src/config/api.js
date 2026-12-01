
import { Capacitor } from '@capacitor/core';

const configuredApi =
  import.meta.env.VITE_API_URL || '';

export const API_URL = Capacitor.isNativePlatform()
  ? configuredApi.replace(/\/+$/, '')
  : '';

export function apiUrl(path) {
  if (
    typeof path !== 'string' ||
    !path.startsWith('/api/')
  ) {
    throw new Error('Ruta de API invalida');
  }

  if (Capacitor.isNativePlatform()) {
    if (!API_URL.startsWith('https://')) {
      throw new Error(
        'API HTTPS de Android no configurada'
      );
    }
  }

  return `${API_URL}${path}`;
}
