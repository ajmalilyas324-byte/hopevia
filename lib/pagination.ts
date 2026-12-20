// Loop 185: windowed page numbers — first, last, and current ±2 with
// "…" gaps, so the link count stays bounded (~9) however many pages
// exist. Rendering every page number made Discover's pagination grow
// without limit (100 pages = 100 links, ~17 mobile rows, 100 Tabs).
export type PageItem = number | "ellipsis";

export function pageWindow(current: number, totalPages: number): PageItem[] {
  if (totalPages <= 9) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set<number>([1, totalPages]);
  for (let p = current - 2; p <= current + 2; p++) {
    if (p >= 1 && p <= totalPages) pages.add(p);
  }
  const sorted = [...pages].sort((a, b) => a - b);
  const items: PageItem[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) items.push("ellipsis");
    items.push(sorted[i]);
  }
  return items;
}
