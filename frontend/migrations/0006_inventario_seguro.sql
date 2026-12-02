
-- Validaciones adicionales para movimientos de inventario.
-- Conserva los triggers anteriores y los registros existentes.

CREATE TRIGGER IF NOT EXISTS validar_limites_inventario
BEFORE INSERT ON operaciones_inventario
BEGIN
  SELECT CASE
    WHEN NEW.tipo IS NULL
      OR NEW.tipo NOT IN ('ENTRADA', 'SALIDA')
    THEN RAISE(ABORT, 'INVALID_MOVEMENT_TYPE')
  END;

  SELECT CASE
    WHEN typeof(NEW.cantidad) <> 'integer'
      OR NEW.cantidad <= 0
      OR NEW.cantidad > 1000000
    THEN RAISE(ABORT, 'INVALID_QUANTITY')
  END;

  SELECT CASE
    WHEN typeof(NEW.stock_anterior) <> 'integer'
      OR NEW.stock_anterior < 0
      OR NEW.stock_anterior > 1000000
    THEN RAISE(ABORT, 'INVALID_PREVIOUS_STOCK')
  END;

  SELECT CASE
    WHEN typeof(NEW.stock_nuevo) <> 'integer'
      OR NEW.stock_nuevo < 0
      OR NEW.stock_nuevo > 1000000
    THEN RAISE(ABORT, 'INVALID_NEW_STOCK')
  END;

  SELECT CASE
    WHEN NEW.motivo IS NULL
      OR typeof(NEW.motivo) <> 'text'
      OR length(trim(NEW.motivo)) = 0
      OR length(NEW.motivo) > 250
    THEN RAISE(ABORT, 'INVALID_MOVEMENT_REASON')
  END;
END;
