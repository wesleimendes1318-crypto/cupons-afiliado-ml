/* CONEXÃO DO MERCADO LIVRE (09/12/2026): partes puras, sem servidor.
   A rota /api/public/ml-conectar exige ?chave= igual a
   sinc_config.ml_chave_conexao. A chave é garantida pela server function
   (src/lib/ml-conexao-admin.ts) e semeada pela migration
   20261209210000_ml_chave_conexao.sql. */

export const URL_CONECTAR_ML = "https://melhorescolha.io/api/public/ml-conectar";

/** Chave de conexão válida: string com 16+ caracteres. */
export function chaveConexaoValida(v: unknown): boolean {
  return typeof v === "string" && v.trim().length >= 16;
}

/** URL que o fundador abre (logado no Mercado Livre) para autorizar o app. */
export function urlConexaoMl(chave: string): string {
  return `${URL_CONECTAR_ML}?chave=${encodeURIComponent(chave)}`;
}

/** Token de usuário do ML guardado e ainda válido (a conta está conectada). */
export function tokenMlValido(cfg: {
  ml_access_token?: string | null;
  ml_token_ate?: string | null;
}): boolean {
  if (!cfg.ml_access_token) return false;
  const ate = Number(cfg.ml_token_ate ?? 0);
  return Number.isFinite(ate) && ate > 0 && Date.now() < ate;
}
