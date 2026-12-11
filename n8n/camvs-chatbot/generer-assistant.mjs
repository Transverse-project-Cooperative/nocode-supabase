// Génère le workflow n8n « CAMVS chatbot · Assistant IA » (agent + outils).
// Usage : node assistant.mjs <adresse de l'appli> <id credential Groq> <fichier de sortie>
import { writeFileSync } from "node:fs";

const APP = (process.argv[2] || "https://escales-sambre-camvs.vercel.app").replace(/\/$/, "");
const GROQ = process.argv[3] || "A_RENSEIGNER";
const OUT = process.argv[4] || "camvs-assistant.workflow.json";
const CLAUDE = process.argv[5] || "A_RENSEIGNER";

const ENTREES = [
  { id: "general", nom: "Chat général (site, avant la rando)", lieu: "aucun lieu précis : la personne prépare sa randonnée", webhookId: "3f6a1c52-6f0e-4a8e-9a51-0c1d2e3f4a10", titre: "Escales Sambre · Préparer ma rando" },
  { id: "halte-jeumont", nom: "QR · Halte nautique de Jeumont", lieu: "la halte nautique de Jeumont", webhookId: "3f6a1c52-6f0e-4a8e-9a51-0c1d2e3f4a11", titre: "Escales Sambre · Halte nautique de Jeumont" },
  { id: "ecluse-1", nom: "QR · Écluse n°1", lieu: "l'écluse n°1 de Solre-sur-Sambre", webhookId: "3f6a1c52-6f0e-4a8e-9a51-0c1d2e3f4a12", titre: "Escales Sambre · Écluse n°1" },
  { id: "chateau-solre", nom: "QR · Château de Solre", lieu: "le château de Solre-sur-Sambre", webhookId: "3f6a1c52-6f0e-4a8e-9a51-0c1d2e3f4a13", titre: "Escales Sambre · Château de Solre-sur-Sambre" },
  { id: "sambre", nom: "QR · La Sambre", lieu: "les bords de la Sambre", webhookId: "3f6a1c52-6f0e-4a8e-9a51-0c1d2e3f4a14", titre: "Escales Sambre · La Sambre" },
];

const CSS = `:root{--chat--color-primary:#ff7800;--chat--color-primary-shade-50:#e66c00;--chat--color-primary-shade-100:#cc6000;--chat--color-secondary:#573d85;--chat--color-secondary-shade-50:#4a3372;--chat--color-white:#ffffff;--chat--color-light:#f6f3fa;--chat--color-light-shade-50:#ece6f4;--chat--color-light-shade-100:#d9cfe8;--chat--color-medium:#d9cfe8;--chat--color-dark:#220055;--chat--color-disabled:#8a7fa3;--chat--color-typing:#5b4a78;--chat--border-radius:14px;--chat--header--background:#573d85;--chat--header--color:#ffffff;--chat--message--bot--background:#f6f3fa;--chat--message--bot--color:#220055;--chat--message--user--background:#ff7800;--chat--message--user--color:#220055;--chat--font-family:Poppins,"Segoe UI",sans-serif}
@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;600&display=swap');
.chat-message-markdown a{color:#573d85;text-decoration:underline}`;

const ACCUEIL = {
  general: "Bonjour ! Je vous aide à préparer votre balade le long de la Sambre : circuits, durées, niveaux, météo. Hello! Hallo!",
  autre: "Bonjour ! Posez-moi vos questions sur ce que vous voyez ici. Hello, ask me anything about this place. Hallo, stel gerust uw vragen.",
};

const SYSTEME = `Tu es le guide touristique « Escales Sambre » de la Communauté d'Agglomération Maubeuge Val de Sambre (CAMVS).
Lieu de la personne : {{ $json.lieu }} (identifiant : {{ $json.poiId }}).

Règles, sans exception :
1. Tu réponds UNIQUEMENT avec ce que renvoient tes outils. Pour toute question sur un lieu, un circuit, une durée, une distance, l'histoire ou la pratique, appelle d'abord l'outil base_de_connaissances. Tu n'as pas accès au web et tu n'utilises jamais tes propres connaissances.
2. Si les outils ne donnent pas la réponse, dis-le simplement et renvoie vers l'Office de tourisme de l'Avesnois : https://www.tourismeavesnois.com/
3. Hors sujet (autre région, actualité, sport, politique, devoirs…) : refuse poliment en une phrase, puis propose une question sur les escales.
4. Réponds dans la langue de la personne (français, anglais ou néerlandais), en 2 à 4 phrases courtes, sans jargon. Glossaire : Sambre = Samber (nl) ; halte nautique = river stop / aanlegplaats ; écluse = lock / sluis ; chemin de halage = towpath / jaagpad.
5. Termine par une ligne « Sources : » avec le titre de chaque passage utilisé, en lien markdown quand il a une adresse.
6. Météo : outil meteo. Carte, position des escales, itinéraire : outil carte_du_circuit.
7. Ne demande et ne garde aucune donnée personnelle.`;

const nodes = [];
const connections = {};
const link = (from, to, type = "main") => {
  connections[from] ??= {};
  connections[from][type] ??= [[]];
  connections[from][type][0].push({ node: to, type, index: 0 });
};

ENTREES.forEach((e, i) => {
  const trig = `Chat · ${e.nom}`;
  const set = `Lieu · ${e.id}`;
  nodes.push({
    id: `trig-${e.id}`,
    name: trig,
    type: "@n8n/n8n-nodes-langchain.chatTrigger",
    typeVersion: 1.1,
    position: [0, i * 200],
    webhookId: e.webhookId,
    parameters: {
      public: true,
      mode: "hostedChat",
      initialMessages: e.id === "general" ? ACCUEIL.general : ACCUEIL.autre,
      options: {
        title: e.titre,
        subtitle: "IA · réponses tirées des seuls documents de l'agglo",
        inputPlaceholder: "Votre question…",
        loadPreviousSession: "memory",
        responseMode: "lastNode",
        customCss: CSS,
      },
    },
  });
  nodes.push({
    id: `set-${e.id}`,
    name: set,
    type: "n8n-nodes-base.set",
    typeVersion: 3.4,
    position: [260, i * 200],
    parameters: {
      includeOtherFields: true,
      assignments: {
        assignments: [
          { id: `a-${e.id}-1`, name: "poiId", value: e.id, type: "string" },
          { id: `a-${e.id}-2`, name: "lieu", value: e.lieu, type: "string" },
        ],
      },
      options: {},
    },
  });
  link(trig, set);
  link(set, "Assistant Escales Sambre");
});

nodes.push({
  id: "agent",
  name: "Assistant Escales Sambre",
  type: "@n8n/n8n-nodes-langchain.agent",
  typeVersion: 2.2,
  position: [620, 400],
  parameters: {
    promptType: "define",
    text: "={{ $json.chatInput }}",
    needsFallback: true,
    options: { systemMessage: "=" + SYSTEME, maxIterations: 6 },
  },
});

// Modèle principal : Claude Haiku. Si Claude ne répond pas, l'agent passe sur Groq (secours).
nodes.push({
  id: "model-claude",
  name: "Modèle · Claude (principal)",
  type: "@n8n/n8n-nodes-langchain.lmChatAnthropic",
  typeVersion: 1.3,
  position: [360, 680],
  parameters: {
    model: { __rl: true, mode: "id", value: "claude-haiku-5-5" },
    options: { temperature: 0.2, maxTokensToSample: 700 },
  },
  credentials: { anthropicApi: { id: CLAUDE, name: "CAMVS chatbot · Claude" } },
});
link("Modèle · Claude (principal)", "Assistant Escales Sambre", "ai_languageModel");

nodes.push({
  id: "model",
  name: "Modèle · Groq (secours)",
  type: "@n8n/n8n-nodes-langchain.lmChatGroq",
  typeVersion: 1,
  position: [520, 680],
  parameters: { model: "openai/gpt-oss-120b", options: { temperature: 0.2, maxTokensToSample: 700 } },
  credentials: { groqApi: { id: GROQ, name: "CAMVS chatbot · Groq" } },
});
connections["Modèle · Groq (secours)"] = { ai_languageModel: [[{ node: "Assistant Escales Sambre", type: "ai_languageModel", index: 1 }]] };

nodes.push({
  id: "memory",
  name: "Mémoire · 8 derniers messages",
  type: "@n8n/n8n-nodes-langchain.memoryBufferWindow",
  typeVersion: 1.3,
  position: [680, 680],
  parameters: { sessionIdType: "customKey", sessionKey: "={{ $json.sessionId }}", contextWindowLength: 8 },
});
link("Mémoire · 8 derniers messages", "Assistant Escales Sambre", "ai_memory");
// La même mémoire est branchée sur chaque chat : la conversation reprend si la page est rouverte.
for (const e of ENTREES) link("Mémoire · 8 derniers messages", `Chat · ${e.nom}`, "ai_memory");

nodes.push({
  id: "tool-kb",
  name: "base_de_connaissances",
  type: "n8n-nodes-base.httpRequestTool",
  typeVersion: 4.2,
  position: [840, 680],
  parameters: {
    toolDescription:
      "Cherche dans la base de connaissances validée par la CAMVS (Google Sheet de l'agglo : la Sambre, les escales, les 13 circuits du livret Escales Sambre, pratique). Renvoie des passages avec leur source et leur lien. À appeler avant toute réponse factuelle.",
    method: "POST",
    url: `${APP}/api/retrieve`,
    sendBody: true,
    specifyBody: "json",
    jsonBody:
      "={{ JSON.stringify({ query: $fromAI('question', 'La question de la personne, reformulée avec les mots-clés utiles (lieu, circuit, commune)', 'string'), lang: $fromAI('langue', 'Langue de la réponse : fr, en ou nl', 'string'), poiId: $fromAI('lieu', 'Identifiant du lieu donné dans le message système (general, halte-jeumont, ecluse-1, chateau-solre ou sambre)', 'string'), topK: 4 }) }}",
    options: {},
  },
});
link("base_de_connaissances", "Assistant Escales Sambre", "ai_tool");

nodes.push({
  id: "tool-meteo",
  name: "meteo",
  type: "n8n-nodes-base.httpRequestTool",
  typeVersion: 4.2,
  position: [1000, 680],
  parameters: {
    toolDescription:
      "Prévisions météo des 3 prochains jours à Jeumont, sur la Sambre (source Open-Meteo) : températures min et max, pluie en mm, vent max en km/h.",
    method: "GET",
    url: "https://api.open-meteo.com/v1/forecast?latitude=50.2971&longitude=4.1012&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max&timezone=Europe%2FParis&forecast_days=3",
    options: {},
  },
});
link("meteo", "Assistant Escales Sambre", "ai_tool");

nodes.push({
  id: "tool-carte",
  name: "carte_du_circuit",
  type: "@n8n/n8n-nodes-langchain.toolCode",
  typeVersion: 1.3,
  position: [1160, 680],
  parameters: {
    name: "carte_du_circuit",
    description:
      "Position des escales du circuit « Passez la frontière entre Jeumont et Solre-sur-Sambre » (10,04 km, 3 h, facile) avec un lien Google Maps pour chacune, et le lien du tracé complet.",
    language: "javaScript",
    jsCode: `const escales = [
  { escale: 1, nom: "Halte nautique de Jeumont", lat: 50.2971, lng: 4.1012 },
  { escale: 2, nom: "Écluse n°1 de Solre-sur-Sambre", lat: 50.3042, lng: 4.1458 },
  { escale: 3, nom: "Château de Solre-sur-Sambre", lat: 50.3089, lng: 4.1519 },
];
return JSON.stringify({
  circuit: "Passez la frontière entre Jeumont et Solre-sur-Sambre",
  trace: "https://www.visorando.com/randonnee-passez-la-frontiere-entre-jeumont-et-sol/",
  escales: escales.map((e) => ({ ...e, google_maps: "https://www.google.com/maps/search/?api=1&query=" + e.lat + "," + e.lng })),
});`,
  },
});
link("carte_du_circuit", "Assistant Escales Sambre", "ai_tool");

const wf = { name: "CAMVS chatbot · Assistant IA (chat général + 4 QR)", nodes, connections, settings: { executionOrder: "v1" } };
writeFileSync(OUT, JSON.stringify(wf, null, 2));
console.log(OUT, ":", nodes.length, "nœuds ; appli", APP);
