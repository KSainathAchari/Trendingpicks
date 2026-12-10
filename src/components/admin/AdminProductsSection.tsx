import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  FileSpreadsheet,
  Images,
  Loader2,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { Link } from 'react-router-dom';
import type { ProductMutationInput } from '../../context/CatalogContext';
import {
  exportWorkspaceProductsAllBatches,
  searchAdminProductsPage,
  type BulkImportItemPayload,
  type BulkUpdateAction,
  type BulkUpsertResult,
  type WorkspaceExportRow,
} from '../../services/productService';
import type { AdminRole, Category, Product } from '../../types/catalog';
import {
  buildBulkProductsCsvTemplate,
  parseBulkProductsCsv,
  serializeProductsToCsv,
  type BulkCsvParseResult,
} from '../../utils/bulkProductsCsv';
import {
  buildProductSlug,
  calculateDiscountPercent,
  formatInr,
  isValidAffiliateUrl,
} from '../../utils/catalog';
import {
  getPrimaryProductImage,
  MAX_PRODUCT_IMAGES,
  normalizeProductImages,
} from '../../utils/productImages';
import { AdminImageManager } from '../AdminImageManager';
import { Button } from '../Button';
import { ProductMedia } from '../ProductMedia';

export interface OwnerCreatorInfo {
  fullName: string;
  email: string;
  role: AdminRole;
}

interface AdminProductsSectionProps {
  products: Product[];
  categories: Category[];
  isSupabaseLive?: boolean;
  isOwner?: boolean;
  currentUserId?: string | null;
  ownerSelectedAdminId?: string;
  totalCatalogCount?: number;
  ownerCreatorsById?: Record<string, OwnerCreatorInfo>;
  formOpenSignal?: number;
  onAddProduct: (input: ProductMutationInput) => Promise<Product> | Product;
  onUpdateProduct: (
    productId: string,
    patch: Partial<ProductMutationInput>,
  ) => Promise<void> | void;
  onDeleteProduct: (productId: string) => Promise<void> | void;
  onBulkImportProducts?: (
    items: ReadonlyArray<BulkImportItemPayload>,
    mode: 'create_or_skip' | 'upsert_existing',
    onProgress?: (completed: number, total: number) => void,
  ) => Promise<BulkUpsertResult>;
  onBulkUpdateProducts?: (
    productIds: ReadonlyArray<string>,
    action: BulkUpdateAction,
    categoryId?: string | null,
  ) => Promise<{ updatedCount: number }>;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

interface ProductFormState {
  id: string | null;
  name: string;
  slug: string;
  categoryId: string;
  price: string;
  originalPrice: string;
  affiliateUrl: string;
  description: string;
  highlightsText: string;
  images: string[];
  active: boolean;
  featured: boolean;
}

function emptyForm(defaultCategoryId: string): ProductFormState {
  return {
    id: null,
    name: '',
    slug: '',
    categoryId: defaultCategoryId,
    price: '',
    originalPrice: '',
    affiliateUrl: '',
    description: '',
    highlightsText: '',
    images: [],
    active: true,
    featured: true,
  };
}

const ADMIN_PAGE_SIZE = 25;

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AdminProductsSection({
  products,
  categories,
  isSupabaseLive = false,
  isOwner = false,
  currentUserId = null,
  ownerSelectedAdminId = 'all',
  totalCatalogCount,
  ownerCreatorsById,
  formOpenSignal = 0,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onBulkImportProducts,
  onBulkUpdateProducts,
  onNotify,
}: AdminProductsSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft'>(
    'all',
  );
  const [affiliateFilter, setAffiliateFilter] = useState<
    'all' | 'configured' | 'pending'
  >('all');
  const [sortBy, setSortBy] = useState<'newest' | 'price-asc' | 'price-desc'>(
    'newest',
  );
  const [pageIndex, setPageIndex] = useState(0);

  // Server-side admin page state (used when isSupabaseLive is true)
  const [serverPageItems, setServerPageItems] = useState<Product[]>(() =>
    products.slice(0, ADMIN_PAGE_SIZE),
  );
  const [serverTotalCount, setServerTotalCount] = useState<number>(
    totalCatalogCount ?? products.length,
  );
  const [isLoadingServerPage, setIsLoadingServerPage] = useState(false);
  const [serverPageError, setServerPageError] = useState<string | null>(null);
  const [serverRefreshTick, setServerRefreshTick] = useState(0);
  const serverRequestSeqRef = useRef(0);

  // Selection & bulk update state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCategoryTarget, setBulkCategoryTarget] = useState(
    categories[0]?.id ?? '',
  );
  const [isRunningBulkAction, setIsRunningBulkAction] = useState(false);

  // Bulk CSV Import & Export state
  const [bulkPanelOpen, setBulkPanelOpen] = useState(false);
  const [csvImportMode, setCsvImportMode] = useState<
    'create_or_skip' | 'upsert_existing'
  >('create_or_skip');
  const [csvFileName, setCsvFileName] = useState('');
  const [csvParseResult, setCsvParseResult] = useState<BulkCsvParseResult | null>(
    null,
  );
  const [csvProgress, setCsvProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [isImportingCsv, setIsImportingCsv] = useState(false);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const csvFileInputRef = useRef<HTMLInputElement>(null);

  const [formOpen, setFormOpen] = useState(formOpenSignal > 0);
  const [lastHandledSignal, setLastHandledSignal] = useState(formOpenSignal);
  const [form, setForm] = useState<ProductFormState>(() =>
    emptyForm(categories[0]?.id ?? ''),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(ADMIN_PAGE_SIZE);

  if (formOpenSignal !== lastHandledSignal) {
    setLastHandledSignal(formOpenSignal);
    if (formOpenSignal > 0) {
      setForm(emptyForm(categories[0]?.id ?? ''));
      setFormError(null);
      setIsUploadingImages(false);
      setFormOpen(true);
    }
  }

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPageIndex(0);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [debouncedQuery, searchQuery]);

  useEffect(() => {
    setPageIndex(0);
    setSelectedIds([]);
  }, [categoryFilter, statusFilter, affiliateFilter, sortBy, ownerSelectedAdminId]);

  useEffect(() => {
    if (!bulkCategoryTarget && categories[0]?.id) {
      setBulkCategoryTarget(categories[0].id);
    }
  }, [bulkCategoryTarget, categories]);

  const fetchCurrentAdminServerPage = useCallback(async () => {
    if (!isSupabaseLive) return;
    const reqId = ++serverRequestSeqRef.current;
    setIsLoadingServerPage(true);
    setServerPageError(null);

    try {
      const res = await searchAdminProductsPage({
        scopeUserId: currentUserId ?? undefined,
        isOwner,
        filterByAdminId: isOwner ? ownerSelectedAdminId : null,
        searchQuery: debouncedQuery,
        categoryId: categoryFilter,
        status: statusFilter,
        affiliate: affiliateFilter,
        sortBy,
        limit: ADMIN_PAGE_SIZE,
        offset: pageIndex * ADMIN_PAGE_SIZE,
      });
      if (serverRequestSeqRef.current !== reqId) return;
      setServerPageItems(res.items);
      setServerTotalCount(res.totalCount);
    } catch (err) {
      if (serverRequestSeqRef.current !== reqId) return;
      setServerPageError(
        err instanceof Error ? err.message : 'Unable to query workspace products.',
      );
    } finally {
      if (serverRequestSeqRef.current === reqId) {
        setIsLoadingServerPage(false);
      }
    }
  }, [
    affiliateFilter,
    categoryFilter,
    currentUserId,
    debouncedQuery,
    isOwner,
    isSupabaseLive,
    ownerSelectedAdminId,
    pageIndex,
    sortBy,
    statusFilter,
  ]);

  useEffect(() => {
    if (!isSupabaseLive) return;
    void fetchCurrentAdminServerPage();
  }, [fetchCurrentAdminServerPage, serverRefreshTick, products, isSupabaseLive]);

  const calculatedDiscount = useMemo(() => {
    const selling = Number(form.price);
    const original = Number(form.originalPrice);
    return calculateDiscountPercent(selling, original);
  }, [form.price, form.originalPrice]);

  const affiliateCheck = useMemo(
    () => isValidAffiliateUrl(form.affiliateUrl),
    [form.affiliateUrl],
  );

  const filteredProducts = useMemo(() => {
    if (isSupabaseLive && !serverPageError) {
      return serverPageItems;
    }
    const q = debouncedQuery.toLowerCase();
    const list = products.filter((p) => {
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'active' && !p.active) return false;
      if (statusFilter === 'draft' && p.active) return false;
      const hasAffiliate = p.affiliateUrl.trim().length > 0;
      if (affiliateFilter === 'configured' && !hasAffiliate) return false;
      if (affiliateFilter === 'pending' && hasAffiliate) return false;
      if (q) {
        const hay = `${p.name} ${p.category} ${p.slug} ${p.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === 'price-asc') {
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortBy === 'price-desc') {
      return [...list].sort((a, b) => b.price - a.price);
    }
    return list;
  }, [
    affiliateFilter,
    categoryFilter,
    debouncedQuery,
    isSupabaseLive,
    products,
    serverPageError,
    serverPageItems,
    sortBy,
    statusFilter,
  ]);

  useEffect(() => {
    setVisibleCount(ADMIN_PAGE_SIZE);
  }, [debouncedQuery, categoryFilter, statusFilter, affiliateFilter, sortBy]);

  const visibleProducts = useMemo(() => {
    if (isSupabaseLive && !serverPageError) {
      return filteredProducts;
    }
    return filteredProducts.slice(0, visibleCount);
  }, [filteredProducts, isSupabaseLive, serverPageError, visibleCount]);

  const totalMatchingCount =
    isSupabaseLive && !serverPageError
      ? serverTotalCount
      : filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalMatchingCount / ADMIN_PAGE_SIZE));
  const remainingAdminProducts = Math.max(
    0,
    filteredProducts.length - visibleProducts.length,
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected =
    visibleProducts.length > 0 &&
    visibleProducts.every((p) => selectedSet.has(p.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleIdSet = new Set(visibleProducts.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleIdSet.has(id)));
    } else {
      const merged = new Set(selectedIds);
      for (const p of visibleProducts) merged.add(p.id);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleRowSelected = (productId: string) => {
    setSelectedIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId],
    );
  };

  const handleBulkAction = async (
    action: BulkUpdateAction,
    targetCategoryId?: string,
  ) => {
    if (selectedIds.length === 0) return;
    setIsRunningBulkAction(true);
    try {
      if (onBulkUpdateProducts) {
        const res = await onBulkUpdateProducts(
          selectedIds,
          action,
          targetCategoryId ?? null,
        );
        onNotify({
          type: 'success',
          text: `Updated ${res.updatedCount} selected product${res.updatedCount === 1 ? '' : 's'}.`,
        });
      } else {
        for (const id of selectedIds) {
          if (action === 'activate') {
            await onUpdateProduct(id, { active: true });
          } else if (action === 'deactivate') {
            await onUpdateProduct(id, { active: false });
          } else if (targetCategoryId) {
            await onUpdateProduct(id, { categoryId: targetCategoryId });
          }
        }
        onNotify({
          type: 'success',
          text: `Updated ${selectedIds.length} selected product${selectedIds.length === 1 ? '' : 's'}.`,
        });
      }
      setSelectedIds([]);
      setServerRefreshTick((n) => n + 1);
    } catch (err) {
      onNotify({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to complete bulk product update.',
      });
    } finally {
      setIsRunningBulkAction(false);
    }
  };

  const handleCsvFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setCsvFileName(file.name);
    const text = await file.text();
    const parsed = parseBulkProductsCsv(text, categories);
    setCsvParseResult(parsed);
  };

  const handleExecuteCsvImport = async () => {
    if (!csvParseResult || csvParseResult.items.length === 0 || !onBulkImportProducts) {
      return;
    }
    setIsImportingCsv(true);
    setCsvProgress({ completed: 0, total: csvParseResult.items.length });
    try {
      const result = await onBulkImportProducts(
        csvParseResult.items,
        csvImportMode,
        (completed, total) => setCsvProgress({ completed, total }),
      );
      onNotify({
        type: 'success',
        text: `Bulk CSV import complete: ${result.insertedCount} inserted, ${result.updatedCount} updated, ${result.skippedCount} skipped.`,
      });
      setCsvParseResult(null);
      setCsvFileName('');
      setBulkPanelOpen(false);
      setServerRefreshTick((n) => n + 1);
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Bulk CSV import failed.',
      });
    } finally {
      setIsImportingCsv(false);
      setCsvProgress(null);
    }
  };

  const handleExportWorkspaceCsv = async () => {
    setIsExportingCsv(true);
    try {
      let rows: WorkspaceExportRow[];
      if (isSupabaseLive) {
        rows = await exportWorkspaceProductsAllBatches({
          scopeUserId: currentUserId ?? undefined,
          isOwner,
          filterByAdminId: isOwner ? ownerSelectedAdminId : null,
          searchQuery: debouncedQuery,
          categoryId: categoryFilter,
          status: statusFilter,
          affiliate: affiliateFilter,
        });
      } else {
        const categorySlugById = new Map(categories.map((c) => [c.id, c.slug]));
        rows = filteredProducts.map((p) => ({
          id: p.id,
          name: p.name,
          slug: p.slug,
          description: p.description,
          price: p.price,
          originalPrice: p.originalPrice,
          categoryId: p.categoryId,
          categoryName: p.category,
          categorySlug: categorySlugById.get(p.categoryId) ?? '',
          affiliateUrl: p.affiliateUrl,
          active: p.active,
          featured: p.featured,
          images: p.images,
          highlights: p.highlights,
          createdBy: p.createdBy ?? null,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        }));
      }

      const csv = serializeProductsToCsv(rows);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerCsvDownload(`trending-picks-products-${stamp}.csv`, csv);
      onNotify({
        type: 'success',
        text: `Exported ${rows.length} product${rows.length === 1 ? '' : 's'} to CSV.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to export workspace CSV.',
      });
    } finally {
      setIsExportingCsv(false);
    }
  };

  const openAddForm = () => {
    setFormError(null);
    setIsUploadingImages(false);
    setForm(emptyForm(categories[0]?.id ?? ''));
    setFormOpen(true);
  };

  const openEditForm = (product: Product) => {
    setFormError(null);
    setIsUploadingImages(false);
    setForm({
      id: product.id,
      name: product.name,
      slug: product.slug,
      categoryId: product.categoryId,
      price: String(product.price),
      originalPrice: product.originalPrice ? String(product.originalPrice) : '',
      affiliateUrl: product.affiliateUrl,
      description: product.description,
      highlightsText: product.highlights.join('\n'),
      images: normalizeProductImages(product.image, product.images),
      active: product.active,
      featured: product.featured,
    });
    setFormOpen(true);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (isUploadingImages) {
      setFormError(
        'Please wait for the selected image upload to finish before saving.',
      );
      return;
    }

    const name = form.name.trim();
    const slug = (form.slug.trim() || buildProductSlug(name)).trim();
    const price = Number(form.price);
    const originalPrice = form.originalPrice.trim()
      ? Number(form.originalPrice)
      : undefined;

    if (!name || !slug) {
      setFormError('Product name and URL slug are required.');
      return;
    }
    if (!form.categoryId) {
      setFormError('Select a product category.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setFormError('Selling price must be greater than 0.');
      return;
    }
    if (
      originalPrice !== undefined &&
      (!Number.isFinite(originalPrice) || originalPrice <= price)
    ) {
      setFormError('Original price must be higher than selling price.');
      return;
    }
    if (!affiliateCheck.valid) {
      setFormError(affiliateCheck.reason || 'Invalid affiliate URL.');
      return;
    }

    const cleanImages = normalizeProductImages(
      null,
      form.images,
      MAX_PRODUCT_IMAGES,
    );
    if (cleanImages.length === 0) {
      setFormError('Upload or attach at least 1 product image.');
      return;
    }

    const payload: ProductMutationInput = {
      name,
      slug,
      description: form.description,
      price: Math.round(price),
      originalPrice: originalPrice ? Math.round(originalPrice) : undefined,
      images: cleanImages,
      categoryId: form.categoryId,
      affiliateUrl: form.affiliateUrl.trim(),
      highlights: form.highlightsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      active: form.active,
      featured: form.featured,
    };

    setIsSaving(true);
    try {
      const storageTarget = isSupabaseLive ? 'Supabase database' : 'session state';
      if (form.id) {
        await onUpdateProduct(form.id, payload);
        onNotify({
          type: 'success',
          text: `Updated "${name}" (${cleanImages.length} ${cleanImages.length === 1 ? 'image' : 'images'}) in ${storageTarget}.`,
        });
      } else {
        const created = await onAddProduct(payload);
        onNotify({
          type: 'success',
          text: `Added "${created.name}" (${created.images.length} ${created.images.length === 1 ? 'image' : 'images'}) to ${storageTarget}.`,
        });
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save product.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#171A2C]">
            Product Management
          </h2>
          <p className="text-xs text-[#6B7280]">
            Each product maintains its own independent image gallery and exact
            Meesho affiliate URL.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="md"
            disabled={isExportingCsv}
            onClick={() => void handleExportWorkspaceCsv()}
            data-testid="admin-export-products-csv"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            {isExportingCsv ? 'Exporting...' : 'Export CSV'}
          </Button>
          {onBulkImportProducts && (
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => setBulkPanelOpen((prev) => !prev)}
              data-testid="admin-toggle-bulk-csv"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              Bulk CSV Import
            </Button>
          )}
          <Button
            type="button"
            variant="accent"
            size="md"
            onClick={openAddForm}
            className="font-bold"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add Product
          </Button>
        </div>
      </div>

      {/* Collapsible Bulk CSV Import Panel */}
      {bulkPanelOpen && onBulkImportProducts && (
        <div
          data-testid="admin-bulk-csv-panel"
          className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100">
            <div>
              <h3 className="text-base font-bold text-[#171A2C]">
                Bulk CSV Product Import
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Import or update hundreds of products in transactional batches.
                Existing customer wishlists stay preserved on matching slugs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  triggerCsvDownload(
                    'trending-picks-product-template.csv',
                    buildBulkProductsCsvTemplate(categories),
                  )
                }
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download Template
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isImportingCsv}
                onClick={() => setBulkPanelOpen(false)}
              >
                Close
              </Button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="bulk-csv-mode"
                className="text-xs font-semibold text-[#171A2C] whitespace-nowrap"
              >
                Duplicate slugs:
              </label>
              <select
                id="bulk-csv-mode"
                value={csvImportMode}
                disabled={isImportingCsv}
                onChange={(e) =>
                  setCsvImportMode(
                    e.target.value as 'create_or_skip' | 'upsert_existing',
                  )
                }
                className="h-9 px-2.5 text-xs font-semibold bg-white border border-gray-300 rounded-lg"
              >
                <option value="create_or_skip">
                  Create new &amp; skip existing slugs
                </option>
                <option value="upsert_existing">
                  Create new &amp; update matching slugs
                </option>
              </select>
            </div>

            <input
              ref={csvFileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handleCsvFileSelected(e)}
            />
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isImportingCsv}
              onClick={() => csvFileInputRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {csvFileName ? `Selected: ${csvFileName}` : 'Choose CSV File'}
            </Button>
          </div>

          {csvParseResult && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F3F4F6] px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="font-semibold text-[#171A2C]">
                    Parsed rows: {csvParseResult.totalRows}
                  </span>
                  <span className="font-bold text-emerald-700">
                    Valid: {csvParseResult.items.length}
                  </span>
                  <span
                    className={`font-bold ${
                      csvParseResult.errors.length > 0
                        ? 'text-red-700'
                        : 'text-[#6B7280]'
                    }`}
                  >
                    Errors: {csvParseResult.errors.length}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  disabled={
                    isImportingCsv || csvParseResult.items.length === 0
                  }
                  onClick={() => void handleExecuteCsvImport()}
                >
                  {isImportingCsv
                    ? `Importing ${csvProgress?.completed ?? 0}/${csvProgress?.total ?? csvParseResult.items.length}...`
                    : `Import ${csvParseResult.items.length} Valid Products`}
                </Button>
              </div>

              {csvProgress && (
                <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#F4A62A] transition-all duration-150"
                    style={{
                      width: `${Math.round((csvProgress.completed / Math.max(1, csvProgress.total)) * 100)}%`,
                    }}
                  />
                </div>
              )}

              {csvParseResult.errors.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-xl border border-red-200 bg-red-50 p-3 space-y-1">
                  {csvParseResult.errors.slice(0, 25).map((err, idx) => (
                    <p key={`csv-err-${idx}`} className="text-xs text-red-800">
                      <strong>Row {err.row}</strong>
                      {err.slug ? ` (${err.slug})` : ''}: {err.message}
                    </p>
                  ))}
                  {csvParseResult.errors.length > 25 && (
                    <p className="text-xs font-semibold text-red-900">
                      +{csvParseResult.errors.length - 25} more validation errors
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Product Form */}
      {formOpen && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          data-testid="admin-product-form"
          className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-[#171A2C]">
                  {form.id ? 'Edit Product' : 'Add New Product'}
                </h3>
                {form.id && (
                  <span className="px-2 py-0.5 rounded bg-[#F3F4F6] text-[11px] font-mono text-[#4B5563]">
                    ID: {form.id}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-[#FFF5E4] text-[11px] font-bold text-[#9A5B00]">
                  {form.images.length}{' '}
                  {form.images.length === 1 ? 'image' : 'images'} uploaded
                </span>
              </div>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Upload up to {MAX_PRODUCT_IMAGES} images, reorder or promote any
                slot to Primary (#1), and set exact Meesho URL.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFormOpen(false)}
            >
              Cancel
            </Button>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs sm:text-sm font-medium text-red-800"
            >
              {formError}
            </div>
          )}

          <AdminImageManager
            key={form.id ?? 'new-product-editor'}
            images={form.images}
            ownerUserId={currentUserId}
            onUploadStateChange={setIsUploadingImages}
            onChange={(nextImages) =>
              setForm((prev) => ({ ...prev, images: nextImages }))
            }
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="admin-product-name"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Product Name
              </label>
              <input
                id="admin-product-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    name: nextName,
                    slug: prev.id ? prev.slug : buildProductSlug(nextName),
                  }));
                }}
                placeholder="e.g. Ochre Handloom Cotton Kurti"
                className="w-full h-11 px-3.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-product-slug"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                URL Slug
              </label>
              <input
                id="admin-product-slug"
                type="text"
                required
                value={form.slug}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, slug: e.target.value }))
                }
                placeholder="ochre-handloom-cotton-kurti"
                className="w-full h-11 px-3.5 text-sm font-mono border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-product-category"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Category
              </label>
              <select
                id="admin-product-category"
                required
                value={form.categoryId}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, categoryId: e.target.value }))
                }
                className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              >
                <option value="">Select category...</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                    {cat.active === false ? ' (Disabled)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5 items-end">
              <div>
                <label
                  htmlFor="admin-product-price"
                  className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                >
                  Selling Price (₹)
                </label>
                <input
                  id="admin-product-price"
                  type="number"
                  min={1}
                  required
                  value={form.price}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, price: e.target.value }))
                  }
                  placeholder="649"
                  className="w-full h-11 px-3 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-product-original-price"
                  className="block text-xs font-semibold text-[#171A2C] mb-1.5"
                >
                  Original Price (₹)
                </label>
                <input
                  id="admin-product-original-price"
                  type="number"
                  min={1}
                  value={form.originalPrice}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      originalPrice: e.target.value,
                    }))
                  }
                  placeholder="999"
                  className="w-full h-11 px-3 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
                />
              </div>

              <div className="h-11 px-3 rounded-lg bg-[#F3F4F6] border border-gray-200 flex flex-col justify-center">
                <span className="text-[10px] font-medium text-[#6B7280]">
                  Discount
                </span>
                <span
                  data-testid="admin-calculated-discount"
                  className={`text-xs font-extrabold tabular-nums ${
                    calculatedDiscount ? 'text-[#15803D]' : 'text-[#6B7280]'
                  }`}
                >
                  {calculatedDiscount ? `${calculatedDiscount}% OFF` : '—'}
                </span>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="admin-product-affiliate"
                className="block text-xs font-semibold text-[#171A2C]"
              >
                Exact Meesho Affiliate URL (https://)
              </label>
              {form.affiliateUrl.trim() && affiliateCheck.valid && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                  Valid HTTPS link
                </span>
              )}
            </div>
            <input
              id="admin-product-affiliate"
              type="url"
              value={form.affiliateUrl}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, affiliateUrl: e.target.value }))
              }
              placeholder="https://www.meesho.com/..."
              className="w-full h-11 px-3.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
            />
            {!affiliateCheck.valid && (
              <p className="mt-1 text-xs text-red-700">
                {affiliateCheck.reason}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="admin-product-description"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Product Description
              </label>
              <textarea
                id="admin-product-description"
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Describe fabric, craftsmanship, fit, or key features..."
                className="w-full p-3 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-product-highlights"
                className="block text-xs font-semibold text-[#171A2C] mb-1.5"
              >
                Key Highlights (one per line)
              </label>
              <textarea
                id="admin-product-highlights"
                rows={3}
                value={form.highlightsText}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    highlightsText: e.target.value,
                  }))
                }
                placeholder={'100% pure cotton\nBreathable everyday fit'}
                className="w-full p-3 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-[#171A2C]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-[#171A2C] cursor-pointer">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, active: e.target.checked }))
                }
                className="w-4 h-4 rounded border-gray-300"
              />
              Published (Active on storefront)
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-[#171A2C] cursor-pointer">
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, featured: e.target.checked }))
                }
                className="w-4 h-4 rounded border-gray-300"
              />
              Featured Pick
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={isSaving}
              onClick={() => setFormOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="accent"
              size="md"
              disabled={isSaving || isUploadingImages}
              className="font-bold"
            >
              {isUploadingImages
                ? 'Uploading images...'
                : isSaving
                  ? 'Saving...'
                  : form.id
                    ? 'Save Product Changes'
                    : 'Save New Product'}
            </Button>
          </div>
        </form>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products by name, slug, or description..."
            aria-label="Filter admin products by search query"
            className="w-full h-10 pl-9 pr-3 text-sm bg-[#F3F4F6] border border-gray-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#171A2C]"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:flex items-center gap-2">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-10 px-2.5 text-xs font-semibold bg-white border border-gray-300 rounded-lg"
          >
            <option value="all">All Categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by publish status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'active' | 'draft')
            }
            className="h-10 px-2.5 text-xs font-semibold bg-white border border-gray-300 rounded-lg"
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
          </select>

          <select
            aria-label="Filter by Meesho affiliate link"
            value={affiliateFilter}
            onChange={(e) =>
              setAffiliateFilter(
                e.target.value as 'all' | 'configured' | 'pending',
              )
            }
            className="h-10 px-2.5 text-xs font-semibold bg-white border border-gray-300 rounded-lg"
          >
            <option value="all">All Links</option>
            <option value="configured">Meesho Active</option>
            <option value="pending">Pending Link</option>
          </select>

          <select
            aria-label="Sort admin products"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'newest' | 'price-asc' | 'price-desc')
            }
            className="h-10 px-2.5 text-xs font-semibold bg-white border border-gray-300 rounded-lg"
          >
            <option value="newest">Newest First</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {selectedIds.length > 0 && (
        <div
          data-testid="admin-bulk-selection-bar"
          className="bg-[#FFF5E4] border border-[#F4A62A]/50 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-xs font-bold text-[#171A2C] tabular-nums">
            {selectedIds.length} product{selectedIds.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRunningBulkAction}
              onClick={() => void handleBulkAction('activate')}
            >
              Publish
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRunningBulkAction}
              onClick={() => void handleBulkAction('deactivate')}
            >
              Move to Draft
            </Button>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Bulk reassign category"
                value={bulkCategoryTarget}
                disabled={isRunningBulkAction}
                onChange={(e) => setBulkCategoryTarget(e.target.value)}
                className="h-8 px-2 text-xs font-semibold bg-white border border-gray-300 rounded-lg"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isRunningBulkAction || !bulkCategoryTarget}
                onClick={() =>
                  void handleBulkAction('assign_category', bulkCategoryTarget)
                }
              >
                Move Category
              </Button>
            </div>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs font-semibold text-[#4B5563] hover:text-[#171A2C] px-2 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Product Rows */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B7280]">
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[#171A2C] font-semibold">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                aria-label="Select all visible products"
                className="w-4 h-4 rounded border-gray-300"
              />
              Select page
            </label>
            <span className="tabular-nums">
              {isSupabaseLive && !serverPageError ? (
                <>
                  Showing{' '}
                  <strong className="text-[#171A2C]">
                    {totalMatchingCount === 0
                      ? 0
                      : pageIndex * ADMIN_PAGE_SIZE + 1}
                    –
                    {Math.min(
                      (pageIndex + 1) * ADMIN_PAGE_SIZE,
                      totalMatchingCount,
                    )}
                  </strong>{' '}
                  of{' '}
                  <strong className="text-[#171A2C]">
                    {totalMatchingCount.toLocaleString('en-IN')}
                  </strong>{' '}
                  matching products
                  {typeof totalCatalogCount === 'number' &&
                    totalCatalogCount !== totalMatchingCount &&
                    ` (${totalCatalogCount.toLocaleString('en-IN')} total)`}
                </>
              ) : (
                <>
                  Showing{' '}
                  <strong className="text-[#171A2C]">
                    {filteredProducts.length}
                  </strong>{' '}
                  of {products.length} products
                </>
              )}
            </span>
          </div>
          {isLoadingServerPage && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F4A62A]" aria-hidden="true" />
              Refreshing...
            </span>
          )}
        </div>

        {isLoadingServerPage && visibleProducts.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center text-center">
            <Loader2 className="w-7 h-7 text-[#F4A62A] animate-spin mb-2" aria-hidden="true" />
            <p className="text-sm text-[#4B5563]">Loading workspace products...</p>
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#4B5563]">
            No products match your current search or filters.
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {visibleProducts.map((product) => {
              const discount = calculateDiscountPercent(
                product.price,
                product.originalPrice,
              );
              const isConfirmingDelete = confirmDeleteId === product.id;

              return (
                <div
                  key={product.id}
                  data-testid={`admin-product-row-${product.id}`}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedSet.has(product.id)}
                      onChange={() => toggleRowSelected(product.id)}
                      aria-label={`Select ${product.name}`}
                      className="w-4 h-4 rounded border-gray-300 shrink-0 mt-1 sm:mt-0"
                    />
                    <div className="w-16 h-16 shrink-0 rounded-xl overflow-hidden border border-gray-200 bg-[#F3F4F6]">
                      <ProductMedia
                        src={getPrimaryProductImage(product)}
                        alt={product.name}
                        illustration={product.fallbackIllustration}
                        aspectClass="w-full h-full"
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          to={`/product/${product.slug}`}
                          className="text-sm font-bold text-[#171A2C] hover:underline truncate max-w-xs sm:max-w-md"
                        >
                          {product.name}
                        </Link>
                        <span
                          data-testid={`product-image-count-${product.id}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F3F4F6] text-[11px] font-bold text-[#171A2C]"
                        >
                          <Images
                            className="w-3 h-3 text-[#D98207]"
                            aria-hidden="true"
                          />
                          {product.images.length}{' '}
                          {product.images.length === 1 ? 'image' : 'images'}
                        </span>
                        {product.featured && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FFF5E4] text-[11px] font-semibold text-[#9A5B00]">
                            <Star
                              className="w-3 h-3 fill-[#F4A62A] text-[#F4A62A]"
                              aria-hidden="true"
                            />
                            Featured
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            product.active
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-gray-200 text-gray-700'
                          }`}
                        >
                          {product.active ? 'Published' : 'Draft'}
                        </span>
                      </div>

                      <p className="text-xs text-[#6B7280] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{product.category}</span>
                        <span>·</span>
                        <span className="font-semibold text-[#171A2C] tabular-nums">
                          {formatInr(product.price)}
                        </span>
                        {discount && (
                          <span className="font-bold text-[#15803D]">
                            ({discount}% OFF)
                          </span>
                        )}
                        <span>·</span>
                        <span>
                          {product.affiliateUrl.trim()
                            ? 'Meesho URL configured'
                            : 'Sample (no affiliate URL)'}
                        </span>
                        {isOwner && isSupabaseLive && product.createdBy && (
                          <>
                            <span>·</span>
                            <span
                              data-testid={`product-creator-${product.id}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#171A2C]/5 font-semibold text-[#171A2C]"
                            >
                              By{' '}
                              {ownerCreatorsById?.[product.createdBy]?.fullName ??
                                `${product.createdBy.slice(0, 8)}…`}
                              {ownerCreatorsById?.[product.createdBy]?.role === 'owner'
                                ? ' (SUPER ADMIN)'
                                : ownerCreatorsById?.[product.createdBy]
                                  ? ' (Admin)'
                                  : ''}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {product.active && (
                      <Link
                        to={`/product/${product.slug}`}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-gray-200 text-xs font-semibold text-[#171A2C] hover:bg-[#F3F4F6]"
                      >
                        Preview
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </Link>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyRowId === product.id}
                      onClick={() => {
                        setBusyRowId(product.id);
                        void Promise.resolve(
                          onUpdateProduct(product.id, { active: !product.active }),
                        )
                          .catch((err) =>
                            onNotify({
                              type: 'error',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to update publish status.',
                            }),
                          )
                          .finally(() => setBusyRowId(null));
                      }}
                    >
                      {product.active ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                          Unpublish
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          Publish
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditForm(product)}
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit
                    </Button>

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                        <span className="text-[11px] font-semibold text-red-800">
                          Confirm delete?
                        </span>
                        <button
                          type="button"
                          disabled={busyRowId === product.id}
                          onClick={() => {
                            setBusyRowId(product.id);
                            void Promise.resolve(onDeleteProduct(product.id))
                              .then(() => {
                                setConfirmDeleteId(null);
                                onNotify({
                                  type: 'success',
                                  text: `Deleted "${product.name}" from ${isSupabaseLive ? 'Supabase database' : 'session state'}.`,
                                });
                              })
                              .catch((err) =>
                                onNotify({
                                  type: 'error',
                                  text:
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to delete product.',
                                }),
                              )
                              .finally(() => setBusyRowId(null));
                          }}
                          className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-bold hover:bg-red-700 cursor-pointer"
                        >
                          Delete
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
                        onClick={() => setConfirmDeleteId(product.id)}
                        className="text-red-700 hover:bg-red-50 hover:border-red-200"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {isSupabaseLive && !serverPageError && totalPages > 1 ? (
          <div className="px-4 py-3 border-t border-gray-100 bg-[#F9FAFB] flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#6B7280] tabular-nums">
              Page <strong className="text-[#171A2C]">{pageIndex + 1}</strong> of{' '}
              <strong className="text-[#171A2C]">{totalPages.toLocaleString('en-IN')}</strong>
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pageIndex === 0 || isLoadingServerPage}
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pageIndex + 1 >= totalPages || isLoadingServerPage}
                onClick={() => setPageIndex((p) => p + 1)}
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : (
          !isSupabaseLive &&
          remainingAdminProducts > 0 && (
            <div className="px-4 py-3 border-t border-gray-100 bg-[#F9FAFB] flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[#6B7280] tabular-nums">
                Showing {visibleProducts.length} of {filteredProducts.length} matching products
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setVisibleCount((prev) => prev + ADMIN_PAGE_SIZE)}
              >
                Show 25 More ({remainingAdminProducts} remaining)
              </Button>
            </div>
          )
        )}
      </div>
    </div>
  );
}
