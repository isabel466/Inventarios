
const LOCK_NAME = 'inventarios-sync-lock';

export async function ejecutarConBloqueoSync(
  operacion,
  requiereBloqueo = false
) {
  if (!globalThis.navigator?.locks) {
    if (requiereBloqueo) {
      return {
        status: 'disabled',
        message: 'Bloqueo compartido no disponible',
        count: 0,
        ok: false
      };
    }

    return operacion();
  }

  return navigator.locks.request(
    LOCK_NAME,
    {
      mode: 'exclusive',
      ifAvailable: true
    },
    async (lock) => {
      if (!lock) {
        return {
          status: 'busy',
          message: 'Sincronizacion en curso',
          count: 0,
          ok: false
        };
      }

      return operacion();
    }
  );
}
