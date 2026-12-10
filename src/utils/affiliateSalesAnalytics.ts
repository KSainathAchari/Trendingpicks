import type {
  AffiliateOrderRecord,
  AffiliateOrderStatus,
  AffiliateSalesReport,
  ClickAnalyticsEvent,
  CsvImportParseResult,
  CsvImportRowIssue,
  OverviewBusinessAnalyticsResult,
  OverviewDateFilterPreset,
  Product,
  ProductPerformanceRow,
  SalesDataOriginFilter,
  SalesReportRangePreset,
  SalesTrendPoint,
  VerifiedManualReportEntry,
} from '../types/catalog.ts';
import { getPrimaryProductImage } from './productImages.ts';

function utcDateKeyDaysAgo(daysAgo: number, referenceDate = new Date()): string {
  const copy = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate(),
    ),
  );
  copy.setUTCDate(copy.getUTCDate() - daysAgo);
  return copy.toISOString().slice(0, 10);
}

/**
 * Clearly labelled sample affiliate orders for frontend prototype preview.
 * These are NEVER computed from clicks; they represent sample rows matching
 * the schema of an official Meesho affiliate report export.
 */
export function createInitialDemoAffiliateOrders(
  referenceDate = new Date(),
): AffiliateOrderRecord[] {
  return [
    {
      id: 'demo-ord-1',
      orderId: 'MSH-DEMO-90412',
      productId: 'tp-sample-01',
      productName: 'Ochre & Ivory Handloom Cotton Kurti',
      orderDate: utcDateKeyDaysAgo(0, referenceDate),
      status: 'confirmed',
      salesAmount: 649,
      commissionAmount: 58.41,
      dataOrigin: 'demo_sample',
      notes: 'Sample demo order record',
    },
    {
      id: 'demo-ord-2',
      orderId: 'MSH-DEMO-90413',
      productId: 'tp-sample-02',
      productName: 'Ribbed Ceramic & Brushed Brass Table Lamp',
      orderDate: utcDateKeyDaysAgo(0, referenceDate),
      status: 'pending',
      salesAmount: 1299,
      commissionAmount: 103.92,
      dataOrigin: 'demo_sample',
      notes: 'Sample pending confirmation window',
    },
    {
      id: 'demo-ord-3',
      orderId: 'MSH-DEMO-90387',
      productId: 'tp-sample-01',
      productName: 'Ochre & Ivory Handloom Cotton Kurti',
      orderDate: utcDateKeyDaysAgo(1, referenceDate),
      status: 'confirmed',
      salesAmount: 1298,
      commissionAmount: 116.82,
      dataOrigin: 'demo_sample',
      notes: 'Sample demo 2-unit order',
    },
    {
      id: 'demo-ord-4',
      orderId: 'MSH-DEMO-90341',
      productId: 'tp-sample-03',
      productName: 'Cognac Structured Crossbody Sling Bag',
      orderDate: utcDateKeyDaysAgo(2, referenceDate),
      status: 'confirmed',
      salesAmount: 799,
      commissionAmount: 71.91,
      dataOrigin: 'demo_sample',
      notes: 'Sample demo order record',
    },
    {
      id: 'demo-ord-5',
      orderId: 'MSH-DEMO-90295',
      productId: 'tp-sample-10',
      productName: 'Cognac Tan Minimalist Suede Loafers',
      orderDate: utcDateKeyDaysAgo(3, referenceDate),
      status: 'returned',
      salesAmount: 1199,
      commissionAmount: 0,
      dataOrigin: 'demo_sample',
      notes: 'Sample returned order (₹0 commission)',
    },
    {
      id: 'demo-ord-6',
      orderId: 'MSH-DEMO-90218',
      productId: 'tp-sample-04',
      productName: 'Two-Tier Bamboo & Matte Steel Spice Rack',
      orderDate: utcDateKeyDaysAgo(5, referenceDate),
      status: 'confirmed',
      salesAmount: 899,
      commissionAmount: 76.42,
      dataOrigin: 'demo_sample',
      notes: 'Sample demo order record',
    },
    {
      id: 'demo-ord-7',
      orderId: 'MSH-DEMO-90154',
      productId: 'tp-sample-07',
      productName: 'Navy Slub Cotton-Linen Casual Shirt',
      orderDate: utcDateKeyDaysAgo(9, referenceDate),
      status: 'cancelled',
      salesAmount: 799,
      commissionAmount: 0,
      dataOrigin: 'demo_sample',
      notes: 'Sample cancelled order (₹0 commission)',
    },
    {
      id: 'demo-ord-8',
      orderId: 'MSH-DEMO-90098',
      productId: 'tp-sample-02',
      productName: 'Ribbed Ceramic & Brushed Brass Table Lamp',
      orderDate: utcDateKeyDaysAgo(14, referenceDate),
      status: 'confirmed',
      salesAmount: 1299,
      commissionAmount: 116.91,
      dataOrigin: 'demo_sample',
      notes: 'Sample demo order record',
    },
    {
      id: 'demo-ord-9',
      orderId: 'MSH-DEMO-90042',
      productId: 'tp-sample-09',
      productName: 'Botanical Glow Serum & Hydration Jar',
      orderDate: utcDateKeyDaysAgo(22, referenceDate),
      status: 'confirmed',
      salesAmount: 549,
      commissionAmount: 49.41,
      dataOrigin: 'demo_sample',
      notes: 'Sample demo order record',
    },
  ];
}

export function resolveSalesDateRange(
  preset: SalesReportRangePreset,
  customStart?: string,
  customEnd?: string,
  referenceDate = new Date(),
): { startDate: string; endDate: string } {
  const today = utcDateKeyDaysAgo(0, referenceDate);

  if (preset === 'daily') {
    return { startDate: today, endDate: today };
  }
  if (preset === 'weekly') {
    return { startDate: utcDateKeyDaysAgo(6, referenceDate), endDate: today };
  }
  if (preset === 'monthly') {
    return { startDate: utcDateKeyDaysAgo(29, referenceDate), endDate: today };
  }

  const start = customStart && /^\d{4}-\d{2}-\d{2}$/.test(customStart)
    ? customStart
    : utcDateKeyDaysAgo(29, referenceDate);
  const end = customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customEnd)
    ? customEnd
    : today;

  return start <= end ? { startDate: start, endDate: end } : { startDate: end, endDate: start };
}

function buildDateRangeSequence(startDate: string, endDate: string): string[] {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return [];
  }

  const dates: string[] = [];
  const cursor = new Date(start);
  let guard = 0;
  while (cursor <= end && guard < 366) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return dates;
}

function formatShortDateLabel(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const monthNames = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  return `${day} ${monthNames[monthIdx] ?? parts[1]}`;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatInrExact(value: number): string {
  const hasDecimals = Math.abs(value - Math.round(value)) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
}

export function computeAffiliateSalesReport(params: {
  products: Product[];
  clickEvents: ClickAnalyticsEvent[];
  orders: AffiliateOrderRecord[];
  preset: SalesReportRangePreset;
  customStart?: string;
  customEnd?: string;
  originFilter?: SalesDataOriginFilter;
  referenceDate?: Date;
}): AffiliateSalesReport {
  const {
    products,
    clickEvents,
    orders,
    preset,
    customStart,
    customEnd,
    originFilter = 'all',
    referenceDate = new Date(),
  } = params;

  const { startDate, endDate } = resolveSalesDateRange(
    preset,
    customStart,
    customEnd,
    referenceDate,
  );

  const inRange = (dateStr: string): boolean => {
    const key = (dateStr || '').slice(0, 10);
    return key.length === 10 && key >= startDate && key <= endDate;
  };

  const clicksInRange = clickEvents.filter((ev) => inRange(ev.clickedAt));
  const ordersByOrigin =
    originFilter === 'all'
      ? orders
      : orders.filter((o) => o.dataOrigin === originFilter);
  const filteredOrders = ordersByOrigin
    .filter((o) => inRange(o.orderDate))
    .sort((a, b) => b.orderDate.localeCompare(a.orderDate));

  let confirmedOrders = 0;
  let pendingOrders = 0;
  let cancelledOrders = 0;
  let returnedOrders = 0;
  let totalSalesValue = 0;
  let pendingSalesValue = 0;
  let totalCommissionEarned = 0;
  let pendingCommissionAmount = 0;

  for (const order of filteredOrders) {
    if (order.status === 'confirmed') {
      confirmedOrders += 1;
      totalSalesValue += order.salesAmount;
      totalCommissionEarned += order.commissionAmount;
    } else if (order.status === 'pending') {
      pendingOrders += 1;
      pendingSalesValue += order.salesAmount;
      pendingCommissionAmount += order.commissionAmount;
    } else if (order.status === 'cancelled') {
      cancelledOrders += 1;
    } else if (order.status === 'returned') {
      returnedOrders += 1;
    }
  }

  const totalClicks = clicksInRange.length;
  const conversionRate =
    totalClicks > 0 ? roundCurrency((confirmedOrders / totalClicks) * 100) : 0;

  // Build product-wise performance rows across all catalog products + any imported/unlinked order product IDs
  const productMap = new Map(products.map((p) => [p.id, p]));
  const rowAccMap = new Map<string, ProductPerformanceRow>();

  for (const product of products) {
    rowAccMap.set(product.id, {
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      productImage: getPrimaryProductImage(product),
      fallbackIllustration: product.fallbackIllustration,
      category: product.category,
      affiliateUrl: product.affiliateUrl,
      totalClicks: 0,
      confirmedOrders: 0,
      pendingOrders: 0,
      cancelledOrReturnedOrders: 0,
      totalSalesValue: 0,
      commissionEarned: 0,
      conversionRate: 0,
    });
  }

  const ensureRow = (
    productId: string,
    fallbackName: string,
    fallbackAffiliateUrl = '',
  ): ProductPerformanceRow => {
    const existing = rowAccMap.get(productId);
    if (existing) return existing;
    const matched = productMap.get(productId);
    const created: ProductPerformanceRow = {
      productId,
      productSlug: matched?.slug,
      productName: matched?.name ?? fallbackName ?? productId,
      productImage: matched ? getPrimaryProductImage(matched) : '',
      fallbackIllustration: matched?.fallbackIllustration,
      category: matched?.category ?? 'Imported Report Item',
      affiliateUrl: matched?.affiliateUrl ?? fallbackAffiliateUrl,
      totalClicks: 0,
      confirmedOrders: 0,
      pendingOrders: 0,
      cancelledOrReturnedOrders: 0,
      totalSalesValue: 0,
      commissionEarned: 0,
      conversionRate: 0,
    };
    rowAccMap.set(productId, created);
    return created;
  };

  for (const click of clicksInRange) {
    const row = ensureRow(click.productId, click.productName ?? click.productId);
    row.totalClicks += 1;
  }

  for (const order of filteredOrders) {
    const row = ensureRow(
      order.productId,
      order.productName,
      order.affiliateUrl ?? '',
    );
    if (order.status === 'confirmed') {
      row.confirmedOrders += 1;
      row.totalSalesValue = roundCurrency(row.totalSalesValue + order.salesAmount);
      row.commissionEarned = roundCurrency(
        row.commissionEarned + order.commissionAmount,
      );
    } else if (order.status === 'pending') {
      row.pendingOrders += 1;
    } else {
      row.cancelledOrReturnedOrders += 1;
    }
  }

  const productRows = Array.from(rowAccMap.values()).map((row) => ({
    ...row,
    conversionRate:
      row.totalClicks > 0
        ? roundCurrency((row.confirmedOrders / row.totalClicks) * 100)
        : 0,
  }));

  // Build daily trend buckets across the resolved date window (cap visual buckets cleanly)
  const dateSequence = buildDateRangeSequence(startDate, endDate);
  const bucketMap = new Map<string, SalesTrendPoint>();
  for (const d of dateSequence) {
    bucketMap.set(d, {
      date: d,
      label: formatShortDateLabel(d),
      clicks: 0,
      confirmedOrders: 0,
      salesValue: 0,
      commissionEarned: 0,
    });
  }

  for (const click of clicksInRange) {
    const key = (click.clickedAt || '').slice(0, 10);
    const point = bucketMap.get(key);
    if (point) point.clicks += 1;
  }

  for (const order of filteredOrders) {
    const point = bucketMap.get(order.orderDate);
    if (!point) continue;
    if (order.status === 'confirmed') {
      point.confirmedOrders += 1;
      point.salesValue = roundCurrency(point.salesValue + order.salesAmount);
      point.commissionEarned = roundCurrency(
        point.commissionEarned + order.commissionAmount,
      );
    }
  }

  const trendPoints = Array.from(bucketMap.values());

  return {
    startDate,
    endDate,
    summary: {
      totalClicks,
      confirmedOrders,
      pendingOrders,
      cancelledOrders,
      returnedOrders,
      cancelledOrReturnedOrders: cancelledOrders + returnedOrders,
      totalSalesValue: roundCurrency(totalSalesValue),
      pendingSalesValue: roundCurrency(pendingSalesValue),
      totalCommissionEarned: roundCurrency(totalCommissionEarned),
      pendingCommissionAmount: roundCurrency(pendingCommissionAmount),
      conversionRate,
    },
    productRows,
    filteredOrders,
    trendPoints,
    demoOrderCount: orders.filter((o) => o.dataOrigin === 'demo_sample').length,
    importedOrderCount: orders.filter((o) => o.dataOrigin === 'imported_csv').length,
  };
}

// ---------- CSV Parser, Validation & Deduplication ----------

function splitCsvLines(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i];
    const nextChar = normalized[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (char === '\r' && nextChar === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (char === '\n' || char === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

function normalizeHeaderName(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const HEADER_ALIASES = {
  orderId: ['order_id', 'sub_order_no', 'sub_order_id', 'reference_id', 'order_ref'],
  productId: ['product_id', 'catalog_id', 'sku', 'item_id'],
  productName: ['product_name', 'product', 'item_name', 'title'],
  orderDate: ['order_date', 'date', 'created_at', 'transaction_date'],
  status: ['order_status', 'status', 'state'],
  salesAmount: ['sales_amount', 'order_value', 'sale_amount', 'order_amount', 'amount', 'gross_sales'],
  commissionAmount: ['commission_amount', 'commission', 'affiliate_commission', 'earnings', 'commission_earned'],
  affiliateUrl: ['affiliate_url', 'affiliate_link', 'product_url', 'meesho_url'],
} as const;

function findColumnIndex(headers: string[], candidates: readonly string[]): number {
  for (const candidate of candidates) {
    const idx = headers.indexOf(candidate);
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseOrderDateCell(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

  // YYYY-MM-DD or YYYY-MM-DDTHH...
  const isoMatch = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

function normalizeOrderStatusCell(raw: string): AffiliateOrderStatus | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  if (['confirmed', 'completed', 'delivered', 'approved', 'settled'].includes(clean)) {
    return 'confirmed';
  }
  if (['pending', 'processing', 'ordered', 'shipped', 'in_transit'].includes(clean)) {
    return 'pending';
  }
  if (['cancelled', 'canceled', 'rejected'].includes(clean)) {
    return 'cancelled';
  }
  if (['returned', 'return', 'rto', 'refunded'].includes(clean)) {
    return 'returned';
  }
  return null;
}

function parseMonetaryCell(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, '').replace(/^inr/i, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return roundCurrency(num);
}

export function parseAffiliateOrdersCsv(params: {
  csvText: string;
  existingOrderIds: Iterable<string>;
  products: Product[];
}): CsvImportParseResult {
  const { csvText, existingOrderIds, products } = params;
  const rows = splitCsvLines(csvText);

  if (rows.length < 2) {
    return {
      validOrders: [],
      duplicateOrderIds: [],
      invalidRows: [],
      totalDataRows: 0,
      error:
        'CSV must contain a header row and at least one order data row.',
    };
  }

  const normalizedHeaders = rows[0].map(normalizeHeaderName);
  const idxOrderId = findColumnIndex(normalizedHeaders, HEADER_ALIASES.orderId);
  const idxProductId = findColumnIndex(normalizedHeaders, HEADER_ALIASES.productId);
  const idxProductName = findColumnIndex(normalizedHeaders, HEADER_ALIASES.productName);
  const idxOrderDate = findColumnIndex(normalizedHeaders, HEADER_ALIASES.orderDate);
  const idxStatus = findColumnIndex(normalizedHeaders, HEADER_ALIASES.status);
  const idxSales = findColumnIndex(normalizedHeaders, HEADER_ALIASES.salesAmount);
  const idxCommission = findColumnIndex(normalizedHeaders, HEADER_ALIASES.commissionAmount);
  const idxAffiliateUrl = findColumnIndex(normalizedHeaders, HEADER_ALIASES.affiliateUrl);

  const missingCols: string[] = [];
  if (idxOrderId === -1) missingCols.push('order_id');
  if (idxProductId === -1 && idxProductName === -1) missingCols.push('product_id or product_name');
  if (idxOrderDate === -1) missingCols.push('order_date');
  if (idxStatus === -1) missingCols.push('order_status');
  if (idxSales === -1) missingCols.push('sales_amount');
  if (idxCommission === -1) missingCols.push('commission_amount');

  if (missingCols.length > 0) {
    return {
      validOrders: [],
      duplicateOrderIds: [],
      invalidRows: [],
      totalDataRows: rows.length - 1,
      error: `Missing required CSV column(s): ${missingCols.join(', ')}.`,
    };
  }

  const knownOrderIds = new Set<string>();
  for (const id of existingOrderIds) {
    const clean = id.trim().toUpperCase();
    if (clean) knownOrderIds.add(clean);
  }

  const productsById = new Map(products.map((p) => [p.id.toLowerCase(), p]));
  const productsByName = new Map(
    products.map((p) => [p.name.trim().toLowerCase(), p]),
  );
  const productsByAffiliate = new Map(
    products
      .filter((p) => p.affiliateUrl.trim().length > 0)
      .map((p) => [p.affiliateUrl.trim().toLowerCase(), p]),
  );

  const validOrders: AffiliateOrderRecord[] = [];
  const duplicateOrderIds: string[] = [];
  const invalidRows: CsvImportRowIssue[] = [];
  const importedAt = new Date().toISOString();

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    const rowNumber = i + 1;

    const rawOrderId = (row[idxOrderId] ?? '').trim();
    if (!rawOrderId) {
      invalidRows.push({ rowNumber, reason: 'Missing order_id.' });
      continue;
    }

    const dedupeKey = rawOrderId.toUpperCase();
    if (knownOrderIds.has(dedupeKey)) {
      duplicateOrderIds.push(rawOrderId);
      continue;
    }

    const rawDate = row[idxOrderDate] ?? '';
    const parsedDate = parseOrderDateCell(rawDate);
    if (!parsedDate) {
      invalidRows.push({
        rowNumber,
        orderId: rawOrderId,
        reason: `Invalid order_date "${rawDate}". Expected YYYY-MM-DD or DD/MM/YYYY.`,
      });
      continue;
    }

    const rawStatus = row[idxStatus] ?? '';
    const parsedStatus = normalizeOrderStatusCell(rawStatus);
    if (!parsedStatus) {
      invalidRows.push({
        rowNumber,
        orderId: rawOrderId,
        reason: `Unsupported order_status "${rawStatus}". Use pending, confirmed, cancelled, or returned.`,
      });
      continue;
    }

    const rawSales = row[idxSales] ?? '';
    const parsedSales = parseMonetaryCell(rawSales);
    if (parsedSales === null) {
      invalidRows.push({
        rowNumber,
        orderId: rawOrderId,
        reason: `Invalid sales_amount "${rawSales}".`,
      });
      continue;
    }

    const rawCommission = row[idxCommission] ?? '';
    const parsedCommission = parseMonetaryCell(rawCommission);
    if (parsedCommission === null) {
      invalidRows.push({
        rowNumber,
        orderId: rawOrderId,
        reason: `Invalid commission_amount "${rawCommission}".`,
      });
      continue;
    }

    const rawProdId = idxProductId !== -1 ? (row[idxProductId] ?? '').trim() : '';
    const rawProdName = idxProductName !== -1 ? (row[idxProductName] ?? '').trim() : '';
    const rawAffiliateUrl =
      idxAffiliateUrl !== -1 ? (row[idxAffiliateUrl] ?? '').trim() : '';

    const matchedProduct =
      (rawProdId ? productsById.get(rawProdId.toLowerCase()) : undefined) ??
      (rawProdName ? productsByName.get(rawProdName.toLowerCase()) : undefined) ??
      (rawAffiliateUrl
        ? productsByAffiliate.get(rawAffiliateUrl.toLowerCase())
        : undefined);

    const resolvedProductId = matchedProduct?.id ?? (rawProdId || rawProdName || 'unlinked-item');
    const resolvedProductName = matchedProduct?.name ?? (rawProdName || rawProdId || 'Unlinked Product');

    // Commission on cancelled/returned orders stays 0 for safety unless report explicitly zeroes it
    const normalizedCommission =
      parsedStatus === 'cancelled' || parsedStatus === 'returned'
        ? 0
        : parsedCommission;

    knownOrderIds.add(dedupeKey);
    validOrders.push({
      id: `csv-ord-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      orderId: rawOrderId,
      productId: resolvedProductId,
      productName: resolvedProductName,
      orderDate: parsedDate,
      status: parsedStatus,
      salesAmount: parsedSales,
      commissionAmount: normalizedCommission,
      dataOrigin: 'imported_csv',
      importedAt,
      affiliateUrl: rawAffiliateUrl || matchedProduct?.affiliateUrl || undefined,
      notes: 'Imported from official affiliate CSV report',
    });
  }

  return {
    validOrders,
    duplicateOrderIds,
    invalidRows,
    totalDataRows: rows.length - 1,
  };
}

export function generateSampleAffiliateCsv(referenceDate = new Date()): string {
  const d0 = utcDateKeyDaysAgo(0, referenceDate);
  const d1 = utcDateKeyDaysAgo(1, referenceDate);
  const d3 = utcDateKeyDaysAgo(3, referenceDate);
  return [
    'order_id,product_id,product_name,order_date,order_status,sales_amount,commission_amount',
    `MSH-RPT-5501,tp-sample-01,"Ochre & Ivory Handloom Cotton Kurti",${d0},confirmed,649,58.41`,
    `MSH-RPT-5502,tp-sample-02,"Ribbed Ceramic & Brushed Brass Table Lamp",${d0},confirmed,1299,116.91`,
    `MSH-RPT-5503,tp-sample-03,"Cognac Structured Crossbody Sling Bag",${d1},pending,799,71.91`,
    `MSH-RPT-5504,tp-sample-05,"Matte Navy True Wireless Earbuds",${d3},returned,1149,0`,
  ].join('\n');
}

export function resolveOverviewDateRange(
  preset: OverviewDateFilterPreset,
  referenceDate = new Date(),
): { startDate: string | null; endDate: string } {
  const today = utcDateKeyDaysAgo(0, referenceDate);
  switch (preset) {
    case 'today':
      return { startDate: today, endDate: today };
    case '7d':
      return { startDate: utcDateKeyDaysAgo(6, referenceDate), endDate: today };
    case '30d':
      return { startDate: utcDateKeyDaysAgo(29, referenceDate), endDate: today };
    case 'this_month':
      return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
    case 'all_time':
    default:
      return { startDate: null, endDate: today };
  }
}

export interface ManualVerifiedReportInput {
  reportDate: string;
  referenceLabel: string;
  totalOrders: number;
  confirmedOrders: number;
  pendingOrders: number;
  salesValue: number;
  commissionEarned: number;
  productId?: string;
}

export function validateManualVerifiedReportInput(
  input: ManualVerifiedReportInput,
): { valid: boolean; reason?: string } {
  if (!input.referenceLabel.trim()) {
    return {
      valid: false,
      reason: 'Enter a reference label (e.g. Meesho Affiliate Panel Export).',
    };
  }
  if (!parseOrderDateCell(input.reportDate)) {
    return { valid: false, reason: 'Enter a valid report date (YYYY-MM-DD).' };
  }
  const intFields = [
    { label: 'Total orders', val: input.totalOrders },
    { label: 'Confirmed orders', val: input.confirmedOrders },
    { label: 'Pending orders', val: input.pendingOrders },
  ];
  for (const field of intFields) {
    if (!Number.isInteger(field.val) || field.val < 0) {
      return {
        valid: false,
        reason: `${field.label} must be a non-negative whole number.`,
      };
    }
  }
  if (input.confirmedOrders + input.pendingOrders > input.totalOrders) {
    return {
      valid: false,
      reason:
        'Confirmed + Pending orders cannot exceed Total orders.',
    };
  }
  if (!Number.isFinite(input.salesValue) || input.salesValue < 0) {
    return {
      valid: false,
      reason: 'Total sales value (₹) must be 0 or greater.',
    };
  }
  if (
    !Number.isFinite(input.commissionEarned) ||
    input.commissionEarned < 0
  ) {
    return {
      valid: false,
      reason: 'Commission earned (₹) must be 0 or greater.',
    };
  }
  return { valid: true };
}

/**
 * Computes the Overview Business Analytics metrics:
 * - Clicks are ALWAYS tracked from website outbound click events.
 * - Orders, sales value, and commission ONLY come from admin-imported CSV
 *   reports (`dataOrigin === 'imported_csv'`) or manually entered verified
 *   report totals. `demo_sample` orders are NEVER presented as actual earnings.
 */
export function computeOverviewBusinessAnalytics(params: {
  products: Product[];
  clickEvents: ClickAnalyticsEvent[];
  affiliateOrders: AffiliateOrderRecord[];
  manualReports: VerifiedManualReportEntry[];
  preset: OverviewDateFilterPreset;
  referenceDate?: Date;
}): OverviewBusinessAnalyticsResult {
  const {
    products,
    clickEvents,
    affiliateOrders,
    manualReports,
    preset,
    referenceDate = new Date(),
  } = params;

  const { startDate, endDate } = resolveOverviewDateRange(preset, referenceDate);

  const inRange = (dateStr: string): boolean => {
    const key = (dateStr || '').slice(0, 10);
    if (key.length !== 10) return false;
    if (startDate && key < startDate) return false;
    return key <= endDate;
  };

  const clicksInRange = clickEvents.filter((ev) => inRange(ev.clickedAt));
  const verifiedCsvOrdersAll = affiliateOrders.filter(
    (o) => o.dataOrigin === 'imported_csv',
  );
  const hasVerifiedPurchaseConnection =
    verifiedCsvOrdersAll.length > 0 || manualReports.length > 0;

  const csvOrdersInRange = verifiedCsvOrdersAll.filter((o) =>
    inRange(o.orderDate),
  );
  const manualReportsInRange = manualReports.filter((r) =>
    inRange(r.reportDate),
  );

  // Build product-wise performance rows (clicks always populated; sales/orders only from verified data)
  const productMap = new Map(products.map((p) => [p.id, p]));
  const rowAccMap = new Map<string, ProductPerformanceRow>();

  for (const product of products) {
    rowAccMap.set(product.id, {
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      productImage: getPrimaryProductImage(product),
      fallbackIllustration: product.fallbackIllustration,
      category: product.category,
      affiliateUrl: product.affiliateUrl,
      totalClicks: 0,
      confirmedOrders: 0,
      pendingOrders: 0,
      cancelledOrReturnedOrders: 0,
      totalSalesValue: 0,
      commissionEarned: 0,
      conversionRate: 0,
    });
  }

  const ensureRow = (productId: string, fallbackName: string): ProductPerformanceRow => {
    const existing = rowAccMap.get(productId);
    if (existing) return existing;
    const matched = productMap.get(productId);
    const created: ProductPerformanceRow = {
      productId,
      productSlug: matched?.slug,
      productName: matched?.name ?? fallbackName ?? productId,
      productImage: matched ? getPrimaryProductImage(matched) : '',
      fallbackIllustration: matched?.fallbackIllustration,
      category: matched?.category ?? 'Imported Report Item',
      affiliateUrl: matched?.affiliateUrl ?? '',
      totalClicks: 0,
      confirmedOrders: 0,
      pendingOrders: 0,
      cancelledOrReturnedOrders: 0,
      totalSalesValue: 0,
      commissionEarned: 0,
      conversionRate: 0,
    };
    rowAccMap.set(productId, created);
    return created;
  };

  const clickedProductIds = new Set<string>();
  for (const click of clicksInRange) {
    clickedProductIds.add(click.productId);
    const row = ensureRow(click.productId, click.productName ?? click.productId);
    row.totalClicks += 1;
  }

  let totalOrdersCount = 0;
  let confirmedOrdersCount = 0;
  let pendingOrdersCount = 0;
  let totalSales = 0;
  let totalCommission = 0;

  if (hasVerifiedPurchaseConnection) {
    for (const order of csvOrdersInRange) {
      totalOrdersCount += 1;
      const row = ensureRow(order.productId, order.productName);
      if (order.status === 'confirmed') {
        confirmedOrdersCount += 1;
        totalSales += order.salesAmount;
        totalCommission += order.commissionAmount;
        row.confirmedOrders += 1;
        row.totalSalesValue = roundCurrency(row.totalSalesValue + order.salesAmount);
        row.commissionEarned = roundCurrency(
          row.commissionEarned + order.commissionAmount,
        );
      } else if (order.status === 'pending') {
        pendingOrdersCount += 1;
        row.pendingOrders += 1;
      } else {
        row.cancelledOrReturnedOrders += 1;
      }
    }

    for (const report of manualReportsInRange) {
      totalOrdersCount += report.totalOrders;
      confirmedOrdersCount += report.confirmedOrders;
      pendingOrdersCount += report.pendingOrders;
      totalSales += report.salesValue;
      totalCommission += report.commissionEarned;

      if (report.productId) {
        const row = ensureRow(
          report.productId,
          report.productName ?? report.productId,
        );
        row.confirmedOrders += report.confirmedOrders;
        row.pendingOrders += report.pendingOrders;
        row.totalSalesValue = roundCurrency(row.totalSalesValue + report.salesValue);
        row.commissionEarned = roundCurrency(
          row.commissionEarned + report.commissionEarned,
        );
      }
    }
  }

  const productPerformance = Array.from(rowAccMap.values()).map((row) => ({
    ...row,
    conversionRate:
      row.totalClicks > 0 && hasVerifiedPurchaseConnection
        ? roundCurrency((row.confirmedOrders / row.totalClicks) * 100)
        : 0,
  }));

  // Build trend points across resolved window (use last 14 days min window for all_time if sparse)
  const resolvedTrendStart = (() => {
    if (startDate) return startDate;
    const allDates = [
      ...clicksInRange.map((c) => c.clickedAt.slice(0, 10)),
      ...csvOrdersInRange.map((o) => o.orderDate),
      ...manualReportsInRange.map((r) => r.reportDate),
    ]
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    return allDates[0] ?? utcDateKeyDaysAgo(6, referenceDate);
  })();

  const dateSequence = buildDateRangeSequence(resolvedTrendStart, endDate);
  const bucketMap = new Map<string, SalesTrendPoint>();
  for (const d of dateSequence) {
    bucketMap.set(d, {
      date: d,
      label: formatShortDateLabel(d),
      clicks: 0,
      confirmedOrders: 0,
      salesValue: 0,
      commissionEarned: 0,
    });
  }

  for (const click of clicksInRange) {
    const pt = bucketMap.get(click.clickedAt.slice(0, 10));
    if (pt) pt.clicks += 1;
  }

  if (hasVerifiedPurchaseConnection) {
    for (const order of csvOrdersInRange) {
      if (order.status !== 'confirmed') continue;
      const pt = bucketMap.get(order.orderDate);
      if (!pt) continue;
      pt.confirmedOrders += 1;
      pt.salesValue = roundCurrency(pt.salesValue + order.salesAmount);
      pt.commissionEarned = roundCurrency(
        pt.commissionEarned + order.commissionAmount,
      );
    }
    for (const report of manualReportsInRange) {
      const pt = bucketMap.get(report.reportDate);
      if (!pt) continue;
      pt.confirmedOrders += report.confirmedOrders;
      pt.salesValue = roundCurrency(pt.salesValue + report.salesValue);
      pt.commissionEarned = roundCurrency(
        pt.commissionEarned + report.commissionEarned,
      );
    }
  }

  return {
    startDate,
    endDate,
    hasVerifiedPurchaseConnection,
    verifiedCsvOrderCount: csvOrdersInRange.length,
    manualReportEntryCount: manualReportsInRange.length,
    totalAffiliateClicks: clicksInRange.length,
    clickedProductsCount: clickedProductIds.size,
    totalOrders: hasVerifiedPurchaseConnection ? totalOrdersCount : null,
    confirmedOrders: hasVerifiedPurchaseConnection ? confirmedOrdersCount : null,
    pendingOrders: hasVerifiedPurchaseConnection ? pendingOrdersCount : null,
    totalSalesValue: hasVerifiedPurchaseConnection
      ? roundCurrency(totalSales)
      : null,
    commissionEarned: hasVerifiedPurchaseConnection
      ? roundCurrency(totalCommission)
      : null,
    productPerformance,
    trendPoints: Array.from(bucketMap.values()),
  };
}
