
CREATE TRIGGER IF NOT EXISTS validar_precio_venta
BEFORE INSERT ON ventas_detalle
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM productos
      WHERE id = NEW.productoId
        AND tienda_id = NEW.tienda_id
        AND ROUND(precio * 100) =
            ROUND(NEW.precioUnitario * 100)
    )
    THEN RAISE(ABORT, 'PRECIO_NO_AUTORIZADO')
  END;

  SELECT CASE
    WHEN ROUND(NEW.subtotal * 100) <>
         ROUND(NEW.precioUnitario * 100) * NEW.cantidad
    THEN RAISE(ABORT, 'SUBTOTAL_INVALIDO')
  END;
END;
