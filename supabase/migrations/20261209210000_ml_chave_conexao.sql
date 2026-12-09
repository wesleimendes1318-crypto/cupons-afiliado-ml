-- Chave de conexao do Mercado Livre (09/12/2026): a rota
-- /api/public/ml-conectar exige ?chave= igual a
-- sinc_config.ml_chave_conexao, e essa chave nunca foi criada em lugar
-- nenhum — o link nu sempre devolvia 403 "Chave de conexao invalida".
-- Semente aqui (defesa em profundidade); o /admin tambem garante a chave
-- quando o fundador pede o link (src/lib/ml-conexao-admin.ts). O valor
-- nunca sai do servidor: so a URL completa, aberta pelo fundador.
INSERT INTO public.sinc_config (chave, valor)
VALUES ('ml_chave_conexao', md5(random()::text || clock_timestamp()::text) || md5(clock_timestamp()::text || random()::text))
ON CONFLICT (chave) DO NOTHING;
