-- 18/12/2026: finished showcase terms were permanently excluded from the
-- daily reopen when pedido_em was over 30 days old. Reopen every finished
-- term not read for 20 hours and refresh pedido_em. Additive replacement
-- of the existing function only; no listing or queue row is deleted.
create or replace function public.acervo_reabrir_diario()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.acervo_garimpo
     set fim = false,
         pagina = 0,
         cursor = 0,
         pedido_em = now()
   where fim
     and coalesce(lido_em, 'epoch'::timestamptz) < now() - interval '20 hours';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.acervo_reabrir_diario() from public, anon, authenticated;
