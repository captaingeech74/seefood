begin;
create table if not exists public.lrays_public_layout (
  id integer primary key check (id = 1),
  dish_order text[] not null check (cardinality(dish_order) <= 100),
  show_hero boolean not null
);
alter table public.lrays_public_layout enable row level security;
revoke all on public.lrays_public_layout from public, anon, authenticated;
grant select, insert, update on public.lrays_public_layout to service_role;
commit;
