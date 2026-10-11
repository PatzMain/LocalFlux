import { Button } from "./Button";

export const PAGE_SIZE = 50;

export function pageSlice<T>(items: T[], page: number): T[] {
  const index = Math.min(Math.max(0, page), Math.max(0, Math.ceil(items.length / PAGE_SIZE) - 1));
  return items.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE);
}

export function Pagination({ count, page, onChange }: { count: number; page: number; onChange: (page: number) => void }) {
  const pages = Math.ceil(count / PAGE_SIZE);
  const current = Math.min(page, Math.max(0, pages - 1));
  if (pages <= 1) return null;
  return (
    <nav aria-label="Results pages" className="flex items-center justify-between gap-3 text-xs text-slate-400">
      <Button variant="secondary" size="sm" disabled={current === 0} onClick={() => onChange(current - 1)}>Previous</Button>
      <span aria-live="polite">{current * PAGE_SIZE + 1}–{Math.min((current + 1) * PAGE_SIZE, count)} of {count}</span>
      <Button variant="secondary" size="sm" disabled={current + 1 >= pages} onClick={() => onChange(current + 1)}>Next</Button>
    </nav>
  );
}
