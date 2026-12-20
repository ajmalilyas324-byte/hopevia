/**
 * Loop 190: the public Supabase reads (campaigns, contributions,
 * updates, categories) are cached for 30 seconds for speed, tagged
 * with this. Every successful write through the API routes clears
 * the tag (lib/server/http.ts handle), so an approval, contribution,
 * archive or edit shows on public pages immediately instead of up
 * to 30 seconds later. Demo mode reads the in-memory store directly
 * and never uses this cache.
 */
export const PUBLIC_DATA_CACHE_TAG = "hopevia-public";
