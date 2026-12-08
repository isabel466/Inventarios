
import React, {
  useEffect,
  useRef,
  useState
} from 'react';

import {
  Html5QrcodeScanner,
  Html5QrcodeSupportedFormats
} from 'html5-qrcode';

import {
  X,
  Camera,
  CheckCircle2
} from 'lucide-react';

export default function BarcodeScannerModal({
  onClose,
  onScanSuccess
}) {
  const scannerRef = useRef(null);
  const callbackRef = useRef(onScanSuccess);
  const detectadoRef = useRef(false);

  const [scannedResult, setScannedResult] =
    useState('');

  const [scannerError, setScannerError] =
    useState('');

  useEffect(() => {
    callbackRef.current = onScanSuccess;
  }, [onScanSuccess]);

  useEffect(() => {
    let activo = true;

    detectadoRef.current = false;

    const scanner = new Html5QrcodeScanner(
      'reader',
      {
        fps: 15,

        qrbox: (width, height) => ({
          width: Math.floor(width * 0.90),
          height: Math.floor(height * 0.55)
        }),

        rememberLastUsedCamera: true,

        showTorchButtonIfSupported: true,
        showZoomSliderIfSupported: true,

        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.ITF,
          Html5QrcodeSupportedFormats.QR_CODE
        ]
      },
      false
    );

    scannerRef.current = scanner;

    let limpieza = null;

    const detener = () => {
      if (!limpieza) {
        limpieza = scanner.clear().catch(error => {
          console.warn(
            'No se pudo liberar el escaner:',
            error
          );
        });
      }

      return limpieza;
    };

    try {
      scanner.render(
        async (decodedText) => {
          if (!activo || detectadoRef.current) {
            return;
          }

          const codigo = String(decodedText).trim();

          if (!codigo) return;

          detectadoRef.current = true;

          setScannedResult(codigo);

          console.log(
            'Codigo de barras detectado:',
            codigo
          );

          await detener();

          if (activo) {
            callbackRef.current(codigo);
          }
        },

        () => {
          // Imagen sin codigo reconocido.
        }
      );

    } catch (error) {
      console.error('Error del escaner:', error);

      setScannerError(
        'No se pudo iniciar el lector de codigos.'
      );
    }

    return () => {
      activo = false;
      void detener();

      if (scannerRef.current === scanner) {
        scannerRef.current = null;
      }
    };
  }, []);

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      backgroundColor: 'rgba(15, 23, 42, 0.65)',
      backdropFilter: 'blur(4px)',
      zIndex: 1100,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '16px'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '620px',
        maxHeight: '90vh',
        overflowY: 'auto',
        borderRadius: 'var(--radius-lg)',
        backgroundColor: '#ffffff',
        border: '1px solid var(--border-color)',
        boxShadow: 'var(--shadow-modal)'
      }}>

        {/* Encabezado */}
        <div style={{
          padding: '14px 20px',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <Camera
              color="var(--accent-blue)"
              size={18}
            />

            <h3 style={{
              fontSize: '0.9375rem',
              fontWeight: 600,
              color: 'var(--text-main)'
            }}>
              Lector de Código de Barras
            </h3>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            aria-label="Cerrar escáner"
            style={{ padding: '4px 8px' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Escaner */}
        <div style={{ padding: '20px' }}>

          <p style={{
            fontSize: '0.85rem',
            color: 'var(--text-muted)',
            marginBottom: '14px'
          }}>
            Coloca el código completo frente a la
            cámara. Ajusta la distancia hasta que
            las barras se vean nítidas.
          </p>

          <div
            id="reader"
            style={{
              width: '100%',
              borderRadius: 'var(--radius-md)',
              overflow: 'hidden',
              border: '1px solid var(--border-color)'
            }}
          />

          {scannerError && (
            <div style={{
              marginTop: '12px',
              padding: '12px',
              color: '#b91c1c',
              backgroundColor: '#fee2e2',
              borderRadius: '8px'
            }}>
              {scannerError}
            </div>
          )}

          {scannedResult && (
            <div style={{
              marginTop: '12px',
              padding: '10px 14px',
              backgroundColor: '#dcfce7',
              border: '1px solid #86efac',
              borderRadius: '8px',
              color: '#166534',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '0.85rem'
            }}>
              <CheckCircle2 size={16} />

              <span>
                Código detectado:{' '}
                <strong>{scannedResult}</strong>
              </span>
            </div>
          )}

          <div style={{
            marginTop: '16px',
            padding: '12px',
            backgroundColor: '#f8fafc',
            borderRadius: '8px',
            fontSize: '0.8rem',
            color: '#475569'
          }}>
            Formatos compatibles: EAN-13, EAN-8,
            UPC, Code 128, Code 39, ITF y QR.
            También puedes seleccionar una imagen
            del código desde el lector.
          </div>
        </div>

        {/* Pie del modal */}
        <div style={{
          padding: '12px 20px',
          backgroundColor: 'var(--bg-subtle)',
          borderTop: '1px solid var(--border-color)',
          textAlign: 'right'
        }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            style={{ padding: '6px 14px' }}
          >
            Cerrar
          </button>
        </div>

      </div>
    </div>
  );
}
