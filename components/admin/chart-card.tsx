"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { ChartIncreaseIcon } from "@hugeicons/core-free-icons";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { ADMIN_SURFACE_CLASS } from "@/components/admin/admin-page";
import { formatCurrency } from "@/lib/constants";
import { cn } from "@/lib/utils";

interface ChartDataPoint {
  day: string;
  revenue: number;
  orders: number;
}

interface ChartCardProps {
  data: ChartDataPoint[];
  title?: string;
}

// Theme tokens from globals.css; they switch with the .dark class, so the
// chart needs no theme lookup of its own.
const AXIS_TICK = {
  fill: "var(--muted-foreground)",
  fontSize: 12,
  fontWeight: 500,
};

function formatAxisValue(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} jt`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)} rb`;
  return value.toString();
}

export function ChartCard({
  data,
  title = "Pendapatan (7 Hari Terakhir)",
}: ChartCardProps) {
  return (
    <div className={cn(ADMIN_SURFACE_CLASS, "flex h-[400px] flex-col p-6")}>
      <div className="mb-6 flex items-center gap-2">
        <HugeiconsIcon
          icon={ChartIncreaseIcon}
          className="size-4 shrink-0 text-muted-foreground"
        />
        <h2 className="truncate text-[15px] font-medium tracking-tight text-foreground">
          {title}
        </h2>
      </div>

      <div className="mb-4 flex items-center justify-center gap-5">
        <div className="flex items-center gap-1.5">
          <div className="size-3 rounded-full bg-primary" />
          <span className="text-xs font-medium text-muted-foreground">
            Pendapatan
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 0, right: 0, left: 0, bottom: 0 }}
            barCategoryGap={8}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--border)"
              strokeWidth={1}
            />
            <XAxis
              dataKey="day"
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              tickMargin={13}
            />
            <YAxis
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              tickFormatter={formatAxisValue}
              width={50}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              contentStyle={{
                backgroundColor: "var(--popover)",
                border: "1px solid var(--border)",
                borderRadius: 10,
                color: "var(--popover-foreground)",
              }}
              formatter={(value) => {
                const revenueValue =
                  typeof value === "number" ? value : Number(value ?? 0);
                return [formatCurrency(revenueValue), "Pendapatan"];
              }}
              labelStyle={{ color: "var(--foreground)", fontWeight: 500 }}
            />
            <Bar
              dataKey="revenue"
              fill="var(--primary)"
              radius={[6, 6, 0, 0]}
              barSize={36}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
