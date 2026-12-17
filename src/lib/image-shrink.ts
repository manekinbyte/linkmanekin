/** Kecilkan foto besar di browser agar muat di batas unggah CMS, tanpa mengubah batas server. */
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

/** Dicoba berurutan sampai hasilnya muat: [sisi terpanjang (px), kualitas]. */
export const SHRINK_STEPS = [
  [2400, 0.86],
  [2000, 0.82],
  [1600, 0.8],
  [1200, 0.76],
] as const;

export function fitWithin(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export async function shrinkToLimit(
  source: { width: number; height: number },
  limit: number,
  encode: (width: number, height: number, quality: number) => Promise<Blob | null>,
): Promise<Blob | null> {
  for (const [edge, quality] of SHRINK_STEPS) {
    const { width, height } = fitWithin(source.width, source.height, edge);
    const blob = await encode(width, height, quality);
    if (blob && blob.size <= limit) return blob;
  }
  return null;
}

function canvasBlob(bitmap: ImageBitmap, width: number, height: number, type: string, quality: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return Promise.resolve(null);
  if (type === 'image/jpeg') {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Berkas yang sudah muat dikembalikan apa adanya. */
export async function prepareUpload(file: File, limit: number): Promise<File> {
  if (file.size <= limit) return file;
  if (file.size > MAX_SOURCE_BYTES) throw new Error(`${file.name}: ukuran foto maksimal 25 MiB.`);
  const failure = `${file.name}: foto tidak bisa dikecilkan otomatis. Perkecil dulu di bawah 2 MiB.`;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error(failure);
  try {
    const blob = await shrinkToLimit(bitmap, limit, async (width, height, quality) => {
      const webp = await canvasBlob(bitmap, width, height, 'image/webp', quality);
      // Browser tanpa encoder WebP diam-diam menghasilkan PNG.
      return webp?.type === 'image/webp' ? webp : canvasBlob(bitmap, width, height, 'image/jpeg', quality);
    });
    if (!blob) throw new Error(failure);
    const extension = blob.type === 'image/webp' ? 'webp' : 'jpg';
    return new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.${extension}`, { type: blob.type });
  } finally {
    bitmap.close();
  }
}
