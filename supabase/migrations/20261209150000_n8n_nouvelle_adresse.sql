-- n8n déplacé sur https://cooperative.up.railway.app (même instance, nouvelle adresse)
create or replace function notify_n8n_tariff() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'n8n_webhook_secret';
  if secret is null then
    return null; -- pas encore configuré : la copie de nuit Tech Lead rattrape
  end if;
  perform net.http_post(
    url := 'https://cooperative.up.railway.app/webhook/newTariff',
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
