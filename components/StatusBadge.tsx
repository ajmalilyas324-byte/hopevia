import { STATUS_LABELS } from "@/lib/client/api";

const STYLES: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700",
  pending: "bg-amber-100 text-amber-800",
  live: "bg-teal-100 text-teal-800",
  funded: "bg-emerald-700 text-white",
  closed: "bg-slate-200 text-slate-600",
  rejected: "bg-red-100 text-red-700",
  archived: "bg-slate-800 text-white",
};
export default function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-block shrink-0 rounded-full px-3 py-1 text-xs font-bold ${STYLES[status] ?? STYLES.draft}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}
