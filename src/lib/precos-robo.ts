import type { RespostaBusca, ResultadoBusca } from "@/lib/busca-guiada";

/* PRICE ROBOT (Weslei, 27/11: "pode adicionar os valores! sempre deve ter!").
   The extension reads catalog pages without the account cookie and stores the
   buy box price in precos_robo; a search card without a price takes it while
   it is at most 12 h old. International offers never get a price here, and a
   price outside the requested range drops the card (same 5% margin as the
   catalog). Shipping stays unknown (null), so it never ranks as cheapest. */
export const PRECO_ROBO_HORAS = 12;

export type LinhaPrecoRobo = {
  produto: string;
  item: string | null;
  preco: number | string | null;
  loja_oficial: boolean | null;
  internacional: boolean | null;
  sem_vendedor?: boolean | null;
  /** Quando o robô leu este preço (precos_robo.lido_em). */
  lido_em?: string | null;
};

export function aplicarPrecosDoRobo(
  resultados: ResultadoBusca[],
  linhas: LinhaPrecoRobo[],
  faixa: { precoMin?: number | null; precoMax?: number | null } = {},
): ResultadoBusca[] {
  const porProduto = new Map(linhas.map((l) => [l.produto, l]));
  return resultados.flatMap((r) => {
    if (r.preco != null) return [r];
    const l = porProduto.get(r.produto);
    // 27/11: read by the robot and nobody sells it; never show it.
    if (l?.sem_vendedor) return [];
    const preco = l?.preco == null ? NaN : Number(l.preco);
    if (!l || l.internacional || !l.item || !/^MLB\d+$/.test(l.item) || !(preco > 0)) return [r];
    if (faixa.precoMax && preco > faixa.precoMax * 1.05) return [];
    if (faixa.precoMin && preco < faixa.precoMin * 0.95) return [];
    return [
      {
        ...r,
        item: l.item,
        preco,
        precoLidoEm: l.lido_em ?? null,
        url: `https://www.mercadolivre.com.br/p/${r.produto}?pdp_filters=item_id%3A${l.item}`,
        freteGratis: null,
        lojaOficial: l.loja_oficial === true,
      },
    ];
  });
}

type Db = {
  from: (t: string) => {
    select: (c: string) => {
      in: (
        c: string,
        v: string[],
      ) => { gte: (c: string, v: string) => PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
};

/* Weslei, 27/11: "nunca deixe sem valor". A card without a real, recent price
   is not shown at all (it stays in the cached raw answer, so the robot still
   reads it and it comes back with its price). */
// Weslei, 27/11 16:54 (card): wait for the robot to fill prices before hiding.
// 28/11 01:16 (card "As duas coisas"): hide now; most unpriced cards are
// products nobody sells (not even on the store's own search page).
export const ESCONDER_SEM_PRECO = true;
export const soComPreco = <T extends { preco: number | null }>(
  itens: T[],
  esconder = ESCONDER_SEM_PRECO,
) => (esconder ? itens.filter((r) => r.preco != null && r.preco > 0) : itens);

/** The answer with the robot's fresh prices, without the cards still unpriced. */
export async function comPrecosDoRobo(db: Db, resposta: RespostaBusca): Promise<RespostaBusca> {
  const r = await preencherPrecos(db, resposta);
  return { ...r, resultados: soComPreco(r.resultados ?? []) };
}

async function preencherPrecos(db: Db, resposta: RespostaBusca): Promise<RespostaBusca> {
  const ids = [
    ...new Set((resposta.resultados ?? []).filter((r) => r.preco == null).map((r) => r.produto)),
  ]
    .filter((id) => /^MLB\d+$/.test(id))
    .slice(0, 200);
  if (!ids.length) return resposta;
  try {
    const { data, error } = await db
      .from("precos_robo")
      .select("produto,item,preco,loja_oficial,internacional,sem_vendedor,lido_em")
      .in("produto", ids)
      .gte("lido_em", new Date(Date.now() - PRECO_ROBO_HORAS * 3600_000).toISOString());
    if (error || !Array.isArray(data) || !data.length) return resposta;
    return {
      ...resposta,
      resultados: aplicarPrecosDoRobo(resposta.resultados, data as LinhaPrecoRobo[], resposta),
    };
  } catch {
    return resposta;
  }
}

/* ALTERNATIVA (09/12): the server writes buy-box prices itself. The
   catalog read (/products/{id}) answers 200 with the winner's price, so the
   discovery leg stores it here — same table the extension writes, same
   12 h freshness the site serves. RLS is on with no policies; the server
   (service role) writes, the site reads. Rows without a winner (variants)
   are NOT written: the extension's work list still offers them, and a
   product nobody sells must never gain a price from here. */
export type LinhaPrecoRoboGravar = {
  produto: string;
  item: string | null;
  preco: number | null;
  loja_oficial?: boolean;
  internacional?: boolean;
};

/** Upserts buy-box prices and refreshes the best sellers' reference price
    (same as the extension's robo_precos_gravar: fresh price in
    em_alta_catalogo, shipping kept only when the winning listing is the
    same). Returns how many prices were stored. */
export async function gravarPrecosRobo(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  linhas: LinhaPrecoRoboGravar[],
): Promise<number> {
  const boas = linhas
    .filter(
      (l) =>
        /^MLB\d+$/.test(l.produto) &&
        l.preco != null && l.preco > 0 && l.preco < 10000000 &&
        l.item != null && /^MLB\d+$/.test(l.item),
    )
    .slice(0, 20);
  if (!boas.length) return 0;
  const agora = new Date().toISOString();
  try {
    /* The origem column comes with migration 20261209230000; until it is
       applied, the upsert without it still stores the price (the audit
       reports the source as unknown meanwhile). */
    const comOrigem = boas.map((l) => ({
      produto: l.produto,
      item: l.item,
      preco: l.preco,
      loja_oficial: l.loja_oficial === true,
      internacional: l.internacional === true,
      origem: "catalogo",
      lido_em: agora,
    }));
    const { error } = await db.from("precos_robo").upsert(comOrigem, { onConflict: "produto" });
    if (error) {
      const semOrigem = comOrigem.map(({ origem: _o, ...r }) => r);
      const retry = await db.from("precos_robo").upsert(semOrigem, { onConflict: "produto" });
      if (retry.error) return 0;
    }
    /* Fresh reference price for the searches' own stock; the extension's
       work list skips a best seller whose price is under 2 days old. */
    let atuais: Array<{ produto: string; item: string | null; frete_gratis: boolean | null }> = [];
    try {
      const { data } = await db
        .from("em_alta_catalogo")
        .select("produto,item,frete_gratis")
        .in("produto", boas.map((l) => l.produto));
      if (Array.isArray(data)) atuais = data as typeof atuais;
    } catch {
      /* without the current row the shipping answer is unknown: clear it */
    }
    const porProduto = new Map(atuais.map((a) => [a.produto, a]));
    for (const l of boas) {
      if (l.internacional) continue;
      const atual = porProduto.get(l.produto);
      await db
        .from("em_alta_catalogo")
        .update({
          preco: l.preco,
          item: l.item,
          url: `https://www.mercadolivre.com.br/p/${l.produto}?pdp_filters=item_id%3A${l.item}`,
          loja_oficial: l.loja_oficial === true,
          frete_gratis: atual && atual.item === l.item ? atual.frete_gratis : null,
          atualizado_em: agora,
        })
        .eq("produto", l.produto);
    }
    return boas.length;
  } catch {
    return 0;
  }
}

/** Re-run a cached search that serves under 8 priced cards, if read > 30 min ago. */
export function refazerCache(servidos: number, lidoEm: string | undefined, agora = Date.now()) {
  const t = lidoEm ? Date.parse(lidoEm) : NaN;
  return servidos < 8 && (Number.isNaN(t) || agora - t > 30 * 60_000);
}
