/* CONEXÃO DO MERCADO LIVRE (09/12/2026, Weslei: "Chave de conexao invalida"
   ao abrir /api/public/ml-conectar direto).

   A rota /api/public/ml-conectar exige ?chave= igual a
   sinc_config.ml_chave_conexao, e essa chave nunca foi criada em lugar
   nenhum: nenhuma migration, script ou UI a definia. O link nu, portanto,
   sempre devolve 403. O caminho certo é este: o fundador, logado no /admin,
   pede o link aqui; a função garante a chave no banco (gera uma se não
   houver) e devolve a URL completa. A chave nunca sai do servidor, só a
   URL com ela — aberta pelo próprio fundador no navegador dele, logado no
   Mercado Livre. Sem ela exposta em chat ou relatório. */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { gravarConfig, lerConfig, temCredencialMl } from "@/lib/ml-api";
import { chaveConexaoValida, tokenMlValido, urlConexaoMl } from "@/lib/ml-conexao";

/**
 * Link de conexão do Mercado Livre, só para o fundador. Garante a chave de
 * conexão no banco e diz se a conta já está conectada (token de usuário
 * válido). "negado": a conta não é a do fundador. "sem_credencial": faltam
 * ML_CLIENT_ID e ML_CLIENT_SECRET nos Secrets do Lovable.
 */
export const linkConexaoMl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("painel_fundador" as never, {
      p_dias: 1,
    } as never);
    if (error || !data) return { erro: "negado" as const };
    if (!temCredencialMl()) return { erro: "sem_credencial" as const };
    const cfg = await lerConfig(["ml_chave_conexao", "ml_access_token", "ml_token_ate"]);
    let chave = cfg["ml_chave_conexao"] ?? "";
    if (!chaveConexaoValida(chave)) {
      chave = crypto.randomUUID();
      await gravarConfig({ ml_chave_conexao: chave });
    }
    return { url: urlConexaoMl(chave), conectado: tokenMlValido(cfg) };
  });
