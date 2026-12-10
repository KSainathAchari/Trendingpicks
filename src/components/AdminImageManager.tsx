import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ImagePlus,
  Link2,
  Loader2,
  RefreshCw,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { isSupabaseConfigured } from '../lib/supabase';
import { uploadProductOrCategoryImage } from '../services/storageService';
import {
  MAX_PRODUCT_IMAGES,
  MIN_RECOMMENDED_PRODUCT_IMAGES,
  RECOMMENDED_PRODUCT_IMAGES,
  probeImageLoadable,
  removeImageAt,
  reorderImages,
  replaceImageAt,
  setPrimaryImage,
  validateImageFile,
  validateProductImageUrl,
} from '../utils/productImages';
import { Button } from './Button';

interface AdminImageManagerProps {
  images: string[];
  onChange: (nextImages: string[]) => void;
  disabled?: boolean;
  storageMode?: 'auto' | 'local';
  ownerUserId?: string | null;
  onUploadStateChange?: (isUploading: boolean) => void;
}

interface PendingUploadPreview {
  id: string;
  fileName: string;
  previewUrl: string;
}

interface UploadProgressState {
  completed: number;
  total: number;
  currentFileName: string;
}

export function AdminImageManager({
  images,
  onChange,
  disabled = false,
  storageMode = 'auto',
  ownerUserId = null,
  onUploadStateChange,
}: AdminImageManagerProps) {
  const addInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const imagesRef = useRef<string[]>(images);
  imagesRef.current = images;
  const activeObjectUrlsRef = useRef<Set<string>>(new Set());

  const [uploading, setUploading] = useState(false);
  const [pendingUploads, setPendingUploads] = useState<PendingUploadPreview[]>([]);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(
    null,
  );
  const [replacingIndex, setReplacingIndex] = useState<number | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [checkingUrl, setCheckingUrl] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const usesSupabaseStorage = storageMode === 'auto' && isSupabaseConfigured();
  const remainingSlots = Math.max(
    0,
    MAX_PRODUCT_IMAGES - (images.length + pendingUploads.length),
  );

  useEffect(() => {
    const trackedUrls = activeObjectUrlsRef.current;
    return () => {
      for (const blobUrl of trackedUrls) {
        URL.revokeObjectURL(blobUrl);
      }
      trackedUrls.clear();
    };
  }, []);

  const setUploadingState = (next: boolean) => {
    setUploading(next);
    onUploadStateChange?.(next);
  };

  const openFilePicker = () => {
    if (disabled || uploading || remainingSlots <= 0) return;
    addInputRef.current?.click();
  };

  const handleUploadFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    event.stopPropagation();
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    if (files.length === 0) return;

    const availableSlots = Math.max(0, MAX_PRODUCT_IMAGES - imagesRef.current.length);
    if (files.length > availableSlots) {
      setSuccessMsg(null);
      setErrorMsg(
        `You can add up to ${availableSlots} more image${availableSlots === 1 ? '' : 's'} (maximum ${MAX_PRODUCT_IMAGES} images per product).`,
      );
      return;
    }

    for (const file of files) {
      const check = validateImageFile(file);
      if (!check.valid) {
        setSuccessMsg(null);
        setErrorMsg(check.reason || 'Unsupported image file.');
        return;
      }
    }

    setErrorMsg(null);
    setSuccessMsg(null);

    const staged = files.map((file, idx) => {
      const previewUrl = URL.createObjectURL(file);
      activeObjectUrlsRef.current.add(previewUrl);
      return {
        id: `pending-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        fileName: file.name,
        previewUrl,
      };
    });

    setPendingUploads(
      staged.map(({ id, fileName, previewUrl }) => ({ id, fileName, previewUrl })),
    );
    setUploadingState(true);
    setUploadProgress({
      completed: 0,
      total: staged.length,
      currentFileName: staged[0]?.fileName ?? '',
    });

    let runningImages = [...imagesRef.current];
    let uploadedCount = 0;

    try {
      for (let i = 0; i < staged.length; i++) {
        const item = staged[i];
        setUploadProgress({
          completed: i,
          total: staged.length,
          currentFileName: item.fileName,
        });

        const result = await uploadProductOrCategoryImage(item.file, 'products', {
          forceLocalPreview: !usesSupabaseStorage,
          ownerUserId: ownerUserId ?? undefined,
        });

        URL.revokeObjectURL(item.previewUrl);
        activeObjectUrlsRef.current.delete(item.previewUrl);

        runningImages = [...runningImages, result.url].slice(0, MAX_PRODUCT_IMAGES);
        imagesRef.current = runningImages;
        onChange(runningImages);

        setPendingUploads((prev) => prev.filter((p) => p.id !== item.id));
        uploadedCount += 1;
        setUploadProgress({
          completed: uploadedCount,
          total: staged.length,
          currentFileName: item.fileName,
        });
      }

      setSuccessMsg(
        usesSupabaseStorage
          ? `Uploaded ${uploadedCount} ${uploadedCount === 1 ? 'image' : 'images'} to the product-images storage bucket.`
          : `Added ${uploadedCount} ${uploadedCount === 1 ? 'image' : 'images'} to gallery preview.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to process selected images.',
      );
    } finally {
      for (const item of staged) {
        if (activeObjectUrlsRef.current.has(item.previewUrl)) {
          URL.revokeObjectURL(item.previewUrl);
          activeObjectUrlsRef.current.delete(item.previewUrl);
        }
      }
      setPendingUploads([]);
      setUploadProgress(null);
      setUploadingState(false);
    }
  };

  const handleReplaceFile = async (
    targetIdx: number,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    event.stopPropagation();
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) return;

    const check = validateImageFile(file);
    if (!check.valid) {
      setSuccessMsg(null);
      setErrorMsg(check.reason || 'Unsupported image file.');
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setReplacingIndex(targetIdx);
    setUploadingState(true);
    setUploadProgress({
      completed: 0,
      total: 1,
      currentFileName: file.name,
    });

    try {
      const result = await uploadProductOrCategoryImage(file, 'products', {
        forceLocalPreview: !usesSupabaseStorage,
        ownerUserId: ownerUserId ?? undefined,
      });
      const next = replaceImageAt(imagesRef.current, targetIdx, result.url);
      imagesRef.current = next;
      onChange(next);
      setUploadProgress({
        completed: 1,
        total: 1,
        currentFileName: file.name,
      });
      setSuccessMsg(
        usesSupabaseStorage
          ? `Replaced image #${targetIdx + 1} in product-images storage.`
          : `Replaced image #${targetIdx + 1} in gallery preview.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to replace product image.',
      );
    } finally {
      setReplacingIndex(null);
      setUploadProgress(null);
      setUploadingState(false);
    }
  };

  const handleAddByUrl = async () => {
    if (remainingSlots <= 0) {
      setSuccessMsg(null);
      setErrorMsg(`Maximum ${MAX_PRODUCT_IMAGES} images allowed per product.`);
      return;
    }

    const trimmed = urlInput.trim();
    const formatCheck = validateProductImageUrl(trimmed);
    if (!formatCheck.valid) {
      setSuccessMsg(null);
      setErrorMsg(formatCheck.reason || 'Invalid image URL.');
      return;
    }
    if (images.includes(trimmed)) {
      setSuccessMsg(null);
      setErrorMsg('This image is already attached to this product.');
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setCheckingUrl(true);
    try {
      const loadable = await probeImageLoadable(trimmed);
      if (!loadable) {
        setErrorMsg(
          'Could not load that image URL. Check that the link is public and points to a valid image.',
        );
        return;
      }
      const next = [...imagesRef.current, trimmed].slice(0, MAX_PRODUCT_IMAGES);
      imagesRef.current = next;
      onChange(next);
      setUrlInput('');
      setSuccessMsg('Added image URL to gallery.');
    } finally {
      setCheckingUrl(false);
    }
  };

  const handleUrlInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (!disabled && !uploading && !checkingUrl && remainingSlots > 0 && urlInput.trim()) {
        void handleAddByUrl();
      }
    }
  };

  const progressPercent = uploadProgress
    ? Math.max(
        10,
        Math.round((uploadProgress.completed / Math.max(1, uploadProgress.total)) * 100),
      )
    : 0;

  return (
    <div className="rounded-xl border border-gray-200 bg-[#F3F4F6]/60 p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#171A2C]">
            Product Gallery Images ({images.length}/{MAX_PRODUCT_IMAGES})
          </h3>
          <p className="text-xs text-[#4B5563] mt-0.5">
            {MIN_RECOMMENDED_PRODUCT_IMAGES}–{RECOMMENDED_PRODUCT_IMAGES} images
            recommended (up to {MAX_PRODUCT_IMAGES} supported · JPG, PNG, WebP,
            or AVIF, max 5 MB each). Image #1 is the primary card thumbnail.
          </p>
        </div>

        <div>
          <input
            ref={addInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            multiple
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => void handleUploadFiles(e)}
            disabled={disabled || uploading || remainingSlots <= 0}
            className="sr-only"
            id="admin-gallery-upload-input"
            aria-label="Upload product gallery images"
          />
          <Button
            type="button"
            variant="accent"
            size="sm"
            data-testid="upload-image-button"
            disabled={disabled || uploading || remainingSlots <= 0}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openFilePicker();
            }}
          >
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="w-4 h-4" aria-hidden="true" />
            )}
            {uploading ? 'Uploading...' : 'Upload Image'}
          </Button>
        </div>
      </div>

      <p className="text-xs text-[#171A2C]/80 bg-white border border-gray-200 rounded-lg px-3 py-2">
        {usesSupabaseStorage
          ? 'Supabase Storage active: uploaded photos are saved to your isolated product-images folder and stored on this product record.'
          : 'Preview mode: selected photos remain in browser session state until your Supabase project is connected.'}
      </p>

      {/* Live Upload Progress */}
      {uploading && uploadProgress && (
        <div
          role="status"
          aria-live="polite"
          data-testid="admin-image-upload-progress"
          className="rounded-lg bg-white border border-[#F4A62A]/60 px-3 py-2.5 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#171A2C]">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D98207] shrink-0" aria-hidden="true" />
              <span className="truncate">
                Uploading {Math.min(uploadProgress.completed + 1, uploadProgress.total)} of{' '}
                {uploadProgress.total}: {uploadProgress.currentFileName}
              </span>
            </span>
            <span className="tabular-nums text-[#9A5B00] shrink-0">
              {progressPercent}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
            <div
              className="h-full bg-[#F4A62A] transition-all duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* Add verified external or asset URL */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="relative flex-1">
          <Link2
            className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="url"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            onKeyDown={handleUrlInputKeyDown}
            disabled={disabled || uploading || checkingUrl || remainingSlots <= 0}
            placeholder="Or paste a verified HTTPS image URL..."
            aria-label="Add product image by URL"
            className="w-full h-10 pl-9 pr-3 text-xs sm:text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            disabled ||
            uploading ||
            checkingUrl ||
            remainingSlots <= 0 ||
            !urlInput.trim()
          }
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void handleAddByUrl();
          }}
          className="bg-white h-10"
        >
          {checkingUrl ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <ImagePlus className="w-4 h-4" aria-hidden="true" />
          )}
          Add Image URL
        </Button>
      </div>

      {images.length > 0 && images.length < MIN_RECOMMENDED_PRODUCT_IMAGES && (
        <p className="text-xs text-[#9A5B00] bg-[#FFF5E4] border border-[#F4A62A]/40 rounded-lg px-3 py-2">
          Tip: Add {MIN_RECOMMENDED_PRODUCT_IMAGES - images.length} more{' '}
          {MIN_RECOMMENDED_PRODUCT_IMAGES - images.length === 1
            ? 'image'
            : 'images'}{' '}
          for a complete 3–4 image Meesho-style gallery preview.
        </p>
      )}

      {successMsg && !errorMsg && (
        <p
          role="status"
          data-testid="admin-image-upload-success"
          className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </p>
      )}

      {errorMsg && (
        <p
          role="alert"
          className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
        >
          {errorMsg}
        </p>
      )}

      {/* Preview Grid */}
      {images.length === 0 && pendingUploads.length === 0 ? (
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openFilePicker();
          }}
          className="w-full border-2 border-dashed border-gray-300 rounded-xl bg-white py-8 px-4 flex flex-col items-center justify-center gap-2 text-center hover:border-[#171A2C] transition-colors cursor-pointer"
        >
          <ImagePlus className="w-7 h-7 text-[#6B7280]" aria-hidden="true" />
          <span className="text-sm font-semibold text-[#171A2C]">
            Click to upload 1 or more product images from your laptop
          </span>
          <span className="text-xs text-[#6B7280]">
            Instant preview · Image #1 becomes the primary thumbnail
          </span>
        </button>
      ) : (
        <div
          data-testid="admin-image-preview-grid"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          {images.map((src, idx) => {
            const isPrimary = idx === 0;
            const isReplacingThisSlot = replacingIndex === idx;
            return (
              <div
                key={`${src}-${idx}`}
                data-testid={`admin-image-slot-${idx}`}
                className={`rounded-xl bg-white border p-2.5 flex flex-col gap-2.5 ${
                  isPrimary
                    ? 'border-[#171A2C] ring-2 ring-[#F4A62A]/70'
                    : 'border-gray-200'
                }`}
              >
                <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-[#F3F4F6] border border-gray-100">
                  <img
                    src={src}
                    alt={`Product gallery slot ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                  {isReplacingThisSlot && (
                    <div className="absolute inset-0 bg-[#171A2C]/60 flex items-center justify-center gap-1.5 text-white text-xs font-bold">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Replacing...
                    </div>
                  )}
                  <span
                    className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[11px] font-bold ${
                      isPrimary
                        ? 'bg-[#171A2C] text-[#F4A62A]'
                        : 'bg-white/95 text-[#171A2C] border border-gray-200'
                    }`}
                  >
                    {isPrimary ? 'Primary · #1' : `Image #${idx + 1}`}
                  </span>
                </div>

                {/* Controls: Reorder, Primary, Replace, Remove */}
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={disabled || uploading || idx === 0}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onChange(reorderImages(images, idx, idx - 1));
                      }}
                      aria-label={`Move image ${idx + 1} earlier`}
                      title="Move earlier"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 text-[#171A2C] hover:bg-[#F3F4F6] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={
                        disabled || uploading || idx === images.length - 1
                      }
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onChange(reorderImages(images, idx, idx + 1));
                      }}
                      aria-label={`Move image ${idx + 1} later`}
                      title="Move later"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 text-[#171A2C] hover:bg-[#F3F4F6] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {!isPrimary && (
                      <button
                        type="button"
                        disabled={disabled || uploading}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onChange(setPrimaryImage(images, idx));
                        }}
                        aria-label={`Set image ${idx + 1} as primary`}
                        title="Set as Primary"
                        className="inline-flex items-center gap-1 h-8 px-2 rounded-lg border border-gray-200 text-[11px] font-semibold text-[#171A2C] hover:bg-[#FFF5E4] hover:border-[#F4A62A] cursor-pointer"
                      >
                        <Star className="w-3 h-3 text-[#F4A62A]" aria-hidden="true" />
                        Primary
                      </button>
                    )}

                    <input
                      ref={(el) => {
                        replaceInputRefs.current[idx] = el;
                      }}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => void handleReplaceFile(idx, e)}
                      disabled={disabled || uploading}
                      className="sr-only"
                      id={`admin-gallery-replace-input-${idx}`}
                      aria-label={`Upload replacement file for image ${idx + 1}`}
                    />
                    <button
                      type="button"
                      disabled={disabled || uploading}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        replaceInputRefs.current[idx]?.click();
                      }}
                      aria-label={`Replace image ${idx + 1}`}
                      title="Replace image"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 text-[#171A2C] hover:bg-[#F3F4F6] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      disabled={disabled || uploading}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onChange(removeImageAt(images, idx));
                      }}
                      aria-label={`Remove image ${idx + 1}`}
                      title="Remove image"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 text-red-600 hover:bg-red-50 hover:border-red-200 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {pendingUploads.map((pending, pIdx) => (
            <div
              key={pending.id}
              data-testid={`admin-image-pending-${pIdx}`}
              className="rounded-xl bg-white border border-[#F4A62A] p-2.5 flex flex-col gap-2"
            >
              <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-[#F3F4F6] border border-gray-100">
                <img
                  src={pending.previewUrl}
                  alt={`Uploading preview ${pending.fileName}`}
                  className="w-full h-full object-contain opacity-85"
                />
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#171A2C] text-[#F4A62A] text-[11px] font-bold">
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  Uploading...
                </span>
              </div>
              <p className="text-[11px] font-medium text-[#4B5563] truncate">
                {pending.fileName}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
