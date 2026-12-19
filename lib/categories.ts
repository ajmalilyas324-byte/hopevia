import type { Category } from "./types";

/** The six locked categories (research report; seeded in schema.sql too). */
export const CATEGORIES: Category[] = [
  { id: "cat-education", name: "Education", slug: "education" },
  { id: "cat-health", name: "Health", slug: "health" },
  { id: "cat-community", name: "Community", slug: "community" },
  { id: "cat-business", name: "Business", slug: "business" },
  { id: "cat-emergency", name: "Emergency", slug: "emergency" },
  { id: "cat-environment", name: "Environment", slug: "environment" },
];
export const categoryBySlug = (slug: string) =>
  CATEGORIES.find((c) => c.slug === slug) ?? null;
