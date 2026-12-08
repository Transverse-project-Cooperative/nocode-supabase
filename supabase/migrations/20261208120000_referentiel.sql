-- Référentiel NoCode exposé à l'équipe Tech Lead (contrat d'API 0.4.0).
-- Lecture par les Edge Functions avec la clé service ; RLS activée sans politique publique.

create function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create type brewery_size as enum ('micro', 'small', 'medium');
create type article_category as enum ('malt', 'hops', 'yeast', 'bottles', 'cans', 'caps', 'labels', 'kegs', 'other');
create type base_unit as enum ('kg', 'L', 'unit');
create type contract_status as enum ('draft', 'signed', 'ended');

create table breweries (
  id text primary key,
  name text not null,
  city text not null,
  size brewery_size not null,
  active boolean not null default true,
  joined_at date,
  updated_at timestamptz not null default now()
);

create table suppliers (
  id text primary key,
  name text not null,
  categories article_category[] not null default '{}',
  free_shipping_threshold_excl_tax numeric(12,2) check (free_shipping_threshold_excl_tax >= 0),
  delivery_lead_time_days integer not null check (delivery_lead_time_days >= 0),
  payment_terms text,
  updated_at timestamptz not null default now()
);

create table articles (
  id text primary key,
  label text not null,
  category article_category not null,
  base_unit base_unit not null,
  supplier_id text not null references suppliers(id),
  updated_at timestamptz not null default now()
);

create table packagings (
  id text primary key,
  article_id text not null references articles(id) on delete cascade,
  label text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  barcode text unique,
  updated_at timestamptz not null default now()
);

create table contracts (
  id text primary key,
  supplier_id text not null references suppliers(id),
  status contract_status not null default 'draft',
  signed_at date,
  updated_at timestamptz not null default now()
);

create table tariffs (
  id text primary key,
  contract_id text not null references contracts(id),
  supplier_id text not null references suppliers(id),
  article_id text not null references articles(id),
  packaging_id text not null references packagings(id),
  unit_price_excl_tax numeric(12,2) not null check (unit_price_excl_tax >= 0),
  minimum_order_quantity numeric(12,3) check (minimum_order_quantity > 0),
  minimum_order_unit text,
  -- [{ "minQuantity": 80, "unitPriceExclTax": 26.9 }, ...] trié par minQuantity croissant
  tiers jsonb not null default '[]' check (jsonb_typeof(tiers) = 'array'),
  delivery_lead_time_days integer check (delivery_lead_time_days >= 0),
  effective_date date not null,
  end_date date check (end_date is null or end_date >= effective_date),
  updated_at timestamptz not null default now(),
  check ((minimum_order_quantity is null) = (minimum_order_unit is null))
);

-- updated_at mis à jour à chaque modification (copie incrémentale updatedSince)
create trigger breweries_updated before update on breweries for each row execute function set_updated_at();
create trigger suppliers_updated before update on suppliers for each row execute function set_updated_at();
create trigger articles_updated before update on articles for each row execute function set_updated_at();
create trigger packagings_updated before update on packagings for each row execute function set_updated_at();
create trigger contracts_updated before update on contracts for each row execute function set_updated_at();
create trigger tariffs_updated before update on tariffs for each row execute function set_updated_at();

-- Un conditionnement modifié rend l'article « modifié » pour la copie de nuit
create function touch_article_from_packaging() returns trigger language plpgsql as $$
begin
  update articles set updated_at = now() where id = coalesce(new.article_id, old.article_id);
  return null;
end $$;
create trigger packagings_touch_article after insert or update or delete on packagings
  for each row execute function touch_article_from_packaging();

-- Le conditionnement d'un tarif doit appartenir à son article
create function check_tariff_packaging() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from packagings where id = new.packaging_id and article_id = new.article_id) then
    raise exception 'Le conditionnement % n''appartient pas à l''article %', new.packaging_id, new.article_id;
  end if;
  return new;
end $$;
create trigger tariffs_check_packaging before insert or update on tariffs
  for each row execute function check_tariff_packaging();

create index on breweries (updated_at);
create index on suppliers (updated_at);
create index on articles (updated_at);
create index on tariffs (updated_at);
create index on tariffs (supplier_id);
create index on tariffs (article_id);
create index on tariffs (effective_date, end_date);

-- Tarifs exposés : uniquement ceux d'un contrat signé (ou terminé, pour l'historique)
create view api_tariffs with (security_invoker = true) as
select t.*
from tariffs t
join contracts c on c.id = t.contract_id
where c.status in ('signed', 'ended');

alter table breweries enable row level security;
alter table suppliers enable row level security;
alter table articles enable row level security;
alter table packagings enable row level security;
alter table contracts enable row level security;
alter table tariffs enable row level security;

-- Un contrat qui change de statut (signé, terminé) rend ses tarifs « modifiés » :
-- ils entrent dans la copie de nuit et déclenchent le webhook newTariff.
create function touch_tariffs_from_contract() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status then
    update tariffs set updated_at = now() where contract_id = new.id;
  end if;
  return null;
end $$;
create trigger contracts_touch_tariffs after update on contracts
  for each row execute function touch_tariffs_from_contract();
