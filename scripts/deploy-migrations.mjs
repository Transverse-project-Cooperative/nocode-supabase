// Applique les migrations pas encore passées, par l'API de gestion Supabase (pas besoin du mot de passe de la base).
// Usage : SUPABASE_ACCESS_TOKEN=... node scripts/deploy-migrations.mjs [--seed]
import fs from "node:fs";

const REF = process.env.SUPABASE_PROJECT_REF ?? "plghltdifavegrxdeons";
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!TOKEN) throw new Error("SUPABASE_ACCESS_TOKEN manquant");

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", "User-Agent": "pst1-deploy" },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL refusé (${res.status}) : ${text}`);
  return JSON.parse(text);
}

// Même table d'historique que la CLI Supabase
await sql(`create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);`);
const done = new Set((await sql("select version from supabase_migrations.schema_migrations")).map((r) => r.version));

for (const file of fs.readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
  const [version, ...rest] = file.replace(/\.sql$/, "").split("_");
  if (done.has(version)) { console.log(`déjà appliquée : ${file}`); continue; }
  const body = fs.readFileSync(`supabase/migrations/${file}`, "utf8");
  const name = rest.join("_").replace(/'/g, "''");
  // Migration et historique dans la même transaction
  await sql(`begin;\n${body}\ninsert into supabase_migrations.schema_migrations (version, name) values ('${version}', '${name}');\ncommit;`);
  console.log(`appliquée : ${file}`);
}

if (process.argv.includes("--seed")) {
  const [{ n }] = await sql("select count(*)::int as n from breweries");
  if (n > 0) console.log("données de test déjà présentes, rien à faire");
  else { await sql(fs.readFileSync("supabase/seed.sql", "utf8")); console.log("données de test chargées"); }
}
