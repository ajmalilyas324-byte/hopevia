import { CATEGORIES } from "../categories";
import type { Campaign, CampaignUpdate, Contribution } from "../types";

/**
 * Built-in SAMPLE DEMO DATA. Used only when Supabase env vars are not set,
 * so the app can be browsed/demoed before the owner creates a Supabase
 * project. All names and amounts are fictional.
 */
const day = 86_400_000;
const fromNow = (days: number) => new Date(Date.now() + days * day).toISOString();
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();

export const seedCategories = CATEGORIES;

type SeedSpec = {
  slug: string; title: string; story: string; category: string;
  creator: string; verified: boolean; goal: number; raised: number;
  endsIn: number; createdDaysAgo: number; status?: Campaign["status"];
};
const specs: SeedSpec[] = [
  { slug: "help-maya-nursing-degree", title: "Help Maya complete her nursing degree",
    story: "Maya is in her final year of nursing. Her family lost its main income, and one semester fee is still unpaid. Your support keeps her dream alive — every contribution goes directly toward her tuition and clinical training costs.",
    category: "education", creator: "Maya Chen", verified: true, goal: 10000, raised: 7400, endsIn: 12, createdDaysAgo: 18 },
  { slug: "clean-water-wells", title: "Clean water wells for 3 villages",
    story: "Three villages share one hand pump that runs dry every summer. We are drilling two deep wells with hand pumps so 900 people get clean water all year. Local builders do the work, and every cost is published in updates.",
    category: "community", creator: "Daniel Okafor", verified: true, goal: 30000, raised: 9600, endsIn: 21, createdDaysAgo: 9 },
  { slug: "heart-surgery-noah", title: "Heart surgery support for little Noah",
    story: "Noah is four years old and needs heart surgery next month. His parents have covered part of the hospital bill; this campaign covers the rest so treatment is not delayed. Medical reports are shared with the admin team.",
    category: "health", creator: "Sofia Marino", verified: true, goal: 20000, raised: 16400, endsIn: 6, createdDaysAgo: 24 },
  { slug: "school-books-library", title: "Books and shelves for a school library",
    story: "Our neighbourhood school has 240 students and an empty library room. We will buy 600 books, shelves and reading tables so every child can borrow a story book each week.",
    category: "education", creator: "Amara Silva", verified: false, goal: 5000, raised: 3100, endsIn: 15, createdDaysAgo: 12 },
  { slug: "bakery-oven-repair", title: "Repair the oven at our family bakery",
    story: "Our small bakery employs six people. The main oven broke down and repairs cost more than we can pay at once. Help us fix it and keep fresh bread — and six jobs — in the neighbourhood.",
    category: "business", creator: "Liam Carter", verified: false, goal: 4000, raised: 1250, endsIn: 18, createdDaysAgo: 5 },
  { slug: "flood-relief-kits", title: "Emergency kits for flood-affected families",
    story: "Flood water damaged 120 homes in our district. Each kit contains food, clean water tablets, blankets and hygiene supplies for one family for two weeks. Distribution lists are published after delivery.",
    category: "emergency", creator: "Priya Nair", verified: true, goal: 15000, raised: 11200, endsIn: 4, createdDaysAgo: 11 },
  { slug: "plant-1000-trees", title: "Plant 1,000 trees along the river",
    story: "Students and farmers will plant 1,000 native trees along the riverbank to stop erosion and bring back birds. Each tree is tagged and photographed so supporters can follow its growth.",
    category: "environment", creator: "Jonas Weber", verified: false, goal: 6000, raised: 1980, endsIn: 27, createdDaysAgo: 7 },
  { slug: "wheelchair-for-eli", title: "A powered wheelchair for Eli",
    story: "Eli lost mobility after an accident last year. A powered wheelchair will let him return to college and work independently. The goal covers the chair, fitting and first-year maintenance.",
    category: "health", creator: "Grace Thompson", verified: true, goal: 8500, raised: 8500, endsIn: 9, createdDaysAgo: 30, status: "funded" },
  { slug: "girls-coding-club", title: "Laptops for a girls' coding club",
    story: "Thirty girls meet every Saturday to learn coding on two borrowed laptops. Ten refurbished laptops will let everyone practise at once and build their first websites this year.",
    category: "education", creator: "Fatima Noor", verified: true, goal: 7000, raised: 2240, endsIn: 20, createdDaysAgo: 3 },
];

const catBySlug = new Map(seedCategories.map((c) => [c.slug, c]));
export const seedCampaigns: Campaign[] = specs.map((s, i) => ({
  id: `camp-${i + 1}`, slug: s.slug, creatorId: `user-creator-${i + 1}`,
  creatorName: s.creator, creatorVerified: s.verified,
  categoryId: catBySlug.get(s.category)!.id,
  categoryName: catBySlug.get(s.category)!.name, categorySlug: s.category,
  title: s.title, story: s.story, imageUrl: null, goalAmount: s.goal,
  currency: "USD", status: s.status ?? "live", rejectionReason: null,
  endDate: fromNow(s.endsIn), createdAt: ago(s.createdDaysAgo),
  updatedAt: ago(Math.max(0, s.createdDaysAgo - 2)),
}));

const firstNames = ["Sofia", "Daniel", "Emma", "Lucas", "Aisha", "Noah", "Mia", "Ethan",
  "Zara", "Oliver", "Lily", "Hassan", "Eva", "Mateo", "Nina", "Omar", "Ruby", "Felix"];
/** Deterministic contributions that sum exactly to each campaign's raised total. */
export const seedContributions: Contribution[] = specs.flatMap((s, ci) => {
  const rows: Contribution[] = [];
  let remaining = s.raised; let n = 0;
  const featured: Array<[string, number, boolean]> =
    ci === 0 ? [["Sofia M.", 250, false], ["Anonymous", 100, true], ["Daniel R.", 500, false]] : [];
  for (const [name, amount, anon] of featured) {
    rows.push({ id: `cont-${ci}-${n}`, campaignId: `camp-${ci + 1}`,
      userId: `user-supporter-${ci}-${n}`, supporterName: name, amount,
      message: null, isAnonymous: anon, status: "completed", createdAt: ago(n + 1) });
    remaining -= amount; n += 1;
  }
  while (remaining > 0) {
    const amount = Math.min(remaining, 25 + ((ci * 37 + n * 53) % 12) * 25);
    const name = firstNames[(ci * 3 + n * 7) % firstNames.length];
    rows.push({ id: `cont-${ci}-${n}`, campaignId: `camp-${ci + 1}`,
      userId: `user-supporter-${ci}-${n}`, supporterName: `${name} ${String.fromCharCode(65 + (n % 26))}.`,
      amount, message: null, isAnonymous: n % 9 === 4, status: "completed",
      createdAt: ago(4 + (n % Math.max(1, s.createdDaysAgo))) });
    remaining -= amount; n += 1;
  }
  return rows;
});

export const seedUpdates: CampaignUpdate[] = [
  { id: "upd-1", campaignId: "camp-1", title: "Update 2 — Clinical exam passed",
    body: "Maya passed her clinical exam. Thank you to every supporter — one semester fee is now almost covered.",
    createdAt: ago(2) },
  { id: "upd-2", campaignId: "camp-1", title: "Update 1 — Campaign approved",
    body: "The admin team reviewed Maya's enrolment documents and approved this campaign. We will post receipts in updates.",
    createdAt: ago(16) },
  { id: "upd-3", campaignId: "camp-3", title: "Surgery date confirmed",
    body: "The hospital confirmed Noah's surgery date. We are close to the goal — thank you for sharing this campaign.",
    createdAt: ago(1) },
  { id: "upd-4", campaignId: "camp-6", title: "First 60 kits delivered",
    body: "Volunteers delivered the first 60 emergency kits this weekend. Photos and the distribution list are with the admin team.",
    createdAt: ago(3) },
];
