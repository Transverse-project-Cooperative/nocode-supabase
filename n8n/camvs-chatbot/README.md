# CAMVS chatbot (Escales Sambre) : workflows n8n

Projet du cours « appels d'offres » (sujet 4, guide touristique de la CAMVS). **Aucun lien avec le référentiel de la coopérative** : ces fichiers sont rangés ici parce que nous utilisons le même n8n (`https://cooperative.up.railway.app`).

| Fichier | Nom dans n8n | Rôle | État |
|---|---|---|---|
| `assistant-ia.json` | CAMVS chatbot · Assistant IA (chat général + 4 QR) | **Le workflow principal.** Un agent IA avec mémoire (8 messages par session) et 3 outils : `base_de_connaissances` (la Google Sheet de l'agglo, via `/api/retrieve` de l'appli), `meteo` (Open-Meteo, Jeumont) et `carte_du_circuit` (escales avec liens Google Maps). Modèle principal Claude Haiku 5.5, secours Groq `openai/gpt-oss-120b` si Claude ne répond pas. Il refuse le hors sujet. 5 chats hébergés : 1 général (site, avant la rando) et 4 QR. | actif |
| `chat-par-qr-code.json` | CAMVS chatbot · Chat par QR code (4 escales) | 4 chats hébergés, un par QR (halte de Jeumont, écluse n°1, château de Solre, la Sambre). Mémoire de session (langue, lieu, 6 derniers messages, 2 h), langue FR/EN/NL, appel de l'API `/api/chat`, sources en lien. Charte de l'agglo dans le CSS. | actif |
| `pont-appli-ollama.json` | CAMVS chatbot · Pont appli vers Ollama (retrieve + chat) | Webhook `POST /webhook/camvs-chat` : `retrieve` relaie la recherche de l'appli, `chat` envoie le prompt à Ollama. | importé, inactif (pas encore de serveur Ollama) |

Les réponses ne viennent que de la base de connaissances de l'appli (Google Sheet, `KB_SHEET_ID`) : pas de recherche web.

Liens de l'assistant IA : `https://cooperative.up.railway.app/webhook/3f6a1c52-6f0e-4a8e-9a51-0c1d2e3f4a1X/chat`, avec X = 0 (chat général), 1 (halte), 2 (écluse), 3 (château), 4 (Sambre).

Accès dans n8n : « CAMVS chatbot · Claude » (clé Anthropic) et « CAMVS chatbot · Groq ». Sur une autre instance, recréer ces deux accès puis régénérer le fichier : `node generer-assistant.mjs <adresse de l'appli> <id accès Groq> assistant-ia.json <id accès Claude>`.

Liens de l'ancien chat par QR, sans agent (production) : `https://cooperative.up.railway.app/webhook/3f6a1c52-6f0e-4a8e-9a51-0c1d2e3f4a0X/chat`, avec X = 1 (halte), 2 (écluse), 3 (château), 4 (Sambre).

Importer : n8n, « Import from file », puis activer. Pour changer l'adresse de l'API, régénérer le fichier depuis le dépôt de l'appli : `node scripts/n8n-chat-workflow.mjs <adresse>`.
