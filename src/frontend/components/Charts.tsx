import React, { useState } from 'react';
import { formatCurrencyBRL } from '../types.ts';

export function VerticalBarChart({
  data,
  valueFormatter = (v) => String(v),
  barColor = '#2563EB',
  height = 200,
}: {
  data: Array<{ label: string; value: number; subLabel?: string }>;
  valueFormatter?: (v: number) => string;
  barColor?: string;
  height?: number;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (data.length === 0) {
    return <p className="py-12 text-center text-sm text-slate-500">Sem dados para exibição.</p>;
  }

  const maxVal = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className="w-full">
      <div className="flex items-end gap-3 pt-6" style={{ height }}>
        {data.map((item, idx) => {
          const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
          return (
            <div
              key={item.label}
              className="relative flex flex-1 flex-col items-center justify-end h-full group"
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
            >
              {hovered === idx && (
                <div className="absolute -top-2 z-10 rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white shadow-sm whitespace-nowrap pointer-events-none tabular-nums">
                  {item.label}: {valueFormatter(item.value)}
                </div>
              )}
              <span className="mb-1 text-[11px] font-mono tabular-nums text-slate-600">
                {valueFormatter(item.value)}
              </span>
              <div
                className="w-full max-w-[44px] rounded-t-md transition-opacity duration-150"
                style={{
                  height: `${pct}%`,
                  backgroundColor: barColor,
                  opacity: hovered === null || hovered === idx ? 1 : 0.65,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-3 border-t border-slate-200 pt-2">
        {data.map((item) => (
          <div key={item.label} className="flex-1 text-center">
            <p className="truncate text-xs font-medium text-slate-700" title={item.label}>
              {item.label}
            </p>
            {item.subLabel && (
              <p className="text-[11px] text-slate-500 tabular-nums">{item.subLabel}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function HorizontalBarList({
  data,
  colorMap,
}: {
  data: Array<{ key: string; label: string; count: number }>;
  colorMap?: Record<string, string>;
}) {
  if (data.length === 0) {
    return <p className="py-8 text-center text-sm text-slate-500">Sem registros.</p>;
  }
  const total = data.reduce((s, d) => s + d.count, 0) || 1;
  const max = Math.max(...data.map((d) => d.count), 1);

  return (
    <div className="space-y-2.5">
      {data.map((item) => {
        const pct = Math.round((item.count / max) * 100);
        const share = Math.round((item.count / total) * 100);
        const color = colorMap?.[item.key] || '#2563EB';
        return (
          <div key={item.key} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 truncate pr-2">{item.label}</span>
              <span className="font-mono tabular-nums text-slate-600 shrink-0">
                {item.count} ({share}%)
              </span>
            </div>
            <div className="h-2 w-full rounded-sm bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-sm"
                style={{ width: `${Math.max(4, pct)}%`, backgroundColor: color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ParetoChart({
  data,
}: {
  data: Array<{ label: string; count: number; cumulativePercent: number }>;
}) {
  if (data.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-500">Sem falhas registradas no período.</p>;
  }

  const maxCount = Math.max(...data.map((d) => d.count), 1);
  const w = 520;
  const h = 200;
  const padX = 36;
  const padY = 20;
  const chartW = w - padX * 2;
  const chartH = h - padY * 2;
  const step = chartW / data.length;

  const linePoints = data
    .map((d, i) => {
      const cx = padX + step * i + step / 2;
      const cy = padY + chartH - (d.cumulativePercent / 100) * chartH;
      return `${cx},${cy}`;
    })
    .join(' ');

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h + 36}`} className="w-full h-auto min-w-[360px]">
        {[0, 50, 100].map((pct) => {
          const y = padY + chartH - (pct / 100) * chartH;
          return (
            <g key={pct}>
              <line x1={padX} x2={w - padX} y1={y} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
              <text x={w - padX + 4} y={y + 4} fontSize="10" fill="#64748B" className="font-mono">
                {pct}%
              </text>
            </g>
          );
        })}

        {data.map((d, i) => {
          const barW = Math.min(42, step * 0.62);
          const bx = padX + step * i + (step - barW) / 2;
          const bh = (d.count / maxCount) * chartH;
          const by = padY + chartH - bh;
          return (
            <g key={d.label}>
              <rect x={bx} y={by} width={barW} height={bh} rx={3} fill="#2563EB" opacity={0.85} />
              <text
                x={bx + barW / 2}
                y={by - 5}
                textAnchor="middle"
                fontSize="10"
                fill="#0F172A"
                className="font-mono font-semibold"
              >
                {d.count}
              </text>
              <text
                x={bx + barW / 2}
                y={h - 2}
                textAnchor="middle"
                fontSize="10"
                fill="#475569"
              >
                <title>{d.label}</title>
                {d.label.length > 11 ? `${d.label.slice(0, 10)}…` : d.label}
              </text>
            </g>
          );
        })}

        <polyline fill="none" stroke="#DC2626" strokeWidth="2.2" points={linePoints} />
        {data.map((d, i) => {
          const cx = padX + step * i + step / 2;
          const cy = padY + chartH - (d.cumulativePercent / 100) * chartH;
          return <circle key={d.label} cx={cx} cy={cy} r={3.5} fill="#DC2626" stroke="#FFFFFF" strokeWidth="1.5" />;
        })}
      </svg>
      <div className="mt-1 flex items-center justify-end gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-xs bg-blue-600" /> Ocorrências
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-red-600" /> % Acumulado
        </span>
      </div>
    </div>
  );
}

export function MonthlyTrendChart({
  data,
}: {
  data: Array<{ label: string; breakdowns: number; preventives: number; totalCost: number }>;
}) {
  if (data.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-500">Sem histórico mensal.</p>;
  }
  const maxEvents = Math.max(...data.flatMap((d) => [d.breakdowns, d.preventives]), 1);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-6 gap-2 items-end h-44 pt-4">
        {data.map((m) => {
          const bPct = Math.max(6, Math.round((m.breakdowns / maxEvents) * 100));
          const pPct = Math.max(6, Math.round((m.preventives / maxEvents) * 100));
          return (
            <div key={m.label} className="flex flex-col items-center h-full justify-end">
              <div className="flex items-end gap-1.5 h-32 w-full justify-center">
                <div className="flex flex-col items-center justify-end h-full">
                  <span className="text-[10px] font-mono tabular-nums text-red-700 mb-0.5">
                    {m.breakdowns}
                  </span>
                  <div
                    className="w-4 rounded-t-sm bg-red-600"
                    style={{ height: `${bPct}%` }}
                    title={`Quebras: ${m.breakdowns}`}
                  />
                </div>
                <div className="flex flex-col items-center justify-end h-full">
                  <span className="text-[10px] font-mono tabular-nums text-emerald-700 mb-0.5">
                    {m.preventives}
                  </span>
                  <div
                    className="w-4 rounded-t-sm bg-emerald-600"
                    style={{ height: `${pPct}%` }}
                    title={`Preventivas: ${m.preventives}`}
                  />
                </div>
              </div>
              <div className="mt-2 text-center border-t border-slate-200 pt-1.5 w-full">
                <p className="text-xs font-medium text-slate-700">{m.label}</p>
                <p
                  className="text-[10px] font-mono tabular-nums text-slate-500 whitespace-nowrap"
                  title={formatCurrencyBRL(m.totalCost)}
                >
                  {m.totalCost >= 1000
                    ? `R$ ${(m.totalCost / 1000).toFixed(1).replace('.', ',')}k`
                    : formatCurrencyBRL(m.totalCost)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-end gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-xs bg-red-600" /> Corretivas / Quebras
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-600" /> Preventivas
        </span>
      </div>
    </div>
  );
}
