export const PROFILE_IMAGE_MAX_BYTES = 1 * 1024 * 1024;
export const PROFILE_IMAGE_MAX_SIDE = 1024;
const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_INPUT_PIXELS = 250_000_000;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function fitImage(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function imageDimensions(file: File): Promise<{ width: number; height: number }> {
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('No se pudo leer la fotografía.'));
    reader.readAsArrayBuffer(file);
  });
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (bytes.length >= 24 && ascii(0, 8) === '\x89PNG\r\n\x1a\n' && ascii(12, 4) === 'IHDR')
    return { width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const kind = ascii(12, 4);
    if (kind === 'VP8X') return { width: 1 + (bytes[24] | bytes[25] << 8 | bytes[26] << 16), height: 1 + (bytes[27] | bytes[28] << 8 | bytes[29] << 16) };
    if (kind === 'VP8L' && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a)
      return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 3 < bytes.length) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (offset + 1 >= bytes.length) break;
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 7)
        return { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
      offset += length;
    }
  }
  throw new Error('No se pudieron leer las dimensiones de la fotografía.');
}

async function decodeImage(file: File, width: number, height: number): Promise<{
  image: CanvasImageSource; width: number; height: number; close: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      // Resize during decoding where supported to reduce memory usage on phones.
      const resize = width >= height ? { resizeWidth: Math.min(width, PROFILE_IMAGE_MAX_SIDE) }
        : { resizeHeight: Math.min(height, PROFILE_IMAGE_MAX_SIDE) };
      const bitmap = await createImageBitmap(file, { ...resize, resizeQuality: 'high' });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch { /* Try the browser image decoder. */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('No se pudo leer la imagen. Prueba con otra fotografía.'));
      image.src = url;
    });
    return { image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function compressProfileImage(file: File): Promise<File> {
  if (!TYPES.includes(file.type) || !file.size || file.size > MAX_INPUT_BYTES) {
    throw new Error('Selecciona una imagen JPG, PNG o WebP de hasta 25 MB.');
  }
  const dimensions = await imageDimensions(file);
  if (!dimensions.width || !dimensions.height || dimensions.width * dimensions.height > MAX_INPUT_PIXELS)
    throw new Error('La fotografía tiene dimensiones demasiado grandes para procesarla de forma segura.');
  const bitmap = await decodeImage(file, dimensions.width, dimensions.height);
  try {
    if (!bitmap.width || !bitmap.height) throw new Error('No se pudo leer la fotografía.');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Este navegador no permite preparar la fotografía.');
    let side = PROFILE_IMAGE_MAX_SIDE;
    while (side >= 128) {
      const size = fitImage(bitmap.width, bitmap.height, side);
      canvas.width = size.width;
      canvas.height = size.height;
      ctx.drawImage(bitmap.image, 0, 0, size.width, size.height);
      let webpSupported = true;
      for (const quality of [0.85, 0.72, 0.58, 0.45]) {
        if (!webpSupported) break;
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
        if (!blob || blob.type !== 'image/webp') { webpSupported = false; break; }
        if (blob.size <= PROFILE_IMAGE_MAX_BYTES) {
          return new File([blob], 'perfil.webp', { type: blob.type });
        }
      }
      for (const quality of [0.85, 0.72, 0.58, 0.45]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob?.type === 'image/jpeg' && blob.size <= PROFILE_IMAGE_MAX_BYTES) {
          return new File([blob], 'perfil.jpg', { type: blob.type });
        }
      }
      side = Math.floor(side * 0.7);
    }
    throw new Error('No se pudo reducir la fotografía al tamaño permitido.');
  } finally { bitmap.close(); }
}
