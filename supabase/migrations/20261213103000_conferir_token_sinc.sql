-- Diagnostico seguro do token da extensao: retorna apenas true/false.
-- Nunca devolve o valor guardado em sinc_config.
create or replace function public.conferir_token_sinc(p_token text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sinc_config
    where chave = 'token' and valor = p_token
  );
$$;
revoke all on function public.conferir_token_sinc(text) from public;
grant execute on function public.conferir_token_sinc(text) to anon, authenticated;
