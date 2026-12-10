import { useState } from 'react';
import type { ProductPerformanceRow, SalesTrendPoint } from '../../types/catalog';
import { formatInrExact } from '../../utils/affiliateSalesAnalytics';

interface SalesTrendChartProps {
  points: SalesTrendPoint[];
}

export function SalesTrendChart({ points }: SalesTrendChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // When monthly (30 points), keep axis clean by condensing or showing full points with sparse labels
  const visiblePoints = points;
  const maxSales = Math.max(...visiblePoints.map((p) => p.salesValue), 100);
  const maxCommission = Math.max(...visiblePoints.map((p) => p.commissionEarned), 10);

  const width = 640;
  const height = 220;
  const padLeft = 52;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const slotW = visiblePoints.length > 0 ? plotW / visiblePoints.length : plotW;
  const barW = Math.max(4, Math.min(26, slotW * 0.56));
  const labelStep = visiblePoints.length > 12 ? Math.ceil(visiblePoints.length / 7) : 1;

  const activePoint =
    hoveredIdx !== null && visiblePoints[hoveredIdx]
      ? visiblePoints[hoveredIdx]
      : null;

  const commissionLinePoints = visiblePoints
    .map((pt, idx) => {
      const cx = padLeft + idx * slotW + slotW / 2;
      const ratio = maxSales > 0 ? pt.commissionEarned / (maxSales * 0.25 || maxCommission) : 0;
      const clamped = Math.min(1, Math.max(0, ratio));
      const cy = padTop + plotH - clamped * plotH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
            Sales &amp; Commission Trend (₹)
          </h3>
          <p className="text-xs text-[#6B7280]">
            Daily confirmed sales revenue and attributed commission
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-semibold text-[#4B5563]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#171A2C]" aria-hidden="true" />
            Sales (₹)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F4A62A]" aria-hidden="true" />
            Commission (₹)
          </span>
        </div>
      </div>

      {visiblePoints.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] bg-[#F3F4F6] rounded-xl">
          No date buckets available for the selected range.
        </div>
      ) : (
        <>
          <div className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label="Sales and commission daily trend chart in Indian Rupees"
              className="w-full h-48 sm:h-56 select-none"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
                const y = padTop + plotH - tick * plotH;
                const val = Math.round(maxSales * tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={width - padRight}
                      y2={y}
                      stroke="#E5E7EB"
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="10"
                      fill="#6B7280"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      ₹{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
                    </text>
                  </g>
                );
              })}

              {visiblePoints.map((pt, idx) => {
                const barH = maxSales > 0 ? (pt.salesValue / maxSales) * plotH : 0;
                const x = padLeft + idx * slotW + (slotW - barW) / 2;
                const y = padTop + plotH - barH;
                const isHovered = hoveredIdx === idx;
                return (
                  <g
                    key={pt.date}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  >
                    <rect
                      x={padLeft + idx * slotW}
                      y={padTop}
                      width={slotW}
                      height={plotH}
                      fill="transparent"
                      className="cursor-pointer"
                    />
                    <rect
                      x={x}
                      y={barH > 0 ? y : padTop + plotH - 2}
                      width={barW}
                      height={barH > 0 ? Math.max(barH, 3) : 2}
                      rx={3}
                      fill={
                        isHovered
                          ? '#D98207'
                          : pt.salesValue > 0
                            ? '#171A2C'
                            : '#E5E7EB'
                      }
                    />
                    {(idx % labelStep === 0 || idx === visiblePoints.length - 1) && (
                      <text
                        x={padLeft + idx * slotW + slotW / 2}
                        y={height - 10}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#6B7280"
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {visiblePoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#F4A62A"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={commissionLinePoints}
                  className="pointer-events-none"
                />
              )}

              {visiblePoints.map((pt, idx) => {
                const cx = padLeft + idx * slotW + slotW / 2;
                const ratio = maxSales > 0 ? pt.commissionEarned / (maxSales * 0.25 || maxCommission) : 0;
                const clamped = Math.min(1, Math.max(0, ratio));
                const cy = padTop + plotH - clamped * plotH;
                if (pt.commissionEarned <= 0) return null;
                return (
                  <circle
                    key={`dot-${pt.date}`}
                    cx={cx}
                    cy={cy}
                    r={hoveredIdx === idx ? 4.5 : 3}
                    fill="#F4A62A"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                    className="pointer-events-none"
                  />
                );
              })}
            </svg>
          </div>

          <div className="mt-2 pt-2.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563] tabular-nums">
            {activePoint ? (
              <>
                <span className="font-semibold text-[#171A2C]">
                  {activePoint.date}
                </span>
                <span>
                  {activePoint.confirmedOrders} confirmed · Sales{' '}
                  <strong className="text-[#171A2C]">
                    {formatInrExact(activePoint.salesValue)}
                  </strong>{' '}
                  · Commission{' '}
                  <strong className="text-[#D98207]">
                    {formatInrExact(activePoint.commissionEarned)}
                  </strong>
                </span>
              </>
            ) : (
              <span>
                Hover or tap any day bar to inspect daily confirmed sales and
                commission.
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

interface ProductPerformanceChartProps {
  rows: ProductPerformanceRow[];
}

export function ProductPerformanceChart({ rows }: ProductPerformanceChartProps) {
  const [metric, setMetric] = useState<'sales' | 'commission' | 'orders'>('sales');

  const topRows = [...rows]
    .filter(
      (r) =>
        r.totalSalesValue > 0 ||
        r.commissionEarned > 0 ||
        r.confirmedOrders > 0 ||
        r.totalClicks > 0,
    )
    .sort((a, b) => {
      if (metric === 'commission') return b.commissionEarned - a.commissionEarned;
      if (metric === 'orders') return b.confirmedOrders - a.confirmedOrders;
      return b.totalSalesValue - a.totalSalesValue;
    })
    .slice(0, 5);

  const maxVal = Math.max(
    ...topRows.map((r) =>
      metric === 'commission'
        ? r.commissionEarned
        : metric === 'orders'
          ? r.confirmedOrders
          : r.totalSalesValue,
    ),
    1,
  );

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
            Product Performance Chart
          </h3>
          <p className="text-xs text-[#6B7280]">
            Top attributed products in selected date window
          </p>
        </div>

        <div
          role="group"
          aria-label="Product chart metric"
          className="inline-flex items-center p-0.5 rounded-lg bg-[#F3F4F6] text-[11px] font-semibold"
        >
          {(
            [
              { id: 'sales', label: 'Sales ₹' },
              { id: 'commission', label: 'Commission ₹' },
              { id: 'orders', label: 'Orders' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setMetric(item.id)}
              className={`px-2.5 py-1 rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                metric === item.id
                  ? 'bg-[#171A2C] text-white'
                  : 'text-[#4B5563] hover:text-[#171A2C]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {topRows.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] bg-[#F3F4F6] rounded-xl">
          No product performance recorded in this period.
        </div>
      ) : (
        <div className="space-y-3">
          {topRows.map((row) => {
            const val =
              metric === 'commission'
                ? row.commissionEarned
                : metric === 'orders'
                  ? row.confirmedOrders
                  : row.totalSalesValue;
            const pct = maxVal > 0 ? Math.round((val / maxVal) * 100) : 0;
            const formattedVal =
              metric === 'orders'
                ? `${val} ${val === 1 ? 'order' : 'orders'}`
                : formatInrExact(val);

            return (
              <div key={row.productId} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#171A2C] truncate">
                    {row.productName}
                  </span>
                  <span className="font-bold text-[#171A2C] tabular-nums shrink-0">
                    {formattedVal}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#F3F4F6] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      metric === 'commission' ? 'bg-[#F4A62A]' : 'bg-[#171A2C]'
                    }`}
                    style={{ width: `${val > 0 ? Math.max(pct, 4) : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ClickConversionChartProps {
  rows: ProductPerformanceRow[];
}

export function ClickConversionChart({ rows }: ClickConversionChartProps) {
  const topRows = [...rows]
    .filter((r) => r.totalClicks > 0 || r.confirmedOrders > 0)
    .sort((a, b) => {
      if (b.totalClicks !== a.totalClicks) return b.totalClicks - a.totalClicks;
      return b.confirmedOrders - a.confirmedOrders;
    })
    .slice(0, 5);

  const maxCount = Math.max(
    ...topRows.map((r) => Math.max(r.totalClicks, r.confirmedOrders)),
    1,
  );

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-[#171A2C]">
            Click-to-Purchase Conversion Chart
          </h3>
          <p className="text-xs text-[#6B7280]">
            Compares outbound affiliate clicks against confirmed Meesho orders
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-semibold text-[#4B5563]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#94A3B8]" aria-hidden="true" />
            Clicks
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" aria-hidden="true" />
            Confirmed Orders
          </span>
        </div>
      </div>

      {topRows.length === 0 ? (
        <div className="h-36 flex items-center justify-center text-xs text-[#6B7280] bg-[#F3F4F6] rounded-xl">
          No clicks or attributed purchases in the active period.
        </div>
      ) : (
        <div className="space-y-3.5">
          {topRows.map((row) => {
            const clickWidth = Math.round((row.totalClicks / maxCount) * 100);
            const orderWidth = Math.round((row.confirmedOrders / maxCount) * 100);

            return (
              <div key={row.productId} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#171A2C] truncate">
                    {row.productName}
                  </span>
                  <span className="text-[11px] text-[#4B5563] tabular-nums shrink-0">
                    {row.totalClicks} clicks · {row.confirmedOrders} orders ·{' '}
                    <strong className="text-[#171A2C]">
                      {row.conversionRate.toFixed(1)}%
                    </strong>
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-[#F3F4F6] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#94A3B8]"
                      style={{
                        width: `${row.totalClicks > 0 ? Math.max(clickWidth, 4) : 0}%`,
                      }}
                    />
                  </div>
                  <div className="h-2 rounded-full bg-[#F3F4F6] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-600"
                      style={{
                        width: `${row.confirmedOrders > 0 ? Math.max(orderWidth, 4) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
