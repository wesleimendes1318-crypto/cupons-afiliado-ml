import type { PontoPreco } from "./veredito-preco";

/* PREÇO MUITO ABAIXO DAS OUTRAS LOJAS (02/10 no site; 09/10 no canal).
   Com 3 ou mais preços do MESMO produto, o que fica abaixo de 70% da mediana
   pede cuidado: no site vira o aviso "Preço muito abaixo das outras lojas:
   confira o vendedor antes de comprar"; no canal nem sai, salvo loja oficial
   (09/10: Malbec R$ 200 x R$ 361 e R$ 379, aspirador R$ 50 x R$ 120 e
   R$ 227, os dois de contas novas sem selo, foram publicados). */

export const FRACAO_DA_MEDIANA = 0.7;

/** Mediana dos preços (com 3 ou mais; senão null). Mesma conta da tabela. */
export function medianaDosPrecos(precos: number[]): number | null {
  const v = precos.filter((p) => Number.isFinite(p) && p > 0).sort((x, y) => x - y);
  return v.length >= 3 ? v[Math.floor(v.length / 2)]! : null;
}

export function precoMuitoAbaixo(preco: number | null | undefined, precos: number[]) {
  const mediana = medianaDosPrecos(precos);
  return mediana != null && preco != null && preco < mediana * FRACAO_DA_MEDIANA;
}

type Bruto = Record<string, unknown>;
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Preços do mesmo produto numa análise guardada: o anúncio comparado e as
    lojas conferidas (as mesmas linhas da tabela do site). */
export function precosDoMesmoProduto(a: Bruto | null | undefined): number[] {
  if (!a) return [];
  const lojas = [
    ...((Array.isArray(a["outrasLojas"]) ? a["outrasLojas"] : []) as Bruto[]),
    ...((Array.isArray(a["referencias"]) ? a["referencias"] : []) as Bruto[]),
  ];
  return [
    num(a["preco"]),
    ...lojas.map((o) => (o ? (num(o["final"]) ?? num(o["preco"])) : null)),
  ].filter((p): p is number => p != null);
}

/** Custo de cada oferta do mesmo produto para o cliente: produto + frete
    quando o frete pago tem valor conhecido (18/10: pó facial R$ 8 com frete
    de R$ 9,99 contra R$ 20 com frete grátis não é "preço muito abaixo").
    Base da régua de recomendação segura (src/lib/recomendacao-segura.ts). */
export function custosDoMesmoProduto(a: Bruto | null | undefined): number[] {
  if (!a) return [];
  const custo = (o: Bruto, preco: number | null) => {
    if (preco == null) return null;
    const frete = num(o["custoFrete"]);
    return o["freteGratis"] === false && frete != null
      ? Math.round((preco + frete) * 100) / 100
      : preco;
  };
  const lojas = [
    ...((Array.isArray(a["outrasLojas"]) ? a["outrasLojas"] : []) as Bruto[]),
    ...((Array.isArray(a["referencias"]) ? a["referencias"] : []) as Bruto[]),
  ];
  return [
    custo(a, num(a["preco"])),
    ...lojas.map((o) => (o ? custo(o, num(o["final"]) ?? num(o["preco"])) : null)),
  ].filter((p): p is number => p != null);
}

/* PREÇO IMPOSSÍVEL (27/11, Weslei: "Erro gravíssimo"; "No meu site nada deve
   ser falso, enganoso"): o PS5 Slim de R$ 4.850 mostrou R$ 20,34 e o botão
   abriu um mini game. Outra oferta do MESMO produto pela metade do preço do
   próprio produto (ou menos) nunca é o mesmo produto: some a oferta, o preço e
   o selo de economia; o cartão fica com a oferta dele mesmo. */
export const PISO_MESMO_PRODUTO = 0.5;

export function precoImpossivel(
  outro: number | string | null | undefined,
  base: number | string | null | undefined,
): boolean {
  const o = num(outro);
  const b = num(base);
  return o != null && b != null && o < b * PISO_MESMO_PRODUTO;
}

/* PRICE OUT OF SCALE (28/11, revisto 09/12 N3): a leitura da pagina
   multiplicou um preco por 1000 (PS5 R$ 4.664,55 guardado como 4664550,
   perfume R$ 279.000, TV R$ 98.919). O teto unico de R$ 50.000 escondia
   produto legitimo de alto valor, entao o teto agora e por categoria.
   Chaves: categoria_site do site, as mesmas da taxonomia
   (src/lib/classificar.ts e src/lib/recomendacoes.ts). Sem categoria
   conhecida vale o maior teto da tabela, para nao esconder produto
   legitimo por falta de categoria:
     celulares         15.000 (iPhone Pro Max em kit fica abaixo disso)
     tvs               60.000 (TV legitima de R$ 55.000 aparece; a leitura
                               errada de R$ 98.919 continua escondida)
     eletronicos       60.000 (cobre TV e audio de alto valor)
     eletrodomesticos  60.000 (sauna real de R$ 26.833; geladeira e
                               ar-condicionado grandes)
     informatica       40.000 (notebook gamer top)
     games             25.000 (console + bundle)
     automotivo        40.000 (som e acessorios de alto valor)
     ferramentas       25.000
     casa              30.000
     moda              15.000
     beleza            10.000
     brinquedos        10.000
     padrao            60.000 (maior teto da tabela)
   Preco acima do teto da categoria e erro de leitura e o cartao some. */
export const TETOS_PRECO_POR_CATEGORIA: Record<string, number> = {
  celulares: 15_000,
  tvs: 60_000,
  eletronicos: 60_000,
  eletrodomesticos: 60_000,
  informatica: 40_000,
  games: 25_000,
  automotivo: 40_000,
  ferramentas: 25_000,
  casa: 30_000,
  moda: 15_000,
  beleza: 10_000,
  brinquedos: 10_000,
};

/** Maior teto da tabela: vale quando a categoria e desconhecida. */
export const TETO_PRECO_PADRAO = 60_000;

/* Apelidos que caem na categoria certa (titulo, dominio do ML ou no da
   taxonomia nem sempre usam o slug do site). */
const ALIASES_CATEGORIA: Record<string, string> = {
  tv: "tvs",
  televisao: "tvs",
  televisoes: "tvs",
  televisores: "tvs",
  celular: "celulares",
  smartphone: "celulares",
  smartphones: "celulares",
  iphone: "celulares",
  eletrodomestico: "eletrodomesticos",
  geladeira: "eletrodomesticos",
  fogao: "eletrodomesticos",
  "ar-condicionado": "eletrodomesticos",
  sauna: "eletrodomesticos",
  notebook: "informatica",
  notebooks: "informatica",
  computador: "informatica",
  computadores: "informatica",
  console: "games",
  consoles: "games",
  videogame: "games",
};

/** Teto da categoria (slug, apelido ou null); desconhecida usa o padrao. */
export function tetoPreco(categoria: string | null | undefined): number {
  if (!categoria) return TETO_PRECO_PADRAO;
  const chave = categoria
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  return (
    TETOS_PRECO_POR_CATEGORIA[chave] ??
    TETOS_PRECO_POR_CATEGORIA[ALIASES_CATEGORIA[chave] ?? ""] ??
    TETO_PRECO_PADRAO
  );
}

export function precoAbsurdo(...precos: Array<number | string | null | undefined>): boolean {
  return precos.some((p) => {
    const n = num(p);
    return n != null && n > TETO_PRECO_PADRAO;
  });
}

/** Mesmo teste com o teto da categoria do produto. */
export function precoAbsurdoNaCategoria(
  categoria: string | null | undefined,
  ...precos: Array<number | string | null | undefined>
): boolean {
  const teto = tetoPreco(categoria);
  return precos.some((p) => {
    const n = num(p);
    return n != null && n > teto;
  });
}

/* DESCONTO VS MEDIANA DA CATEGORIA (09/12 N3): preco 50% abaixo da
   mediana da categoria e suspeito. Nao e a regra dos 70% da mediana
   (precoMuitoAbaixo): la a referencia sao as lojas do MESMO produto,
   aqui e a categoria inteira. */
export const FRACAO_MEDIANA_CATEGORIA = 0.5;

export function precoMuitoAbaixoDaMedianaDaCategoria(
  preco: number | null | undefined,
  medianaCategoria: number | null | undefined,
): boolean {
  return (
    preco != null &&
    medianaCategoria != null &&
    medianaCategoria > 0 &&
    preco < medianaCategoria * FRACAO_MEDIANA_CATEGORIA
  );
}

/* VARIACAO VS HISTORICO (09/12 N3): preco atual 40% abaixo do menor dos
   ultimos 30 dias e suspeito. A serie e a mesma do veredito de preco
   (src/lib/veredito-preco.ts, tipo PontoPreco): leituras conferidas do
   anuncio. Sem 2 leituras nos ultimos 30 dias nao ha o que julgar. */
export const FRACAO_HISTORICO = 0.6;
export const JANELA_HISTORICO_DIAS = 30;

export function precoMuitoAbaixoDoHistorico(
  preco: number | null | undefined,
  pontos: PontoPreco[],
  agora = Date.now(),
): boolean {
  if (preco == null) return false;
  const inicio = agora - JANELA_HISTORICO_DIAS * 86400000;
  const recentes = pontos.filter((x) => {
    const t = new Date(x.em).getTime();
    return x.p > 0 && Number.isFinite(t) && t >= inicio && t <= agora;
  });
  if (recentes.length < 2) return false;
  const menor = Math.min(...recentes.map((x) => x.p));
  return preco < menor * FRACAO_HISTORICO;
}

/* SHIPPING OUT OF SCALE (28/11): the shipping API answered R$ 6.097,56 for a
   R$ 280 air fryer. Shipping above max(R$ 500, 2x the price) is a misread:
   it becomes unknown ("confira no anúncio"), never a cost shown or summed. */
export function freteAbsurdo(
  custo: number | string | null | undefined,
  preco: number | string | null | undefined,
): boolean {
  const c = num(custo);
  const p = num(preco) ?? 0;
  return c != null && c > Math.max(500, 2 * p);
}

type ComFrete = {
  final?: number | boolean | null;
  preco?: number | null;
  custoFrete?: number | null;
  freteGratis?: boolean | null;
};
const semFreteAbsurdo = <O extends ComFrete>(o: O): O =>
  o && freteAbsurdo(o.custoFrete, typeof o.final === "number" ? o.final : o.preco)
    ? { ...o, custoFrete: null, freteGratis: null }
    : o;

type ComLojas = {
  preco?: number | null;
  outraLoja?: { final?: number | null; preco?: number | null } | null;
  outrasLojas?: Array<{ final?: number | null; preco?: number | null }> | null;
};

/** The analysis with every out-of-scale shipping cost turned unknown. */
export function semFretesAbsurdos<T extends ComLojas>(a: T): T {
  const r = a as unknown as Record<string, unknown>;
  const lista = (k: string) =>
    Array.isArray(r[k]) ? { [k]: (r[k] as ComFrete[]).map(semFreteAbsurdo) } : {};
  return {
    ...(semFreteAbsurdo(a as ComFrete) as object),
    ...lista("outrasLojas"),
    ...lista("referencias"),
    ...lista("parecidos"),
    ...(r["outraLoja"] ? { outraLoja: semFreteAbsurdo(r["outraLoja"] as ComFrete) } : {}),
  } as T;
}

/** A análise sem as "outras lojas" de preço impossível (mesma régua). */
export function semOfertasImpossiveis<T extends ComLojas>(bruta: T): T {
  const a = semFretesAbsurdos(bruta);
  const base = a.preco;
  const ruim = (o: { final?: number | null; preco?: number | null } | null | undefined) =>
    !!o && precoImpossivel(o.final ?? o.preco, base);
  const lojas = a.outrasLojas?.filter((o) => !ruim(o));
  const tirou = (a.outrasLojas?.length ?? 0) !== (lojas?.length ?? 0) || ruim(a.outraLoja);
  if (!tirou) return a;
  return {
    ...a,
    outrasLojas: lojas ?? a.outrasLojas,
    outraLoja: ruim(a.outraLoja) ? (lojas?.[0] ?? null) : a.outraLoja,
  } as T;
}

type LinhaVitrine = {
  preco: number | null;
  melhor_preco: number | null;
  alt_preco?: number | null;
};

/** Linha da vitrine (rpc vitrine) sem "melhor loja"/alternativa de preço
    impossível: o cartão fica com o preço e o link do próprio anúncio. */
export function vitrineSemImpossivel<T extends LinhaVitrine>(i: T): T {
  const melhorRuim = precoImpossivel(i.melhor_preco, i.preco);
  const altRuim = precoImpossivel(i.alt_preco, i.preco);
  if (!melhorRuim && !altRuim) return i;
  return {
    ...i,
    ...(melhorRuim
      ? { melhor_loja: null, melhor_preco: null, melhor_link: null, economia: null }
      : {}),
    ...(altRuim
      ? {
          alt_preco: null,
          alt_economia: null,
          alt_titulo: null,
          alt_link: null,
          alt_loja: null,
          alt_oficial: null,
          alt_vantagem: null,
          alt_frete_gratis: null,
          alt_muda: null,
        }
      : {}),
  };
}
