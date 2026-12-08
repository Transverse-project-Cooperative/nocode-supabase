# Référentiel NoCode (Supabase + n8n)

Partie NoCode du projet transverse PST1 : la base Supabase et l'API en lecture qui exposent le référentiel de la coopérative à l'équipe Tech Lead, selon le [contrat d'API 0.4.0](https://github.com/Transverse-project-Cooperative/api-contract).

| Endpoint | Ce qu'il renvoie |
|---|---|
| `GET /breweries` | Brasseries adhérentes |
| `GET /suppliers` | Fournisseurs retenus, franco de port, délai |
| `GET /articles` | Articles, unité de base, conditionnements et codes-barres |
| `GET /tariffs` | Tarifs des contrats signés, paliers, minimum de commande |

Adresse : `https://plghltdifavegrxdeons.supabase.co/functions/v1/<endpoint>`. Chaque appel porte l'en-tête `X-API-Key`. Les quatre acceptent `updatedSince`, `page` et `limit`.

Le webhook `newTariff` part de n8n (`n8n/new-tariff-webhook.json`) vers l'API Tech Lead, signé en HMAC-SHA256.

## Contenu

```
supabase/migrations/   tables, déclencheurs, vue des tarifs signés
supabase/seed.sql      données de test : 20 brasseries, 10 fournisseurs, 30 articles, 30 tarifs (noms inventés)
supabase/functions/    une Edge Function par endpoint, outils communs dans _shared, tests dans _tests
n8n/                   workflow du webhook newTariff, à importer dans n8n
scripts/test-db.mjs    rejoue la migration dans un Postgres en mémoire et vérifie les règles
```

## Règles de la base

- `updated_at` change à chaque modification. Un conditionnement modifié marque son article comme modifié, un contrat qui change de statut marque ses tarifs. C'est ce qui fait marcher `updatedSince`.
- `/tariffs` ne montre que les tarifs d'un contrat signé (vue `api_tariffs`).
- Un tarif doit utiliser un conditionnement de son propre article, et un minimum de commande a toujours une unité.
- RLS activée sans politique : seules les Edge Functions (clé service) lisent la base. L'équipe Tech Lead n'a jamais d'accès direct.

## Tester

```bash
npm ci
npm run test:db     # migration + données de test + règles
npm run test:api    # clé API, pagination, updatedSince, format des tarifs (Deno)
```

La CI GitHub lance les deux à chaque PR.

## Mettre en ligne

1. **Secrets du dépôt** : `SUPABASE_ACCESS_TOKEN` et `SUPABASE_DB_PASSWORD`, puis la variable `DEPLOY_ENABLED=true`. Ensuite, chaque push sur `main` applique les migrations et déploie les fonctions.
2. **Clé de l'équipe Tech Lead** : `supabase secrets set TECHLEAD_API_KEY=<clé>`, puis la leur transmettre en privé (jamais dans le dépôt ni sur Notion).
3. **Données de test** : coller `supabase/seed.sql` dans l'éditeur SQL de Supabase (une seule fois).
4. **n8n** (`https://shask.up.railway.app`) : le workflow est déjà importé et actif. Ses réglages sont dans le nœud « Config » (adresse et clé de notre API, secret Supabase → n8n, adresse de l'API Tech Lead, secret HMAC partagé). Dans le dépôt, ces valeurs restent à `A_RENSEIGNER` : les vraies ne sont que dans n8n.
5. **Supabase → n8n** : dans Database › Webhooks, un webhook sur la table `tariffs` (Insert et Update), en POST vers `https://shask.up.railway.app/webhook/pst1-new-tariff`, avec l'en-tête `x-webhook-secret` égal à `SUPABASE_WEBHOOK_SECRET` du nœud Config. Sans ce secret, n8n ignore l'appel.

## Webhook newTariff

1. Supabase prévient n8n qu'un tarif a changé.
2. n8n relit ce tarif dans notre propre API, pour envoyer exactement le même format que `/tariffs`. Un tarif d'un contrat non signé n'est pas envoyé.
3. Signature : `X-Timestamp` (secondes Unix) et `X-Signature: sha256=<hex>`, calculée sur `X-Timestamp + "." + corps brut`.
4. En cas d'échec, 3 nouvelles tentatives après 1, 5 puis 30 minutes, avec une nouvelle signature à chaque fois. Si tout échoue, la copie de nuit de Tech Lead rattrape le tarif.
