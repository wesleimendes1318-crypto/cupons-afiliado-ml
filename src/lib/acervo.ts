/* ACERVO DE OFERTAS (Weslei, 05/11: "não buscar do zero"). Every listing a
   search reads with a known price and a known shipping answer is kept in
   public.acervo_ofertas (server only, RLS without policies), tagged with the
   search terms that found it. Showcases read the acervo first; the catalog
   is only called to complete. A background job (jobs/garimpar-acervo) keeps
   reading the next pages of the terms people asked for.
   Never invents anything: a row is a real listing read from the official
   catalog in the last ACERVO_HORAS hours; older rows are not served. */
import { idDaFoto } from "@/lib/curadoria";
import type { ResultadoBusca } from "@/lib/busca-guiada";

export const ACERVO_HORAS = 12;

/* Untyped client: these tables are not in the generated types. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const sem = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Search term as stored in `termos` (no accents, lower case). */
export const termoDoAcervo = (termo: string) => sem(termo).slice(0, 80);

/** Rows worth keeping: real catalog ids, price and a shipping answer.
    `origem` names the source that read the listing (api | catalogo); the
    audit uses it to say which source is delivering. Rows written before
    the origem column exists keep "desconhecida". */
export function linhasDoAcervo(
  termo: string,
  resultados: ResultadoBusca[],
  origem: "api" | "catalogo" = "api",
) {
  const t = termoDoAcervo(termo);
  return resultados
    .filter(
      (r) =>
        /^MLB\d+$/.test(r.produto) &&
        /^MLB\d+$/.test(r.item) &&
        r.preco != null &&
        r.preco > 0 &&
        typeof r.freteGratis === "boolean",
    )
    .map((r) => ({
      produto: r.produto,
      item: r.item,
      nome: r.nome.slice(0, 160),
      imagem: r.imagem,
      foto: idDaFoto(r.imagem),
      preco: r.preco,
      frete_gratis: r.freteGratis,
      internacional: r.internacional === true,
      loja_oficial: r.lojaOficial === true,
      url: r.url,
      termos: [t],
      origem,
      atualizado_em: new Date().toISOString(),
    }));
}

type LinhaAcervo = ReturnType<typeof linhasDoAcervo>[number];

export function resultadoDoAcervo(l: LinhaAcervo): ResultadoBusca {
  return {
    produto: l.produto,
    item: l.item,
    nome: l.nome,
    imagem: l.imagem,
    preco: Number(l.preco),
    url: l.url,
    freteGratis: l.frete_gratis ?? null,
    lojaOficial: l.loja_oficial,
    ...(l.internacional ? { internacional: true } : {}),
  };
}

/** Saves (or refreshes) the listings; the term joins the row's `termos`. */
export async function guardarNoAcervo(
  db: Db,
  termo: string,
  resultados: ResultadoBusca[],
  origem: "api" | "catalogo" = "api",
) {
  const linhas = linhasDoAcervo(termo, resultados, origem);
  if (!linhas.length) return;
  try {
    await db.rpc("acervo_guardar", { p_linhas: linhas });
  } catch {
    /* The acervo only speeds things up: a failure never breaks a search. */
  }
}

/** Fresh listings of a term inside the price range, newest first. */
export async function lerDoAcervo(
  db: Db,
  termo: string,
  faixa: { min: number | null; max: number | null; freteACalcular?: boolean },
  excluir: string[],
  limite: number,
): Promise<ResultadoBusca[]> {
  try {
    let q = db
      .from("acervo_ofertas")
      .select("produto,item,nome,imagem,foto,preco,frete_gratis,internacional,loja_oficial,url,termos,atualizado_em")
      .contains("termos", [termoDoAcervo(termo)])
      .gte("atualizado_em", new Date(Date.now() - ACERVO_HORAS * 3600_000).toISOString());
    if (faixa.min != null) q = q.gte("preco", faixa.min);
    if (faixa.max != null) q = q.lte("preco", faixa.max);
    if (!faixa.freteACalcular) q = q.eq("frete_gratis", true);
    const { data } = await q.order("atualizado_em", { ascending: false }).limit(limite + excluir.length);
    const fora = new Set(excluir);
    const doTermo = ((data ?? []) as LinhaAcervo[]).filter((l) => !fora.has(l.produto) && !fora.has(l.item));
    /* Weslei, 06/11: related searches feed this one while new reads load:
       listings stored under OTHER terms whose title has every word of this one. */
    const relacionados = doTermo.length < limite ? await relacionadosNoAcervo(db, termo, faixa, limite * 3) : [];
    const vistos = new Set(doTermo.map((l) => l.produto));
    return [...doTermo, ...relacionados.filter((l) => !fora.has(l.produto) && !fora.has(l.item) && !vistos.has(l.produto))]
      .slice(0, limite)
      .map(resultadoDoAcervo);
  } catch {
    return [];
  }
}

/** ILIKE pattern that also matches accented titles ("luminaria" -> "lumin_ri_"). */
export const curinga = (palavra: string) => palavra.replace(/[aeiouc]/g, "_");

/** Fresh listings stored under any term, matched by title (every meaningful word). */
async function relacionadosNoAcervo(
  db: Db,
  termo: string,
  faixa: { min: number | null; max: number | null; freteACalcular?: boolean },
  limite: number,
): Promise<LinhaAcervo[]> {
  const palavras = sem(termo)
    .split(" ")
    .filter((w) => w.length > 2 && !PALAVRAS_VAZIAS.has(w));
  if (!palavras.length) return [];
  /* Longest word narrows the read; tituloCombina checks the rest. */
  const chave = curinga(palavras.reduce((a, b) => (b.length > a.length ? b : a)).replace(/s$/, ""));
  let q = db
    .from("acervo_ofertas")
    .select("produto,item,nome,imagem,foto,preco,frete_gratis,internacional,loja_oficial,url,termos,atualizado_em")
    .ilike("nome", `%${chave}%`)
    .gte("atualizado_em", new Date(Date.now() - ACERVO_HORAS * 3600_000).toISOString());
  if (faixa.min != null) q = q.gte("preco", faixa.min);
  if (faixa.max != null) q = q.lte("preco", faixa.max);
  if (!faixa.freteACalcular) q = q.eq("frete_gratis", true);
  const { data } = await q.order("atualizado_em", { ascending: false }).limit(limite);
  return ((data ?? []) as LinhaAcervo[]).filter((l) => tituloCombina(termo, l.nome));
}

/** Asks the background job to keep reading this term in this range. */
export async function pedirGarimpo(
  db: Db,
  termo: string,
  faixa: { min: number | null; max: number | null; freteACalcular?: boolean },
  inicio: { cursor: number | null; variantes: string[] },
) {
  if (inicio.cursor == null) return;
  try {
    await db.rpc("acervo_pedir_garimpo", {
      p_termo: termoDoAcervo(termo),
      p_min: faixa.min,
      p_max: faixa.max,
      p_frete_a_calcular: faixa.freteACalcular === true,
      p_cursor: inicio.cursor,
      p_variantes: inicio.variantes.slice(0, 8),
    });
  } catch {
    /* ignore */
  }
}

/* ALTERNATIVA (09/12): discovery seeds from the best-seller index
   (em_alta_catalogo, ~14 mil produtos, 444 categorias). The stored price is
   STALE (the index stopped on 23/11) and is never served and never filters:
   the id only seeds a live /products/{id} read, which brings the current
   identity and the buy-box price. No freshness filter here on purpose —
   ids are stable, the live read is what refreshes. */
export type SementeEmAlta = { produto: string; nome: string; posicao: number | null };

export async function lerDoEmAlta(db: Db, termo: string, limite = 20): Promise<SementeEmAlta[]> {
  const palavras = sem(termo)
    .split(" ")
    .filter((w) => w.length > 2 && !PALAVRAS_VAZIAS.has(w));
  if (!palavras.length) return [];
  /* Longest word narrows the read; tituloCombina checks the rest. */
  const chave = curinga(palavras.reduce((a, b) => (b.length > a.length ? b : a)).replace(/s$/, ""));
  try {
    const { data } = await db
      .from("em_alta_catalogo")
      .select("produto,nome,posicao")
      .ilike("nome", `%${chave}%`)
      .order("posicao", { ascending: true, nullsFirst: false })
      .limit(200);
    const vistos = new Set<string>();
    const out: SementeEmAlta[] = [];
    for (const l of (data ?? []) as Array<{ produto: string | null; nome: string | null; posicao: number | null }>) {
      const produto = String(l.produto ?? "");
      if (!/^MLB\d+$/.test(produto) || vistos.has(produto)) continue;
      if (!tituloCombina(termo, String(l.nome ?? ""))) continue;
      vistos.add(produto);
      out.push({ produto, nome: String(l.nome ?? ""), posicao: typeof l.posicao === "number" ? l.posicao : null });
      if (out.length >= limite) break;
    }
    return out;
  } catch {
    return [];
  }
}

/* Garimpo finds (produtos_vistos): products already compared, with a real
   saving and confirmed free shipping. Shown with the price of the listing the
   link opens (preco + pdp item_id), never the cheaper store's price. */
type LinhaVisto = { titulo: string | null; imagem: string | null; preco: number | string | null; url_produto: string | null; frete_gratis: boolean | null };

const PALAVRAS_VAZIAS = new Set(["de", "da", "do", "das", "dos", "com", "para", "e", "em", "kit"]);

/** Every meaningful word of the term appears in the title. */
export function tituloCombina(termo: string, titulo: string): boolean {
  const t = ` ${sem(titulo)} `;
  const palavras = sem(termo)
    .split(" ")
    .filter((w) => w.length > 2 && !PALAVRAS_VAZIAS.has(w));
  /* 09/12 (busca viva): the stem drops "es" too, like nomeTemOTipo does —
     stripping only "s" left "desumidificadore", which never appears in a
     title ("desumidificador"), so every "-ores" plural (ventiladores,
     liquidificadores, aspiradores...) matched nothing in the stock and
     seed reads and the page came back empty. */
  return palavras.length > 0 && palavras.every((w) => t.includes(` ${w.replace(/(es|s)$/, "")}`));
}

export function achadoDoGarimpo(l: LinhaVisto): ResultadoBusca | null {
  const url = l.url_produto ?? "";
  const produto = /\/p\/(MLB\d+)/.exec(url)?.[1];
  const item = /item_id%3A(MLB\d+)/i.exec(url)?.[1];
  const preco = Number(l.preco);
  if (!produto || !item || !l.titulo || !(preco > 0) || l.frete_gratis !== true) return null;
  return {
    produto,
    item,
    nome: l.titulo.slice(0, 160),
    imagem: l.imagem,
    preco,
    url: `https://www.mercadolivre.com.br/p/${produto}?pdp_filters=item_id%3A${item}`,
    freteGratis: true,
  };
}

export async function achadosDoGarimpo(
  db: Db,
  termo: string,
  faixa: { min: number | null; max: number | null },
): Promise<ResultadoBusca[]> {
  try {
    let q = db
      .from("produtos_vistos")
      .select("titulo,imagem,preco,url_produto,frete_gratis")
      .gte("economia", 10)
      .eq("melhor_frete_gratis", true)
      .gte("visto_em", new Date(Date.now() - 24 * 3600_000).toISOString());
    if (faixa.min != null) q = q.gte("preco", faixa.min);
    if (faixa.max != null) q = q.lte("preco", faixa.max);
    const { data } = await q.order("economia", { ascending: false }).limit(200);
    return ((data ?? []) as LinhaVisto[])
      .filter((l) => l.titulo && tituloCombina(termo, l.titulo))
      .flatMap((l) => achadoDoGarimpo(l) ?? [])
      .slice(0, 6);
  } catch {
    return [];
  }
}

/* MOST WANTED FIRST (Weslei, 06/11: "os itens mais desejados [...] buscados
   como os primeiros resultados"). Real signals only: best-seller rank and
   trending flag from the catalog robot (em_alta_catalogo), how many times
   visitors compared the listing (produtos_vistos.vezes) and the category
   best-seller position the search already returns (maisVendido). */
export type SinaisProcura = {
  vendidos: Map<string, number>;
  tendencia: Set<string>;
  vezes: Map<string, number>;
};

export function pontoDeProcura(r: ResultadoBusca, s: SinaisProcura): number {
  let p = 0;
  const pos = s.vendidos.get(r.produto) ?? (r.maisVendido != null ? r.maisVendido : undefined);
  /* 06/11: proven best sellers lead the rail. */
  if (pos != null) p += pos <= 10 ? 6 : pos <= 50 ? 4 : pos <= 100 ? 3 : pos <= 1000 ? 2 : 1;
  if (s.tendencia.has(r.produto)) p += 2;
  p += Math.min(s.vezes.get(r.item) ?? 0, 10) / 2;
  /* "Sofisticados" (06/11): official brand stores rank a bit higher. */
  if (r.lojaOficial === true) p += 2;
  return p;
}

/** Stable: equal scores keep the order they came in. */
export function ordenarPorProcura(resultados: ResultadoBusca[], s: SinaisProcura): ResultadoBusca[] {
  return resultados
    .map((r, k) => ({ r, k, p: pontoDeProcura(r, s) }))
    .sort((a, b) => b.p - a.p || a.k - b.k)
    .map((x) => x.r);
}

export async function sinaisDeProcura(db: Db, resultados: ResultadoBusca[]): Promise<SinaisProcura> {
  const s: SinaisProcura = { vendidos: new Map(), tendencia: new Set(), vezes: new Map() };
  const produtos = [...new Set(resultados.map((r) => r.produto).filter((x) => /^MLB\d+$/.test(x)))].slice(0, 100);
  const itens = [...new Set(resultados.map((r) => r.item).filter((x) => /^MLB\d+$/.test(x)))].slice(0, 100);
  if (!produtos.length) return s;
  try {
    const [alta, vistos] = await Promise.all([
      db.from("em_alta_catalogo").select("produto,origem,posicao").in("produto", produtos).in("origem", ["vendidos", "tendencia"]),
      itens.length ? db.from("produtos_vistos").select("chave,vezes").in("chave", itens) : { data: [] },
    ]);
    for (const l of (alta.data ?? []) as { produto: string; origem: string; posicao: number | null }[]) {
      if (l.origem === "tendencia") s.tendencia.add(l.produto);
      else if (l.posicao != null) s.vendidos.set(l.produto, Math.min(s.vendidos.get(l.produto) ?? Infinity, l.posicao));
    }
    for (const l of (vistos.data ?? []) as { chave: string; vezes: number | null }[]) s.vezes.set(l.chave, l.vezes ?? 0);
  } catch {
    /* no signals: original order */
  }
  return s;
}
