import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_PRODUCTS } from '../data/sampleCatalog.ts';
import type { AffiliateOrderRecord, ClickAnalyticsEvent } from '../types/catalog.ts';
import {
  computeAffiliateSalesReport,
  computeOverviewBusinessAnalytics,
  createInitialDemoAffiliateOrders,
  generateSampleAffiliateCsv,
  parseAffiliateOrdersCsv,
  resolveOverviewDateRange,
  resolveSalesDateRange,
  validateManualVerifiedReportInput,
} from './affiliateSalesAnalytics.ts';

const FIXED_REF = new Date('2026-12-04T12:00:00.000Z');

test('clicks never fabricate confirmed purchases, sales totals, or commission values', () => {
  const clicks: ClickAnalyticsEvent[] = [
    {
      id: 'clk-1',
      productId: 'tp-sample-01',
      productName: 'Ochre & Ivory Handloom Cotton Kurti',
      clickedAt: '2026-12-04T08:00:00.000Z',
      source: 'product_details',
    },
    {
      id: 'clk-2',
      productId: 'tp-sample-01',
      productName: 'Ochre & Ivory Handloom Cotton Kurti',
      clickedAt: '2026-12-04T09:00:00.000Z',
      source: 'hero_carousel',
    },
  ];

  // Zero attributed orders => clicks increment, but orders/sales/commission stay strictly 0
  const report = computeAffiliateSalesReport({
    products: SAMPLE_PRODUCTS,
    clickEvents: clicks,
    orders: [],
    preset: 'daily',
    referenceDate: FIXED_REF,
  });

  assert.equal(report.summary.totalClicks, 2);
  assert.equal(report.summary.confirmedOrders, 0);
  assert.equal(report.summary.totalSalesValue, 0);
  assert.equal(report.summary.totalCommissionEarned, 0);
  assert.equal(report.summary.conversionRate, 0);

  const kurtiRow = report.productRows.find((r) => r.productId === 'tp-sample-01');
  assert.ok(kurtiRow);
  assert.equal(kurtiRow.totalClicks, 2);
  assert.equal(kurtiRow.confirmedOrders, 0);
  assert.equal(kurtiRow.totalSalesValue, 0);
  assert.equal(kurtiRow.commissionEarned, 0);
});

test('computes sales totals, commission totals, order statuses, and conversion rate accurately', () => {
  const clicks: ClickAnalyticsEvent[] = [
    {
      id: 'c1',
      productId: 'tp-sample-01',
      clickedAt: '2026-12-04T07:00:00.000Z',
      source: 'product_details',
    },
    {
      id: 'c2',
      productId: 'tp-sample-01',
      clickedAt: '2026-12-04T07:30:00.000Z',
      source: 'product_card',
    },
    {
      id: 'c3',
      productId: 'tp-sample-02',
      clickedAt: '2026-12-04T08:00:00.000Z',
      source: 'product_details',
    },
    {
      id: 'c4',
      productId: 'tp-sample-03',
      clickedAt: '2026-12-04T09:00:00.000Z',
      source: 'wishlist',
    },
  ];

  const orders: AffiliateOrderRecord[] = [
    {
      id: 'o1',
      orderId: 'ORD-1001',
      productId: 'tp-sample-01',
      productName: 'Ochre & Ivory Handloom Cotton Kurti',
      orderDate: '2026-12-04',
      status: 'confirmed',
      salesAmount: 649,
      commissionAmount: 58.41,
      dataOrigin: 'imported_csv',
    },
    {
      id: 'o2',
      orderId: 'ORD-1002',
      productId: 'tp-sample-02',
      productName: 'Ribbed Ceramic & Brushed Brass Table Lamp',
      orderDate: '2026-12-04',
      status: 'pending',
      salesAmount: 1299,
      commissionAmount: 103.92,
      dataOrigin: 'imported_csv',
    },
    {
      id: 'o3',
      orderId: 'ORD-1003',
      productId: 'tp-sample-03',
      productName: 'Cognac Structured Crossbody Sling Bag',
      orderDate: '2026-12-04',
      status: 'cancelled',
      salesAmount: 799,
      commissionAmount: 0,
      dataOrigin: 'imported_csv',
    },
    {
      id: 'o4',
      orderId: 'ORD-1004',
      productId: 'tp-sample-10',
      productName: 'Cognac Tan Minimalist Suede Loafers',
      orderDate: '2026-12-04',
      status: 'returned',
      salesAmount: 1199,
      commissionAmount: 0,
      dataOrigin: 'imported_csv',
    },
  ];

  const report = computeAffiliateSalesReport({
    products: SAMPLE_PRODUCTS,
    clickEvents: clicks,
    orders,
    preset: 'daily',
    referenceDate: FIXED_REF,
  });

  // Only confirmed orders count in confirmedOrders, totalSalesValue, totalCommissionEarned
  assert.equal(report.summary.totalClicks, 4);
  assert.equal(report.summary.confirmedOrders, 1);
  assert.equal(report.summary.pendingOrders, 1);
  assert.equal(report.summary.cancelledOrders, 1);
  assert.equal(report.summary.returnedOrders, 1);
  assert.equal(report.summary.cancelledOrReturnedOrders, 2);
  assert.equal(report.summary.totalSalesValue, 649);
  assert.equal(report.summary.totalCommissionEarned, 58.41);
  assert.equal(report.summary.pendingSalesValue, 1299);
  assert.equal(report.summary.conversionRate, 25); // 1 confirmed / 4 clicks = 25%

  const kurtiRow = report.productRows.find((r) => r.productId === 'tp-sample-01');
  assert.equal(kurtiRow?.conversionRate, 50); // 1 confirmed / 2 clicks = 50%
});

test('date filters (daily, weekly, monthly, custom) slice clicks, orders, and trend buckets accurately', () => {
  const demoOrders = createInitialDemoAffiliateOrders(FIXED_REF);
  assert.deepEqual(resolveSalesDateRange('daily', undefined, undefined, FIXED_REF), {
    startDate: '2026-12-04',
    endDate: '2026-12-04',
  });
  assert.deepEqual(resolveSalesDateRange('weekly', undefined, undefined, FIXED_REF), {
    startDate: '2026-11-28',
    endDate: '2026-12-04',
  });
  assert.deepEqual(resolveSalesDateRange('monthly', undefined, undefined, FIXED_REF), {
    startDate: '2026-11-05',
    endDate: '2026-12-04',
  });

  const daily = computeAffiliateSalesReport({
    products: SAMPLE_PRODUCTS,
    clickEvents: [],
    orders: demoOrders,
    preset: 'daily',
    referenceDate: FIXED_REF,
  });
  assert.equal(daily.summary.confirmedOrders, 1);
  assert.equal(daily.summary.pendingOrders, 1);
  assert.equal(daily.trendPoints.length, 1);

  const weekly = computeAffiliateSalesReport({
    products: SAMPLE_PRODUCTS,
    clickEvents: [],
    orders: demoOrders,
    preset: 'weekly',
    referenceDate: FIXED_REF,
  });
  assert.equal(weekly.summary.confirmedOrders, 4);
  assert.equal(weekly.trendPoints.length, 7);

  const custom = computeAffiliateSalesReport({
    products: SAMPLE_PRODUCTS,
    clickEvents: [],
    orders: demoOrders,
    preset: 'custom',
    customStart: '2026-11-20',
    customEnd: '2026-11-30',
    referenceDate: FIXED_REF,
  });
  assert.equal(custom.summary.confirmedOrders, 2); // 2026-11-20 & 2026-11-29
  assert.equal(custom.summary.cancelledOrders, 1); // MSH-DEMO-90154 on 2026-11-25
});

test('CSV importer validates rows, prevents intra-file & existing duplicate order IDs, and matches products', () => {
  const sampleCsv = generateSampleAffiliateCsv(FIXED_REF);
  const firstImport = parseAffiliateOrdersCsv({
    csvText: sampleCsv,
    existingOrderIds: [],
    products: SAMPLE_PRODUCTS,
  });

  assert.equal(firstImport.error, undefined);
  assert.equal(firstImport.validOrders.length, 4);
  assert.equal(firstImport.duplicateOrderIds.length, 0);
  assert.equal(firstImport.invalidRows.length, 0);
  assert.equal(firstImport.validOrders[0].dataOrigin, 'imported_csv');
  assert.equal(firstImport.validOrders[3].commissionAmount, 0);

  // Re-importing with duplicates (case-insensitive) + intra-file duplicate + invalid row
  const messyCsv = [
    'order_id,product_name,order_date,order_status,sales_amount,commission_amount',
    'msh-rpt-5501,"Ochre & Ivory Handloom Cotton Kurti",2026-12-04,confirmed,₹649,₹58.41',
    'MSH-NEW-7001,"Cognac Tan Minimalist Suede Loafers",04/12/2026,delivered,"1,199",107.91',
    'MSH-NEW-7001,"Cognac Tan Minimalist Suede Loafers",04/12/2026,delivered,"1,199",107.91',
    'MSH-BAD-99,"Unknown",invalid-date,confirmed,500,45',
    'MSH-BAD-100,"Unknown",2026-12-04,mystery_status,500,45',
  ].join('\n');

  const secondImport = parseAffiliateOrdersCsv({
    csvText: messyCsv,
    existingOrderIds: firstImport.validOrders.map((o) => o.orderId),
    products: SAMPLE_PRODUCTS,
  });

  assert.equal(secondImport.validOrders.length, 1);
  assert.equal(secondImport.validOrders[0].orderId, 'MSH-NEW-7001');
  assert.equal(secondImport.validOrders[0].productId, 'tp-sample-10');
  assert.equal(secondImport.validOrders[0].status, 'confirmed');
  assert.equal(secondImport.validOrders[0].orderDate, '2026-12-04');
  assert.equal(secondImport.validOrders[0].salesAmount, 1199);
  assert.deepEqual(secondImport.duplicateOrderIds, ['msh-rpt-5501', 'MSH-NEW-7001']);
  assert.equal(secondImport.invalidRows.length, 2);
});

test('overview business analytics excludes demo_sample orders and stays not connected until verified CSV or manual report exists', () => {
  const demoOrders = createInitialDemoAffiliateOrders(FIXED_REF);
  const clicks: ClickAnalyticsEvent[] = [
    {
      id: 'oc1',
      productId: 'tp-sample-01',
      productName: 'Ochre & Ivory Handloom Cotton Kurti',
      clickedAt: '2026-12-04T10:00:00.000Z',
      source: 'product_details',
    },
    {
      id: 'oc2',
      productId: 'tp-sample-02',
      productName: 'Ribbed Ceramic & Brushed Brass Table Lamp',
      clickedAt: '2026-11-29T10:00:00.000Z',
      source: 'product_card',
    },
  ];

  // With only demo_sample orders -> clicks are counted, purchase metrics MUST be null (Not connected)
  const unconnected = computeOverviewBusinessAnalytics({
    products: SAMPLE_PRODUCTS,
    clickEvents: clicks,
    affiliateOrders: demoOrders,
    manualReports: [],
    preset: 'all_time',
    referenceDate: FIXED_REF,
  });

  assert.equal(unconnected.hasVerifiedPurchaseConnection, false);
  assert.equal(unconnected.totalAffiliateClicks, 2);
  assert.equal(unconnected.clickedProductsCount, 2);
  assert.equal(unconnected.totalOrders, null);
  assert.equal(unconnected.confirmedOrders, null);
  assert.equal(unconnected.pendingOrders, null);
  assert.equal(unconnected.totalSalesValue, null);
  assert.equal(unconnected.commissionEarned, null);
});

test('overview date filters (today, 7d, 30d, this_month, all_time) and verified CSV + manual reports combine accurately', () => {
  assert.deepEqual(resolveOverviewDateRange('today', FIXED_REF), {
    startDate: '2026-12-04',
    endDate: '2026-12-04',
  });
  assert.deepEqual(resolveOverviewDateRange('7d', FIXED_REF), {
    startDate: '2026-11-28',
    endDate: '2026-12-04',
  });
  assert.deepEqual(resolveOverviewDateRange('30d', FIXED_REF), {
    startDate: '2026-11-05',
    endDate: '2026-12-04',
  });
  assert.deepEqual(resolveOverviewDateRange('this_month', FIXED_REF), {
    startDate: '2026-12-01',
    endDate: '2026-12-04',
  });
  assert.deepEqual(resolveOverviewDateRange('all_time', FIXED_REF), {
    startDate: null,
    endDate: '2026-12-04',
  });

  assert.equal(
    validateManualVerifiedReportInput({
      reportDate: '2026-12-04',
      referenceLabel: 'Meesho Panel Dec 4',
      totalOrders: 2,
      confirmedOrders: 2,
      pendingOrders: 1,
      salesValue: 1000,
      commissionEarned: 90,
    }).valid,
    false,
  );

  const validManualCheck = validateManualVerifiedReportInput({
    reportDate: '2026-12-04',
    referenceLabel: 'Meesho Panel Dec 4',
    totalOrders: 3,
    confirmedOrders: 2,
    pendingOrders: 1,
    salesValue: 1500,
    commissionEarned: 135,
    productId: 'tp-sample-01',
  });
  assert.equal(validManualCheck.valid, true);

  const csvImported = parseAffiliateOrdersCsv({
    csvText: generateSampleAffiliateCsv(FIXED_REF),
    existingOrderIds: [],
    products: SAMPLE_PRODUCTS,
  }).validOrders;

  const combinedToday = computeOverviewBusinessAnalytics({
    products: SAMPLE_PRODUCTS,
    clickEvents: [],
    affiliateOrders: [...createInitialDemoAffiliateOrders(FIXED_REF), ...csvImported],
    manualReports: [
      {
        id: 'man-1',
        reportDate: '2026-12-04',
        referenceLabel: 'Meesho Panel Dec 4',
        totalOrders: 3,
        confirmedOrders: 2,
        pendingOrders: 1,
        salesValue: 1500,
        commissionEarned: 135,
        productId: 'tp-sample-01',
        productName: 'Ochre & Ivory Handloom Cotton Kurti',
        enteredAt: '2026-12-04T11:00:00.000Z',
      },
    ],
    preset: 'today',
    referenceDate: FIXED_REF,
  });

  // Today has 2 confirmed CSV orders (649+1299 = 1948, comm 58.41+116.91 = 175.32) + 1 manual entry (3 total, 2 conf, 1 pend, 1500 sales, 135 comm)
  assert.equal(combinedToday.hasVerifiedPurchaseConnection, true);
  assert.equal(combinedToday.totalOrders, 5);
  assert.equal(combinedToday.confirmedOrders, 4);
  assert.equal(combinedToday.pendingOrders, 1);
  assert.equal(combinedToday.totalSalesValue, 3448);
  assert.equal(combinedToday.commissionEarned, 310.32);

  // This Month includes 2026-12-01..2026-12-04 -> adds MSH-RPT-5503 (pending on Dec 3) + MSH-RPT-5504 (returned on Dec 1)
  const combinedMonth = computeOverviewBusinessAnalytics({
    products: SAMPLE_PRODUCTS,
    clickEvents: [],
    affiliateOrders: csvImported,
    manualReports: [
      {
        id: 'man-1',
        reportDate: '2026-12-04',
        referenceLabel: 'Meesho Panel Dec 4',
        totalOrders: 3,
        confirmedOrders: 2,
        pendingOrders: 1,
        salesValue: 1500,
        commissionEarned: 135,
        productId: 'tp-sample-01',
        productName: 'Ochre & Ivory Handloom Cotton Kurti',
        enteredAt: '2026-12-04T11:00:00.000Z',
      },
    ],
    preset: 'this_month',
    referenceDate: FIXED_REF,
  });
  assert.equal(combinedMonth.totalOrders, 7);
  assert.equal(combinedMonth.confirmedOrders, 4);
  assert.equal(combinedMonth.pendingOrders, 2);
});

