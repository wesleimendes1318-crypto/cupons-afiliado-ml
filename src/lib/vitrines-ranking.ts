/* RANKING DAS VITRINES DA HOME (Weslei, 27/10: "hierarquia comercial").
   Pontuação pura e determinística, só com o que o banco tem: nota e total
   lidos na página do anúncio, economia do mesmo produto contra outra loja
   (com frete grátis confirmado), frete grátis, origem na lista oficial e
   loja oficial. Campo ausente não pontua (nada é presumido). Máximo 1,0:
   confiança 0,35 (nota até 0,25 + 0,10 com 50+ avaliações) + procura
   0,30 (vendidos 0,30, tendência 0,25, resto 0,15) + economia 0,15
   + frete grátis 0,05 + loja oficial 0,15. */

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
};

export function pontuarItemVitrine(item: ItemPontuavel): number {
  let score = 0;
  if (item.nota != null && item.nota >= 4.5) {
    score += (item.nota / 5) * 0.25;
    if ((item.totalAvaliacoes ?? 0) >= 50) score += 0.1;
  }
  if (item.origemEmAlta === "vendidos") score += 0.3;
  else if (item.origemEmAlta === "tendencia") score += 0.25;
  else score += 0.15;
  if (economiaVale(item.economiaReais, item.preco)) score += 0.15;
  if (item.freteGratis === true) score += 0.05;
  if (item.lojaOficial === true) score += 0.15;
  return score;
}

/** Ordena do maior para o menor; empate mantém a ordem de entrada. */
export function ordenarPorPontuacao<T>(lista: T[], pontos: (x: T) => ItemPontuavel): T[] {
  return lista
    .map((x, k) => ({ x, k, s: pontuarItemVitrine(pontos(x)) }))
    .sort((a, b) => b.s - a.s || a.k - b.k)
    .map((e) => e.x);
}
