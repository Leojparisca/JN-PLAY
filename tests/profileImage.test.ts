import { afterEach, describe, expect, it, vi } from 'vitest';
import { compressProfileImage, fitImage, PROFILE_IMAGE_MAX_BYTES } from '../src/domain/profileImage';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Optimización de fotografías', () => {
  it('conserva proporciones sin ampliar imágenes pequeñas', () => {
    expect(fitImage(4000, 2000, 1024)).toEqual({ width: 1024, height: 512 });
    expect(fitImage(300, 600, 1024)).toEqual({ width: 300, height: 600 });
  });
  it('rechaza formatos no admitidos antes de decodificar', async () => {
    await expect(compressProfileImage(new File(['x'], 'file.svg', { type: 'image/svg+xml' }))).rejects.toThrow();
  });
  it('reduce resolución y calidad hasta cumplir el límite', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4000, height: 2000, close }));
    const draw = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D);
    const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) {
      callback(new Blob([new Uint8Array(this.width === 1024 ? PROFILE_IMAGE_MAX_BYTES + 1 : 100)], { type: 'image/webp' }));
    });
    const result = await compressProfileImage(new File(['x'], 'photo.jpg', { type: 'image/jpeg' }));
    expect(result.type).toBe('image/webp');
    expect(result.size).toBeLessThanOrEqual(PROFILE_IMAGE_MAX_BYTES);
    expect(encode).toHaveBeenCalledTimes(4);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledOnce();
  });
});
