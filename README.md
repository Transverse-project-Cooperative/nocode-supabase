# Référentiel NoCode (Supabase + n8n)

Partie NoCode du projet transverse PST1 : la base Supabase et l'API qui exposent le référentiel de la coopérative à l'équipe Tech Lead et reçoivent leurs commandes, selon le [contrat d'API 0.8.0](https://github.com/Transverse-project-Cooperative/api-contract).

| Endpoint | Ce qu'il renvoie |
|---|---|
| `GET /breweries` | Brasseries adhérentes |
| `GET /suppliers` | Fournisseurs retenus : franco, frais de port, minimum de commande en euros, délai |
| `GET /articles` | Articles, unité de base, conditionnements et codes-barres (un article peut venir de plusieurs centrales) |
| `GET /tariffs` | Tarifs des contrats signés, avec leurs paliers |
| `POST /orders` | Commande Tech Lead pour une centrale, contrôlée puis enregistrée |
| `GET /orders/{orderId}` | Où en est la transmission de la commande |
| `POST /deliveryUpdated` | Webhook Tech Lead des livraisons, signé en HMAC (pas de clé API) |

Adresse : `https://plghltdifavegrxdeons.supabase.co/functions/v1/<endpoint>`. Chaque appel porte l'en-tête `X-API-Key`, sauf `deliveryUpdated`. Les quatre GET du référentiel acceptent `updatedSince`, `page` et `limit`.

### Contrôles de POST /orders

- Tarif signé, en vigueur, du même fournisseur, avec le bon article et le bon conditionnement. Une ligne par tarif.
- Prix de ligne = palier le plus haut atteint par la quantité de la ligne, sinon prix de base (à 0,5 centime près).
- Montant des lignes sous le `minimumOrderExclTax` du fournisseur : 400 `ORDER_BELOW_MINIMUM`.
- Frais de port = `shippingFeeExclTax` du fournisseur sous le franco, 0 au-dessus. Sans franco, le port s'applique toujours.
- Même `id` et même contenu : 200 sans rien refaire. Même `id`, autre contenu : 409 `CONFLICT`.

Le webhook `newTariff` part de n8n (`n8n/new-tariff-webhook.json`) vers l'API Tech Lead, signé en HMAC-SHA256.

## Contenu

```
supabase/migrations/   tables, déclencheurs, vue des tarifs signés
supabase/seed.sql      données de test : 20 brasseries, 10 fournisseurs, 30 articles, 33 tarifs dont 3 articles chez deux centrales (noms inventés)
supabase/functions/    une Edge Function par endpoint, outils communs dans _shared, tests dans _tests
n8n/                   workflow du webhook newTariff, à importer dans n8n
n8n/camvs-chatbot/     workflows d'un autre projet (chatbot CAMVS), sans lien avec la coopérative
scripts/test-db.mjs    rejoue la migration dans un Postgres en mémoire et vérifie les règles
```

## Règles de la base

- `updated_at` change à chaque modification. Un conditionnement modifié marque son article comme modifié, un contrat qui change de statut marque ses tarifs. C'est ce qui fait marcher `updatedSince`.
- `/tariffs` ne montre que les tarifs d'un contrat signé (vue `api_tariffs`).
- Un tarif doit utiliser un conditionnement de son propre article. Le minimum de commande et les frais de port sont portés par le fournisseur, pas par le tarif.
- Une commande livrée en brasserie a toujours sa brasserie. Un événement de livraison reçu deux fois n'est gardé qu'une fois.
- RLS activée sans politique : seules les Edge Functions (clé service) lisent la base. L'équipe Tech Lead n'a jamais d'accès direct.

## Tester

```bash
npm ci
npm run test:db     # migration + données de test + règles
npm run test:api    # clé API, pagination, updatedSince, tarifs, contrôles des commandes, signature (Deno)
```

La CI GitHub lance les deux à chaque PR.

## Mettre en ligne

C'est automatique : chaque push sur `main` passe les tests, applique les migrations nouvelles (`scripts/deploy-migrations.mjs`, par l'API de gestion Supabase) et redéploie les Edge Functions. Il faut le secret GitHub `SUPABASE_ACCESS_TOKEN` et la variable `DEPLOY_ENABLED=true` (déjà en place).

Réglages faits une fois, hors du dépôt :
- **Supabase** : secrets d'Edge Function `TECHLEAD_API_KEY` (la clé donnée aux Tech Lead), `N8N_API_KEY` (la clé de notre n8n, nœud « Config ») et `DELIVERY_WEBHOOK_SECRET` (secret de deliveryUpdated, choisi par Tech Lead ; tant qu'il manque, le webhook répond 503), secret Vault `n8n_webhook_secret`. Les données de test sont chargées (`node scripts/deploy-migrations.mjs --seed` ne les recharge pas si elles existent).
- **n8n** (`https://cooperative.up.railway.app`) : workflow « PST1 · Webhook newTariff vers Tech Lead », réglages dans son nœud « Config ». Dans le dépôt, les valeurs secrètes restent à `A_RENSEIGNER`.
- **Supabase → n8n** : un déclencheur sur `tariffs` appelle `https://cooperative.up.railway.app/webhook/newTariff` avec l'en-tête `x-webhook-secret`. n8n ignore l'appel si le secret est faux.
- **Test sans l'API Tech Lead** : le workflow `n8n/test-techlead-receiver.json` joue le rôle de Tech Lead et vérifie la signature. Tant que leur adresse n'est pas connue, `TECHLEAD_API_URL` pointe sur lui.

## Webhook newTariff

1. Supabase prévient n8n qu'un tarif a changé.
2. n8n relit ce tarif dans notre propre API, pour envoyer exactement le même format que `/tariffs`. Un tarif d'un contrat non signé n'est pas envoyé.
3. Signature : `X-Timestamp` (secondes Unix) et `X-Signature: sha256=<hex>`, calculée sur `X-Timestamp + "." + corps brut`.
4. En cas d'échec, 3 nouvelles tentatives après 1, 5 puis 30 minutes, avec une nouvelle signature à chaque fois. Si tout échoue, la copie de nuit de Tech Lead rattrape le tarif.

## Encore à faire

- Transmission des commandes : n8n lit chaque commande `received`, l'envoie au simulateur de centrales (`simulateur.yaml`, maintenant développé par NoCode), puis passe la commande à `sent_to_supplier` ou `failed`.
- Simulateur de centrales et son webhook `transportEvent` vers Tech Lead (DC-0005).
- Mail à la coopérative à chaque livraison partielle ou en retard.
