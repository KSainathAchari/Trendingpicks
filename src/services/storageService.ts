import { isSupabaseConfigured, requireSupabaseClient } from '../lib/supabase.ts';
import {
  createLocalImagePreviewUrl,
  generateThumbnailFile,
  optimizeImageForUpload,
  validateImageFile,
} from '../utils/productImages.ts';

export const PRODUCT_IMAGES_BUCKET = 'product-images';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

function buildSafeStorageObjectPath(
  file: File,
  folder: 'products' | 'categories',
  ownerFolderId: string,
  suffix = '',
): string {
  const ext = MIME_TO_EXT[file.type.toLowerCase()] ?? 'jpg';
  const rawBase = file.name.replace(/\.[^.]+$/, '');
  const cleanBase = rawBase
    .toLowerCase()
    .replace(/-(full|thumb)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'image';
  const nonce = Math.random().toString(36).slice(2, 8);
  const safeOwner = ownerFolderId.replace(/[^a-zA-Z0-9_-]/g, '') || 'workspace';
  return `${folder}/${safeOwner}/${Date.now()}-${nonce}-${cleanBase}${suffix}.${ext}`;
}

function formatStorageUploadError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('bucket') && lower.includes('not found')) {
    return `Supabase Storage bucket "${PRODUCT_IMAGES_BUCKET}" was not found. Run supabase/setup_complete.sql in your Supabase SQL Editor to create it.`;
  }
  if (
    lower.includes('row-level security') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('not allowed')
  ) {
    return 'Storage upload was blocked by Supabase security rules. Ensure your Owner/Admin account is verified and migration 006_per_admin_data_isolation.sql is applied.';
  }
  if (lower.includes('payload too large') || lower.includes('file size')) {
    return 'Selected image exceeds the 5 MB upload size limit.';
  }
  return `Image upload to Supabase Storage failed: ${message}`;
}

export async function uploadProductOrCategoryImage(
  file: File,
  folder: 'products' | 'categories' = 'products',
  options?: {
    forceLocalPreview?: boolean;
    ownerUserId?: string;
    client?: ReturnType<typeof requireSupabaseClient>;
  },
): Promise<{
  url: string;
  thumbnailUrl?: string;
  storedInBucket: boolean;
  objectPath?: string;
}> {
  const validation = validateImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.reason || 'Unsupported image file.');
  }

  if (options?.forceLocalPreview || (!options?.client && !isSupabaseConfigured())) {
    const localUrl = await createLocalImagePreviewUrl(file);
    return { url: localUrl, storedInBucket: false };
  }

  const client = options?.client ?? requireSupabaseClient();
  let ownerId = options?.ownerUserId?.trim() ?? '';
  if (!ownerId) {
    const { data: sessionData } = await client.auth.getSession().catch(() => ({
      data: { session: null },
    }));
    ownerId = sessionData.session?.user?.id ?? '';
  }
  if (!ownerId) {
    const { data: userData } = await client.auth.getUser().catch(() => ({
      data: { user: null },
    }));
    ownerId = userData.user?.id ?? '';
  }
  if (!ownerId) {
    throw new Error(
      'Authenticated Owner or Admin session required to upload product images.',
    );
  }

  const [optimizedFile, thumbFile] = await Promise.all([
    optimizeImageForUpload(file),
    folder === 'products' ? generateThumbnailFile(file) : Promise.resolve(null),
  ]);

  const usePairSuffix =
    optimizedFile.type === 'image/webp' && thumbFile !== null;
  const objectPath = buildSafeStorageObjectPath(
    optimizedFile,
    folder,
    ownerId,
    usePairSuffix ? '-full' : '',
  );

  const { error } = await client.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .upload(objectPath, optimizedFile, {
      cacheControl: '31536000',
      upsert: false,
      contentType: optimizedFile.type,
    });

  if (error) {
    throw new Error(formatStorageUploadError(error.message));
  }

  const { data } = client.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .getPublicUrl(objectPath);

  if (!data?.publicUrl) {
    throw new Error('Supabase Storage did not return a public image URL.');
  }

  let thumbnailUrl: string | undefined;
  if (usePairSuffix && thumbFile) {
    const thumbPath = objectPath.replace(/-full\.webp$/i, '-thumb.webp');
    const thumbUpload = await client.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .upload(thumbPath, thumbFile, {
        cacheControl: '31536000',
        upsert: false,
        contentType: thumbFile.type,
      });
    if (!thumbUpload.error) {
      const thumbPublic = client.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .getPublicUrl(thumbPath);
      if (thumbPublic.data?.publicUrl) {
        thumbnailUrl = thumbPublic.data.publicUrl;
      }
    }
  }

  return {
    url: data.publicUrl,
    thumbnailUrl,
    storedInBucket: true,
    objectPath,
  };
}
