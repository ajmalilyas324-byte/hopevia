const gradients: Record<string, string> = {
  education: "from-[#3d8bc2] to-[#1d5f8f]",
  health: "from-[#e07878] to-[#b84a52]",
  community: "from-[#12b5a5] to-[#00796b]",
  business: "from-[#f2b04e] to-[#d97b2f]",
  emergency: "from-[#7a6fd0] to-[#4a3f9e]",
  environment: "from-[#58b368] to-[#2e7d46]",
};
function Motif({ slug }: { slug: string }) {
  const common = "h-16 w-16 text-white/95";
  if (slug === "health")
    return (<svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true"><path d="M12 21s-7.5-4.9-10-9.3C.4 8.6 2.3 5 5.7 5c2 0 3.4 1.1 4.3 2.4h4C15 6.1 16.4 5 18.3 5c3.4 0 5.3 3.6 3.7 6.7C19.5 16.1 12 21 12 21z" transform="scale(.92) translate(1,0)"/></svg>);
  if (slug === "community")
    return (<svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true"><path d="M12 2.7s6.5 7 6.5 11.3a6.5 6.5 0 1 1-13 0C5.5 9.7 12 2.7 12 2.7z"/></svg>);
  if (slug === "environment")
    return (<svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true"><path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16zM6.5 17.5C8 12 12 8 17.5 6.5 12 8 8 12 6.5 17.5z"/></svg>);
  if (slug === "business")
    return (<svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true"><path d="M4 7h16l-1.2 12.2a2 2 0 0 1-2 1.8H7.2a2 2 0 0 1-2-1.8L4 7zm4 0a4 4 0 0 1 8 0h-2a2 2 0 0 0-4 0H8z"/></svg>);
  if (slug === "emergency")
    return (<svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7V3z"/></svg>);
  return (<svg viewBox="0 0 24 24" fill="currentColor" className={common} aria-hidden="true"><path d="M12 5C10 3.6 7.2 3 4 3v15c3.2 0 6 .6 8 2 2-1.4 4.8-2 8-2V3c-3.2 0-6 .6-8 2zm0 13.2V7.2M6 7h4M6 10.5h4M14 7h4M14 10.5h4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round"/></svg>);
}
export default function CampaignArt({ categorySlug, categoryName, large = false }:
  { categorySlug: string; categoryName: string; large?: boolean }) {
  return (
    <div className={`relative flex print:hidden items-center justify-center overflow-hidden bg-gradient-to-br ${gradients[categorySlug] ?? gradients.community} ${large ? "h-64 sm:h-80" : "h-40"}`}>
      <span className="absolute left-4 top-4 rounded-full bg-card px-3 py-1 text-xs font-bold text-heading">{categoryName}</span>
      <span className="absolute right-6 top-6 h-10 w-10 rounded-full bg-[#ffd97a]" aria-hidden="true" />
      <Motif slug={categorySlug} />
      <span className="absolute -bottom-10 -left-8 h-24 w-64 rounded-[100%] bg-white/15" aria-hidden="true" />
      <span className="absolute -bottom-12 right-0 h-24 w-72 rounded-[100%] bg-black/10" aria-hidden="true" />
    </div>
  );
}
