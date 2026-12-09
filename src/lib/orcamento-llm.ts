/* ORCAMENTO DIARIO DE LLM POR ROTA (Fase 3, 09/12/2026).
 *
 * O problema: a cota gratuita do Gemini (20/dia por modelo, medida no ar)
 * esgota em poucas consultas, e uma rota sozinha podia comer a cota inteira
 * antes das outras. A resposta nao e "mais modelo": e um teto por rota, com
 * queda automatica para a resposta calculada quando o teto bate.
 *
 * Como funciona (mesmo padrao de `ia-reserva.ts` / `conferir-produto.ts`):
 * - cada rota tem um teto diario de CHAMADAS de modelo (1 uso = 1 chamada
 *   ao Gemini/Gemma; lotes de uma mesma conferencia contam chamada por
 *   chamada, porque e isso que a cota gratuita cobra);
 * - o contador do dia vive em memoria e, quando o teto bate, a rota e
 *   marcada como esgotada na tabela `ia_cotas` (modelo `rota:<nome>`, ate a
 *   proxima volta da cota), para valer em todas as instancias do servidor;
 * - sem cota, quem chama o modelo NAO chama: devolve falha 429 e quem
 *   chamou responde com a resposta calculada (regra/dados, sem modelo).
 *
 * O que o teto NAO conta: os motores de chaves proprias (Cheaper Inference
 * e GPT, em `cheaper-inference.ts` e `gpt.ts`) nao disputam a cota gratuita
 * do Gemini, entao nao entram neste orcamento. O teto protege a cota
 * gratuita compartilhada; a cota por modelo (`ia_cotas`, em
 * `conferir-produto.ts`) continua sendo o teto duro por baixo.
 *
 * Sem banco, sem secrets novos, sem pagamento: so memoria + a tabela
 * `ia_cotas` que ja existe ({modelo, ate}). */

export type RotaOrcamento =
  | "conferir-foto"
  | "ajudar-escolher"
  | "recomendar"
  | "comparar"
  | "gerar-texto"
  | "classificar"
  | "assistente-busca"
  | "busca-guiada"
  | "busca-foto"
  | "telegram-conversa"
  | "amigo-secreto-interpretar"
  | "amigo-secreto-sugerir";

/* Teto diario de chamadas de modelo por rota. Valores conservadores: a
   conferencia por foto e a rota que mais gasta (ate 5 chamadas por
   conferencia: lotes + segunda opiniao), por isso o teto maior; as outras
   fazem 1 chamada por pedido. A soma dos tetos passa de 20 porque a fila
   tem varios modelos (flash-lite, flash, Gemma) e a cota por modelo
   continua valendo por baixo. */
export const ORCAMENTO_ROTAS: Record<RotaOrcamento, { tetoDia: number; descricao: string }> = {
  "conferir-foto": { tetoDia: 40, descricao: "conferencia do mesmo produto pela foto" },
  "ajudar-escolher": { tetoDia: 8, descricao: "explicacao do consultor (Me ajude a escolher)" },
  recomendar: { tetoDia: 8, descricao: "recomendacao de cupons" },
  comparar: { tetoDia: 8, descricao: "comparacao de cupons" },
  "gerar-texto": { tetoDia: 8, descricao: "mensagem de venda do cupom" },
  classificar: { tetoDia: 4, descricao: "classificacao de lojas em categorias" },
  "assistente-busca": { tetoDia: 8, descricao: "assistente de busca" },
  "busca-guiada": { tetoDia: 8, descricao: "interpretacao da busca por texto" },
  "busca-foto": { tetoDia: 8, descricao: "identificacao do produto pela foto" },
  "telegram-conversa": { tetoDia: 8, descricao: "resposta do bot no Telegram" },
  "amigo-secreto-interpretar": { tetoDia: 8, descricao: "leitura da lista de amigo secreto" },
  "amigo-secreto-sugerir": { tetoDia: 8, descricao: "sugestao de termos de presente" },
};

/* Mesma volta da cota dos modelos (meia-noite do Pacifico = 08:00 UTC). */
export function proximaVoltaDaCota(): number {
  const d = new Date();
  const volta = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8, 0, 0);
  return volta > Date.now() ? volta : volta + 86_400_000;
}

function diaDeHoje(): string {
  return new Date().toISOString().slice(0, 10);
}

/* Contador do dia em memoria (por instancia) + marcador no banco. */
const usadoHoje = new Map<RotaOrcamento, { dia: string; usado: number }>();
const rotasEsgotadas = new Map<RotaOrcamento, number>();

function prefixoRota(rota: RotaOrcamento): string {
  return `rota:${rota}`;
}

let marcadoresLidosEm = 0;
async function carregarMarcadoresDeRota() {
  if (Date.now() - marcadoresLidosEm < 60_000) return;
  marcadoresLidosEm = Date.now();
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("ia_cotas" as never)
      .select("modelo,ate")
      .gt("ate" as never, new Date().toISOString() as never);
    for (const l of (data ?? []) as Array<{ modelo: string; ate: string }>) {
      if (!l.modelo.startsWith("rota:")) continue;
      const rota = l.modelo.slice("rota:".length) as RotaOrcamento;
      if (rota in ORCAMENTO_ROTAS) rotasEsgotadas.set(rota, Date.parse(l.ate));
    }
  } catch {
    /* sem banco: fica so a memoria */
  }
}

export async function marcarRotaEsgotada(rota: RotaOrcamento): Promise<void> {
  const ate = proximaVoltaDaCota();
  rotasEsgotadas.set(rota, ate);
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("ia_cotas" as never)
      .upsert({ modelo: prefixoRota(rota), ate: new Date(ate).toISOString() } as never);
  } catch {
    /* so memoria */
  }
}

function rotaEsgotadaNaMemoria(rota: RotaOrcamento): boolean {
  const ate = rotasEsgotadas.get(rota);
  if (!ate) return false;
  if (Date.now() >= ate) {
    rotasEsgotadas.delete(rota);
    return false;
  }
  return true;
}

function usosHoje(rota: RotaOrcamento): number {
  const hoje = diaDeHoje();
  const reg = usadoHoje.get(rota);
  if (!reg || reg.dia !== hoje) {
    usadoHoje.set(rota, { dia: hoje, usado: 0 });
    return 0;
  }
  return reg.usado;
}

/** A rota ainda tem cota hoje? Sem banco, vale so o contador em memoria. */
export async function temCota(rota: RotaOrcamento): Promise<boolean> {
  await carregarMarcadoresDeRota();
  if (rotaEsgotadaNaMemoria(rota)) return false;
  return usosHoje(rota) < ORCAMENTO_ROTAS[rota].tetoDia;
}

/** Registra 1 chamada de modelo da rota. No teto, marca a rota como
 *  esgotada ate a proxima volta da cota. */
export async function registrarUso(rota: RotaOrcamento): Promise<void> {
  const hoje = diaDeHoje();
  const reg = usadoHoje.get(rota);
  const usado = reg && reg.dia === hoje ? reg.usado + 1 : 1;
  usadoHoje.set(rota, { dia: hoje, usado });
  if (usado >= ORCAMENTO_ROTAS[rota].tetoDia) await marcarRotaEsgotada(rota);
}

/** Quantas chamadas a rota ja gastou hoje (memoria desta instancia). */
export function usosDaRotaHoje(rota: RotaOrcamento): number {
  return usosHoje(rota);
}

/** Zera os contadores e marcadores em memoria. So para testes: em
 *  producao a cota so volta na proxima volta (08:00 UTC). */
export function limparOrcamentoEmMemoria(): void {
  usadoHoje.clear();
  rotasEsgotadas.clear();
  marcadoresLidosEm = 0;
}
