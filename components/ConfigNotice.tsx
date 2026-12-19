import { CONFIG_ERROR } from "@/lib/config";

/**
 * Shown on public pages when neither Supabase nor explicit demo mode
 * (DEMO_MODE=true) is configured — a clear configuration-error state
 * instead of silently enabling demo accounts (lib/config.ts).
 */
export default function ConfigNotice() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <h1 className="text-3xl font-bold text-heading">
        Hopevia is not configured yet
      </h1>
      <p className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-6 py-5 text-left break-words text-red-900">
        {CONFIG_ERROR}
      </p>
    </div>
  );
}
