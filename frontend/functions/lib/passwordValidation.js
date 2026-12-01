
const commonPasswords = new Set([
  '1234567891011',
  '123456789012',
  '1234567890123',
  'password12345',
  'password123456',
  'contrasena123',
  'contraseña123',
  'qwerty123456',
  'admin12345678',
  'administrador',
  'inventarios123'
]);

export function validatePassword(password) {
  if (typeof password !== 'string') {
    return 'Contrasena invalida';
  }

  if ([...password].length < 12) {
    return 'La contrasena debe tener al menos 12 caracteres';
  }

  if (new TextEncoder().encode(password).length > 72) {
    return 'La contrasena supera los 72 bytes permitidos';
  }

  if (!password.trim()) {
    return 'La contrasena no puede estar vacia';
  }

  const normalized = password.trim().toLowerCase();

  if (
    commonPasswords.has(normalized) ||
    /^\d+$/.test(normalized) ||
    /^(.)\1+$/u.test(normalized)
  ) {
    return 'Elige una contrasena menos predecible';
  }

  return null;
}
