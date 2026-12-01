
export async function readLimitedJson(request, maxBytes = 8192) {
  const contentType = request.headers.get('Content-Type') || '';

  if (
    contentType.split(';')[0].trim().toLowerCase() !==
    'application/json'
  ) {
    return {
      ok: false,
      status: 415,
      error: 'Formato de contenido no permitido'
    };
  }

  const contentLength = request.headers.get('Content-Length');

  if (
    contentLength !== null &&
    Number(contentLength) > maxBytes
  ) {
    return {
      ok: false,
      status: 413,
      error: 'Solicitud demasiado grande'
    };
  }

  if (!request.body) {
    return {
      ok: false,
      status: 400,
      error: 'Solicitud vacia'
    };
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });

  let total = 0;
  let text = '';

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      total += value.byteLength;

      if (total > maxBytes) {
        await reader.cancel().catch(() => {});

        return {
          ok: false,
          status: 413,
          error: 'Solicitud demasiado grande'
        };
      }

      text += decoder.decode(value, { stream: true });
    }

    text += decoder.decode();

    const data = JSON.parse(text);

    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data)
    ) {
      return {
        ok: false,
        status: 400,
        error: 'Datos invalidos'
      };
    }

    return { ok: true, data };

  } catch {
    await reader.cancel().catch(() => {});

    return {
      ok: false,
      status: 400,
      error: 'JSON invalido'
    };

  } finally {
    reader.releaseLock();
  }
}
