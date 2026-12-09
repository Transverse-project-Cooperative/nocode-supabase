-- Contrat d'API 0.8.0 (DC-0003 et DC-0006).
-- 1. Un article n'a plus de fournisseur attitré : c'est le tarif qui le porte.
-- 2. Le minimum de commande et les frais de port passent du tarif au fournisseur.
-- 3. Commandes reçues de Tech Lead (POST /orders) et livraisons (webhook deliveryUpdated).

alter table articles drop column supplier_id;

alter table suppliers
  add column minimum_order_excl_tax numeric(12,2) check (minimum_order_excl_tax >= 0),
  add column shipping_fee_excl_tax numeric(12,2) check (shipping_fee_excl_tax >= 0);

-- La vue reprend t.* : on la recrée sans les colonnes du minimum
drop view api_tariffs;
alter table tariffs drop column minimum_order_quantity, drop column minimum_order_unit;
create view api_tariffs with (security_invoker = true) as
select t.*
from tariffs t
join contracts c on c.id = t.contract_id
where c.status in ('signed', 'ended');

create type order_status as enum ('received', 'sent_to_supplier', 'failed');

create table orders (
  id text primary key,                       -- identifiant Tech Lead, clé d'idempotence
  supplier_id text not null references suppliers(id),
  delivery_to_type text not null check (delivery_to_type in ('cooperative', 'brewery')),
  delivery_to_brewery_id text references breweries(id),
  requested_delivery_date date,
  brewery_ids text[] not null default '{}',
  -- [{ tariffId, articleId, packagingId, quantity, unitPriceExclTax }]
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) > 0),
  lines_total_excl_tax numeric(12,2) not null,
  shipping_fee_excl_tax numeric(12,2) not null check (shipping_fee_excl_tax >= 0),
  total_excl_tax numeric(12,2) not null,
  request_hash text not null,                -- même id + autre contenu = 409
  status order_status not null default 'received',
  received_at timestamptz not null default now(),
  sent_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((delivery_to_type = 'brewery') = (delivery_to_brewery_id is not null))
);
create trigger orders_updated before update on orders for each row execute function set_updated_at();
create index on orders (supplier_id);
create index on orders (status);

-- Webhook deliveryUpdated : un événement reçu deux fois n'est gardé qu'une fois
create table delivery_events (
  id bigint generated always as identity primary key,
  delivery_id text not null,
  order_id text not null,
  supplier_id text not null,
  status text not null check (status in ('delivered', 'partial', 'late')),
  expected_date date,
  occurred_at timestamptz not null,
  lines jsonb not null default '[]',
  received_at timestamptz not null default now(),
  unique (delivery_id, status, occurred_at)
);
create index on delivery_events (supplier_id);
create index on delivery_events (order_id);

alter table orders enable row level security;
alter table delivery_events enable row level security;

-- Base déjà remplie (en ligne) : mêmes valeurs que seed.sql. Sans effet sur une base vide.
update suppliers s set minimum_order_excl_tax = v.mini, shipping_fee_excl_tax = v.port
from (values
  ('sup-malterie-rhone', 300, 45), ('sup-malts-alpes', 500, 60), ('sup-houblon-velay', 100, 15),
  ('sup-houblons-france', 150, 20), ('sup-levures-lab', null, 12), ('sup-verrerie-centre', 800, 120),
  ('sup-canettes-sud', 880, 150), ('sup-capsules', 150, 25), ('sup-etiquettes', 200, 30),
  ('sup-futs-loire', 500, 90)
) as v(id, mini, port)
where s.id = v.id;

insert into tariffs (id, contract_id, supplier_id, article_id, packaging_id, unit_price_excl_tax, tiers, delivery_lead_time_days, effective_date, end_date)
select v.* from (values
  ('tar-0031', 'ctr-2026-002', 'sup-malts-alpes', 'art-malt-pilsen', 'pkg-malt-pilsen-sac-25kg', 29.4, '[{"minQuantity": 10, "unitPriceExclTax": 27.4}, {"minQuantity": 40, "unitPriceExclTax": 24.9}]'::jsonb, null::int, '2026-12-01'::date, '2027-11-30'::date),
  ('tar-0032', 'ctr-2026-004', 'sup-houblons-france', 'art-houblon-cascade', 'pkg-houblon-cascade-sachet-1kg', 23.1, '[{"minQuantity": 10, "unitPriceExclTax": 22.4}, {"minQuantity": 40, "unitPriceExclTax": 21.9}]'::jsonb, null::int, '2026-12-01'::date, '2027-11-30'::date),
  ('tar-0033', 'ctr-2026-001', 'sup-malterie-rhone', 'art-malt-froment', 'pkg-malt-froment-sac-25kg', 30.9, '[{"minQuantity": 10, "unitPriceExclTax": 29.9}, {"minQuantity": 40, "unitPriceExclTax": 28.6}]'::jsonb, 3, '2026-12-01'::date, '2027-11-30'::date)
) as v(id, contract_id, supplier_id, article_id, packaging_id, unit_price_excl_tax, tiers, delivery_lead_time_days, effective_date, end_date)
where exists (select 1 from contracts where id = 'ctr-2026-001')
on conflict (id) do nothing;
