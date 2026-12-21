export const PROFILE_IMAGE_MAX_BYTES = 1 * 1024 * 1024;
export const PROFILE_IMAGE_MAX_SIDE = 1024;
const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function fitImage(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function decodeImage(file: File): Promise<{
  image: CanvasImageSource; width: number; height: number; close: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch { /* Try the browser image decoder. */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('No se pudo leer la imagen. Prueba con otra fotografía.'));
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
  const bitmap = await decodeImage(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40_000_000) {
      throw new Error('La imagen supera el límite de 40 megapíxeles.');
    }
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
