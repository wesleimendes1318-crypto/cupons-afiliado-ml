/* FILA DE NUVEM GRATUITA (Fase 5, 09/12/2026).
 *
 * Ordem da fila de visao, sobre a interface da Fase 3 (orcamento por rota
 * em `orcamento-llm.ts`, embeddings no caminho rapido em
 * `visao-embeddings.ts`):
 *   1. Gemini (Flash) - primeira nuvem, cota medida de 20/dia por modelo.
 *   2. Gemma - fallback que ja existe, mesma chave, cota propria.
 *   3. Reserva Groq (`qwen/qwen3.8-27b`, Preview) - SO quando ligada.
 * Depois de tudo: regra, com o selo "nao conferido por foto" (degrau 3 da
 * Fase 3). A reserva NUNCA e chamada sem chave configurada, e sem chave o
 * comportamento atual continua identico.
 *
 * A Fase 4 mediu os pilotos locais e deu NO-GO nos dois (Qwen2.5-VL-3B no
 * Samsung erra e leva 65-705 s por foto; Qwen2.5-VL-7B no notebook acerta
 * 5/6 mas nao cabe na VRAM e erra iPhone 13 vs 15). Ou seja: esta fila
 * gratuita continua sendo o VLM do site, e nao depende de modelo local.
 *
 * O QUE ESTA VIVO (verificado em 09/12/2026, com fonte e data):
 * - Gemini: VIVA. Flash (3.8, 3.6, 3, 2.5) com 5 RPM e 20 RPD por modelo,
 *   medido no projeto e confirmado por leitura independente de outubro de
 *   2026 (imisofts.com/blog/gemini-api-free-tier-limits/). A pagina oficial
 *   (ai.google.dev/gemini-api/docs/rate-limits, lida em 09/12/2026) nao
 *   imprime mais o numero por modelo e remete ao AI Studio, avisando que
 *   "specified rate limits are not guaranteed". O numero antigo de 1.500
 *   por dia que circula em guias esta desatualizado. Gemma 4: 30 RPM e
 *   14.400 por dia. Limite por projeto, nao por chave; reseta a meia-noite
 *   do Pacifico.
 * - OpenRouter, modelos `:free`: VIVO. 20 RPM e 50 RPD no total,
 *   compartilhados entre todos os modelos gratuitos, reseta a 00:00 UTC;
 *   1.000 por dia depois de US$ 10 em creditos comprados (pagamento, nao
 *   assinatura). Fonte: pagina oficial openrouter.ai/docs/use-cases/limits,
 *   atualizada em 03/12/2026, lida em 09/12/2026. NAO implementada nesta
 *   fase: decisao 7B, sem conta nova no OpenRouter por enquanto.
 * - Groq: `qwen/qwen3.8-27b` VIVO, em Preview, multimodal (visao). Plano
 *   gratuito: 30 RPM, 1.000 RPD, 8.000 TPM, 200.000 TPD. Fonte: pagina
 *   oficial console.groq.com/docs/rate-limits, lida em 09/12/2026.
 *   Maximo 3 imagens por requisicao, 2.048 tokens por imagem: pelo teto
 *   diario de tokens, o orcamento real de visao e de ~78 a 97 fotos por
 *   dia, nao 1.000. Preview nao e para producao, segundo a propria Groq:
 *   e reserva, sem depender dele. O Llama 4 Scout foi APOSENTADO em
 *   17/07/2026 (a chamada devolve 404): NUNCA usar.
 *
 * COMO LIGAR A RESERVA (so o Weslei pode fazer): criar a conta na Groq,
 * gerar uma chave e colocar `GROQ_API_KEY` nos Secrets do servidor. Sem
 * essa chave a reserva fica desligada e nada muda. Nunca criar a conta
 * nem pedir a chave por aqui: criar conta exige confirmacao por e-mail
 * do Weslei. */

import { proximaVoltaDaCota } from "@/lib/orcamento-llm";

/* Mesmo formato de parte do `conferir-produto.ts` (texto ou foto em
   base64). Definido aqui para nao criar import circular: `gerar` passa
   as partes que ja tem. */
export type ParteVisao =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } };

/* Mesmo formato de resultado do `conferir-produto.ts` (um modelo, uma
   chamada). */
export type ResultadoVisao =
  | { ok: true; texto: string; modelo: string }
  | { ok: false; status: number; erro: string; modelo?: string };

/* Reserva Groq: `qwen/qwen3.8-27b`, unico modelo com visao no nivel
   gratuito da Groq (verificado em 09/12/2026). Endpoint compativel com
   a API da OpenAI. */
export const MODELO_RESERVA_GROQ = "qwen/qwen3.8-27b";
/* Nome que aparece no veredito e no diagnostico: deixa claro que a
   resposta veio da reserva, nao do Google. */
export const NOME_RESERVA_GROQ = "groq:qwen/qwen3.8-27b";
export const URL_RESERVA_GROQ = "https://api.groq.com/openai/v1/chat/completions";
/* Maximo de imagens por requisicao na Groq (verificado em 09/12/2026).
   Pedido com mais fotos que isso NAO vai para a reserva: a Groq
   devolveria 400 e o veredito sairia sem as fotos que faltam. */
export const MAX_FOTOS_RESERVA_GROQ = 3;

/** Chave da reserva nos Secrets. Sem ela, a reserva fica DESLIGADA. */
export function chaveReservaGroq(): string | null {
  const chave = (process.env["GROQ_API_KEY"] ?? "").trim();
  return chave || null;
}

/** A reserva esta ligada? DESLIGADA por padrao (sem chave, nao existe). */
export function reservaGroqAtiva(): boolean {
  return chaveReservaGroq() !== null;
}

/* COTA DA RESERVA (mesmo padrao de `ia_cotas` do `conferir-produto.ts`):
   quando a Groq diz que a cota DIARIA acabou, o modelo sai da fila ate
   a proxima volta da cota, em memoria e no banco (para todas as
   instancias). Um 429 por minuto nao marca o dia: so um respiro curto
   em memoria (60 s), porque a proxima chamada pode passar. */
const cotaReservaAcabou = new Map<string, number>();
let cotaReservaLidaEm = 0;

async function carregarCotaReserva() {
  if (Date.now() - cotaReservaLidaEm < 60_000) return;
  cotaReservaLidaEm = Date.now();
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("ia_cotas" as never)
      .select("modelo,ate")
      .eq("modelo" as never, NOME_RESERVA_GROQ as never);
    for (const l of (data ?? []) as Array<{ modelo: string; ate: string }>) {
      const ate = Date.parse(l.ate);
      if (ate > Date.now()) cotaReservaAcabou.set(l.modelo, ate);
    }
  } catch {
    /* sem banco: fica so a memoria */
  }
}

async function marcarCotaReservaAcabou() {
  const ate = proximaVoltaDaCota();
  cotaReservaAcabou.set(NOME_RESERVA_GROQ, ate);
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("ia_cotas" as never)
      .upsert({ modelo: NOME_RESERVA_GROQ, ate: new Date(ate).toISOString() } as never);
  } catch {
    /* so memoria */
  }
}

function reservaDisponivel(): boolean {
  const ate = cotaReservaAcabou.get(NOME_RESERVA_GROQ);
  if (!ate) return true;
  if (Date.now() >= ate) {
    cotaReservaAcabou.delete(NOME_RESERVA_GROQ);
    return true;
  }
  return false;
}

/** Zera os marcadores da reserva em memoria. So para testes. */
export function limparReservaGroqEmMemoria(): void {
  cotaReservaAcabou.clear();
  cotaReservaLidaEm = 0;
}

function contarFotos(partes: readonly ParteVisao[]): number {
  return partes.filter((p) => "inline_data" in p).length;
}

/* ------------------------------------------------------------------ */
/* Conversao Gemini -> OpenAI (chat completions).                       */
/* ------------------------------------------------------------------ */

/** Converte as partes (texto + fotos em base64) para o formato de
 *  mensagem da API compativel com a OpenAI que a Groq usa. A foto vira
 *  `image_url` com data URL; o texto continua texto. */
export function partesParaChat(partes: readonly ParteVisao[]): Array<{
  type: string;
  text?: string;
  image_url?: { url: string };
}> {
  return partes.map((p) => {
    if ("inline_data" in p) {
      return {
        type: "image_url",
        image_url: {
          url: `data:${p.inline_data.mime_type};base64,${p.inline_data.data}`,
        },
      };
    }
    return { type: "text", text: p.text };
  });
}

/* ------------------------------------------------------------------ */
/* Uma chamada a reserva.                                               */
/* ------------------------------------------------------------------ */

/** Uma chamada a reserva Groq. Sem o modo JSON da Gemini: o pedido ja
 *  manda responder so JSON e quem chamou tira o bloco {} do texto, como
 *  no caminho do Gemma. Qualquer falha devolve falha, nunca excecao. */
export async function chamarReservaGroq(
  partes: readonly ParteVisao[],
  sinal: AbortSignal,
): Promise<ResultadoVisao> {
  const chave = chaveReservaGroq();
  if (!chave) return { ok: false, status: 503, erro: "GROQ_API_KEY ausente nos secrets" };
  try {
    const r = await fetch(URL_RESERVA_GROQ, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${chave}`,
      },
      body: JSON.stringify({
        model: MODELO_RESERVA_GROQ,
        messages: [{ role: "user", content: partesParaChat(partes) }],
        temperature: 0,
      }),
      signal: sinal,
    });
    const j = (await r.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string | null } }>;
      error?: { message?: string; code?: string };
    } | null;
    if (r.ok) {
      const texto = (j?.choices?.[0]?.message?.content ?? "").trim();
      return texto
        ? { ok: true, texto, modelo: NOME_RESERVA_GROQ }
        : { ok: false, status: 502, erro: "resposta vazia", modelo: NOME_RESERVA_GROQ };
    }
    const mensagem = String(j?.error?.message ?? "").slice(0, 160);
    if (r.status === 429) {
      /* Cota diaria: a mensagem fala em "per day" (por dia). Cota por
         minuto: so um respiro curto, sem marcar o dia. */
      if (/per day|daily/i.test(mensagem)) void marcarCotaReservaAcabou();
      else cotaReservaAcabou.set(NOME_RESERVA_GROQ, Date.now() + 60_000);
      return { ok: false, status: 429, erro: mensagem || "cota esgotada", modelo: NOME_RESERVA_GROQ };
    }
    return {
      ok: false,
      status: r.status,
      erro: mensagem || `erro ${r.status}`,
      modelo: NOME_RESERVA_GROQ,
    };
  } catch (e) {
    return {
      ok: false,
      status: 504,
      erro: String((e as Error)?.message ?? e).slice(0, 100),
      modelo: NOME_RESERVA_GROQ,
    };
  }
}

/** Tenta a reserva Groq dentro do prazo dado (ms). Devolve null quando
 *  a reserva nao deve ser chamada: desligada (sem chave), sem cota, ou
 *  pedido com mais fotos que o limite da Groq (3). Quem chamou usa o
 *  resultado quando ok, e a falha original quando nao ha reserva. */
export async function tentarReservaGroq(
  partes: readonly ParteVisao[],
  prazoMs: number,
): Promise<ResultadoVisao | null> {
  if (!reservaGroqAtiva()) return null;
  if (contarFotos(partes) > MAX_FOTOS_RESERVA_GROQ) return null;
  await carregarCotaReserva();
  if (!reservaDisponivel()) return null;
  if (prazoMs <= 0) return null;
  return chamarReservaGroq(partes, AbortSignal.timeout(prazoMs));
}
