/* GARIMPO PROATIVO — MELHOR OPÇÃO DO DIA POR CATEGORIA (Fase 6, decisão
   3A, 09/12/2026). Uma vez por dia, por categoria, o site re-compara os
   produtos mais procurados que JÁ TÊM comparação pronta (produtos_vistos,
   com a categoria e a procura de em_alta_catalogo e o preço fresco do
   acervo_ofertas) e publica a melhor opção do dia, com o MESMO portão do
   garimpo-v6 e o MESMO veredito do placar (src/lib/placar-garimpo.ts).
   Regras puras (testes em tests/garimpo-proativo.test.ts), sem rede:
   - só o mesmo produto mais barato em outra loja ("mesmo") ou o próprio
     anúncio já no menor preço contra pelo menos 2 lojas ("menor");
     parecido/alternativa NÃO entra aqui (precisaria de "o que muda" e de
     qualidade, que a linha guardada não traz);
   - a economia anunciada é no CUSTO TOTAL e é um PISO garantido: a melhor
     oferta tem frete grátis confirmado (total = preço dela) e o total do
     anúncio comparado é pelo menos o preço dele (se o frete dele também
     é grátis, o piso é exato). Nunca maior do que a real (Fase 1);
   - desconto real na régua única (R$ 30, ou R$ 10 e 20% para produto
     barato); a exceção de barato só vale quando o total do comparado é
     conhecido (frete grátis), senão só a régua de R$ 30;
   - link de afiliado do Weslei (meli.la) da oferta publicada; frete
     grátis CONFIRMADO; comparação feita nas últimas 3 h; sem importados
     (acervo), sem falsos, sem preço impossível (menos da metade do
     comparado) nem muito abaixo da mediana das lojas (salvo loja oficial
     no caso "menor", quando a oferta É o anúncio);
   - nota: a régua do canal (4,5 ou mais com 5 ou mais avaliações; sem
     nota lida, só loja oficial), lida em avaliacoes_ofertas pela chave e
     pelo link da oferta publicada. O selo de loja oficial guardado
     descreve o anúncio/produto no acervo ou em_alta: no caso "menor" ele
     é da própria oferta; no caso "mesmo" ele só vale como fallback de
     "sem nota" (a loja da melhor oferta não fica guardada).
   Nada inventado: sem comparação pronta e fresca, sem candidato; sem
   candidato válido na categoria, o job termina sem publicar nada. */
import { ehLinkDeAfiliado } from "@/lib/afiliado";
import { pareceFalso } from "@/lib/falsificado";
import { descontoReal } from "@/lib/regra-economia";
import { precoImpossivel, precoMuitoAbaixo } from "@/lib/preco-suspeito";
import { menorPrecoVale } from "@/lib/menor-preco";
import { aprovadaParaCanal } from "@/lib/qualidade-avaliacao";
import {
  vereditoDoGarimpo,
  type EstadoPlayer,
  type OfertaPlacar,
  type Veredito,
} from "@/lib/placar-garimpo";

/** Comparação pronta há no máximo 3 h, como no garimpo reativo. */
export const FRESCO_MS = 3 * 3600_000;
/** Cada achado, 1 vez em 7 dias, como no garimpo reativo. */
export const DIAS_SEM_REPETIR = 7;
/** Teto de publicações por chamada (o reativo publica até 2). */
export const MAX_PUBLICACOES_POR_CHAMADA = 4;

export const CRITERIOS_PROATIVO =
  "garimpo-proativo-v1 (09/12): melhor opcao do dia por categoria, 1x/dia/categoria, >= R$ 30 ou (>= R$ 10 e >= 20%) no custo total, meli.la, frete gratis confirmado, comparacao <= 3 h, sem preco < 70% da mediana das lojas, nota >= 4,5 com >= 5 avaliacoes (sem nota: so loja oficial)";

export type NotaLida = { nota: number; total: number } | null;

/** Um produto com comparação pronta, já juntado de produtos_vistos (a
    comparação), em_alta_catalogo (categoria e procura) e acervo_ofertas
    (importado e preço fresco). */
export type CandidatoProativo = {
  produto: string;
  categoria: string;
  titulo: string;
  imagem: string | null;
  /** Preço do anúncio comparado. */
  preco: number | null;
  /** Frete do anúncio comparado (null: desconhecido). */
  freteGratis: boolean | null;
  /** Link de afiliado do anúncio comparado. */
  link: string | null;
  loja: string | null;
  melhorPreco: number | null;
  melhorLink: string | null;
  melhorLoja: string | null;
  melhorFreteGratis: boolean | null;
  segundaPreco: number | null;
  lojasMaisCaras: number | null;
  economia: number | null;
  vistoEm: string | null;
  vezes: number;
  /** Posição em em_alta (procura); null quando fora da lista. */
  posicao: number | null;
  /** Do acervo, quando o produto está lá; sem acervo, desconhecido. */
  internacional: boolean;
  /** Selo de loja oficial do anúncio/produto (acervo ou em_alta). */
  lojaOficial: boolean;
  /** Nota lida da OFERTA que seria publicada (avaliacoes_ofertas). */
  nota: NotaLida;
};

type Bruto = Pick<
  CandidatoProativo,
  | "preco"
  | "freteGratis"
  | "link"
  | "melhorPreco"
  | "melhorLink"
  | "melhorFreteGratis"
  | "segundaPreco"
  | "lojasMaisCaras"
>;

/** O MLB do endereço do produto (/p/MLB...). */
export function produtoDaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return /\/p\/(MLB\d+)/.exec(url)?.[1] ?? null;
}

/** "mesmo": outro anúncio mais barato do mesmo produto, com link de
    afiliado. "menor": o próprio anúncio já é o mais barato, com pelo
    menos 2 lojas mais caras e link de afiliado. null: sem vantagem que
    possa ir ao canal. */
export function tipoDoCandidato(c: Bruto): "mesmo" | "menor" | null {
  if (c.preco == null || !(c.preco > 0)) return null;
  if (c.melhorPreco != null && c.melhorPreco < c.preco - 0.5)
    return ehLinkDeAfiliado(c.melhorLink) ? "mesmo" : null;
  if (
    menorPrecoVale({
      preco: c.preco,
      segunda_preco: c.segundaPreco,
      lojas_mais_caras: c.lojasMaisCaras,
    }) &&
    ehLinkDeAfiliado(c.link) &&
    c.freteGratis === true
  )
    return "menor";
  return null;
}

const arredondar = (v: number) => Math.round(v * 100) / 100;

/** Economia no CUSTO TOTAL (piso garantido, nunca maior do que a real):
    "mesmo" usa o preço do comparado menos o total da melhor oferta
    (frete grátis); "menor" usa a 2ª loja menos o total do próprio anúncio
    (frete grátis). null quando o total da oferta não é conhecido. */
export function economiaNoTotal(
  c: CandidatoProativo,
  tipo: "mesmo" | "menor",
): number | null {
  if (c.preco == null) return null;
  if (tipo === "mesmo") {
    if (c.melhorPreco == null || c.melhorFreteGratis !== true) return null;
    return arredondar(c.preco - c.melhorPreco);
  }
  if (c.segundaPreco == null) return null;
  return arredondar(c.segundaPreco - c.preco);
}

/** Por que o candidato NÃO vai ao canal (null: passa em todos os
    portões). Um motivo por vez, na ordem do garimpo-v6. */
export function motivoDeRecusa(c: CandidatoProativo, agoraMs = Date.now()): string | null {
  const tipo = tipoDoCandidato(c);
  if (!tipo) return "sem vantagem publicavel (sem melhor preco com afiliado nem menor preco comprovado)";
  if (!c.titulo?.trim()) return "sem titulo";
  if (pareceFalso(c.titulo)) return "parece falso";
  if (c.internacional) return "importado";
  /* FRETE GRÁTIS CONFIRMADO (05/10): frete desconhecido não é grátis. */
  if (tipo === "mesmo" && c.melhorFreteGratis !== true)
    return "frete da melhor oferta nao confirmado como gratis";
  /* OFERTA CONFERIDA NA HORA: comparação feita nas últimas 3 h. */
  const visto = c.vistoEm ? Date.parse(c.vistoEm) : NaN;
  if (!Number.isFinite(visto) || agoraMs - visto > FRESCO_MS)
    return "comparacao velha (mais de 3 h)";
  /* PREÇO IMPOSSÍVEL (27/11): menos da metade do comparado nunca é o
     mesmo produto. */
  if (tipo === "mesmo" && c.melhorPreco != null && precoImpossivel(c.melhorPreco, c.preco))
    return "preco impossivel (menos da metade do comparado)";
  /* PREÇO MUITO ABAIXO DA MEDIANA (09/10): com 3 preços do mesmo
     produto, abaixo de 70% da mediana não vai ao canal. No caso
     "menor" não há 3 preços (só o anúncio e a 2ª loja), então a régua
     não se aplica; no caso "mesmo", a exceção de loja oficial não vale
     aqui porque o selo guardado é do anúncio/produto, não da loja da
     melhor oferta. */
  if (
    tipo === "mesmo" &&
    c.melhorPreco != null &&
    c.segundaPreco != null &&
    precoMuitoAbaixo(c.melhorPreco, [c.preco!, c.melhorPreco, c.segundaPreco])
  )
    return "preco muito abaixo da mediana das lojas";
  /* DESCONTO REAL NO CUSTO TOTAL (régua única): a exceção de produto
     barato só vale com o total do comparado conhecido (frete grátis);
     sem ele, só a régua de R$ 30. */
  const economia = economiaNoTotal(c, tipo);
  const baseTotal = c.freteGratis === true ? c.preco : null;
  if (!descontoReal(economia, baseTotal)) return "sem desconto real no custo total";
  /* QUALIDADE PRIMEIRO (18/10): nota 4,5 ou mais com 5 ou mais
     avaliações; sem nota lida, só loja oficial. */
  if (!aprovadaParaCanal(c.nota, c.lojaOficial)) return "sem nota boa e sem loja oficial";
  return null;
}

export type EscolhaProativa = {
  categoria: string;
  candidato: CandidatoProativo;
  tipo: "mesmo" | "menor";
  economiaTotal: number;
};

/** Desempate entre economias iguais no total: mais procurado primeiro
    (menor posição em em_alta), depois mais comparado, depois menor
    preço. */
function desempate(a: CandidatoProativo, b: CandidatoProativo): number {
  const pa = a.posicao ?? Number.POSITIVE_INFINITY;
  const pb = b.posicao ?? Number.POSITIVE_INFINITY;
  if (pa !== pb) return pa - pb;
  if (a.vezes !== b.vezes) return b.vezes - a.vezes;
  return (a.preco ?? 0) - (b.preco ?? 0);
}

/** A melhor opção do dia de cada categoria: o candidato aprovado com a
    maior economia no custo total. Sem candidato válido, a categoria não
    aparece (nada é inventado). */
export function melhorOpcaoDoDia(
  candidatos: CandidatoProativo[],
  agoraMs = Date.now(),
): EscolhaProativa[] {
  const porCategoria = new Map<string, EscolhaProativa>();
  for (const c of candidatos) {
    if (!c.categoria?.trim()) continue;
    if (motivoDeRecusa(c, agoraMs)) continue;
    const tipo = tipoDoCandidato(c)!;
    const economiaTotal = economiaNoTotal(c, tipo)!;
    const atual = porCategoria.get(c.categoria);
    if (
      !atual ||
      economiaTotal > atual.economiaTotal ||
      (economiaTotal === atual.economiaTotal && desempate(c, atual.candidato) < 0)
    )
      porCategoria.set(c.categoria, { categoria: c.categoria, candidato: c, tipo, economiaTotal });
  }
  return [...porCategoria.values()].sort((a, b) => a.categoria.localeCompare(b.categoria, "pt-BR"));
}

/** O estado do placar da escolha, para o veredito sair pelo mesmo
    caminho do garimpo atual (vereditoDoGarimpo, custo total). */
export function estadoDoPlacar(c: CandidatoProativo, tipo: "mesmo" | "menor"): EstadoPlayer {
  const preco = tipo === "mesmo" ? c.melhorPreco! : c.preco!;
  const link = tipo === "mesmo" ? c.melhorLink! : c.link!;
  const melhor: OfertaPlacar = {
    player: "mercadolivre",
    id: link,
    relacao: "mesmo",
    preco,
    freteGratis: true,
    custoFrete: 0,
    total: preco,
    titulo: c.titulo,
    imagem: c.imagem,
    link,
    qualidade: null,
    muda: null,
    prime: false,
  };
  return { player: "mercadolivre", status: "pronto", melhor, lidas: null, conferidas: null, conferiu: true };
}

/** A referência do veredito: o preço do anúncio comparado ("mesmo") ou
    o da 2ª loja mais barata ("menor"). */
export function referenciaDoCandidato(c: CandidatoProativo, tipo: "mesmo" | "menor"): number {
  return tipo === "mesmo" ? c.preco! : c.segundaPreco!;
}

/** O veredito da escolha, pelo placar do garimpo ("Economize R$ X no
    total no Mercado Livre!"). */
export function vereditoProativo(c: CandidatoProativo, tipo: "mesmo" | "menor"): Veredito {
  return vereditoDoGarimpo(referenciaDoCandidato(c, tipo), [estadoDoPlacar(c, tipo)]);
}

/** Chave da publicação no canal (canal_publicacoes): o prefixo
    "proativo:" separa do garimpo reativo. */
export function chaveProativa(categoria: string, produto: string, link: string): string {
  return `proativo:${categoria}:${produto}|${link}`;
}

/** Início do dia de hoje em São Paulo, em ISO (meia-noite -03:00). */
export function inicioDoDiaEmSaoPaulo(agoraMs = Date.now()): string {
  const sp = new Date(agoraMs - 3 * 3600_000);
  return new Date(
    Date.UTC(sp.getUTCFullYear(), sp.getUTCMonth(), sp.getUTCDate(), 3, 0, 0, 0),
  ).toISOString();
}

/** A categoria já foi publicada hoje? (chaves do canal de hoje). */
export function jaPublicadoHoje(chavesHoje: string[], categoria: string): boolean {
  return chavesHoje.some((ch) => ch.startsWith(`proativo:${categoria}:`));
}

/** O produto já foi publicado nos últimos 7 dias? (chaves do canal da
    semana, qualquer categoria). */
export function produtoPublicadoNaSemana(chavesSemana: string[], produto: string): boolean {
  return chavesSemana.some(
    (ch) => ch.startsWith("proativo:") && ch.includes(`:${produto}|`),
  );
}
