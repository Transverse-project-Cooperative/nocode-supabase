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
await assert.rejects(db.exec(`insert into tariffs (id, contract_id, supplier_id, article_id, packaging_id, unit_price_excl_tax, minimum_order_quantity, effective_date)
  values ('y', 'ctr-2026-001', 'sup-malterie-rhone', 'art-malt-pilsen', 'pkg-malt-pilsen-sac-25kg', 1, 4, '2026-12-01')`),
  "un minimum de commande sans unité est refusé");

console.log("Base : tous les contrôles passent");
