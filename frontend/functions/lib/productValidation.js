
export const MAX_STOCK = 1000000;
export const MAX_PRICE = 999999.99;

export function validText(value, maxLength) {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.trim().length <= maxLength &&
    !/[\u0000-\u001F\u007F]/.test(value)
  );
}

export function validStock(value) {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_STOCK
  );
}

export function validPrice(value) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > MAX_PRICE
  ) {
    return false;
  }

  const cents = value * 100;

  return Math.abs(cents - Math.round(cents)) < 0.0000001;
}

export function validateProduct(data) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data)
  ) {
    return 'Datos de producto invalidos';
  }

  if (
    typeof data.id !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(data.id)
  ) {
    return 'Identificador de producto invalido';
  }

  if (!validText(data.nombre, 200)) {
    return 'Nombre de producto invalido';
  }

  if (!validText(data.codigoBarras, 150)) {
    return 'Codigo de barras invalido';
  }

  if (!validText(data.categoria, 100)) {
    return 'Categoria invalida';
  }

  if (!validPrice(data.precio)) {
    return 'Precio invalido. Maximo dos decimales';
  }

  if (!validStock(data.stock)) {
    return 'Existencias invalidas';
  }

  if (!validStock(data.stockMinimo)) {
    return 'Stock minimo invalido';
  }

  return null;
}

export function validateMovement(data) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data)
  ) {
    return 'Movimiento invalido';
  }

  if (!['ENTRADA', 'SALIDA'].includes(data.tipo)) {
    return 'Tipo de movimiento invalido';
  }

  if (
    !validStock(data.cantidad) ||
    data.cantidad === 0
  ) {
    return 'Cantidad de movimiento invalida';
  }

  if (!validText(data.motivo, 250)) {
    return 'Motivo de movimiento invalido';
  }

  return null;
}
