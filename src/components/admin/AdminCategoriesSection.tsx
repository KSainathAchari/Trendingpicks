import {
  CheckCircle2,
  Eye,
  EyeOff,
  FolderKanban,
  ImagePlus,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { CategoryMutationInput } from '../../context/CatalogContext';
import { uploadProductOrCategoryImage } from '../../services/storageService';
import type { Category, Product } from '../../types/catalog';
import { buildProductSlug } from '../../utils/catalog';
import {
  validateImageFile,
  validateProductImageUrl,
} from '../../utils/productImages';
import { Button } from '../Button';
import { ProductMedia } from '../ProductMedia';

interface AdminCategoriesSectionProps {
  categories: Category[];
  products: Product[];
  isSupabaseLive?: boolean;
  isOwner?: boolean;
  currentUserId?: string | null;
  onAddCategory: (input: CategoryMutationInput) => Promise<Category> | Category;
  onUpdateCategory: (
    categoryId: string,
    patch: Partial<CategoryMutationInput>,
  ) => Promise<void> | void;
  onRemoveCategory: (
    categoryId: string,
  ) => Promise<{ ok: boolean; reason?: string }> | { ok: boolean; reason?: string };
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function AdminCategoriesSection({
  categories,
  products,
  isSupabaseLive = false,
  isOwner = false,
  currentUserId = null,
  onAddCategory,
  onUpdateCategory,
  onRemoveCategory,
  onNotify,
}: AdminCategoriesSectionProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [active, setActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const productCountByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [products]);

  const resetForm = () => {
    setEditId(null);
    setName('');
    setSlug('');
    setDescription('');
    setImageUrl('');
    setActive(true);
    setFormError(null);
  };

  const handleUploadCategoryImage = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const validation = validateImageFile(file);
    if (!validation.valid) {
      setFormError(validation.reason || 'Unsupported image file.');
      return;
    }

    try {
      const uploaded = await uploadProductOrCategoryImage(file, 'categories', {
        ownerUserId: currentUserId ?? undefined,
      });
      setImageUrl(uploaded.url);
      setFormError(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to upload category image.',
      );
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const cleanName = name.trim();
    const cleanSlug = (slug.trim() || buildProductSlug(cleanName)).trim();
    if (!cleanName || !cleanSlug) {
      setFormError('Category name and URL slug are required.');
      return;
    }

    if (imageUrl.trim()) {
      const urlCheck = validateProductImageUrl(imageUrl);
      if (!urlCheck.valid) {
        setFormError(urlCheck.reason || 'Invalid category cover image URL.');
        return;
      }
    }

    const duplicateSlug = categories.some(
      (c) => c.slug.toLowerCase() === cleanSlug.toLowerCase() && c.id !== editId,
    );
    if (duplicateSlug) {
      setFormError(`Slug "${cleanSlug}" is already used by another category.`);
      return;
    }

    setIsSaving(true);
    const storageTarget = isSupabaseLive ? 'Supabase database' : 'session state';
    try {
      if (editId) {
        await onUpdateCategory(editId, {
          name: cleanName,
          slug: cleanSlug,
          description,
          imageUrl,
          active,
        });
        onNotify({
          type: 'success',
          text: `Updated category "${cleanName}" in ${storageTarget}.`,
        });
      } else {
        const created = await onAddCategory({
          name: cleanName,
          slug: cleanSlug,
          description,
          imageUrl,
          active,
        });
        onNotify({
          type: 'success',
          text: `Created category "${created.name}" in ${storageTarget}.`,
        });
      }
      resetForm();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save category.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleStartEdit = (cat: Category) => {
    setFormError(null);
    setEditId(cat.id);
    setName(cat.name);
    setSlug(cat.slug);
    setDescription(cat.description);
    setImageUrl(cat.imageUrl ?? '');
    setActive(cat.active !== false);
  };

  const handleConfirmDelete = async (cat: Category) => {
    try {
      const result = await onRemoveCategory(cat.id);
      setConfirmDeleteId(null);
      if (!result.ok) {
        onNotify({
          type: 'error',
          text: result.reason || 'Unable to remove category safely.',
        });
        return;
      }
      if (editId === cat.id) {
        resetForm();
      }
      onNotify({
        type: 'success',
        text: `Removed category "${cat.name}" from ${isSupabaseLive ? 'Supabase database' : 'session state'}.`,
      });
    } catch (err) {
      setConfirmDeleteId(null);
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove category.',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg sm:text-xl font-extrabold text-[#171A2C]">
          Category Management
        </h2>
        <p className="text-xs text-[#6B7280]">
          Create departments, upload cover visuals, toggle storefront
          visibility, and protect categories that contain active products.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Add / Edit Category Form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          data-testid="admin-category-form"
          className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-gray-100">
            <h3 className="text-base font-bold text-[#171A2C] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#D98207]" aria-hidden="true" />
              {editId ? 'Edit Category' : 'Add New Category'}
            </h3>
            {editId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetForm}
              >
                New Category
              </Button>
            )}
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-800"
            >
              {formError}
            </div>
          )}

          <div>
            <label
              htmlFor="admin-cat-name"
              className="block text-xs font-semibold text-[#171A2C] mb-1"
            >
              Category Name
            </label>
            <input
              id="admin-cat-name"
              type="text"
              required
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (!editId) {
                  setSlug(buildProductSlug(next));
                }
              }}
              placeholder="e.g. Festive Kurtis"
              className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
            />
          </div>

          <div>
            <label
              htmlFor="admin-cat-slug"
              className="block text-xs font-semibold text-[#171A2C] mb-1"
            >
              URL Slug
            </label>
            <input
              id="admin-cat-slug"
              type="text"
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="festive-kurtis"
              className="w-full h-10 px-3 text-sm font-mono border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
            />
          </div>

          <div>
            <label
              htmlFor="admin-cat-desc"
              className="block text-xs font-semibold text-[#171A2C] mb-1"
            >
              Description
            </label>
            <textarea
              id="admin-cat-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description shown on category archive..."
              className="w-full p-3 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="admin-cat-image"
                className="block text-xs font-semibold text-[#171A2C]"
              >
                Category Cover Image
              </label>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => void handleUploadCategoryImage(e)}
                  className="sr-only"
                  id="admin-cat-upload"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#D98207] hover:underline cursor-pointer"
                >
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  Upload File
                </button>
              </div>
            </div>

            <input
              id="admin-cat-image"
              type="url"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://... or upload an image file"
              className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
            />

            {imageUrl.trim() && (
              <div className="flex items-center gap-3 p-2 rounded-xl bg-[#F3F4F6] border border-gray-200">
                <div className="w-14 h-11 rounded-lg overflow-hidden bg-white shrink-0 border border-gray-200">
                  <ProductMedia
                    src={imageUrl}
                    alt={name || 'Category preview'}
                    aspectClass="w-full h-full"
                  />
                </div>
                <span className="text-[11px] text-[#4B5563] truncate flex-1">
                  Category cover preview active
                </span>
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="text-[11px] font-semibold text-red-700 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-[#171A2C] cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="w-4 h-4 rounded border-gray-300"
            />
            Enabled on storefront navigation &amp; tiles
          </label>

          <div className="flex items-center gap-2 pt-2">
            <Button
              type="submit"
              variant="accent"
              size="md"
              disabled={isSaving}
              className="font-bold"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              {isSaving
                ? 'Saving...'
                : editId
                  ? 'Save Category'
                  : 'Add Category'}
            </Button>
            {editId && (
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={resetForm}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>

        {/* Category List */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between text-xs text-[#6B7280]">
            <span className="font-semibold text-[#171A2C]">
              {categories.length} Categories
            </span>
            <span>Safe delete blocks removal while products remain assigned</span>
          </div>

          <div className="divide-y divide-gray-100">
            {categories.map((cat) => {
              const assignedCount = productCountByCategory.get(cat.id) ?? 0;
              const isEnabled = cat.active !== false;
              const isConfirming = confirmDeleteId === cat.id;
              const canManageCategory =
                !isSupabaseLive ||
                isOwner ||
                (Boolean(currentUserId) && cat.createdBy === currentUserId);

              return (
                <div
                  key={cat.id}
                  data-testid={`admin-category-row-${cat.slug}`}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-14 h-12 shrink-0 rounded-xl overflow-hidden border border-gray-200 bg-[#F3F4F6] flex items-center justify-center">
                      {cat.imageUrl ? (
                        <ProductMedia
                          src={cat.imageUrl}
                          alt={cat.name}
                          aspectClass="w-full h-full"
                        />
                      ) : (
                        <ImagePlus
                          className="w-5 h-5 text-[#6B7280]"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#171A2C]">
                          {cat.name}
                        </p>
                        <span className="px-2 py-0.5 rounded bg-[#F3F4F6] text-[11px] font-semibold text-[#171A2C] tabular-nums">
                          {assignedCount}{' '}
                          {assignedCount === 1 ? 'product' : 'products'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            isEnabled
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-gray-200 text-gray-700'
                          }`}
                        >
                          {isEnabled ? 'Enabled' : 'Disabled'}
                        </span>
                        {!canManageCategory && (
                          <span className="px-2 py-0.5 rounded bg-[#FFF5E4] text-[11px] font-semibold text-[#9A5B00]">
                            Shared (SUPER ADMIN)
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-[#6B7280]">
                        /{cat.slug}
                      </p>
                      {cat.description && (
                        <p className="text-xs text-[#4B5563] mt-0.5 line-clamp-1">
                          {cat.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!canManageCategory ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280]">
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        Shared storefront category
                      </span>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            void Promise.resolve(
                              onUpdateCategory(cat.id, { active: !isEnabled }),
                            ).catch((err) =>
                              onNotify({
                                type: 'error',
                                text:
                                  err instanceof Error
                                    ? err.message
                                    : 'Unable to update category visibility.',
                              }),
                            );
                          }}
                        >
                          {isEnabled ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                              Disable
                            </>
                          ) : (
                            <>
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              Enable
                            </>
                          )}
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleStartEdit(cat)}
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Edit
                        </Button>

                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                            <button
                              type="button"
                              onClick={() => void handleConfirmDelete(cat)}
                              className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-bold hover:bg-red-700 cursor-pointer"
                            >
                              Confirm Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 rounded bg-white border border-gray-300 text-[11px] font-semibold text-[#171A2C] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setConfirmDeleteId(cat.id)}
                            className="text-red-700 hover:bg-red-50 hover:border-red-200"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Remove
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            {categories.length === 0 && (
              <div className="p-8 text-center text-sm text-[#4B5563]">
                <FolderKanban className="w-6 h-6 mx-auto mb-2 text-[#6B7280]" />
                No categories configured. Add your first category on the left.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
