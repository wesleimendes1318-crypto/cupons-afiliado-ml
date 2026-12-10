/* EMBEDDINGS DE IMAGEM NO CAMINHO RAPIDO (Fase 3, 09/12/2026).
 *
 * Desenho do plano (secao 5.2): cascata em tres degraus para conferir se
 * duas fotos mostram o mesmo produto, sem gastar a cota gratuita do VLM
 * (Gemini) em todo candidato.
 *
 *   Degrau 1, caminho rapido: embedding da foto (CLIP ViT-B/32, primeira
 *   escolha, ou SigLIP-B/16) + similaridade de cosseno. Similaridade muito
 *   alta decide "mesmo produto" sozinho; muito baixa decide "produto
 *   diferente" sozinho; so a faixa do meio (duvida) vai para o degrau 2.
 *   Degrau 2, VLM: so os casos duvidosos chegam ao Gemini/Gemma.
 *   Degrau 3, regra: sem modelo (cota esgotada, provedor fora do ar), o
 *   candidato fica como "parecido" com o selo "nao conferido por foto".
 *
 * O QUE E REAL NESTE ARQUIVO E O QUE E INTERFACE (Fase 4):
 * - REAL: a interface do provedor, a similaridade de cosseno, a
 *   classificacao em igual/duvida/diferente, o cache por hash da imagem e
 *   a ligacao com a conferencia (em `conferir-produto.ts`).
 * - INTERFACE A ESPERA DA FASE 4: o provedor local em si. Ele fala com um
 *   Ollama pela API `/api/embed`, configurado por variavel de ambiente, e
 *   fica DESLIGADO por padrao: sem `VISAO_EMBEDDINGS_URL` configurado, o
 *   comportamento atual (Gemini gratuito) continua identico. Nenhum modelo
 *   foi instalado aqui, nenhum peso foi baixado e nada depende de servico
 *   pago. O formato exato da resposta do endpoint e os limiares so ficam
 *   validados quando o modelo estiver instalado e rodando o benchmark da
 *   Fase 4.
 *
 * LIMIARES (nao chutados as cegas, mas NAO calibrados ainda): os valores
 * iniciais sao conservadores de proposito ÔÇö a faixa de "igual" e estreita
 * (so foto quase identica decide sozinha) e a de "diferente" tambem, para
 * que a duvida caia no VLM em vez de virar veredito errado. A calibracao
 * real depende do benchmark da Fase 4 com os pares de fotos que o site ja
 * tem (iguais e diferentes, com veredito registrado). Um limiar errado e
 * pior que nenhum limiar: ele transforma palpite em veredito. */

/* CLIP ViT-B/32 (primeira escolha do plano; MIT, ~88 MB em int8) ou
   SigLIP-B/16 (alternativa na mesma classe de tamanho). O nome do modelo
   e o que esta instalado no Ollama; o padrao so vale quando o provedor
   estiver configurado. */
export const MODELO_EMBEDDING_PADRAO = "clip-vit-b32";

/* Limiares iniciais CONSERVADORES, a calibrar no benchmark da Fase 4.
   Similaridade de cosseno entre -1 e 1. */
export const LIMIAR_EMBEDDING_IGUAL = 0.92;
export const LIMIAR_EMBEDDING_DIFERENTE = 0.55;

export type DecisaoEmbedding = "igual" | "duvida" | "diferente";

/** Classifica a similaridade de cosseno nas tres faixas da cascata. */
export function classificarSimilaridade(similaridade: number): DecisaoEmbedding {
  if (similaridade >= LIMIAR_EMBEDDING_IGUAL) return "igual";
  if (similaridade <= LIMIAR_EMBEDDING_DIFERENTE) return "diferente";
  return "duvida";
}

/** Similaridade de cosseno entre dois vetores. 1 = identicos, 0 = sem
 *  relacao, -1 = opostos. Vetor vazio ou de tamanhos diferentes: 0. */
export function similaridadeCosseno(a: readonly number[], b: readonly number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let produto = 0;
  let normaA = 0;
  let normaB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] as number;
    const y = b[i] as number;
    produto += x * y;
    normaA += x * x;
    normaB += y * y;
  }
  if (normaA === 0 || normaB === 0) return 0;
  return produto / (Math.sqrt(normaA) * Math.sqrt(normaB));
}

export type ProvedorEmbeddings = {
  nome: string;
  modelo: string;
  /** Vetor por imagem, na mesma ordem da entrada; null quando a imagem
   *  nao pode ser embutida. A entrada e base64 (jpeg/png) sem prefixo. */
  embutir(imagensBase64: string[]): Promise<Array<readonly number[] | null>>;
};

/* ------------------------------------------------------------------ */
/* Provedor local: Ollama com um modelo de embedding de imagem.        */
/* ------------------------------------------------------------------ */

/** Base do Ollama (ex.: `http://100.x.x.x:11434` na Tailscale). Sem
 *  essa variavel o provedor fica desligado e nada muda no site. */
export function urlEmbeddingsLocal(): string | null {
  const url = (process.env["VISAO_EMBEDDINGS_URL"] ?? process.env["OLLAMA_EMBEDDINGS_URL"] ?? "").trim();
  return url || null;
}

export function modeloEmbeddingsLocal(): string {
  return (process.env["VISAO_EMBEDDINGS_MODELO"] ?? "").trim() || MODELO_EMBEDDING_PADRAO;
}

/** O provedor local esta configurado? DESLIGADO por padrao. */
export function provedorEmbeddingsAtivo(): boolean {
  return urlEmbeddingsLocal() !== null;
}

/** Cliente Ollama (`POST /api/embed`, contrato do Ollama). Qualquer
 *  falha (fora do ar, modelo ausente, resposta invalida) devolve null
 *  por imagem, e quem chamou cai para o VLM ÔÇö nunca derruba a consulta. */
export class ProvedorOllamaEmbeddings implements ProvedorEmbeddings {
  readonly nome = "ollama-local";
  readonly modelo: string;
  private readonly base: string;

  constructor(base?: string, modelo?: string) {
    this.base = (base ?? urlEmbeddingsLocal() ?? "").replace(/\/$/, "");
    this.modelo = modelo ?? modeloEmbeddingsLocal();
  }

  async embutir(imagensBase64: string[]): Promise<Array<readonly number[] | null>> {
    if (!this.base || !imagensBase64.length) return imagensBase64.map(() => null);
    try {
      const r = await fetch(`${this.base}/api/embed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: this.modelo, input: imagensBase64 }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) return imagensBase64.map(() => null);
      const j = (await r.json().catch(() => null)) as { embeddings?: unknown } | null;
      const vetores = j?.embeddings;
      if (!Array.isArray(vetores)) return imagensBase64.map(() => null);
      return imagensBase64.map((_, i) => {
        const v = vetores[i];
        return Array.isArray(v) && v.every((n) => typeof n === "number")
          ? (v as number[])
          : null;
      });
    } catch {
      return imagensBase64.map(() => null);
    }
  }
}

/** O provedor configurado, ou null quando desligado (padrao). */
export function provedorEmbeddingsPadrao(): ProvedorEmbeddings | null {
  return provedorEmbeddingsAtivo() ? new ProvedorOllamaEmbeddings() : null;
}

/* ------------------------------------------------------------------ */
/* Cache: o embedding de cada foto e calculado uma vez e guardado por   */
/* hash da URL da imagem. A foto de referencia e embutida uma vez e     */
/* reutilizada para todos os candidatos. Em memoria nesta fase (o       */
/* processo do servidor); o cache persistente e trabalho da Fase 4.     */
/* ------------------------------------------------------------------ */

/* Hash curto e determinístico da URL, sem depender de node:crypto: este
   módulo é importado também no cliente (via conferir-produto) e o
   navegador não tem node:crypto — o import estático quebrava o dev
   server e o carregamento da busca. A chave é só um identificador de
   cache em memória (não persiste entre reinícios), então o algoritmo
   pode ser simples, desde que estável para a mesma URL. */
function hashCurto(texto: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

const cacheEmbeddings = new Map<string, readonly number[]>();

export function chaveCacheEmbedding(urlImagem: string): string {
  return hashCurto(urlImagem);
}

/** Embute uma foto (base64) usando o cache quando a chave ja existe. */
export async function embutirComCache(
  provedor: ProvedorEmbeddings,
  base64: string,
  chaveCache: string,
): Promise<readonly number[] | null> {
  const guardado = cacheEmbeddings.get(chaveCache);
  if (guardado) return guardado;
  const [vetor] = await provedor.embutir([base64]);
  if (vetor) cacheEmbeddings.set(chaveCache, vetor);
  return vetor ?? null;
}

/** Compara duas fotos pelo embedding. Devolve null quando o provedor
 *  nao respondeu para alguma das duas (quem chamou cai para o VLM). */
export async function compararFotosPorEmbedding(
  provedor: ProvedorEmbeddings,
  original: { base64: string; chaveCache: string },
  candidato: { base64: string; chaveCache: string },
): Promise<{ similaridade: number; decisao: DecisaoEmbedding } | null> {
  const [vetorOriginal, vetorCandidato] = await Promise.all([
    embutirComCache(provedor, original.base64, original.chaveCache),
    embutirComCache(provedor, candidato.base64, candidato.chaveCache),
  ]);
  if (!vetorOriginal || !vetorCandidato) return null;
  const similaridade = similaridadeCosseno(vetorOriginal, vetorCandidato);
  return { similaridade, decisao: classificarSimilaridade(similaridade) };
}

/** Zera o cache em memoria. So para testes. */
export function limparCacheEmbeddings(): void {
  cacheEmbeddings.clear();
}
