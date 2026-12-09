// Webhook deliveryUpdated (Tech Lead → NoCode, contrat 0.8.0) : POST {API NoCode}/deliveryUpdated.
// Pas de clé API ici : la requête est authentifiée par sa signature HMAC (secret DELIVERY_WEBHOOK_SECRET, choisi par Tech Lead).
import { db, failOn } from "../_shared/api.ts";
import { handleDelivery } from "./delivery.ts";

Deno.serve((req) =>
  handleDelivery(req, Deno.env.get("DELIVERY_WEBHOOK_SECRET"), async (row) => {
    // Un même événement renvoyé (relance) n'est gardé qu'une fois
    const { error } = await db().from("delivery_events").upsert(row, {
      onConflict: "delivery_id,status,occurred_at",
      ignoreDuplicates: true,
    });
    failOn(error);
  })
);
