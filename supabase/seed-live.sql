-- Hopevia live content trust fix (UI plan P1) — run manually in Supabase
-- SQL Editor AFTER schema.sql. Safe to re-run.
-- 1) Archive the leftover test campaign so visitors never see it.
-- 2) Refresh end dates of the 3 original sample campaigns.
-- 3) Add 6 more realistic sample campaigns (fictional demo data, same
--    stories as lib/data/seed.ts) so Home/Discover look like a real
--    platform. Creator = first admin profile.
-- NOTE: no fake contributions are seeded — contributions from the admin
-- account would be labelled "Organizer" on the supporters wall, and
-- invented raised totals would be dishonest. Raised amounts grow from
-- real demo contributions.
update public.campaigns set status = 'archived', updated_at = now()
where title ilike 'test campaign%' and status <> 'archived';

update public.campaigns set end_date = now() + interval '12 days', updated_at = now()
where slug = 'help-maya-nursing-degree' and status in ('live', 'funded');
update public.campaigns set end_date = now() + interval '21 days', updated_at = now()
where slug = 'clean-water-wells' and status in ('live', 'funded');
update public.campaigns set end_date = now() + interval '6 days', updated_at = now()
where slug = 'heart-surgery-noah' and status in ('live', 'funded');

insert into public.campaigns
  (slug, creator_id, category_id, title, story, goal_amount, status, end_date)
select v.slug, p.id, c.id, v.title, v.story, v.goal, 'live',
       now() + v.days * interval '1 day'
from (values
  ('school-books-library','education','Books and shelves for a school library',
   'Our neighbourhood school has 240 students and an empty library room. We will buy 600 books, shelves and reading tables so every child can borrow a story book each week.',5000,15),
  ('bakery-oven-repair','business','Repair the oven at our family bakery',
   'Our small bakery employs six people. The main oven broke down and repairs cost more than we can pay at once. Help us fix it and keep fresh bread — and six jobs — in the neighbourhood.',4000,18),
  ('flood-relief-kits','emergency','Emergency kits for flood-affected families',
   'Flood water damaged 120 homes in our district. Each kit contains food, clean water tablets, blankets and hygiene supplies for one family for two weeks. Distribution lists are published after delivery.',15000,4),
  ('plant-1000-trees','environment','Plant 1,000 trees along the river',
   'Students and farmers will plant 1,000 native trees along the riverbank to stop erosion and bring back birds. Each tree is tagged and photographed so supporters can follow its growth.',6000,27),
  ('wheelchair-for-eli','health','A powered wheelchair for Eli',
   'Eli lost mobility after an accident last year. A powered wheelchair will let him return to college and work independently. The goal covers the chair, fitting and first-year maintenance.',8500,9),
  ('girls-coding-club','education','Laptops for a girls'' coding club',
   'Thirty girls meet every Saturday to learn coding on two borrowed laptops. Ten refurbished laptops will let everyone practise at once and build their first websites this year.',7000,20)
) as v(slug, cat, title, story, goal, days)
join public.categories c on c.slug = v.cat
join public.profiles p on p.id = (
  select id from public.profiles where role = 'admin' order by created_at limit 1)
on conflict (slug) do nothing;
