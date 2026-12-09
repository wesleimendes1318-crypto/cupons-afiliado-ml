/* RANKING DAS VITRINES DA HOME (Weslei, 27/10: "hierarquia comercial").
   Pontuação pura e determinística, só com o que o banco tem: nota e total
   lidos na página do anúncio, economia do mesmo produto contra outra loja
   (com frete grátis confirmado), frete grátis, origem na lista oficial e
   loja oficial. Campo ausente não pontua (nada é presumido). Máximo 1,0:
   confiança 0,35 (nota até 0,25 + 0,10 com 50+ avaliações) + economia
   0,30 (no custo total, contra outra loja com frete grátis confirmado)
   + procura 0,15 (vendidos 0,15, tendência 0,12, resto 0,07) + frete
   grátis 0,05 + loja oficial 0,15. Economia acima de procura (09/12):
   produto muito vendido e caro não lidera sobre economia real. */

/* ECONOMIA RELATIVA (09/12 N4): R$ 20 num produto de R$ 50 é ótimo, num
   de R$ 5.000 é irrelevante. A economia só pontua quando é ao menos 5%
   do preço E ao menos R$ 10. Sem preço conhecido, vale a régua antiga
   (R$ 20 ou mais). */
export const ECONOMIA_MINIMA_REAIS = 10;
export const ECONOMIA_MINIMA_PCT = 0.05;
export const ECONOMIA_MINIMA_SEM_PRECO = 20;

export function economiaVale(
  economiaReais: number | null | undefined,
  preco: number | null | undefined,
): boolean {
  const e = economiaReais ?? 0;
  if (e < ECONOMIA_MINIMA_REAIS) return false;
  if (preco == null || !Number.isFinite(preco) || preco <= 0)
    return e >= ECONOMIA_MINIMA_SEM_PRECO;
  return e >= preco * ECONOMIA_MINIMA_PCT;
}

export type ItemPontuavel = {
  nota?: number | null | undefined;
  totalAvaliacoes?: number | null | undefined;
  economiaReais?: number | null | undefined;
  preco?: number | null | undefined;
  freteGratis?: boolean | null | undefined;
  origemEmAlta?: string | null | undefined;
  lojaOficial?: boolean | null | undefined;
  /** Custo total confirmado (preço + frete) quando conhecido; sem ele, o
      cartão não pode ser chamado de menor total. */
  total?: number | null | undefined;
};

export function pontuarItemVitrine(item: ItemPontuavel): number {
  let score = 0;
  if (item.nota != null && item.nota >= 4.5) {
    score += (item.nota / 5) * 0.25;
    if ((item.totalAvaliacoes ?? 0) >= 50) score += 0.1;
  }
  if (item.origemEmAlta === "vendidos") score += 0.15;
  else if (item.origemEmAlta === "tendencia") score += 0.12;
  else score += 0.07;
  if (economiaVale(item.economiaReais, item.preco)) score += 0.3;
  if (item.freteGratis === true) score += 0.05;
  if (item.lojaOficial === true) score += 0.15;
  return score;
}

/** Motivo do ranking, para o selo do cartão: "Maior economia no total"
    quando a economia no custo total é real, "Menor total" quando o cartão
    tem o menor custo total confirmado da vitrine. Sem economia real e sem
    ser o menor total confirmado, não há motivo a exibir. */
export type MotivoRanking = "Menor total" | "Maior economia no total";

export function motivoDoRanking(
  item: ItemPontuavel,
  menorTotal?: number | null,
): MotivoRanking | null {
  if (economiaVale(item.economiaReais, item.preco)) return "Maior economia no total";
  if (item.total != null && menorTotal != null && item.total <= menorTotal)
    return "Menor total";
  return null;
}

/** Ordena do maior para o menor; no empate, vence a maior economia no
    total; depois, mantém a ordem de entrada. */
export function ordenarPorPontuacao<T>(lista: T[], pontos: (x: T) => ItemPontuavel): T[] {
  return lista
    .map((x, k) => {
      const p = pontos(x);
      return { x, k, s: pontuarItemVitrine(p), e: p.economiaReais ?? 0 };
    })
    .sort((a, b) => b.s - a.s || b.e - a.e || a.k - b.k)
    .map((e) => e.x);
}
