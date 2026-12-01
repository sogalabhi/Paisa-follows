"use client";
/**
 * Plain charts: ink and greys on the cream/white surface, no gradients, no animation, no rainbow.
 * Red/green appear only where the meaning is owe/owed (the net column in the comparison table, not the bars).
 * All data arrives as integer paise; ticks and tooltips are formatted with formatPaise (display only).
 */
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { formatPaise } from "@/lib/money";
import { formatDate } from "@/lib/format";
import { CATEGORY_LABELS } from "@/lib/validation/schemas";
import type { CategoryRow, DayPoint } from "@/lib/analytics/shape";
import { CATEGORY_SHADES } from "@/lib/analytics/palette";

const INK = "#1C1C1A";
const MUTED = "#6B6B66";
const GRID = "#E2DED6";
const SURFACE = "#FFFFFF";
const GREY = "#9D9A92";

const rupees = (p: number) => formatPaise(Math.round(p / 100) * 100, { hideZeroPaise: true });
const shortDate = (iso: string) => formatDate(iso).replace(/ \d{4}$/, "");

interface TipRow { name: string; value: number; color?: string }
function Tip({ title, rows }: { title?: string; rows: TipRow[] }) {
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
      {title ? <p className="mb-1 text-xs text-muted">{title}</p> : null}
      {rows.map((r) => (
        <p key={r.name} className="flex items-center gap-2">
          {r.color ? <span aria-hidden className="inline-block h-0.5 w-3" style={{ background: r.color }} /> : null}
          <span className="money font-semibold">{formatPaise(r.value)}</span>
          <span className="text-muted">{r.name}</span>
        </p>
      ))}
    </div>
  );
}

const axis = { stroke: GRID, tick: { fill: MUTED, fontSize: 12 }, tickLine: false } as const;

export function CategoryDonut({ rows, totalPaise }: { rows: CategoryRow[]; totalPaise: number }) {
  return (
    <div className="relative mx-auto h-56 w-56" role="img" aria-label="Spending by category, donut chart. The table below lists every value.">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={rows} dataKey="totalPaise" nameKey="category" innerRadius={68} outerRadius={104} startAngle={90} endAngle={-270}
            stroke={SURFACE} strokeWidth={2} isAnimationActive={false}>
            {rows.map((r) => <Cell key={r.category} fill={CATEGORY_SHADES[r.category]} />)}
          </Pie>
          <Tooltip content={({ payload }) => {
            const p = payload?.[0]?.payload as CategoryRow | undefined;
            return p ? <Tip title={`${CATEGORY_LABELS[p.category]} · ${p.percentLabel}`} rows={[{ name: "spent", value: p.totalPaise }]} /> : null;
          }} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xs text-muted">Total</span>
        <span className="money text-base font-semibold">{formatPaise(totalPaise, { hideZeroPaise: true })}</span>
      </div>
    </div>
  );
}

export function CategoryBars({ rows }: { rows: CategoryRow[] }) {
  const data = rows.map((r) => ({ name: CATEGORY_LABELS[r.category], totalPaise: r.totalPaise, percentLabel: r.percentLabel }));
  return (
    <div role="img" aria-label="Spending by category, bar chart" style={{ height: 40 + data.length * 36 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 84, bottom: 0, left: 0 }} barCategoryGap={10}>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="name" width={84} axisLine={false} tickLine={false} tick={{ fill: INK, fontSize: 13 }} />
          <Tooltip cursor={{ fill: "#F7F5F0" }} content={({ payload }) => {
            const p = payload?.[0]?.payload as (typeof data)[number] | undefined;
            return p ? <Tip title={`${p.name} · ${p.percentLabel}`} rows={[{ name: "spent", value: p.totalPaise }]} /> : null;
          }} />
          <Bar dataKey="totalPaise" fill={INK} radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
            <LabelList dataKey="totalPaise" position="right" fill={INK} fontSize={12} className="money"
              formatter={(v: unknown) => formatPaise(Number(v), { hideZeroPaise: true })} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DailyBars({ points }: { points: DayPoint[] }) {
  const dense = points.length > 14;
  return (
    <div role="img" aria-label="Daily spending, bar chart. A table version follows." className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="date" {...axis} tickFormatter={shortDate} minTickGap={dense ? 24 : 8} interval="preserveStartEnd" />
          <YAxis {...axis} axisLine={false} width={64} allowDecimals={false} tickFormatter={(v: number) => rupees(v)} />
          <Tooltip cursor={{ fill: "#F7F5F0" }} content={({ payload }) => {
            const p = payload?.[0]?.payload as DayPoint | undefined;
            return p ? <Tip title={formatDate(p.date)} rows={[{ name: "spent", value: p.totalPaise }]} /> : null;
          }} />
          <Bar dataKey="totalPaise" fill={INK} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CumulativeLine({ points }: { points: DayPoint[] }) {
  const last = points.length - 1;
  return (
    <div role="img" aria-label="Cumulative spending over time, line chart" className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="date" {...axis} tickFormatter={shortDate} minTickGap={24} interval="preserveStartEnd" />
          <YAxis {...axis} axisLine={false} width={64} allowDecimals={false} domain={[0, "auto"]} tickFormatter={(v: number) => rupees(v)} />
          <Tooltip cursor={{ stroke: GRID }} content={({ payload }) => {
            const p = payload?.[0]?.payload as DayPoint | undefined;
            return p ? <Tip title={formatDate(p.date)} rows={[{ name: "total so far", value: p.cumulativePaise, color: INK }, { name: "that day", value: p.totalPaise }]} /> : null;
          }} />
          <Line type="linear" dataKey="cumulativePaise" stroke={INK} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
            isAnimationActive={false}
            dot={(props: { cx?: number; cy?: number; index?: number }) =>
              props.index === last && props.cx !== undefined && props.cy !== undefined
                ? <circle key="end" cx={props.cx} cy={props.cy} r={5} fill={INK} stroke={SURFACE} strokeWidth={2} />
                : <g key={props.index} />}
            activeDot={{ r: 5, fill: INK, stroke: SURFACE, strokeWidth: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface CompareRow { label: string; paidPaise: number; consumedPaise: number }

/** Paid vs consumed per person (or per group): two bars each, ink and grey, with a legend. */
export function PaidConsumedBars({ rows }: { rows: CompareRow[] }) {
  return (
    <div>
      <p className="mb-1 flex gap-4 text-sm">
        <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: INK }} />Paid</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: GREY }} />Consumed</span>
      </p>
      <div role="img" aria-label="Paid versus consumed, bar chart. The table below lists every value." style={{ height: 24 + rows.length * 64 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barCategoryGap={14} barGap={2}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" {...axis} axisLine={false} tickFormatter={(v: number) => rupees(v)} allowDecimals={false} />
          <YAxis type="category" dataKey="label" width={84} axisLine={false} tickLine={false} tick={{ fill: INK, fontSize: 13 }} />
          <Tooltip cursor={{ fill: "#F7F5F0" }} content={({ payload }) => {
            const p = payload?.[0]?.payload as CompareRow | undefined;
            return p ? <Tip title={p.label} rows={[{ name: "paid", value: p.paidPaise, color: INK }, { name: "consumed", value: p.consumedPaise, color: GREY }]} /> : null;
          }} />
          <Bar name="Paid" dataKey="paidPaise" fill={INK} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
          <Bar name="Consumed" dataKey="consumedPaise" fill={GREY} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
}
