import { isValidImageSrc } from './catalog.ts';

export const MIN_RECOMMENDED_PRODUCT_IMAGES = 3;
export const RECOMMENDED_PRODUCT_IMAGES = 4;
export const MAX_PRODUCT_IMAGES = 12;
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_PRODUCT_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
] as const;

const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif']);

export interface ImageValidationResult {
  valid: boolean;
  reason?: string;
}

export function normalizeProductImages(
  primaryImage?: string | null,
  imageUrls?: ReadonlyArray<string | null | undefined> | null,
  maxImages = MAX_PRODUCT_IMAGES,
): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  const pushIfValid = (raw?: string | null) => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed || !isValidImageSrc(trimmed) || seen.has(trimmed)) {
      return;
    }
    seen.add(trimmed);
    normalized.push(trimmed);
  };

  if (Array.isArray(imageUrls)) {
    for (const candidate of imageUrls) {
      pushIfValid(candidate);
      if (normalized.length >= maxImages) {
        return normalized;
      }
    }
  }

  if (normalized.length === 0) {
    pushIfValid(primaryImage);
  }

  return normalized.slice(0, maxImages);
}

export function getPrimaryProductImage(product: {
  image?: string | null;
  images?: ReadonlyArray<string> | null;
}): string {
  const normalized = normalizeProductImages(product.image, product.images);
  return normalized[0] ?? '';
}

export function validateImageFile(file: {
  name: string;
  type: string;
  size: number;
}): ImageValidationResult {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      reason: `${file.name || 'Selected file'} is empty.`,
    };
  }

  if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      reason: `${file.name} is ${sizeMb} MB. Maximum allowed image size is 5 MB.`,
    };
  }

  const mime = (file.type || '').toLowerCase().trim();
  const ext = (file.name.split('.').pop() || '').toLowerCase().trim();
  const mimeAllowed = (ALLOWED_PRODUCT_IMAGE_MIME_TYPES as readonly string[]).includes(
    mime,
  );
  const extAllowed = ALLOWED_IMAGE_EXTENSIONS.has(ext);

  if (!mimeAllowed && !(mime === '' && extAllowed)) {
    return {
      valid: false,
      reason: `${file.name} has an unsupported format. Use JPG, PNG, WebP, or AVIF.`,
    };
  }

  return { valid: true };
}

export function validateProductImageUrl(rawUrl: string): ImageValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      reason: 'Enter an image URL.',
    };
  }
  if (!isValidImageSrc(trimmed)) {
    return {
      valid: false,
      reason: 'Image URLs must use https:// or an app-relative / path.',
    };
  }
  return { valid: true };
}

export function reorderImages(
  images: ReadonlyArray<string>,
  fromIndex: number,
  toIndex: number,
): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= images.length ||
    toIndex >= images.length ||
    fromIndex === toIndex
  ) {
    return [...images];
  }
  const copy = [...images];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function setPrimaryImage(
  images: ReadonlyArray<string>,
  index: number,
): string[] {
  return reorderImages(images, index, 0);
}

export function removeImageAt(
  images: ReadonlyArray<string>,
  index: number,
): string[] {
  if (index < 0 || index >= images.length) {
    return [...images];
  }
  return images.filter((_, idx) => idx !== index);
}

export function replaceImageAt(
  images: ReadonlyArray<string>,
  index: number,
  newUrl: string,
): string[] {
  const trimmed = newUrl.trim();
  if (
    index < 0 ||
    index >= images.length ||
    !trimmed ||
    !isValidImageSrc(trimmed)
  ) {
    return [...images];
  }
  const withoutDuplicate = images.map((url, idx) =>
    idx === index ? trimmed : url,
  );
  return normalizeProductImages(withoutDuplicate[0], withoutDuplicate);
}

export async function createLocalImagePreviewUrl(file: File): Promise<string> {
  const validation = validateImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.reason || 'Unsupported image file.');
  }
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(file);
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error(`Unable to preview ${file.name}.`));
        }
      };
      reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
      reader.readAsDataURL(file);
    });
  }
  throw new Error('Browser file preview is unavailable in this environment.');
}

export function probeImageLoadable(
  url: string,
  timeoutMs = 8000,
): Promise<boolean> {
  const trimmed = url.trim();
  if (!trimmed || !isValidImageSrc(trimmed)) {
    return Promise.resolve(false);
  }
  if (typeof Image === 'undefined') {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.referrerPolicy = 'no-referrer';
    img.src = trimmed;
  });
}

export function getCardThumbnailUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/-full\.(webp|jpg|jpeg|png)(\?.*)?$/i.test(trimmed)) {
    return trimmed.replace(/-full\.(webp|jpg|jpeg|png)(\?.*)?$/i, '-thumb.$1$2');
  }
  return trimmed;
}

export function getFullResolutionImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/-thumb\.(webp|jpg|jpeg|png)(\?.*)?$/i.test(trimmed)) {
    return trimmed.replace(/-thumb\.(webp|jpg|jpeg|png)(\?.*)?$/i, '-full.$1$2');
  }
  return trimmed;
}

async function transcodeImageWithCanvas(
  file: File,
  options: { maxDimension: number; quality: number; suffix: string },
): Promise<File | null> {
  if (
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function'
  ) {
    return null;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(
      1,
      options.maxDimension / Math.max(1, bitmap.width, bitmap.height),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/webp', options.quality);
    });
    if (!blob || blob.size === 0) return null;

    const baseName = (file.name || 'image').replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}${options.suffix}.webp`, {
      type: 'image/webp',
      lastModified: Date.now(),
    });
  } catch {
    return null;
  }
}

export async function optimizeImageForUpload(
  file: File,
  options?: { maxDimension?: number; quality?: number },
): Promise<File> {
  const maxDimension = options?.maxDimension ?? 1400;
  const quality = options?.quality ?? 0.84;
  const transcoded = await transcodeImageWithCanvas(file, {
    maxDimension,
    quality,
    suffix: '-full',
  });
  if (
    transcoded &&
    (transcoded.size < file.size || file.type !== 'image/webp')
  ) {
    return transcoded;
  }
  return file;
}

export async function generateThumbnailFile(
  file: File,
  options?: { maxDimension?: number; quality?: number },
): Promise<File | null> {
  return transcodeImageWithCanvas(file, {
    maxDimension: options?.maxDimension ?? 480,
    quality: options?.quality ?? 0.78,
    suffix: '-thumb',
  });
}

