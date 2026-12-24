-- Grocery Planner schema
-- Paste this entire file into Supabase: SQL Editor -> New query -> Run

create extension if not exists pgcrypto;

create table if not exists items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists items_name_lower_uniq on items (lower(name));

-- Curated list of item names the user allows in the Shopping page, each with
-- its fixed unit. Deleting a row here never touches inventory/history; it only
-- stops that item from being added to future shopping trips.
create table if not exists allowed_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists allowed_items_name_lower_uniq on allowed_items (lower(name));

create table if not exists stock_entries (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references items(id) on delete cascade,
  -- >= 0, not > 0: a fully consumed/removed batch is soft-deleted with its
  -- quantity zeroed (see cook_meal/remove_stock), so uncook_meal adding the
  -- consumed amount back restores exactly what was taken, no more.
  quantity double precision not null check (quantity >= 0),
  unit text not null,
  expiry_date date,
  cost numeric(10, 2) check (cost >= 0),
  added_at timestamptz not null default now()
);

create index if not exists stock_entries_item_idx on stock_entries (item_id);

alter table stock_entries add column if not exists cost numeric(10, 2);
alter table stock_entries drop constraint if exists stock_entries_cost_check;
alter table stock_entries add constraint stock_entries_cost_check check (cost >= 0);

-- Soft-delete columns: cooking a meal or manually removing stock sets one of
-- these instead of deleting the row, so uncook_meal can revive the exact batch
-- and meal_consumption keeps a live stock_entry_id to point at. No screen ever
-- reads these rows (fetchStockEntries filters both out) — purchases is the
-- history log — so run_maintenance() hard-deletes them once they are old.
alter table stock_entries add column if not exists consumed_at timestamptz;
alter table stock_entries add column if not exists deleted_at timestamptz;
alter table stock_entries add column if not exists deleted_why text;

-- Existing databases have the old quantity > 0 check; relax it so fully
-- consumed/removed batches can be zeroed, then zero any soft-deleted rows
-- left over from before that was done (their quantity still holds the
-- pre-soft-delete remainder, which uncook_meal would otherwise hand back
-- on top of the consumed amount, doubling the batch).
alter table stock_entries drop constraint if exists stock_entries_quantity_check;
alter table stock_entries add constraint stock_entries_quantity_check check (quantity >= 0);
update stock_entries set quantity = 0
where (consumed_at is not null or deleted_at is not null) and quantity <> 0;

create index if not exists stock_entries_active_idx on stock_entries (consumed_at)
  where consumed_at is null and deleted_at is null;

-- Immutable purchase log: one row per purchase action from the To-Buy List,
-- written only by purchase_wishlist(). Rows are never updated afterwards (no
-- status columns), and direct inventory additions are not logged here.
-- item_name and unit are snapshots taken at purchase time, so renaming items
-- or units never rewrites history.
create table if not exists purchases (
  id uuid primary key default gen_random_uuid(),
  item_name text not null,
  quantity double precision not null check (quantity > 0),
  unit text not null,
  expiry_date date,
  cost numeric(10, 2) check (cost >= 0),
  purchased_at timestamptz not null default now()
);

create index if not exists purchases_purchased_at_idx on purchases (purchased_at desc);

create table if not exists meals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  day integer not null check (day between 0 and 6),
  slot text not null check (slot in ('breakfast', 'lunch', 'dinner')),
  cooked boolean not null default false,
  created_at timestamptz not null default now()
);

-- Optional per-meal details: 'HH:MM' time of day and headcount, both nullable
-- (null = user hasn't configured them).
alter table meals add column if not exists meal_time text;
alter table meals add column if not exists people integer;
alter table meals drop constraint if exists meals_people_check;
alter table meals add constraint meals_people_check check (people is null or people >= 1);

-- More optional per-meal details, all nullable: a recipe URL, a photo of the
-- recipe (object path inside the public 'meal-photos' storage bucket, see the
-- storage section below), and arbitrary remarks.
alter table meals add column if not exists recipe_url text;
alter table meals add column if not exists photo_path text;
alter table meals add column if not exists remarks text;

create table if not exists allocations (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references meals(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  unit text not null,
  quantity double precision not null check (quantity > 0),
  unique (meal_id, item_id, unit)
);

-- Logs exactly what cook_meal deducted from stock, so uncook_meal can
-- restore the original stock_entries (snapshotted attributes). stock_entry_id
-- uses on delete set null so the log survives the entry being deleted.
create table if not exists meal_consumption (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references meals(id) on delete cascade,
  stock_entry_id uuid references stock_entries(id) on delete set null,
  item_id uuid not null,
  unit text not null,
  quantity double precision not null check (quantity > 0),
  expiry_date date,
  cost numeric(10, 2),
  added_at timestamptz not null default now(),
  consumed_at timestamptz not null default now()
);

-- Groceries that aren't in the inventory yet, chosen from allowed_items.
-- Rows usually belong to a meal (meal_id set): that meal is cookable only
-- when it has no rows here. meal_id may also be NULL for items added directly
-- to the To-Buy List — those are general household wants: they never gate any
-- meal. Buying rows via purchase_wishlist converts each into a stock entry,
-- plus an inventory allocation when the row belongs to a meal, then deletes
-- the row.
create table if not exists meal_wishlist (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid references meals(id) on delete cascade,
  allowed_item_id uuid not null references allowed_items(id) on delete cascade,
  unit text not null,
  quantity double precision not null check (quantity > 0),
  created_at timestamptz not null default now()
);

alter table meal_wishlist alter column meal_id drop not null;

-- NULLS NOT DISTINCT so re-adding the same item + unit without a meal merges
-- into the existing row via upsert instead of stacking duplicates (PG 15+).
drop index if exists meal_wishlist_meal_item_uniq;
create unique index if not exists meal_wishlist_meal_item_uniq
  on meal_wishlist (meal_id, allowed_item_id, unit) nulls not distinct;

-- Free-text ingredients attached to a meal that are completely untracked:
-- they are not drawn from inventory, not consumed by cook_meal, not restored
-- by uncook_meal, and not bought through purchase_wishlist. The name is
-- arbitrary text (no FK to items or allowed_items). Rows cascade away when
-- the meal is deleted, like the other two meal-child tables.
create table if not exists meal_untracked (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references meals(id) on delete cascade,
  name text not null,
  unit text not null,
  quantity double precision not null check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (meal_id, name, unit)
);

-- Saved reusable meals (templates): name + ingredient list + the same optional
-- extras meals have (recipe URL, photo in the 'meal-photos' bucket, remarks).
-- No day/slot/time/headcount — those live on planner meals only. Rows persist
-- until the user deletes them.
create table if not exists recipes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  recipe_url text,
  photo_path text,
  remarks text,
  created_at timestamptz not null default now()
);

-- Tracked recipe ingredients, backed by an allowed_items entry (fixed unit in
-- the dropdown, but the stored unit is free text so a snapshotted allocation
-- keeps its original unit and quantity). When a meal is planned from the
-- recipe (create_meal_from_recipe), these are allocated from whatever stock
-- is still unallocated, and anything unavailable goes to the meal's wishlist.
create table if not exists recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references recipes(id) on delete cascade,
  allowed_item_id uuid not null references allowed_items(id) on delete cascade,
  unit text not null,
  quantity double precision not null check (quantity > 0),
  unique (recipe_id, allowed_item_id, unit)
);

-- Free-text recipe ingredients, mirroring meal_untracked: planned meals get
-- them as "Other ingredients" — never allocated, never wishlisted.
create table if not exists recipe_untracked (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references recipes(id) on delete cascade,
  name text not null,
  unit text not null,
  quantity double precision not null check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (recipe_id, name, unit)
);

-- Web-push registrations for the daily to-buy reminder. One row per
-- browser device; endpoint is the push service URL and doubles as the PK.
create table if not exists push_subscriptions (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

-- Bumped every time the client re-registers the endpoint (app load) and every
-- time a push is delivered to it. run_maintenance() reaps rows that have gone
-- quiet, which is how endpoints rotated away by the push service get cleaned
-- up even when no send is currently due.
alter table push_subscriptions add column if not exists last_seen_at timestamptz not null default now();

-- Singleton row (id is always true) holding the global daily-reminder
-- schedule for the household. 'time' is 'HH:MM' local wall-clock in
-- 'timezone'; last_sent_on guards against double sends per local day and is
-- stamped by mark_to_buy_sent() only after a delivery actually lands, so a
-- failed morning is retried by later cron ticks instead of being silently
-- consumed. last_attempt_at spaces those retries out (see
-- claim_daily_to_buy()).
create table if not exists push_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  time text not null default '07:30' check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  timezone text not null default 'UTC',
  last_sent_on date
);

alter table push_settings add column if not exists last_attempt_at timestamptz;

insert into push_settings (id) values (true) on conflict (id) do nothing;

-- One row per send attempt by the send-to-buy-push Edge Function (scheduled
-- reminders and Settings test sends; routine "not due / list empty" skips
-- are not logged). Exists so a failed delivery is visible — the Settings
-- section shows the latest row — instead of looking exactly like a
-- successful one. run_maintenance() prunes rows older than 30 days.
create table if not exists push_send_log (
  id bigint generated always as identity primary key,
  attempted_at timestamptz not null default now(),
  trigger text not null check (trigger in ('schedule', 'test')),
  sent integer not null default 0,
  expired integer not null default 0,
  error text
);

-- Curated list of quantity units shown in dropdowns wherever a unit is
-- chosen (item forms, untracked ingredients). Unit columns elsewhere are
-- free text with no FK, so this list only populates dropdowns. Renaming or
-- deleting a unit is blocked by unit_in_use() when it is referenced anywhere.
create table if not exists units (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists units_name_lower_uniq on units (lower(name));

-- Seed the default unit set (idempotent). Ordering by created_at preserves
-- this familiar order in dropdowns; user-added units append at the end.
insert into units (name)
select v from (values
  ('pcs'), ('kg'), ('g'), ('L'), ('ml'),
  ('cans'), ('packs'), ('boxes'), ('bags'), ('bunches'), ('other')
) as t(v)
where not exists (select 1 from units where lower(name) = lower(t.v));

-- Household supplies (Supplies tab): user-configured categories, each holding
-- a simple have-it / need-it checklist. Deliberately separate from the grocery
-- inventory machinery — no quantities, units or stock, just a status flag per
-- item plus optional reference details (exact brand text, a link to an online
-- listing, and a photo in the 'supply-photos' bucket). Both tables start
-- EMPTY on purpose: the user creates every category and item himself in the
-- app, so there is no seed data here. Deleting a category cascades its
-- supplies away (the client deletes their photo objects afterwards).
create table if not exists supply_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists supplies (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references supply_categories(id) on delete cascade,
  name text not null,
  need boolean not null default false,
  brand text,
  link text,
  photo_path text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists supplies_category_idx on supplies (category_id);

create index if not exists meal_consumption_meal_idx on meal_consumption (meal_id);

alter table meal_consumption add column if not exists cost numeric(10, 2);

-- One shared household dataset, no per-user auth. RLS is enabled so the
-- Supabase security advisor doesn't flag these tables as publicly writable;
-- policies are intentionally permissive for anon + authenticated so the
-- browser client (publishable key) behaves exactly as before. RPC functions
-- are security definer and bypass RLS regardless.
alter table items enable row level security;
alter table allowed_items enable row level security;
alter table stock_entries enable row level security;
alter table purchases enable row level security;
alter table meals enable row level security;
alter table allocations enable row level security;
alter table meal_wishlist enable row level security;
alter table meal_untracked enable row level security;
alter table recipes enable row level security;
alter table recipe_ingredients enable row level security;
alter table recipe_untracked enable row level security;
alter table meal_consumption enable row level security;
alter table units enable row level security;
alter table push_subscriptions enable row level security;
alter table push_settings enable row level security;
alter table push_send_log enable row level security;
alter table supply_categories enable row level security;
alter table supplies enable row level security;

drop policy if exists items_all on items;
drop policy if exists allowed_items_all on allowed_items;
drop policy if exists stock_entries_all on stock_entries;
drop policy if exists purchases_all on purchases;
drop policy if exists meals_all on meals;
drop policy if exists allocations_all on allocations;
drop policy if exists meal_wishlist_all on meal_wishlist;
drop policy if exists meal_untracked_all on meal_untracked;
drop policy if exists recipes_all on recipes;
drop policy if exists recipe_ingredients_all on recipe_ingredients;
drop policy if exists recipe_untracked_all on recipe_untracked;
drop policy if exists meal_consumption_all on meal_consumption;
drop policy if exists units_all on units;
drop policy if exists push_subscriptions_all on push_subscriptions;
drop policy if exists push_settings_all on push_settings;
drop policy if exists push_send_log_all on push_send_log;
drop policy if exists supply_categories_all on supply_categories;
drop policy if exists supplies_all on supplies;

create policy items_all on items for all to anon, authenticated using (true) with check (true);
create policy allowed_items_all on allowed_items for all to anon, authenticated using (true) with check (true);
create policy stock_entries_all on stock_entries for all to anon, authenticated using (true) with check (true);
create policy purchases_all on purchases for all to anon, authenticated using (true) with check (true);
create policy meals_all on meals for all to anon, authenticated using (true) with check (true);
create policy allocations_all on allocations for all to anon, authenticated using (true) with check (true);
create policy meal_wishlist_all on meal_wishlist for all to anon, authenticated using (true) with check (true);
create policy meal_untracked_all on meal_untracked for all to anon, authenticated using (true) with check (true);
create policy recipes_all on recipes for all to anon, authenticated using (true) with check (true);
create policy recipe_ingredients_all on recipe_ingredients for all to anon, authenticated using (true) with check (true);
create policy recipe_untracked_all on recipe_untracked for all to anon, authenticated using (true) with check (true);
create policy meal_consumption_all on meal_consumption for all to anon, authenticated using (true) with check (true);
create policy units_all on units for all to anon, authenticated using (true) with check (true);
create policy push_subscriptions_all on push_subscriptions for all to anon, authenticated using (true) with check (true);
create policy push_settings_all on push_settings for all to anon, authenticated using (true) with check (true);
create policy push_send_log_all on push_send_log for all to anon, authenticated using (true) with check (true);
create policy supply_categories_all on supply_categories for all to anon, authenticated using (true) with check (true);
create policy supplies_all on supplies for all to anon, authenticated using (true) with check (true);

-- Public bucket for recipe photos (meals.photo_path stores the object path).
-- Policies are permissive for anon + authenticated, mirroring the table
-- policies above: one shared household dataset, no per-user auth.
insert into storage.buckets (id, name, public)
values ('meal-photos', 'meal-photos', true)
on conflict (id) do update set public = true;

drop policy if exists meal_photos_all on storage.objects;
create policy meal_photos_all on storage.objects
  for all to anon, authenticated
  using (bucket_id = 'meal-photos')
  with check (bucket_id = 'meal-photos');

-- Public bucket for supply thumbnails (supplies.photo_path stores the object
-- path), mirroring meal-photos.
insert into storage.buckets (id, name, public)
values ('supply-photos', 'supply-photos', true)
on conflict (id) do update set public = true;

drop policy if exists supply_photos_all on storage.objects;
create policy supply_photos_all on storage.objects
  for all to anon, authenticated
  using (bucket_id = 'supply-photos')
  with check (bucket_id = 'supply-photos');

-- Returns the item id for a name, creating the item if it does not exist yet.
create or replace function get_or_create_item(p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  select id into v_id from items where lower(name) = lower(trim(p_name));
  if v_id is null then
    insert into items (name) values (trim(p_name)) returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- Marks a meal as cooked and deducts its allocated amounts from stock,
-- consuming entries that expire soonest first. Each deduction is logged to
-- meal_consumption so it can be exactly restored by uncook_meal. Consumed
-- entries are soft-deleted rather than dropped so uncook can revive them;
-- run_maintenance() purges them once they are old enough to be irrelevant.
-- Calling this on an already-cooked meal is a no-op.
create or replace function cook_meal(p_meal_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  e record;
  remaining double precision;
  take double precision;
begin
  if exists (
    select 1 from meal_wishlist where meal_id = p_meal_id
  ) then
    raise exception 'Meal still has wishlist ingredients that have not been bought.';
  end if;

  update meals set cooked = true where id = p_meal_id and cooked = false;

  -- Already cooked: running the deduction loop again would consume stock a
  -- second time and log duplicate meal_consumption rows, which uncook_meal
  -- would then hand back doubled. Under READ COMMITTED a racing double-call
  -- blocks on this row's lock, then matches zero rows and returns here.
  if not found then
    return;
  end if;

  for a in
    select item_id, unit, quantity
    from allocations
    where meal_id = p_meal_id
  loop
    remaining := a.quantity;
    for e in
      select id, quantity, expiry_date, added_at, cost
      from stock_entries
      where item_id = a.item_id and unit = a.unit
        and consumed_at is null and deleted_at is null
      order by expiry_date asc nulls last, added_at asc
      for update
    loop
      exit when remaining <= 0;
      take := least(e.quantity, remaining);
      insert into meal_consumption
        (meal_id, stock_entry_id, item_id, unit, quantity, expiry_date, cost, added_at)
      values
        (p_meal_id, e.id, a.item_id, a.unit, take, e.expiry_date, e.cost, e.added_at);
      if take >= e.quantity then
        -- Zero the quantity as well as soft-deleting: uncook_meal restores by
        -- adding the consumed amount back, so leaving the pre-cook quantity
        -- in place would double the batch on uncook.
        update stock_entries set quantity = 0, consumed_at = now() where id = e.id;
      else
        update stock_entries set quantity = quantity - take where id = e.id;
      end if;
      remaining := remaining - take;
    end loop;
  end loop;
end;
$$;

-- Marks a meal as uncooked and restores the exact stock entries that
-- cook_meal consumed. Entries that still exist (possibly partially consumed,
-- possibly soft-deleted) are revived by adding back the consumed quantity
-- keyed on stock_entry_id; entries already hard-deleted — by run_maintenance()
-- or, before soft-deletes existed, by anything else — are re-inserted from the
-- snapshotted attributes in meal_consumption. So the purge window only changes
-- whether the original row is reused, never how much stock comes back.
create or replace function uncook_meal(p_meal_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
begin
  -- Guard first, mirroring cook_meal: flip cooked true -> false up front so
  -- a racing double-call blocks on this row's lock, then matches zero rows
  -- and returns without restoring stock a second time. Doing this last (as
  -- before) let concurrent uncooks both restore, and a cook racing an
  -- uncook could end with the meal uncooked but stock already deducted.
  update meals set cooked = false where id = p_meal_id and cooked = true;
  if not found then
    return;
  end if;

  for c in
    select
      m.stock_entry_id,
      m.item_id,
      m.unit,
      m.expiry_date,
      m.cost,
      m.added_at,
      sum(m.quantity) as quantity
    from meal_consumption m
    where m.meal_id = p_meal_id
    group by m.stock_entry_id, m.item_id, m.unit, m.expiry_date, m.cost, m.added_at
  loop
    if c.stock_entry_id is null or not exists (select 1 from stock_entries where id = c.stock_entry_id) then
      insert into stock_entries (item_id, unit, quantity, expiry_date, cost, added_at)
      values (c.item_id, c.unit, c.quantity, c.expiry_date, c.cost, c.added_at);
    else
      -- Revive on both axes. A batch can be partly consumed by this meal and
      -- then manually removed (remove_stock only soft-deletes what was left),
      -- in which case leaving deleted_at set would restore the quantity into a
      -- row every fetch filters out — silently losing those units.
      update stock_entries
      set quantity = quantity + c.quantity,
          consumed_at = null,
          deleted_at = null,
          deleted_why = null
      where id = c.stock_entry_id;
    end if;
  end loop;

  delete from meal_consumption where meal_id = p_meal_id;
end;
$$;

-- Permanently deletes every stock entry, wiping current inventory. The
-- purchase log (purchases) is not touched. meal_consumption keeps its rows
-- (stock_entry_id is set to null on delete) so cooked meals can still be
-- uncooked.
create or replace function clear_inventory()
returns void
language sql
security definer
set search_path = public
as $$
  delete from stock_entries where id is not null;
$$;

-- Permanently deletes the entire purchase log. Inventory is not touched.
create or replace function clear_purchases()
returns void
language sql
security definer
set search_path = public
as $$
  delete from purchases where id is not null;
$$;

-- Permanently deletes purchase log entries older than six calendar months.
-- Inventory is not touched.
create or replace function purge_old_purchases()
returns void
language sql
security definer
set search_path = public
as $$
  delete from purchases where purchased_at < now() - interval '6 months';
$$;

-- Superseded by clear_inventory() + clear_purchases() now that the purchase
-- log lives in its own table.
drop function if exists clear_purchase_history();

-- Nightly upkeep, called by the 'grocery-maintenance' pg_cron job at the bottom
-- of this file. Reclaims the rows that normal use leaves behind but that no
-- screen ever reads again. Returns a per-table count for the cron log.
create or replace function run_maintenance(
  p_stock_age interval default interval '30 days',
  p_sub_age interval default interval '60 days'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stock integer;
  v_subs integer;
  v_items integer;
  v_push_log integer;
  v_cron integer;
begin
  -- Soft-deleted stock batches. The client filters them out of every fetch and
  -- the purchases table is the real history log, so they are pure dead weight.
  -- Safe to hard-delete: meal_consumption.stock_entry_id is 'on delete set
  -- null', and uncook_meal re-inserts a batch from its snapshotted attributes
  -- when the original row is gone. The age window just keeps the nicer
  -- behaviour (reviving the same row) for recently cooked meals.
  with gone as (
    delete from stock_entries
    where (consumed_at is not null or deleted_at is not null)
      and coalesce(consumed_at, deleted_at) < now() - p_stock_age
    returning 1
  )
  select count(*) into v_stock from gone;

  -- Push endpoints that stopped checking in. Push services rotate endpoint
  -- URLs, so an app load re-inserts a fresh row and leaves the old one; the
  -- send path only reaps endpoints it actually gets 404/410 for, which never
  -- happens while notifications are switched off.
  with gone as (
    delete from push_subscriptions
    where last_seen_at < now() - p_sub_age
    returning 1
  )
  select count(*) into v_subs from gone;

  -- Push send-log history. 30 days is plenty for the Settings "last send"
  -- line and for spotting a broken stretch; older rows are dead weight.
  with gone as (
    delete from push_send_log
    where attempted_at < now() - interval '30 days'
    returning 1
  )
  select count(*) into v_push_log from gone;

  -- Item names nothing points at any more. Must run after the stock purge
  -- above, or soft-deleted batches keep stale items alive. meal_consumption
  -- has no FK on item_id, so it has to be checked by hand: pruning an item it
  -- still references would leave uncook_meal inserting a dangling item_id.
  --
  -- addGroceries() creates the item and inserts its stock rows in separate
  -- round trips, so pruning can theoretically slip in between and make its
  -- insert fail on the FK. purchase_wishlist() is transactional and immune. A
  -- lost insert just means the user retries and get_or_create_item() makes a
  -- fresh row, so this is left as a once-a-night edge case on purpose.
  with gone as (
    delete from items i
    where not exists (select 1 from stock_entries s where s.item_id = i.id)
      and not exists (select 1 from allocations a where a.item_id = i.id)
      and not exists (select 1 from meal_consumption m where m.item_id = i.id)
    returning 1
  )
  select count(*) into v_items from gone;

  -- pg_cron writes one row per run; at a 15-minute schedule that is ~35k rows
  -- a year, each carrying the request and response payload.
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  get diagnostics v_cron = row_count;

  return jsonb_build_object(
    'stock_entries', v_stock,
    'push_subscriptions', v_subs,
    'push_send_log', v_push_log,
    'items', v_items,
    'cron_run_details', v_cron
  );
end;
$$;

-- Destructive and not needed by the browser: pg_cron runs as the job owner, so
-- strip the default PUBLIC execute grant that create function installs.
revoke execute on function run_maintenance(interval, interval) from public, anon, authenticated;

-- Removes p_qty from a single stock batch. If p_qty covers the batch's entire
-- remaining quantity the batch is soft-deleted (deleted_at + deleted_why) so
-- uncook_meal can still find the row it logged, and run_maintenance() drops it
-- once that can no longer matter; otherwise the batch's quantity is reduced.
-- Raises if p_qty is invalid or exceeds what's left in the batch.
create or replace function remove_stock(p_stock_entry_id uuid, p_qty double precision)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quantity double precision;
begin
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantity to remove must be greater than 0.';
  end if;

  select quantity
  into v_quantity
  from stock_entries
  where id = p_stock_entry_id
    and consumed_at is null
    and deleted_at is null
  for update;

  if not found then
    raise exception 'That batch is no longer active.';
  end if;

  if p_qty >= v_quantity then
    -- Zero the quantity too: if this batch was partly consumed by a cooked
    -- meal, uncook_meal adds the consumed amount back onto this row, and
    -- leaving the removed remainder in place would resurrect it.
    update stock_entries
    set quantity = 0, deleted_at = now(), deleted_why = 'removed'
    where id = p_stock_entry_id;
  else
    update stock_entries set quantity = quantity - p_qty where id = p_stock_entry_id;
  end if;
end;
$$;

-- Converts wishlist rows into stock entries plus regular inventory
-- allocations for each meal. p_ids and p_qtys are parallel arrays: p_qtys[i]
-- is the quantity actually purchased for the wishlist row p_ids[i], so a row
-- can be partially bought (its remaining quantity stays on the wishlist) or
-- over-bought (the surplus lands as free, unallocated stock).
--
-- Per row, with v_bought = p_qtys[i] and v_wish = the row's quantity:
--   stock entry qty = v_bought (the full purchased amount)
--   allocation qty = least(v_bought, v_wish) (the meal only needs v_wish)
--   if v_bought < v_wish the wishlist row is reduced to v_wish - v_bought,
--   otherwise it is deleted. Cooking later deducts only the allocation, so any
--   over-purchased excess stays in household inventory.
--
-- The supplied cost is treated as the TOTAL for all purchased rows and is split
-- proportionally by the purchased (not wishlist) quantity; the last row absorbs
-- rounding so the shares always sum exactly to the total.
--
-- Rows with a null meal_id (general To-Buy List items) skip the allocation
-- step: their purchased amount lands purely as free household stock.
--
-- Each call also writes to the immutable purchase log (purchases table): one
-- row per (item name, unit) covering the whole call, so a single purchase
-- action is logged as a single history entry no matter how many wishlist rows
-- or meals it spans. The logged quantity is the total actually bought and the
-- logged cost the full p_cost (split proportionally across groups on the rare
-- multi-item call).
create or replace function purchase_wishlist(p_ids uuid[], p_qtys double precision[], p_expiry date, p_cost numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  v_item_id uuid;
  v_bought double precision;
  v_alloc double precision;
  v_total_qty double precision := 0;
  v_rows bigint := 0;
  v_i bigint := 0;
  v_spent numeric := 0;
  v_share numeric;
begin
  if array_length(p_qtys, 1) is null or array_length(p_ids, 1) is null then
    return;
  end if;
  if array_length(p_qtys, 1) <> array_length(p_ids, 1) then
    raise exception 'purchase_wishlist: p_ids and p_qtys must have the same length.';
  end if;

  -- Total purchased quantity and number of processable rows (bought > 0),
  -- used to split p_cost proportionally by purchased quantity. Computed once
  -- so the per-row denominator is stable; the last processable row absorbs
  -- rounding so the shares sum exactly to p_cost.
  with indexed as (
    select mw.id, p_qtys[i] as bought
    from meal_wishlist mw
    cross join unnest(p_ids) with ordinality as u(id, i)
    where mw.id = u.id
  )
  select coalesce(sum(bought), 0), count(*)
  into v_total_qty, v_rows
  from indexed
  where bought is not null and bought > 0;

  -- Purchase-log rows for this call, aggregated per (item name, unit). Must
  -- run before the loop below mutates meal_wishlist. p_cost is split across
  -- groups proportionally by purchased quantity, the last group absorbing
  -- rounding so the shares sum exactly to p_cost.
  with indexed as (
    select ai.name, mw.unit, p_qtys[i] as bought
    from meal_wishlist mw
    join allowed_items ai on ai.id = mw.allowed_item_id
    cross join unnest(p_ids) with ordinality as u(id, i)
    where mw.id = u.id
      and p_qtys[i] is not null and p_qtys[i] > 0
  ),
  agg as (
    select name, unit, sum(bought) as qty
    from indexed
    group by name, unit
  ),
  shared as (
    select name, unit, qty,
           row_number() over (order by name, unit) as rn,
           count(*) over () as n,
           sum(qty) over () as total_qty
    from agg
  )
  insert into purchases (item_name, quantity, unit, expiry_date, cost)
  select name, qty, unit, p_expiry,
         case
           when p_cost is null then null
           when rn = n then p_cost - coalesce(
             sum(round((p_cost * qty / nullif(total_qty, 0))::numeric, 2))
               over (order by name, unit
                     rows between unbounded preceding and 1 preceding), 0)
           else round((p_cost * qty / nullif(total_qty, 0))::numeric, 2)
         end
  from shared;

  for w in
    with indexed as (
      select mw.id, mw.meal_id, mw.unit, mw.quantity, ai.name,
             p_qtys[i] as bought
      from meal_wishlist mw
      join allowed_items ai on ai.id = mw.allowed_item_id
      cross join unnest(p_ids) with ordinality as u(id, i)
      where mw.id = u.id
    )
    select id, meal_id, unit, quantity, name, bought
    from indexed
    order by id
    for update
  loop
    v_bought := w.bought;

    if v_bought is null or v_bought <= 0 then
      -- Skip rows the caller passed with no purchase share; the wishlist row
      -- is left untouched.
      continue;
    end if;

    v_i := v_i + 1;
    v_alloc := least(v_bought, w.quantity);

    select id into v_item_id from items where lower(name) = lower(trim(w.name));
    if v_item_id is null then
      insert into items (name) values (trim(w.name)) returning id into v_item_id;
    end if;

    if p_cost is null then
      v_share := null;
    else
      v_share := round((p_cost * v_bought / nullif(v_total_qty, 0))::numeric, 2);
      if v_i = v_rows then
        v_share := p_cost - v_spent;
      end if;
      v_spent := v_spent + coalesce(v_share, 0);
    end if;

    insert into stock_entries (item_id, unit, quantity, expiry_date, cost)
    values (v_item_id, w.unit, v_bought, p_expiry, v_share);

    -- General list rows have no meal to reserve for: the purchased amount
    -- stays as free, unallocated household stock.
    if w.meal_id is not null then
      insert into allocations (meal_id, item_id, unit, quantity)
      values (w.meal_id, v_item_id, w.unit, v_alloc)
      on conflict (meal_id, item_id, unit) do update
        set quantity = allocations.quantity + excluded.quantity;
    end if;

    if v_bought < w.quantity then
      update meal_wishlist set quantity = quantity - v_bought where id = w.id;
    else
      delete from meal_wishlist where id = w.id;
    end if;
  end loop;
end;
$$;

-- Plans a meal from a saved recipe and returns the new meal's id. The meal
-- copies the recipe's name, link and remarks; its photo (if any) is copied
-- client-side into the meal's own storage folder afterwards, so the two sides
-- never share a photo_path and deleting one never removes the other's object.
-- Tracked ingredients are applied the way the planner UI would: whatever is
-- still unallocated in stock (FEFO pooling irrelevant here — quantities only)
-- is reserved for the meal via allocations, and the remainder goes to the
-- meal's to-buy list. Untracked recipe ingredients become the meal's "Other
-- ingredients". Conflicts merge by adding quantities, so re-applying the same
-- recipe to a meal it already shaped stacks onto existing rows rather than
-- clobbering them.
create or replace function create_meal_from_recipe(p_recipe_id uuid, p_day integer, p_slot text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  ing record;
  v_meal_id uuid;
  v_item_id uuid;
  v_avail double precision;
begin
  if p_slot not in ('breakfast', 'lunch', 'dinner') or p_day not between 0 and 6 then
    raise exception 'Invalid day or slot.';
  end if;

  select * into r from recipes where id = p_recipe_id;
  if not found then
    raise exception 'Recipe not found.';
  end if;

  insert into meals (name, day, slot, recipe_url, remarks)
  values (r.name, p_day, p_slot, r.recipe_url, r.remarks)
  returning id into v_meal_id;

  for ing in
    select ri.allowed_item_id, ri.unit, ri.quantity, ai.name
    from recipe_ingredients ri
    join allowed_items ai on ai.id = ri.allowed_item_id
    where ri.recipe_id = p_recipe_id
  loop
    v_item_id := null;
    select id into v_item_id from items where lower(name) = lower(ing.name);
    v_avail := 0;
    if v_item_id is not null then
      select coalesce(sum(s.quantity), 0) into v_avail
      from stock_entries s
      where s.item_id = v_item_id and s.unit = ing.unit
        and s.consumed_at is null and s.deleted_at is null;
      v_avail := v_avail - coalesce((
        select sum(a.quantity)
        from allocations a
        join meals m on m.id = a.meal_id
        where a.item_id = v_item_id and a.unit = ing.unit and m.cooked = false
      ), 0);
    end if;
    if v_avail > 0 then
      insert into allocations (meal_id, item_id, unit, quantity)
      values (v_meal_id, v_item_id, ing.unit, least(v_avail, ing.quantity))
      on conflict (meal_id, item_id, unit) do update
        set quantity = allocations.quantity + excluded.quantity;
    end if;
    if ing.quantity > greatest(v_avail, 0) then
      insert into meal_wishlist (meal_id, allowed_item_id, unit, quantity)
      values (v_meal_id, ing.allowed_item_id, ing.unit, ing.quantity - greatest(v_avail, 0))
      on conflict (meal_id, allowed_item_id, unit) do update
        set quantity = meal_wishlist.quantity + excluded.quantity;
    end if;
  end loop;

  for ing in
    select name, unit, quantity
    from recipe_untracked
    where recipe_id = p_recipe_id
  loop
    insert into meal_untracked (meal_id, name, unit, quantity)
    values (v_meal_id, ing.name, ing.unit, ing.quantity)
    on conflict (meal_id, name, unit) do update
      set quantity = meal_untracked.quantity + excluded.quantity;
  end loop;

  return v_meal_id;
end;
$$;

-- Snapshots a planner meal into a saved recipe and returns the recipe's id.
-- Name, link and remarks are copied; the photo object is copied client-side
-- into the recipe's own storage folder afterwards. Allocations whose item
-- name matches an allowed_items entry (case-insensitively) become tracked
-- recipe ingredients, keeping the allocation's unit and quantity; the rest
-- become untracked "Other" ingredients. Wishlist rows are tracked by
-- definition, and the meal's "Other ingredients" carry over verbatim. Same
-- item + unit rows merge additively, e.g. an allocation plus a wishlist row
-- for the same grocery collapse into one larger ingredient.
create or replace function save_meal_to_recipe(p_meal_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_meal record;
  a record;
  w record;
  u record;
  v_recipe_id uuid;
  v_allowed_id uuid;
begin
  select * into v_meal from meals where id = p_meal_id;
  if not found then
    raise exception 'Meal not found.';
  end if;

  insert into recipes (name, recipe_url, remarks)
  values (v_meal.name, v_meal.recipe_url, v_meal.remarks)
  returning id into v_recipe_id;

  for a in
    select al.unit, al.quantity, i.name
    from allocations al
    join items i on i.id = al.item_id
    where al.meal_id = p_meal_id
  loop
    select id into v_allowed_id from allowed_items where lower(name) = lower(a.name);
    if v_allowed_id is not null then
      insert into recipe_ingredients (recipe_id, allowed_item_id, unit, quantity)
      values (v_recipe_id, v_allowed_id, a.unit, a.quantity)
      on conflict (recipe_id, allowed_item_id, unit) do update
        set quantity = recipe_ingredients.quantity + excluded.quantity;
    else
      insert into recipe_untracked (recipe_id, name, unit, quantity)
      values (v_recipe_id, a.name, a.unit, a.quantity)
      on conflict (recipe_id, name, unit) do update
        set quantity = recipe_untracked.quantity + excluded.quantity;
    end if;
  end loop;

  for w in
    select mw.allowed_item_id, mw.unit, mw.quantity
    from meal_wishlist mw
    where mw.meal_id = p_meal_id
  loop
    insert into recipe_ingredients (recipe_id, allowed_item_id, unit, quantity)
    values (v_recipe_id, w.allowed_item_id, w.unit, w.quantity)
    on conflict (recipe_id, allowed_item_id, unit) do update
      set quantity = recipe_ingredients.quantity + excluded.quantity;
  end loop;

  for u in
    select mt.name, mt.unit, mt.quantity
    from meal_untracked mt
    where mt.meal_id = p_meal_id
  loop
    insert into recipe_untracked (recipe_id, name, unit, quantity)
    values (v_recipe_id, u.name, u.unit, u.quantity)
    on conflict (recipe_id, name, unit) do update
      set quantity = recipe_untracked.quantity + excluded.quantity;
  end loop;

  return v_recipe_id;
end;
$$;

-- Returns true if the given unit string is referenced on any row of the
-- unit-bearing tables. The client uses this to block rename/delete of a unit
-- that is still in use, so historical free-text unit values stay consistent.
create or replace function unit_in_use(p_unit text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists(select 1 from allowed_items where unit = p_unit)
      or exists(select 1 from stock_entries where unit = p_unit)
      or exists(select 1 from allocations where unit = p_unit)
      or exists(select 1 from meal_consumption where unit = p_unit)
      or exists(select 1 from meal_wishlist where unit = p_unit)
      or exists(select 1 from meal_untracked where unit = p_unit)
      or exists(select 1 from recipe_ingredients where unit = p_unit)
      or exists(select 1 from recipe_untracked where unit = p_unit);
$$;

grant execute on function get_or_create_item(text) to anon, authenticated;
grant execute on function cook_meal(uuid) to anon, authenticated;
grant execute on function uncook_meal(uuid) to anon, authenticated;
grant execute on function clear_inventory() to anon, authenticated;
grant execute on function clear_purchases() to anon, authenticated;
grant execute on function purge_old_purchases() to anon, authenticated;
grant execute on function remove_stock(uuid, double precision) to anon, authenticated;
grant execute on function purchase_wishlist(uuid[], double precision[], date, numeric) to anon, authenticated;
grant execute on function unit_in_use(text) to anon, authenticated;
grant execute on function create_meal_from_recipe(uuid, integer, text) to anon, authenticated;
grant execute on function save_meal_to_recipe(uuid) to anon, authenticated;

-- Gatekeeper for the daily to-buy reminder, called by the send-to-buy-push
-- Edge Function. Computes "now" in the configured timezone and decides
-- whether a send is due: enabled, local wall-clock time >= the configured
-- time, not already sent for the local date, at least one item still
-- unbought, and — if an earlier attempt today failed — at least 30 minutes
-- since that attempt. Unlike the meal-plan claim it replaces, a successful
-- claim does NOT consume the day: it only stamps last_attempt_at (which
-- doubles as the race guard, so overlapping cron invocations cannot
-- double-send). The day is consumed by mark_to_buy_sent(), which the Edge
-- Function calls only after at least one device accepted the push — so a
-- failed morning is retried by later ticks instead of vanishing silently.
-- Returns { send: true, date, weekday, groceries, supplies } where
-- groceries is the To-Buy List grouped exactly as the Groceries tab groups
-- it (per allowed item, quantities summed, the item's own unit) and
-- supplies is every supply flagged need = true with its category name.
-- p_force bypasses all due-checks (used by the Settings "Send test"
-- button), returns the payload even when both lists are empty, and stamps
-- nothing.
create or replace function claim_daily_to_buy(p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s record;
  v_local timestamp;
  v_groceries jsonb;
  v_supplies jsonb;
begin
  select * into s from push_settings where id = true;
  if not found then
    return jsonb_build_object('send', false, 'reason', 'no-settings');
  end if;

  v_local := now() at time zone s.timezone;

  if not coalesce(p_force, false) then
    if not s.enabled then
      return jsonb_build_object('send', false, 'reason', 'disabled');
    end if;
    if to_char(v_local, 'HH24:MI') < s.time then
      return jsonb_build_object('send', false, 'reason', 'not-due');
    end if;
    if s.last_sent_on is not distinct from v_local::date then
      return jsonb_build_object('send', false, 'reason', 'already-sent');
    end if;
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'name', g.name,
             'quantity', g.quantity,
             'unit', g.unit
           )
           order by g.name
         )
  into v_groceries
  from (
    select a.name as name, sum(w.quantity) as quantity, a.unit as unit
    from meal_wishlist w
    join allowed_items a on a.id = w.allowed_item_id
    group by a.id, a.name, a.unit
  ) g;

  select jsonb_agg(
           jsonb_build_object(
             'name', sp.name,
             'brand', sp.brand,
             'category', c.name
           )
           order by c.sort_order, sp.sort_order, sp.name
         )
  into v_supplies
  from supplies sp
  join supply_categories c on c.id = sp.category_id
  where sp.need;

  v_groceries := coalesce(v_groceries, '[]'::jsonb);
  v_supplies := coalesce(v_supplies, '[]'::jsonb);

  if not coalesce(p_force, false) then
    if v_groceries = '[]'::jsonb and v_supplies = '[]'::jsonb then
      return jsonb_build_object('send', false, 'reason', 'empty');
    end if;
    -- Retry spacing: an attempt earlier today that never reached
    -- mark_to_buy_sent() blocks re-claims for 30 minutes. The conditional
    -- UPDATE is also the race guard against overlapping invocations.
    update push_settings set last_attempt_at = now()
    where id = true
      and (last_attempt_at is null
           or last_attempt_at < now() - interval '30 minutes'
           or (last_attempt_at at time zone s.timezone)::date
                is distinct from v_local::date);
    if not found then
      return jsonb_build_object('send', false, 'reason', 'retry-wait');
    end if;
  end if;

  return jsonb_build_object(
    'send', true,
    'date', to_char(v_local::date, 'YYYY-MM-DD'),
    'weekday', trim(to_char(v_local, 'Day')),
    'groceries', v_groceries,
    'supplies', v_supplies
  );
end;
$$;

grant execute on function claim_daily_to_buy(boolean) to anon, authenticated;

-- Stamps the day as sent, in the configured timezone. Called by the
-- send-to-buy-push Edge Function only after at least one device accepted
-- the push (never for test sends). Kept separate from the claim so a
-- delivery failure leaves the day unclaimed and later cron ticks retry.
create or replace function mark_to_buy_sent()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update push_settings
  set last_sent_on = (now() at time zone timezone)::date
  where id = true;
end;
$$;

grant execute on function mark_to_buy_sent() to anon, authenticated;

-- The meal-plan claim this feature replaces; dropped so nothing can call
-- the old semantics (claim-before-send) by accident.
drop function if exists claim_daily_meal_plan(boolean);

-- ── Daily push trigger (pg_cron + pg_net) ──────────────────────────────────
-- pg_cron cannot be created from the SQL editor on Supabase: enable it first
-- under Dashboard → Database → Extensions, then run this file. pg_net can be
-- created here. The job wakes the send-to-buy-push Edge Function every 15
-- minutes; claim_daily_to_buy() decides (in the configured timezone) when
-- a reminder is actually due, so cron's UTC schedule is irrelevant.
--
-- Setup:
--   1. Deploy the Edge Function (supabase functions deploy send-to-buy-push)
--      and set its secrets: the two VAPID keys + PUSH_ALLOWED_KEY (set it to
--      your publishable key, the same value you paste into the header below).
--   2. Replace <YOUR-PUBLISHABLE-KEY> with your publishable key and run this.
-- The job is stored in the postgres database (pg_cron's only home); it can
-- still reach the Edge Function over HTTP.
create extension if not exists pg_net;

select cron.unschedule(jobid)
from cron.job
where jobname in ('daily-meal-push', 'daily-to-buy-push');

select cron.schedule(
  'daily-to-buy-push',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://bmrvunvwvdiirnjokkmg.supabase.co/functions/v1/send-to-buy-push',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'authorization', 'Bearer sb_publishable_jIf_K4QGThRcNyU5x4ncTQ_jefuhX_f'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
  $$
);

-- ── Nightly storage upkeep (pg_cron) ───────────────────────────────────────
-- Reaps the dead rows normal use leaves behind: soft-deleted stock batches,
-- rotated-away push endpoints, and orphaned item names. Also trims pg_cron's
-- own history, which otherwise grows at one row per scheduled run forever.
-- Runs 04:17 UTC to miss the :00/:15/:30/:45 push job. The maintenance run's
-- own job_run_details row is still open (end_time is null) while it executes,
-- so run_maintenance() can never delete the bookkeeping of the run it is part
-- of. To see what a run reclaimed:
--   select start_time, status, result from cron.job_run_details
--   where jobname = 'grocery-maintenance' order by start_time desc limit 10;
select cron.unschedule(jobid)
from cron.job
where jobname = 'grocery-maintenance';

select cron.schedule(
  'grocery-maintenance',
  '17 4 * * *',
  $$ select public.run_maintenance() $$
);
