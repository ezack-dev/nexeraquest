const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_DIMENSION = 1280;
const MAX_DATA_URL_CHARS = 1_350_000;

/**
 * Validates and compresses a user-selected screenshot into a compact JPEG/WebP Data URL
 */
export async function compressScreenshotFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Please upload a PNG, JPEG, or WebP screenshot.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Screenshot file is too large (max 10MB before compression).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    el.src = rawDataUrl;
  });

  const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height, 1));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for image processing.');
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let compressed = canvas.toDataURL('image/jpeg', 0.82);
  if (compressed.length > MAX_DATA_URL_CHARS) {
    compressed = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (compressed.length > MAX_DATA_URL_CHARS) {
    throw new Error('Compressed screenshot is still too large. Please crop or use a smaller image.');
  }

  return compressed;
}
