// UI Round 9: native <datalist> search suggestions — the browser
// shows matching campaign titles / creator names / categories as
// the visitor types (Kickstarter/GoFundMe query-suggestion pattern,
// without an autocomplete service). Values come only from campaigns
// already fetched for the page, so every suggestion is a search
// that really finds something; no JS, works at 360px, and the
// plain GET search still works if the browser ignores datalist.
export default function SearchSuggestions({
  id, values,
}: { id: string; values: string[] }) {
  const unique = [...new Set(values.map((v) => v.trim()).filter(Boolean))]
    .slice(0, 12);
  if (unique.length === 0) return null;
  return (
    <datalist id={id}>
      {unique.map((v) => <option key={v} value={v} />)}
    </datalist>
  );
}
