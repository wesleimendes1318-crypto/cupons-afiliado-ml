import { guardarNoAcervo, lerDoEmAlta } from "@/lib/acervo";
import {
  buscarNaBuscaPublica,
  emParalelo,
  ofertaDoBuyBox,
  type ProdutoDoCatalogo,
} from "@/lib/busca-guiada";
import { mlGet } from "@/lib/ml-api";
import { gravarPrecosRobo } from "@/lib/precos-robo";
import { tipoDoProduto } from "@/lib/termo-busca";

/* ALTERNATIVE FEED (09/12): the offers read stays 403 (app policy) even
   with the renewed connection, so the daily garimpo cannot restock from
   the search. This leg restocks without the blocked endpoints, from what
   still answers:

   - discovery: the best-seller index (em_alta_catalogo, ~14 mil products,
     444 categories) gives stable product ids per term — never a price,
     the stored price is stale since 23/11;
   - identity + price: one live /products/{id} read per id (200 with the
     user token) brings the catalog identity (title, pictures, attributes:
     GTIN/EAN, brand, model) and the buy-box winner (price + winning
     listing). The catalog id IS the exact product — no fuzzy match, no
     photo check needed for identity, because the product comes from the
     catalog itself;
   - price: only the winner's price, straight from the official read.
     A product without a winner (variants) or without a price is dropped
     here and stays on the extension's work list (it reads the listing
     page). Nothing is ever invented, and products without a price stay
     hidden (ESCONDER_SEM_PRECO);
   - shipping: unknown from the buy box (null) unless the catalog read
     carries it — so the strict pass (free shipping confirmed) only gets
     rows with a known shipping answer; the rest goes to precos_robo and
     is served by the freteACalcular pass, same as the extension's prices.

   No LLM, no vision model: rules only, so no daily budget is spent and
   nothing waits on a model. One term per job run, up to 20 seeds, 6 live
   reads at a time — same shape as the best-seller read. The showcase caps
   (META_POR_VITRINE 12, META_FUNDO 36, page 40, breaker after 2 empty
   batches) are untouched: this feeds the stock the showcases serve, it
   does not change what a showcase shows. */
export async function garimpoAlternativo(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  termo: string,
  opcoes: { precoMin?: number | null; precoMax?: number | null; freteACalcular?: boolean },
): Promise<{ precos: number; guardados: number }> {
  const sementes = await lerDoEmAlta(db, termo, 20);
  if (!sementes.length) return { precos: 0, guardados: 0 };
  const fichas = await emParalelo(sementes, 6, async (s) =>
    mlGet<ProdutoDoCatalogo>(`/products/${s.produto}`).catch(() => null),
  );
  /* 18/12: price storage and strict stock have different shields. A
     buy-box price inside the requested price range must reach precos_robo
     even when shipping is unknown or paid; otherwise normal queue terms
     (frete_a_calcular=false) stored nothing. Unknown/paid shipping still
     never proves a freight-inclusive total: only a known shipping answer
     joins acervo below, and strict readers still require free shipping. */
  const precoNaFaixa = (r: { preco: number | null; internacional?: boolean }) =>
    r.internacional !== true &&
    r.preco != null &&
    Number.isFinite(r.preco) &&
    r.preco > 0 &&
    (opcoes.precoMin == null || r.preco >= opcoes.precoMin) &&
    (opcoes.precoMax == null || r.preco <= opcoes.precoMax);
  const bons0 = fichas
    .filter((f): f is ProdutoDoCatalogo => f != null)
    .map((f) => ofertaDoBuyBox(f))
    .filter((r): r is NonNullable<typeof r> => r != null)
    .filter(precoNaFaixa);
  /* PUBLIC SEARCH (09/12, tres-problemas): products with variants have no
     buy-box winner, so the catalog leg comes back empty for whole terms
     (men's clothes, action figures). The public search has real listings
     for them; same range shield, stored through the same path (precos_robo
     always; acervo only with a known shipping answer). */
  let bons = bons0;
  if (!bons.length) {
    const publicos = await buscarNaBuscaPublica([termo], {
      precoMin: opcoes.precoMin,
      precoMax: opcoes.precoMax,
      tipo: tipoDoProduto(termo) || null,
    }).catch(() => []);
    bons = publicos.filter(precoNaFaixa);
  }
  if (!bons.length) return { precos: 0, guardados: 0 };
  const precos = await gravarPrecosRobo(
    db,
    bons.map((r) => ({
      produto: r.produto,
      item: r.item,
      preco: r.preco,
      loja_oficial: r.lojaOficial === true,
    })),
  );
  /* Only rows with a known shipping answer join the strict stock; the
     rest is served from precos_robo by the freteACalcular pass. */
  const comFrete = bons.filter((r) => typeof r.freteGratis === "boolean");
  if (comFrete.length) await guardarNoAcervo(db, termo, comFrete, "catalogo");
  return { precos, guardados: comFrete.length };
}
