-- Prévient n8n à chaque tarif créé ou modifié (webhook newTariff).
-- Le secret partagé avec n8n est lu dans Supabase Vault (nom : n8n_webhook_secret), jamais écrit ici.
create extension if not exists pg_net with schema extensions;

create function notify_n8n_tariff() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'n8n_webhook_secret';
  if secret is null then
    return null; -- pas encore configuré : la copie de nuit Tech Lead rattrape
  end if;
  perform net.http_post(
    url := 'https://shask.up.railway.app/webhook/pst1-new-tariff',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', secret),
    body := jsonb_build_object(
      'type', tg_op,
      'table', tg_table_name,
      'record', jsonb_build_object('id', new.id, 'article_id', new.article_id, 'updated_at', new.updated_at)
    ),
    timeout_milliseconds := 5000
  );
  return null;
end $$;

create trigger tariffs_notify_n8n after insert or update on public.tariffs
  for each row execute function notify_n8n_tariff();
