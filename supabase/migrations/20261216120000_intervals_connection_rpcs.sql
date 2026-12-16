-- ===========================================================================
-- Intervals Fase 2 — RPCs públicas de la conexión (patrón Kubios).
--
-- Dependen de intervals_private.user_integrations (borrador
-- .intervals-icu-integration/docs/03-database-design.sql, lo aplica el
-- coordinador). Igual que kubios_private, el esquema privado NO se expone
-- por PostgREST: TypeScript solo llama estas funciones del esquema public
-- con service_role (EXECUTE revocado a todos salvo service_role).
--
-- Unicidad de atleta: la regla es de capa servidor (un athleteId solo en
-- una cuenta, admin exento). El índice único parcial del borrador
-- impediría el caso admin (segunda fila con el mismo atleta), así que se
-- elimina si existe; si el coordinador prefiere mantenerlo, debe saber
-- que el enlace admin de un atleta ya enlazado fallará en BBDD.
-- ===========================================================================

do $$
begin
  if pg_catalog.to_regclass('intervals_private.user_integrations_provider_athlete_key') is not null then
    drop index intervals_private.user_integrations_provider_athlete_key;
  end if;
exception when others then
  null;
end
$$;

create or replace function public.intervals_get_user_connection(p_user_id integer)
returns table (
  user_id integer,
  provider text,
  status text,
  external_athlete_id text,
  credential_ciphertext bytea,
  credential_nonce bytea,
  credential_tag bytea,
  credential_key_version integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
    select i.user_id, i.provider, i.status, i.external_athlete_id,
           i.credential_ciphertext, i.credential_nonce, i.credential_tag,
           i.credential_key_version
      from intervals_private.user_integrations as i
     where i.user_id = p_user_id
       and i.provider = 'intervals';
end;
$$;

create or replace function public.intervals_get_connection_by_athlete(p_external_athlete_id text)
returns table (
  user_id integer,
  provider text,
  status text,
  external_athlete_id text,
  credential_ciphertext bytea,
  credential_nonce bytea,
  credential_tag bytea,
  credential_key_version integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  return query
    select i.user_id, i.provider, i.status, i.external_athlete_id,
           i.credential_ciphertext, i.credential_nonce, i.credential_tag,
           i.credential_key_version
      from intervals_private.user_integrations as i
     where i.provider = 'intervals'
       and i.external_athlete_id = p_external_athlete_id
     order by i.user_id
     limit 1;
end;
$$;

create or replace function public.intervals_save_connection(
  p_user_id integer,
  p_external_athlete_id text,
  p_ciphertext bytea,
  p_nonce bytea,
  p_tag bytea,
  p_key_version integer
)
returns table (
  user_id integer,
  provider text,
  status text,
  external_athlete_id text,
  credential_ciphertext bytea,
  credential_nonce bytea,
  credential_tag bytea,
  credential_key_version integer
)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_user_id is null
     or p_external_athlete_id is null
     or pg_catalog.btrim(p_external_athlete_id) = ''
     or p_ciphertext is null
     or p_nonce is null
     or p_tag is null
     or p_key_version is null
     or p_key_version <> 1
     or pg_catalog.octet_length(p_nonce) <> 12
     or pg_catalog.octet_length(p_tag) <> 16
     or pg_catalog.octet_length(p_ciphertext) < 1 then
    raise exception 'intervals_connection_invalid_argument' using errcode = 'P0001';
  end if;

  return query
    insert into intervals_private.user_integrations as i (
      user_id, provider, status, external_athlete_id,
      credential_ciphertext, credential_nonce, credential_tag,
      credential_key_version, credential_rotated_at, last_connected_at,
      last_error_code
    )
    values (
      p_user_id, 'intervals', 'connected', p_external_athlete_id,
      p_ciphertext, p_nonce, p_tag,
      p_key_version, pg_catalog.now(), pg_catalog.now(),
      null
    )
    on conflict (user_id, provider) do update
      set status = 'connected',
          external_athlete_id = excluded.external_athlete_id,
          credential_ciphertext = excluded.credential_ciphertext,
          credential_nonce = excluded.credential_nonce,
          credential_tag = excluded.credential_tag,
          credential_key_version = excluded.credential_key_version,
          credential_rotated_at = pg_catalog.now(),
          last_connected_at = pg_catalog.now(),
          last_error_code = null
    returning i.user_id, i.provider, i.status, i.external_athlete_id,
              i.credential_ciphertext, i.credential_nonce, i.credential_tag,
              i.credential_key_version;
end;
$$;

revoke all on function public.intervals_get_user_connection(integer) from public;
revoke all on function public.intervals_get_user_connection(integer) from anon, authenticated, authenticator, service_role;
grant execute on function public.intervals_get_user_connection(integer) to service_role;

revoke all on function public.intervals_get_connection_by_athlete(text) from public;
revoke all on function public.intervals_get_connection_by_athlete(text) from anon, authenticated, authenticator, service_role;
grant execute on function public.intervals_get_connection_by_athlete(text) to service_role;

revoke all on function public.intervals_save_connection(integer, text, bytea, bytea, bytea, integer) from public;
revoke all on function public.intervals_save_connection(integer, text, bytea, bytea, bytea, integer) from anon, authenticated, authenticator, service_role;
grant execute on function public.intervals_save_connection(integer, text, bytea, bytea, bytea, integer) to service_role;

notify pgrst, 'reload schema';
