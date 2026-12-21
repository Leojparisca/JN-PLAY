import { afterEach, describe, expect, it, vi } from 'vitest';
import { compressProfileImage, fitImage, PROFILE_IMAGE_MAX_BYTES } from '../src/domain/profileImage';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function photo(width: number, height: number) {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  bytes.set([73, 72, 68, 82], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return new File([bytes], 'photo.png', { type: 'image/png' });
}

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
    const result = await compressProfileImage(photo(4000, 2000));
    expect(result.type).toBe('image/webp');
    expect(result.size).toBeLessThanOrEqual(PROFILE_IMAGE_MAX_BYTES);
    expect(encode).toHaveBeenCalledTimes(9);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledOnce();
  });
  it('usa JPEG con calidad decreciente cuando WebP devuelve PNG', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 1024, height: 1024, close: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    const qualities: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type, quality) => {
      if (type === 'image/webp') callback(new Blob(['png'], { type: 'image/png' }));
      else {
        qualities.push(quality as number);
        callback(new Blob([new Uint8Array(quality === 0.58 ? 20 : PROFILE_IMAGE_MAX_BYTES + 1)], { type: 'image/jpeg' }));
      }
    });
    const result = await compressProfileImage(photo(1024, 1024));
    expect(result.type).toBe('image/jpeg');
    expect(result.size).toBeLessThanOrEqual(1024 * 1024);
    expect(qualities).toEqual([0.85, 0.72, 0.58]);
  });
  it.each([[8000, 6000, { resizeWidth: 1024 }], [10000, 20000, { resizeHeight: 1024 }]])(
    'reduce fotos grandes de %i × %i antes de dibujarlas', async (width, height, resize) => {
      const decode = vi.fn().mockResolvedValue({ width: 1024, height: 768, close: vi.fn() });
      vi.stubGlobal('createImageBitmap', decode);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['ok'], { type: 'image/webp' })));
      const file = photo(width, height);
      const result = await compressProfileImage(file);
      expect(decode).toHaveBeenCalledWith(file, { ...resize, resizeQuality: 'high' });
      expect(result.size).toBeLessThanOrEqual(PROFILE_IMAGE_MAX_BYTES);
    },
  );
  it('rechaza dimensiones extremas antes de decodificar', async () => {
    const decode = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    await expect(compressProfileImage(photo(50000, 50000))).rejects.toThrow('dimensiones');
    expect(decode).not.toHaveBeenCalled();
  });
  it('lee dimensiones de una foto JPEG de cámara antes de reducirla', async () => {
    const header = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 8, 8, 0x17, 0x70, 0x1f, 0x40, 1]);
    const file = new File([header], 'camera.jpg', { type: 'image/jpeg' });
    const decode = vi.fn().mockResolvedValue({ width: 1024, height: 768, close: vi.fn() });
    vi.stubGlobal('createImageBitmap', decode);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['ok'], { type: 'image/webp' })));
    await compressProfileImage(file);
    expect(decode).toHaveBeenCalledWith(file, { resizeWidth: 1024, resizeQuality: 'high' });
  });
});
