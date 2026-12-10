import type { BulkImportItemPayload, WorkspaceExportRow } from '../services/productService.ts';
import type { Category } from '../types/catalog.ts';
import { buildProductSlug, isValidAffiliateUrl } from './catalog.ts';
import {
  MAX_PRODUCT_IMAGES,
  normalizeProductImages,
  validateProductImageUrl,
} from './productImages.ts';

export interface BulkCsvValidationError {
  row: number;
  slug: string;
  message: string;
}

export interface BulkCsvParseResult {
  totalRows: number;
  items: BulkImportItemPayload[];
  errors: BulkCsvValidationError[];
}

export const BULK_PRODUCT_CSV_HEADERS = [
  'name',
  'slug',
  'category',
  'price',
  'original_price',
  'affiliate_url',
  'image_urls',
  'description',
  'highlights',
  'active',
  'featured',
] as const;

export function parseCsvMatrix(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      row.push(cell);
      if (row.some((v) => v.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((v) => v.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((v) => v.trim().length > 0)) {
    rows.push(row);
  }

  return rows;
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
}

function parseBooleanFlag(raw: string | undefined, defaultValue: boolean): boolean {
  const v = (raw ?? '').trim().toLowerCase();
  if (!v) return defaultValue;
  if (v === 'true' || v === '1' || v === 'yes' || v === 'active' || v === 'published') {
    return true;
  }
  if (v === 'false' || v === '0' || v === 'no' || v === 'inactive' || v === 'draft') {
    return false;
  }
  return defaultValue;
}

function splitListField(raw: string | undefined): string[] {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return [];
  const delimiter = trimmed.includes('|')
    ? '|'
    : trimmed.includes(';')
      ? ';'
      : trimmed.includes('\n')
        ? '\n'
        : ',';
  return trimmed
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function parseBulkProductsCsv(
  csvText: string,
  categories: ReadonlyArray<Category>,
): BulkCsvParseResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    return {
      totalRows: 0,
      items: [],
      errors: [
        {
          row: 1,
          slug: '',
          message: 'CSV must include a header row and at least one product row.',
        },
      ],
    };
  }

  const headerIndex = new Map<string, number>();
  matrix[0].forEach((header, idx) => {
    headerIndex.set(normalizeHeaderKey(header), idx);
  });

  const getCell = (row: string[], ...aliases: string[]): string => {
    for (const alias of aliases) {
      const idx = headerIndex.get(alias);
      if (idx !== undefined && idx < row.length) {
        return row[idx].trim();
      }
    }
    return '';
  };

  const categoryLookup = new Map<string, string>();
  for (const cat of categories) {
    categoryLookup.set(cat.id.toLowerCase(), cat.id);
    categoryLookup.set(cat.slug.toLowerCase(), cat.id);
    categoryLookup.set(cat.name.toLowerCase(), cat.id);
  }

  const seenSlugs = new Set<string>();
  const items: BulkImportItemPayload[] = [];
  const errors: BulkCsvValidationError[] = [];

  for (let i = 1; i < matrix.length; i += 1) {
    const rowNum = i + 1;
    const row = matrix[i];
    const name = getCell(row, 'name', 'product_name', 'title');
    const rawSlug = getCell(row, 'slug', 'url_slug');
    const slug = (rawSlug ? buildProductSlug(rawSlug) : buildProductSlug(name)).trim();
    const categoryRaw = getCell(row, 'category', 'category_id', 'category_slug', 'category_name');
    const priceRaw = getCell(row, 'price', 'selling_price');
    const originalPriceRaw = getCell(row, 'original_price', 'mrp', 'originalprice');
    const affiliateUrl = getCell(row, 'affiliate_url', 'affiliateurl', 'meesho_url');
    const rawImagesCell = getCell(row, 'image_urls', 'images', 'image_url', 'image');
    const description = getCell(row, 'description', 'desc');
    const rawHighlightsCell = getCell(row, 'highlights', 'key_highlights');
    const activeRaw = getCell(row, 'active', 'status', 'published');
    const featuredRaw = getCell(row, 'featured');

    if (!name) {
      errors.push({ row: rowNum, slug, message: 'Product name is required.' });
      continue;
    }
    if (!slug) {
      errors.push({ row: rowNum, slug: '', message: 'Unable to derive a valid URL slug.' });
      continue;
    }
    if (seenSlugs.has(slug)) {
      errors.push({
        row: rowNum,
        slug,
        message: `Duplicate slug "${slug}" found earlier in the CSV file.`,
      });
      continue;
    }
    seenSlugs.add(slug);

    const categoryId = categoryLookup.get(categoryRaw.toLowerCase());
    if (!categoryId) {
      errors.push({
        row: rowNum,
        slug,
        message: `Unknown category "${categoryRaw || '(blank)'}". Match an existing category ID, slug, or name.`,
      });
      continue;
    }

    const price = Number(priceRaw);
    if (!Number.isFinite(price) || price <= 0) {
      errors.push({
        row: rowNum,
        slug,
        message: `Selling price "${priceRaw}" must be a positive number.`,
      });
      continue;
    }

    let originalPrice: number | undefined;
    if (originalPriceRaw) {
      const parsedOriginal = Number(originalPriceRaw);
      if (!Number.isFinite(parsedOriginal) || parsedOriginal <= price) {
        errors.push({
          row: rowNum,
          slug,
          message: `Original price (${originalPriceRaw}) must exceed selling price (${price}).`,
        });
        continue;
      }
      originalPrice = Math.round(parsedOriginal);
    }

    const affiliateCheck = isValidAffiliateUrl(affiliateUrl);
    if (!affiliateCheck.valid) {
      errors.push({
        row: rowNum,
        slug,
        message: affiliateCheck.reason || 'Affiliate URL must be a valid https:// link.',
      });
      continue;
    }

    const rawImageTokens = splitListField(rawImagesCell);
    const invalidImage = rawImageTokens.find((img) => !validateProductImageUrl(img).valid);
    if (invalidImage) {
      errors.push({
        row: rowNum,
        slug,
        message: `Invalid image URL "${invalidImage}". Only https:// or app-relative / paths are allowed.`,
      });
      continue;
    }

    const images = normalizeProductImages(null, rawImageTokens, MAX_PRODUCT_IMAGES);
    const highlights = splitListField(rawHighlightsCell);
    const active = parseBooleanFlag(activeRaw, true);
    const featured = parseBooleanFlag(featuredRaw, false);

    items.push({
      name,
      slug,
      description,
      price: Math.round(price),
      originalPrice,
      categoryId,
      affiliateUrl,
      images,
      highlights,
      active,
      featured,
    });
  }

  return {
    totalRows: Math.max(0, matrix.length - 1),
    items,
    errors,
  };
}

function escapeCsvCell(raw: string | number | boolean | null | undefined, sanitizeFormula = false): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const safe =
    sanitizeFormula && /^[=+\-@\t\r]/.test(str) && !/^https?:\/\//i.test(str)
      ? `'${str}`
      : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildBulkProductsCsvTemplate(categories: ReadonlyArray<Category>): string {
  const sampleCategorySlug = categories[0]?.slug || 'women';
  const rows = [
    [...BULK_PRODUCT_CSV_HEADERS].join(','),
    [
      'Handloom Cotton Kurta Set',
      'handloom-cotton-kurta-set',
      sampleCategorySlug,
      '699',
      '1199',
      'https://www.meesho.com/sample-product/p/12345',
      'https://cdn.example.com/kurta-1.webp|https://cdn.example.com/kurta-2.webp',
      'Breathable cotton kurta with matching dupatta',
      '100% Cotton|Machine Washable',
      'true',
      'true',
    ]
      .map((cell) => escapeCsvCell(cell, false))
      .join(','),
  ];
  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

export function serializeProductsToCsv(rows: ReadonlyArray<WorkspaceExportRow>): string {
  const headerLine = [...BULK_PRODUCT_CSV_HEADERS].join(',');
  const lines = rows.map((row) =>
    [
      escapeCsvCell(row.name, true),
      escapeCsvCell(row.slug, true),
      escapeCsvCell(row.categorySlug || row.categoryName || row.categoryId, true),
      escapeCsvCell(row.price, false),
      escapeCsvCell(row.originalPrice ?? '', false),
      escapeCsvCell(row.affiliateUrl, false),
      escapeCsvCell(row.images.join('|'), false),
      escapeCsvCell(row.description, true),
      escapeCsvCell(row.highlights.join('|'), true),
      escapeCsvCell(row.active ? 'true' : 'false', false),
      escapeCsvCell(row.featured ? 'true' : 'false', false),
    ].join(','),
  );
  return `\uFEFF${[headerLine, ...lines].join('\r\n')}\r\n`;
}
