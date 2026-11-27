-- =========================================================================
-- faro_actualizaciones — fecha de la última carga SAP del Faro
-- -------------------------------------------------------------------------
-- Correr UNA vez en Supabase → SQL Editor → New query → Run.
-- Se puede correr de nuevo sin problema (no duplica nada).
--
-- La app inserta una fila cada vez que se sincroniza el IW37N
-- (Administración o Herramientas CSV paso 3) y los tres Faros muestran
-- la más reciente en el encabezado.
-- =========================================================================

create table if not exists public.faro_actualizaciones (
  id                   bigserial primary key,
  actualizado_en       timestamptz not null default now(),
  origen               text,
  filas_sincronizadas  integer,
  filas_borradas       integer default 0
);

create index if not exists faro_actualizaciones_fecha_idx
  on public.faro_actualizaciones (actualizado_en desc);

alter table public.faro_actualizaciones enable row level security;

-- La app trabaja con la llave anon (sin login, el PIN es el control),
-- igual que la carga a sap_work_orders: se permite leer e insertar.
-- No se permite editar ni borrar desde la app.
drop policy if exists "faro_actualizaciones_select" on public.faro_actualizaciones;
create policy "faro_actualizaciones_select"
  on public.faro_actualizaciones for select
  to anon, authenticated
  using (true);

drop policy if exists "faro_actualizaciones_insert" on public.faro_actualizaciones;
create policy "faro_actualizaciones_insert"
  on public.faro_actualizaciones for insert
  to anon, authenticated
  with check (true);

grant select, insert on public.faro_actualizaciones to anon, authenticated;
grant usage, select on sequence public.faro_actualizaciones_id_seq to anon, authenticated;
