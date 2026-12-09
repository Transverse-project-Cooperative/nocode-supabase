// Rejoue la migration et les données de test dans un Postgres en mémoire (PGlite) et vérifie les règles.
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
for (const f of fs.readdirSync("supabase/migrations").sort()) {
  if (f.includes("webhook_n8n")) continue; // pg_net et Vault n'existent pas dans PGlite
  await db.exec(fs.readFileSync(`supabase/migrations/${f}`, "utf8"));
}
await db.exec(fs.readFileSync("supabase/seed.sql", "utf8"));
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const wait = () => new Promise((r) => setTimeout(r, 20));

assert.equal((await one("select count(*)::int n from breweries")).n, 20, "20 brasseries");
assert.equal((await one("select count(*)::int n from suppliers")).n, 10, "10 fournisseurs");
assert.equal((await one("select count(*)::int n from articles")).n, 30, "30 articles");
assert.equal((await one("select count(*)::int n from tariffs")).n, 33, "33 tarifs");
assert.equal((await one("select count(*)::int n from api_tariffs where contract_id = 'ctr-2026-009'")).n, 0,
  "un contrat non signé n'expose aucun tarif");

let before = (await one("select updated_at from articles where id = 'art-malt-pilsen'")).updated_at;
await wait();
await db.exec("update packagings set barcode = '0000' where id = 'pkg-malt-pilsen-sac-25kg'");
assert.ok((await one("select updated_at from articles where id = 'art-malt-pilsen'")).updated_at > before,
  "un conditionnement modifié marque l'article comme modifié");

before = (await one("select max(updated_at) t from tariffs where contract_id = 'ctr-2026-009'")).t;
await wait();
await db.exec("update contracts set status = 'signed', signed_at = '2026-12-08' where id = 'ctr-2026-009'");
assert.ok((await one("select min(updated_at) t from tariffs where contract_id = 'ctr-2026-009'")).t > before,
  "un contrat signé marque ses tarifs comme modifiés");
assert.equal((await one("select count(*)::int n from api_tariffs where contract_id = 'ctr-2026-009'")).n, 3);

await assert.rejects(db.exec(`insert into tariffs (id, contract_id, supplier_id, article_id, packaging_id, unit_price_excl_tax, effective_date)
  values ('x', 'ctr-2026-001', 'sup-malterie-rhone', 'art-malt-pilsen', 'pkg-houblon-saaz-sachet-1kg', 1, '2026-12-01')`),
  "un tarif avec le conditionnement d'un autre article est refusé");

assert.equal((await one("select count(distinct supplier_id)::int n from api_tariffs where article_id = 'art-malt-pilsen'")).n, 2,
  "le malt Pilsen est proposé par deux centrales");
assert.equal((await one("select count(*)::int n from suppliers where shipping_fee_excl_tax is null")).n, 0,
  "chaque fournisseur a ses frais de port");
assert.equal(Number((await one("select minimum_order_excl_tax m from suppliers where id = 'sup-malterie-rhone'")).m), 300);

const order = (id, type, brewery) => `insert into orders (id, supplier_id, delivery_to_type, delivery_to_brewery_id, lines,
  lines_total_excl_tax, shipping_fee_excl_tax, total_excl_tax, request_hash)
  values ('${id}', 'sup-malterie-rhone', '${type}', ${brewery}, '[{"tariffId": "tar-0001"}]', 541.4, 45, 586.4, 'h')`;
await db.exec(order("ord-1", "cooperative", "null"));
assert.equal((await one("select status from orders where id = 'ord-1'")).status, "received");
await assert.rejects(db.exec(order("ord-2", "brewery", "null")), "une livraison en brasserie sans brasserie est refusée");
await assert.rejects(db.exec(order("ord-1", "cooperative", "null")), "un même identifiant de commande est refusé");

const delivery = `insert into delivery_events (delivery_id, order_id, supplier_id, status, occurred_at)
  values ('dlv-1', 'ord-1', 'sup-malterie-rhone', 'partial', '2027-01-12T09:40:00Z') on conflict do nothing`;
await db.exec(delivery);
await db.exec(delivery);
assert.equal((await one("select count(*)::int n from delivery_events")).n, 1, "un événement de livraison reçu deux fois est gardé une fois");

console.log("Base : tous les contrôles passent");
