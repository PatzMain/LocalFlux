import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export const PAGE_SIZE = 20;

export function pageSlice<T>(items: T[], page: number, pageSize = PAGE_SIZE): T[] {
  if (items.length === 0) return [];
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const start = safePage * pageSize;
  return items.slice(start, start + pageSize);
}

export interface PaginationProps {
  count: number;
  page: number;
  pageSize?: number;
  onChange: (nextPage: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({
  count,
  page,
  pageSize = PAGE_SIZE,
  onChange,
}) => {
  const totalPages = Math.ceil(count / pageSize);
  if (totalPages <= 1) return null;

  const safePage = Math.min(Math.max(0, page), totalPages - 1);

  return (
    <div className="flex items-center justify-between gap-2 py-1 text-xs font-mono text-slate-400">
      <button
        type="button"
        onClick={() => onChange(Math.max(0, safePage - 1))}
        disabled={safePage === 0}
        className="inline-flex min-h-[40px] items-center gap-1 px-3 py-1.5 rounded-xl bg-surface border border-white/10 text-slate-200 hover:bg-surface-elevated active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none transition"
      >
        <ChevronLeft className="size-4" />
        <span>Prev</span>
      </button>
      <span className="tabular-nums text-slate-300">
        Page {safePage + 1} / {totalPages} <span className="text-slate-500">({count})</span>
      </span>
      <button
        type="button"
        onClick={() => onChange(Math.min(totalPages - 1, safePage + 1))}
        disabled={safePage >= totalPages - 1}
        className="inline-flex min-h-[40px] items-center gap-1 px-3 py-1.5 rounded-xl bg-surface border border-white/10 text-slate-200 hover:bg-surface-elevated active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none transition"
      >
        <span>Next</span>
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
};
