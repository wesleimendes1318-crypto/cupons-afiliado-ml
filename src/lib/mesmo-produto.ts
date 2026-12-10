/* Mesmo produto em outras lojas, pela API oficial do Mercado Livre.

   Cenários que o cliente vê (regra do Weslei):
     1A  a loja do anúncio tem cupom
     1B  a loja do anúncio não tem cupom e outra loja com o mesmo produto tem
     1C  nenhuma tem cupom, mas outra loja vende mais barato
     1D  nenhuma opção melhor: fica o link do produto original
   Este arquivo só decide as OPÇÕES. O link de afiliado de cada opção é gerado
   depois pela extensão, na conta do Weslei, só para as opções escolhidas.

   Regras de "mesmo produto" e de escolha são as mesmas de
   extensao/comparador.js (testadas lá com node --test).

   Escolha pelo CUSTO TOTAL (B3, 09/12/2026): a opção mais barata é a de
   menor preço menos cupom MAIS frete (shipping.cost da lista oficial, o
   frete que o comprador paga). Frete pago sem valor conhecido nunca passa
   na frente de frete grátis: o total desconhecido ordena por último. É o
   que o FAQ do site promete ("a recomendação olha o custo total"). */

import { anunciosPeloGoogle, type AnuncioGoogle } from "@/lib/busca-google";
import { buscarNaBuscaPublica } from "@/lib/busca-guiada";
import { ErroApiMl, mlGet } from "@/lib/ml-api";
import { pecaNoLugarDoAparelho } from "@/lib/conferir-produto";
import { custoTotalDaOferta, ordenarPorCustoTotal } from "@/lib/internacional";
import { PRECO_ROBO_HORAS } from "@/lib/precos-robo";

/* ------------------------------------------------------------- textos */

const normPalavra = (s: string | null | undefined) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const norm = (s: string | null | undefined) => normPalavra(s).replace(/ /g, "");

const VAZIAS = new Set([
  "com",
  "para",
  "sem",
  "por",
  "the",
  "and",
  "dos",
  "das",
  "que",
  "kit",
  "novo",
  "nova",
  "original",
  "promocao",
  "oferta",
  "frete",
  "gratis",
  "envio",
  "imediato",
  "pronta",
  "entrega",
]);

function palavras(t: string) {
  return normPalavra(t)
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .split(" ")
    .filter((w) => (w.length >= 3 || /^\d+$/.test(w)) && !VAZIAS.has(w));
}

/** 60% das palavras do original no candidato, e todos os números do original. */
export function pareceMesmoProduto(original: string, candidato: string) {
  if (pecaNoLugarDoAparelho(original, candidato)) return false;
  const a = [...new Set(palavras(original))];
  const b = new Set(palavras(candidato));
  if (a.length < 3) return false;
  if (a.filter((w) => b.has(w)).length / a.length < 0.6) return false;
  return a.filter((w) => /^\d+$/.test(w)).every((n) => b.has(n));
}

/* --------------------------------------------------------------- links */

export function idsDoLink(url: string) {
  let s = url;
  try {
    s = decodeURIComponent(url);
  } catch {
    /* fica como veio */
  }
  const item =
    /item_id[:=](MLB\d{6,})/i.exec(s)?.[1] ??
    /[?&#]wid=(MLB\d{6,})/i.exec(s)?.[1] ??
    (/\/MLB-(\d{6,})/i.exec(s)?.[1] ? `MLB${/\/MLB-(\d{6,})/i.exec(s)![1]}` : null);
  const catalogo = /\/p\/(MLB\d{5,})/i.exec(s)?.[1] ?? null;
  return { item: item?.toUpperCase() ?? null, catalogo: catalogo?.toUpperCase() ?? null };
}

const urlDaOferta = (catalogo: string, item: string) =>
  `https://www.mercadolivre.com.br/p/${catalogo}?pdp_filters=item_id%3A${item}`;

/* -------------------------------------------------------------- cupons */

export type CupomLoja = {
  id: number;
  vendedor: string;
  desconto: string | null;
  tipo: string | null;
  valor: number | null;
  teto: number | null;
  sem_teto: boolean | null;
  compra_min: number | null;
  vence: string | null;
  codigo_cupom: string | null;
};

/** Desconto real do cupom neste preço (teto e compra mínima). null = não vale. */
export function economiaDoCupom(c: CupomLoja | null, preco: number | null) {
  if (!c || preco == null) return null;
  if (c.compra_min != null && preco < Number(c.compra_min)) return null;
  const valor = Number(c.valor) || 0;
  let e = c.tipo === "%" ? (preco * valor) / 100 : valor;
  if (!c.sem_teto && c.teto != null) e = Math.min(e, Number(c.teto));
  e = Math.min(e, preco);
  return e >= 5 ? Math.round(e * 100) / 100 : null;
}

async function cuponsPorNome(nomes: string[]) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.rpc(
    "melhores_cupons_por_nome" as never,
    { p_nomes: nomes } as never,
  );
  const mapa = new Map<string, CupomLoja>();
  for (const l of (data ?? []) as (CupomLoja & { nome: string })[]) mapa.set(l.nome, l);
  return mapa;
}

/* ------------------------------------------------------------ API do ML */

const cacheVendedor = new Map<number, string | null>();

/* Mapa com concorrência limitada: os itens andam em paralelo (no máximo
   `limite` por vez) e o resultado volta na ordem de entrada. Usado onde o
   tempo era a soma de todas as chamadas (apelidos: até 25 /users em fila). */
export async function mapComLimite<T, R>(
  itens: T[],
  limite: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let i = 0;
  const trabalhadores = Array.from(
    { length: Math.max(1, Math.min(limite, itens.length)) },
    async () => {
      while (i < itens.length) {
        const k = i++;
        saida[k] = await fn(itens[k] as T);
      }
    },
  );
  await Promise.all(trabalhadores);
  return saida;
}

/* Nomes das lojas: memória, depois a tabela apelidos_ml, e só o que faltar
   vai à API (no máximo 25 por comparação). Cada loja custa uma consulta, uma
   vez na vida, em vez de uma por comparação. As consultas à API andam em
   paralelo (6 por vez, 09/12: a fila sequencial era o maior custo da
   comparação, 5 lojas custavam 5 chamadas em série). */
export async function apelidos(ids: number[], trilha: string[]) {
  const nomes = new Map<number, string | null>();
  const faltam = ids.filter((id) => {
    if (cacheVendedor.has(id)) {
      nomes.set(id, cacheVendedor.get(id) ?? null);
      return false;
    }
    return true;
  });
  if (!faltam.length) return nomes;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const tabela = () => supabaseAdmin.from("apelidos_ml" as never);
  try {
    const { data } = await tabela()
      .select("seller_id,apelido")
      .in("seller_id" as never, faltam as never);
    for (const l of (data ?? []) as { seller_id: number; apelido: string | null }[]) {
      nomes.set(Number(l.seller_id), l.apelido);
      cacheVendedor.set(Number(l.seller_id), l.apelido);
    }
  } catch {
    /* sem tabela: segue pela API */
  }
  const novos: { seller_id: number; apelido: string | null }[] = [];
  const paraApi = faltam.filter((id) => !nomes.has(id));
  for (const id of paraApi.slice(25)) nomes.set(id, null);
  /* Em paralelo (6 por vez): cada chamada é independente e o resultado volta
     na ordem de entrada; falha numa loja não trava as outras. */
  const achados = await mapComLimite(paraApi.slice(0, 25), 6, async (id) => {
    let nome: string | null = null;
    try {
      nome = (await mlGet<{ nickname?: string }>(`/users/${id}`)).nickname ?? null;
    } catch (e) {
      trilha.push(`users/${id} ${statusDe(e)}`);
      return { id, nome: null };
    }
    return { id, nome };
  });
  for (const { id, nome } of achados) {
    nomes.set(id, nome);
    cacheVendedor.set(id, nome);
    novos.push({ seller_id: id, apelido: nome });
  }
  if (novos.length) {
    try {
      await tabela().upsert(novos as never);
    } catch {
      /* fica só na memória */
    }
  }
  return nomes;
}

/* ------------------------------------------------------------- decisão */

export type Opcao = {
  item: string;
  url: string;
  vendedor: string | null;
  preco: number;
  economia: number;
  final: number;
  cupom: {
    id: number;
    titulo: string | null;
    teto: number | null;
    minimo: number | null;
    vence: string | null;
  } | null;
  /* Economia no custo total contra o anúncio colado (total dele menos total
     da opção); sem total conhecido, no preço após cupom. */
  ganho: number;
  finalAtual: number;
  motivo: "mais_barata" | "tem_cupom";
  achadoNaBusca: boolean;
  /* Foto e nome da ficha de catálogo: a extensão usa para a IA conferir se é
     o MESMO produto (caso da capinha com borda diferente, 24/09). */
  imagem: string | null;
  nomeCatalogo: string | null;
  /* true frete grátis, false frete pago, null a API não disse. */
  freteGratis: boolean | null;
  /* Valor do frete da lista oficial (shipping.cost). null quando grátis ou
     desconhecido. */
  custoFrete: number | null;
  /* Custo total: preço após cupom + frete conhecido. null = frete pago sem
     valor conhecido (total desconhecido, ordena por último). */
  total: number | null;
  /* Outro anúncio da MESMA loja do link colado, mais barato. */
  mesmaLoja?: boolean;
  /* Loja oficial da marca no marketplace (official_store_id na lista de
     ofertas). O site mostra o selo (Weslei, 27/09: adidas oficial era a
     mais barata do agasalho). */
  lojaOficial?: boolean | null;
};

export type Comparacao = {
  procurou: boolean;
  motivo: string | null;
  produto: {
    item: string | null;
    titulo: string | null;
    /* Foto da ficha oficial (para o colado que não foi lido). */
    imagem?: string | null;
    preco: number | null;
    vendedor: string | null;
    freteGratis?: boolean | null;
    lojaOficial?: boolean | null;
  } | null;
  opcoes: Opcao[];
  /* "api-oficial": the offers came from the official offers list.
     "alternativa": at least one candidate came from the fallback (buy-box
     winner, public search or fresh stored prices) because the official
     list refused (403). The trilha says which one fed each candidate. */
  fonte: "api-oficial" | "alternativa";
  /* Resposta de cada endereço da API nesta comparação. Fica gravada com o
     resultado, para dar para ver depois o que funcionou e o que não. */
  trilha?: string[];
  /* TODAS as outras lojas vistas com o mesmo produto (até 6), inclusive as
     mais caras, só para exibir: o cliente vê que foi comparado e quanto
     pagaria a mais em cada uma. Sem link (não são recomendação). */
  referencias?: {
    vendedor: string | null;
    preco: number;
    final: number;
    diferenca: number;
    cupom: string | null;
    url: string;
    imagem: string | null;
    nomeCatalogo: string | null;
    porNome: boolean;
    freteGratis: boolean | null;
    custoFrete: number | null;
    total: number | null;
    mesmaLoja?: boolean;
    lojaOficial?: boolean | null;
  }[];
  /* true quando o produto de catálogo foi achado pelo NOME (palpite forte),
     e não por estar ligado ao anúncio. O site avisa o cliente. */
  catalogoPorNome?: boolean;
  /* Anúncios do mesmo produto achados pelo Google (SerpApi) quando o
     catálogo oficial não resolveu. A extensão lê cada um e a Gemini confere
     pela foto antes de virar opção. */
  google?: AnuncioGoogle[];
};

type Candidato = {
  item: string;
  url: string;
  preco: number;
  /** Seller of the listing. 0 = unknown (fresh stored price without a
      seller on file): the card shows the price and the link, no store name,
      no coupon, and the id is never sent to /users or saved as a seller. */
  sellerId: number;
  achadoNaBusca: boolean;
  catalogo: string;
  freteGratis: boolean | null;
  custoFrete: number | null;
  lojaOficial: boolean | null;
};

/* O que a extensão já sabe do anúncio (ela lê a página que o CLIENTE colou).
   A API oficial não deixa ler anúncio de outra conta (403 medido em 24/09),
   então preço, loja e catálogo do anúncio original vêm daqui quando
   necessário. */
export type DicaAnuncio = {
  catalogo?: string | null;
  item?: string | null;
  preco?: number | null;
  vendedor?: string | null;
  titulo?: string | null;
  gtin?: string | null;
  marca?: string | null;
  modelo?: string | null;
  catalogoPagina?: string | null;
  /* Opção marcada no anúncio ("Edge 70"): faz parte de QUAL produto é. */
  variacao?: string | null;
};

/* O QUE A API OFICIAL PERMITE, medido com a conta do Weslei em 24/09/2026:
     /products/{catalogo}          200
     /products/{catalogo}/items    200  <- outras lojas do MESMO produto
     /items/{id} de outra conta    403
     /sites/MLB/search             403 COM o token do aplicativo; SEM token
                                   (leitura pública) responde — é a perna
                                   pública da busca (busca-guiada.ts), usada
                                   como fallback quando a lista oficial recusa.
   Então a comparação automática vale para produto de CATÁLOGO. Anúncio fora
   do catálogo não tem comparação pela API, e o site diz isso ao cliente. */
const statusDe = (e: unknown) => (e instanceof ErroApiMl ? String(e.status) : "falhou");

/** Nome de catálogo e título do anúncio falam do mesmo produto? Vale nos dois
 *  sentidos: nome de catálogo costuma ser mais curto que o título do anúncio
 *  ("Banco Mesa 1,80 m 8 Lugares" dentro de "Banco Que Vira Mesa 1,80 M - 8
 *  Lugares - Campeão De Vendas"). Números sempre precisam bater. */
const VARIANTES = new Set([
  "light",
  "lite",
  "luminous",
  "leve",
  "intense",
  "intenso",
  "intensa",
  "men",
  "masculino",
  "feminino",
  "kids",
  "infantil",
  "mini",
  "refil",
  "max",
  "plus",
  "ultra",
  "pro",
  "fine",
  "fino",
  "finos",
  "grossos",
  "cacheados",
  "cachos",
  "lisos",
  "loiros",
  "tonalizante",
  "noturno",
  "night",
  "day",
  "diurno",
  "sport",
  "black",
  "gold",
  "rose",
  "blue",
  "red",
  "white",
  "pink",
  "sensitive",
  "extra",
  "forte",
  "suave",
  "matte",
  "gloss",
]);

export function mesmoNome(tituloAnuncio: string, nomeCatalogo: string) {
  /* Ficha de PECA (carcaca, tampa, refil...) nunca e o aparelho (02/10,
     pedido 551: "Carcaca Controle De Acesso Intelbras" passava com a palavra
     extra "carcaca"). */
  if (pecaNoLugarDoAparelho(tituloAnuncio, nomeCatalogo)) return false;
  /* Números iguais nos DOIS sentidos (tamanho, volume, modelo). Sem isso,
     "Capa Anti Impacto Motorola" aceitava a capa do Moto E6, do Moto G54 e
     do iPhone 14 (teste de 24/09): o título não tinha número para conferir. */
  /* Versão diferente do mesmo nome (Light, Luminous, Men...) não é o mesmo
     produto: a busca do Wella Oil Reflections trouxe a versão Light 100ml,
     que tem os mesmos números e quase as mesmas palavras. */
  const va = new Set(palavras(tituloAnuncio).filter((w) => VARIANTES.has(w)));
  const vb = new Set(palavras(nomeCatalogo).filter((w) => VARIANTES.has(w)));
  if (va.size !== vb.size || [...va].some((w) => !vb.has(w))) return false;
  const nums = (t: string) =>
    [...new Set(palavras(t).filter((w) => /^\d+$/.test(w)))].sort().join(",");
  if (nums(tituloAnuncio) !== nums(nomeCatalogo)) return false;
  /* Nome de catálogo é curto e preciso: palavra dele que não está no título
     costuma ser OUTRO produto ("Água Perfumada Bamboo" para um anúncio de
     "Baunilha Âmbar", 24/09). Aceita no máximo uma, fora as genéricas, e o
     título precisa estar 60% dentro do nome. */
  const t = new Set(palavras(tituloAnuncio));
  const c = [...new Set(palavras(nomeCatalogo))];
  if (!t.size || !c.length) return false;
  const cobertura = [...t].filter((w) => c.includes(w)).length / t.size;
  const extras = c.filter((w) => !t.has(w) && !GENERICAS.has(w));
  return cobertura >= 0.6 && extras.length <= 1;
}

const GENERICAS = new Set([
  "litro",
  "litros",
  "unidade",
  "unidades",
  "peca",
  "pecas",
  "capa",
  "capinha",
  "case",
  "produto",
  "tamanho",
  "modelo",
  "cor",
  "linha",
  "marca",
  "lancamento",
  "profissional",
  "professional",
  "premium",
  "qualidade",
  "top",
  "atacado",
  "envio",
  "full",
]);

type BuscaCatalogo = { results?: { id?: string; name?: string; status?: string }[] };

/* A mesma ficha é lida na escolha e depois na comparação: guarda 5 minutos
   para não gastar duas consultas (limite da API, 429 em 24/09). */
const cacheOfertas = new Map<string, { em: number; lista: Record<string, unknown>[] }>();
export async function ofertasDoCatalogo(catalogo: string) {
  const c = cacheOfertas.get(catalogo);
  if (c && Date.now() - c.em < 5 * 60 * 1000) return c.lista;
  const r = await mlGet<{ results?: Record<string, unknown>[] }>(
    `/products/${catalogo}/items?limit=20`,
  );
  const lista = r.results ?? [];
  if (cacheOfertas.size > 200) cacheOfertas.clear();
  cacheOfertas.set(catalogo, { em: Date.now(), lista });
  return lista;
}

/* FRETE PARA O COMPRADOR (26/09). A lista oficial de ofertas traz
   shipping.cost, o frete que o comprador paga (medido no Baba Black:
   AHFDEGCAB89611 R$ 57 com cost 44,92, free_shipping false, mode me2, novo;
   Camelo cost 0; BRENNODAPAZCARMO free_shipping true e cost 0).
   free_shipping sozinho diz só se o VENDEDOR banca: false com cost 0 é
   frete grátis para o comprador (Tomate W12, "Chegará grátis amanhã").
     - free_shipping true ou cost 0  -> grátis (true);
     - cost > 0                      -> pago (false);
     - sem cost e sem flag true      -> não sei (null: a tela não afirma). */
export function freteDaOferta(o: Record<string, unknown>): boolean | null {
  const sh = (o["shipping"] ?? {}) as { free_shipping?: unknown; cost?: unknown };
  if (sh.free_shipping === true) return true;
  const custo = typeof sh.cost === "number" ? sh.cost : Number.NaN;
  if (Number.isFinite(custo)) return custo <= 0;
  return null;
}

/** Valor do frete da lista oficial (shipping.cost), em reais. null quando
 *  grátis (cost 0 ou free_shipping) ou desconhecido (sem cost). Junto com
 *  freteDaOferta, alimenta o custo total da oferta. */
export function custoFreteDaOferta(o: Record<string, unknown>): number | null {
  const sh = (o["shipping"] ?? {}) as { cost?: unknown };
  const custo = typeof sh.cost === "number" ? sh.cost : Number.NaN;
  if (!Number.isFinite(custo) || custo <= 0) return null;
  return Math.round(custo * 100) / 100;
}

/* COMO ACHAR O MESMO PRODUTO, SEJA QUAL FOR O LINK COLADO.

   O cliente não sabe se o link é de catálogo (/p/MLB...), de produto de
   vendedor (/up/MLBU...), anúncio avulso (MLB-...) ou compartilhamento. Então
   o produto é identificado pelo que ELE É, na ordem do mais exato ao menos:

     1. catálogo no próprio link                          -> exato
     2. (/user-products: 403 para produto de outra conta, medido em 24/09)
     3. catálogo citado na página do anúncio, CONFERIDO: só vale se a lista de
        ofertas desse catálogo contém o próprio anúncio   -> exato
     4. código de barras (GTIN/EAN, dígito verificador conferido) buscado no
        catálogo oficial (/products/search?product_identifier=)   -> exato
     5. marca + modelo buscados no catálogo; o modelo precisa aparecer no nome
                                                          -> palpite forte
     6. título do anúncio buscado no catálogo; nomes e números precisam bater
                                                          -> palpite forte
   Tudo pela API oficial. Nenhuma página do Mercado Livre é lida aqui. */
/* Devolve ATÉ 8 produtos de catálogo. O mesmo produto físico às vezes
   existe em mais de uma ficha de catálogo (medido em 24/09: o Wella Oil
   Reflections 100ml da Fragranciaria não trouxe a Amobeleza, que vende o
   mesmo frasco). Por isso, nas buscas por nome, as ofertas de todas as fichas
   aceitas entram juntas na comparação. */
async function catalogoDoAnuncio(
  url: string,
  dica: DicaAnuncio,
  itemAtual: string | null,
  trilha: string[],
) {
  /* /user-products/{MLBU} respondeu 403 ("caller is not allowed to access
     this user product") no teste de 24/09 com a conta do Weslei: so o dono
     do produto le. Por isso nao e chamado; os passos abaixo cobrem. */
  void url;

  const daPagina = (dica.catalogoPagina ?? "").toUpperCase();
  if (/^MLB\d{5,}$/.test(daPagina) && itemAtual) {
    try {
      const ofertas = await ofertasDoCatalogo(daPagina);
      const contem = ofertas.some(
        (o) => String(o["item_id"] ?? o["id"] ?? "").toUpperCase() === itemAtual,
      );
      trilha.push(`catalogo-da-pagina ${daPagina} contem-o-anuncio=${contem ? "sim" : "nao"}`);
      if (contem) return { catalogos: [daPagina], porNome: false };
    } catch (e) {
      trilha.push(`catalogo-da-pagina ${statusDe(e)}`);
    }
  }

  const buscar = async (rotulo: string, params: string, aceitar: (nome: string) => boolean) => {
    const achados: string[] = [];
    try {
      const r = await mlGet<BuscaCatalogo>(
        `/products/search?status=active&site_id=MLB&${params}&limit=20`,
      );
      const lista = (r.results ?? []).filter((p) => p.id);
      const aceitos = lista.filter((x) => aceitar(x.name ?? ""));
      /* Entre os aceitos, ficam os que têm oferta de loja (até 8). As
         conferências andam juntas (4 por vez), não em fila. */
      const conferidos = await mapComLimite(aceitos.slice(0, 12), 4, async (p) => {
        const ofertas = await ofertasDoCatalogo(p.id!).catch((e) => {
          trilha.push(`products/${p.id}/items ${statusDe(e)}`);
          return [];
        });
        if (!ofertas.length) trilha.push(`products/${p.id}/items sem-ofertas`);
        return ofertas.length ? p.id!.toUpperCase() : null;
      });
      for (const id of conferidos) {
        if (id) achados.push(id);
        if (achados.length >= 8) break;
      }
      trilha.push(
        `${rotulo} 200 resultados=${lista.length} aceitos=${aceitos.map((x) => `${x.id}:${(x.name ?? "").slice(0, 50)}`).join(" | ") || "nenhum"} escolhidos=${achados.join(",") || "nenhum"}`,
      );
    } catch (e) {
      trilha.push(`${rotulo} ${statusDe(e)}`);
    }
    return achados;
  };

  if (dica.gtin && /^\d{8,14}$/.test(dica.gtin)) {
    const c = await buscar("gtin", `product_identifier=${dica.gtin}`, () => true);
    if (c.length) return { catalogos: c, porNome: false };
  }

  /* Com variação marcada, ela entra no nome procurado e precisa bater (os
     números dela também). Capa "para Motorola" + "Edge 70" só aceita ficha
     de capa do Edge 70. */
  const variacao = (dica.variacao ?? "").trim();
  if (variacao) trilha.push(`variacao=${variacao}`);
  const titulo = `${(dica.titulo ?? "").trim()} ${variacao}`.trim();
  const modelo = (dica.modelo ?? "").trim();
  const juntos = new Set<string>();
  if (modelo) {
    const q = normPalavra(`${dica.marca ?? ""} ${modelo}`)
      .split(" ")
      .slice(0, 8)
      .join(" ");
    const tokensModelo = palavras(modelo);
    const c = await buscar("marca-modelo", `q=${encodeURIComponent(q)}`, (nome) => {
      const b = new Set(palavras(nome));
      return (
        tokensModelo.length > 0 &&
        tokensModelo.every((w) => b.has(w)) &&
        (!titulo || mesmoNome(titulo, nome))
      );
    });
    c.forEach((x) => juntos.add(x));
  }

  if (titulo) {
    /* A variação vai inteira no fim da busca, sem ser cortada. */
    const base = normPalavra(dica.titulo ?? "")
      .split(" ")
      .filter(Boolean)
      .slice(0, variacao ? 8 : 10)
      .join(" ");
    const q = `${base} ${normPalavra(variacao)}`.trim();
    const c = await buscar("titulo", `q=${encodeURIComponent(q)}`, (nome) =>
      mesmoNome(titulo, nome),
    );
    c.forEach((x) => juntos.add(x));
  }
  if (juntos.size) return { catalogos: [...juntos].slice(0, 8), porNome: true };
  return null;
}

/* ------------------------------------------------------- escolha por total */

/** O que a escolha precisa saber de cada candidato (sem nomes nem cupons do
 *  banco: só números, para dar para testar sem API nem banco). */
export type CandidatoEscolha = {
  item: string;
  url: string;
  preco: number;
  sellerId: number;
  /** Desconto do cupom desta oferta neste preço (0 sem cupom). */
  economiaCupom: number;
  achadoNaBusca: boolean;
  catalogo: string;
  freteGratis: boolean | null;
  custoFrete: number | null;
  lojaOficial: boolean | null;
  /** Outro anúncio da MESMA loja do link colado. */
  mesmaLoja: boolean;
  /** É o próprio anúncio colado. */
  ehItemAtual: boolean;
};

/** Opção já escolhida, sem nome de loja, cupom detalhado nem imagem: o motor
 *  completa esses dados depois. `total` é o custo total (final + frete) e
 *  `ganho` é a economia no custo total contra o anúncio colado. */
export type OpcaoEscolhida = {
  item: string;
  url: string;
  sellerId: number;
  preco: number;
  economia: number;
  final: number;
  total: number | null;
  ganho: number;
  motivo: Opcao["motivo"];
  achadoNaBusca: boolean;
  catalogo: string;
  freteGratis: boolean | null;
  custoFrete: number | null;
  mesmaLoja: boolean;
  lojaOficial: boolean | null;
};

export type ContextoEscolha = {
  /** Preço do anúncio colado (página), para a regra da mesma loja. */
  precoAtual: number | null;
  /** Preço do anúncio colado após o cupom dele. */
  finalAtual: number;
  /** Custo total do anúncio colado (null = frete pago sem valor conhecido). */
  totalAtual: number | null;
  /** Desconto do cupom do anúncio colado (0 sem cupom). */
  economiaAqui: number;
  /** Frete do anúncio colado (false = pago). */
  freteAqui: boolean | null;
};

const arredonda = (v: number) => Math.round(v * 100) / 100;

/** Compara duas opções pelo custo total. Custo desconhecido (frete pago sem
 *  valor) vai depois de todo custo conhecido: nunca passa na frente de uma
 *  com frete grátis. Desempate pelo preço após cupom e, por último, pelo
 *  cupom. */
export function compararPorCustoTotal(
  a: { total: number | null; final: number; economia: number },
  b: { total: number | null; final: number; economia: number },
): number {
  if ((a.total == null) !== (b.total == null)) return a.total == null ? 1 : -1;
  if (a.total != null && b.total != null && a.total !== b.total) return a.total - b.total;
  return a.final - b.final || (b.economia > 0 ? 1 : 0) - (a.economia > 0 ? 1 : 0);
}

/** Escolha das opções (B3, 09/12/2026): mais barata por pelo menos R$ 2 no
 *  CUSTO TOTAL, ou com cupom quando a loja do cliente não tem (sem sair mais
 *  cara no total). Nunca a própria loja. Frete pago nunca vira recomendação
 *  quando o anúncio do cliente tem frete grátis (proteção que já existia).
 *  Sem total conhecido dos dois lados, o ganho cai para o preço após cupom,
 *  mas a ordem continua pelo total: frete pago sem valor fica por último. */
export function escolherOpcoes(
  candidatos: CandidatoEscolha[],
  ctx: ContextoEscolha,
): OpcaoEscolhida[] {
  const porLoja = new Map<number, OpcaoEscolhida>();
  for (const c of candidatos) {
    /* Mesma loja do link colado: só entra quando é OUTRO anúncio dela mais
       barato (Camelo, 25/09: R$ 78,54 x R$ 86,90 no anúncio colado). */
    if (c.ehItemAtual) continue;
    if (c.mesmaLoja && !(ctx.precoAtual != null && ctx.precoAtual - c.preco >= 0.5)) continue;
    const final = arredonda(c.preco - c.economiaCupom);
    const total = custoTotalDaOferta({
      final,
      freteGratis: c.freteGratis,
      custoFrete: c.custoFrete,
    });
    const ganhoTotal =
      total != null && ctx.totalAtual != null ? arredonda(ctx.totalAtual - total) : null;
    const ganho = ganhoTotal ?? arredonda(ctx.finalAtual - final);
    const temCupom = c.economiaCupom > 0;
    let motivo: Opcao["motivo"] | null = null;
    if (ganho >= 2) motivo = "mais_barata";
    else if (
      !ctx.economiaAqui &&
      temCupom &&
      (total != null && ctx.totalAtual != null
        ? total <= ctx.totalAtual
        : final <= ctx.finalAtual)
    )
      motivo = "tem_cupom";
    if (!motivo) continue;
    /* Frete pago nunca vira recomendação (a não ser que o anúncio do cliente
       também tenha frete pago): fica só na tabela, marcado. */
    if (c.freteGratis === false && ctx.freteAqui !== false) continue;
    const opcao: OpcaoEscolhida = {
      item: c.item,
      url: c.url,
      sellerId: c.sellerId,
      preco: c.preco,
      economia: c.economiaCupom,
      final,
      total,
      /* A economia exibida é só no total: com o total desconhecido (frete
         pago sem valor), a diferença no produto não é economia — o frete
         pode virar o jogo. A opção continua na tabela, sem "economiza". */
      ganho: ganhoTotal != null ? Math.max(ganhoTotal, 0) : 0,
      motivo,
      achadoNaBusca: c.achadoNaBusca,
      catalogo: c.catalogo,
      freteGratis: c.freteGratis,
      custoFrete: c.custoFrete,
      mesmaLoja: c.mesmaLoja,
      lojaOficial: c.lojaOficial,
    };
    const atual = porLoja.get(c.sellerId);
    if (!atual || compararPorCustoTotal(opcao, atual) < 0) porLoja.set(c.sellerId, opcao);
  }
  return [...porLoja.values()].sort(compararPorCustoTotal).slice(0, 3);
}

/* ------------------------------------------------- fallback sem a lista oficial */

type BuyBoxWinner = {
  item_id?: string;
  price?: number;
  seller_id?: number;
  shipping?: { free_shipping?: boolean; cost?: number };
  official_store_id?: number | null;
};

/** Fresh stored prices for one catalog product (robot + acervo, <= 12 h).
    The stored price is the last collected price, never invented; the seller
    is unknown (0), so the card shows price + link, no store name. A
    database failure is just "no stored prices", never an error. */
async function precosArmazenados(catalogo: string): Promise<Candidato[]> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const desde = new Date(Date.now() - PRECO_ROBO_HORAS * 3600_000).toISOString();
    const saida: Candidato[] = [];
    /* As duas leituras são independentes: andam juntas, não em fila. */
    const [robo, acervo] = await Promise.all([
      supabaseAdmin
        .from("precos_robo" as never)
        .select("item,preco,loja_oficial,lido_em")
        .eq("produto" as never, catalogo as never)
        .gte("lido_em" as never, desde as never)
        .limit(10)
        .then((r) => r.data),
      supabaseAdmin
        .from("acervo_ofertas" as never)
        .select("item,preco,frete_gratis,loja_oficial,atualizado_em")
        .eq("produto" as never, catalogo as never)
        .gte("atualizado_em" as never, desde as never)
        .limit(10)
        .then((r) => r.data),
    ]);
    for (const l of (robo ?? []) as {
      item?: string | null;
      preco?: number | string | null;
      loja_oficial?: boolean | null;
    }[]) {
      const item = String(l.item ?? "").toUpperCase();
      const preco = Number(l.preco);
      if (!/^MLB\d+$/.test(item) || !(preco > 0)) continue;
      saida.push({
        item,
        url: urlDaOferta(catalogo, item),
        preco,
        sellerId: 0,
        achadoNaBusca: false,
        catalogo,
        freteGratis: null,
        custoFrete: null,
        lojaOficial: l.loja_oficial ?? null,
      });
    }
    for (const l of (acervo ?? []) as {
      item?: string | null;
      preco?: number | string | null;
      frete_gratis?: boolean | null;
      loja_oficial?: boolean | null;
    }[]) {
      const item = String(l.item ?? "").toUpperCase();
      const preco = Number(l.preco);
      if (!/^MLB\d+$/.test(item) || !(preco > 0)) continue;
      if (saida.some((c) => c.item === item)) continue;
      saida.push({
        item,
        url: urlDaOferta(catalogo, item),
        preco,
        sellerId: 0,
        achadoNaBusca: false,
        catalogo,
        freteGratis: typeof l.frete_gratis === "boolean" ? l.frete_gratis : null,
        custoFrete: null,
        lojaOficial: l.loja_oficial ?? null,
      });
    }
    return saida;
  } catch {
    return [];
  }
}

/** Candidates when /products/{id}/items refuses or comes back empty, in
    order: (1) the buy-box winner of the ficha already read, (2) the public
    search by title filtered to this catalog, (3) fresh stored prices.
    Every candidate carries a real price and a real link; the trilha records
    which source fed it. The reads never throw. */
export async function candidatosDaAlternativa(
  catalogo: string,
  titulo: string | null,
  winner: BuyBoxWinner | null,
  catalogoPorNome: boolean,
  trilha: string[],
): Promise<Candidato[]> {
  const saida: Candidato[] = [];
  const vistos = new Set<string>();
  const empurrar = (c: Candidato, origem: string) => {
    if (vistos.has(c.item)) return;
    vistos.add(c.item);
    saida.push(c);
    trilha.push(`alternativa ${origem} ${c.item} R$${c.preco}`);
  };
  if (winner) {
    const item = String(winner.item_id ?? "").toUpperCase();
    const preco = Number(winner.price);
    const sellerId = Number(winner.seller_id);
    if (/^MLB\d+$/.test(item) && preco > 0) {
      empurrar(
        {
          item,
          url: urlDaOferta(catalogo, item),
          preco,
          sellerId: Number.isFinite(sellerId) && sellerId > 0 ? sellerId : 0,
          achadoNaBusca: catalogoPorNome,
          catalogo,
          freteGratis: freteDaOferta(winner as unknown as Record<string, unknown>),
          custoFrete: custoFreteDaOferta(winner as unknown as Record<string, unknown>),
          lojaOficial: winner.official_store_id != null,
        },
        "buy-box",
      );
    }
  }
  /* Busca pública e preços guardados são independentes: andam juntas, não
     em fila. A ordem de preferência é mantida na hora de empurrar (buy-box,
     busca pública, estoque), e a dedup por item continua valendo. */
  const [publicos, guardados] = await Promise.all([
    titulo ? buscarNaBuscaPublica([titulo], { tipo: null }).catch(() => []) : [],
    precosArmazenados(catalogo),
  ]);
  for (const r of publicos) {
    if (r.produto !== catalogo || r.preco == null) continue;
    empurrar(
      {
        item: r.item,
        url: r.url,
        preco: r.preco,
        sellerId: r.sellerId ?? 0,
        achadoNaBusca: catalogoPorNome,
        catalogo,
        freteGratis: r.freteGratis ?? null,
        custoFrete: null,
        lojaOficial: r.lojaOficial ?? null,
      },
      "busca-publica",
    );
  }
  for (const c of guardados)
    empurrar({ ...c, achadoNaBusca: catalogoPorNome }, "estoque");
  return saida;
}

export async function compararMesmoProduto(
  url: string,
  dica: DicaAnuncio = {},
): Promise<Comparacao> {
  const ids = idsDoLink(url);
  const trilha: string[] = [];
  const direto = (ids.catalogo ?? dica.catalogo ?? null)?.toUpperCase() ?? null;
  let catalogos: string[] = direto ? [direto] : [];
  let catalogoPorNome = false;
  const itemAtual = (ids.item ?? dica.item ?? null)?.toUpperCase() ?? null;
  if (!catalogos.length) {
    const achado = await catalogoDoAnuncio(url, dica, itemAtual, trilha);
    if (achado) {
      catalogos = achado.catalogos;
      catalogoPorNome = achado.porNome;
    }
  }
  const catalogo = catalogos[0] ?? null;
  if (!catalogo && trilha.some((t) => / 429$/.test(t))) {
    return {
      procurou: false,
      motivo: "limite de consultas da API oficial atingido",
      produto: null,
      opcoes: [],
      fonte: "api-oficial",
      trilha,
    };
  }
  if (!catalogo) {
    /* Fora do catálogo: pede ao Google os anúncios do mesmo produto. */
    const consulta = `${dica.titulo ?? ""} ${dica.variacao ?? ""}`.trim();
    const google = consulta
      ? (await anunciosPeloGoogle(consulta, trilha)).filter((g) => g.item !== itemAtual)
      : [];
    return {
      procurou: false,
      motivo:
        "não achei o mesmo produto (mesmo código de barras, marca e modelo) sendo vendido por outras lojas no catálogo oficial do Mercado Livre",
      produto: null,
      opcoes: [],
      fonte: "api-oficial",
      trilha,
      google,
    };
  }

  try {
    /* 1. Nome do produto de catálogo (só para exibir). */
    let titulo: string | null = null;
    /* Nome e foto de cada ficha (uma consulta por ficha). O buy-box winner
       da ficha fica guardado: é o fallback quando a lista oficial recusa.
       As fichas são independentes: todas andam juntas, não em fila. */
    const fichas = new Map<string, { nome: string | null; imagem: string | null }>();
    const buyBox = new Map<string, BuyBoxWinner | null>();
    const fichasLidas = await Promise.all(
      catalogos.map(async (cat) => {
        try {
          const f = await mlGet<{
            name?: string;
            pictures?: { url?: string; secure_url?: string }[];
            buy_box_winner?: BuyBoxWinner;
          }>(`/products/${cat}`);
          const img = f.pictures?.[0]?.secure_url ?? f.pictures?.[0]?.url ?? null;
          return {
            cat,
            ficha: {
              nome: f.name ?? null,
              imagem: img ? img.replace(/^http:/, "https:") : null,
            },
            winner: f.buy_box_winner ?? null,
          };
        } catch {
          return { cat, ficha: { nome: null, imagem: null }, winner: null };
        }
      }),
    );
    for (const { cat, ficha, winner } of fichasLidas) {
      fichas.set(cat, ficha);
      buyBox.set(cat, winner);
    }
    titulo = fichas.get(catalogo)?.nome ?? null;

    /* 2. Todas as ofertas do mesmo produto, de lojas diferentes. As listas
       de cada ficha andam juntas; a perna alternativa de cada ficha vazia
       também. A junção mantém a ordem dos catálogos. */
    const candidatos: Candidato[] = [];
    let usouAlternativa = false;
    const listasPorCatalogo = await Promise.all(
      catalogos.map(async (cat) => {
        try {
          return { cat, lista: await ofertasDoCatalogo(cat) };
        } catch (e) {
          trilha.push(`products/${cat}/items ${statusDe(e)}`);
          return { cat, lista: [] as Record<string, unknown>[] };
        }
      }),
    );
    const alternativasPorCatalogo = await Promise.all(
      listasPorCatalogo
        .filter(({ lista }) => !lista.length)
        .map(async ({ cat }) => ({
          cat,
          alt: await candidatosDaAlternativa(
            cat,
            titulo,
            buyBox.get(cat) ?? null,
            catalogoPorNome,
            trilha,
          ),
        })),
    );
    const alternativaDe = new Map(
      alternativasPorCatalogo.map(({ cat, alt }) => [cat, alt] as const),
    );
    /* FALLBACK (09/12, tres-problemas): a lista oficial recusa (403) com
       o token do aplicativo, então a comparação não morre no primeiro
       catálogo: os candidatos vêm do buy-box da ficha, da busca pública
       e dos preços frescos guardados — preço e link reais, origem na
       trilha. Sem candidato nenhum, a comparação segue vazia e diz isso. */
    for (const { cat, lista } of listasPorCatalogo) {
      if (!lista.length) {
        const alt = alternativaDe.get(cat) ?? [];
        if (alt.length) usouAlternativa = true;
        for (const c of alt)
          if (!candidatos.some((x) => x.item === c.item)) candidatos.push(c);
        continue;
      }
      for (const o of lista) {
        const item = String(o["item_id"] ?? o["id"] ?? "");
        const preco = Number(o["price"]);
        const sellerId = Number(o["seller_id"] ?? (o["seller"] as { id?: number } | undefined)?.id);
        if (!item || !Number.isFinite(preco) || preco <= 0 || !Number.isFinite(sellerId)) continue;
        if (candidatos.some((c) => c.item === item)) continue;
        /* Prova do frete: os campos crus das 3 primeiras ofertas (26/09). */
        if (candidatos.length < 3)
          trilha.push(
            `frete ${item} shipping=${JSON.stringify(o["shipping"] ?? null).slice(0, 200)} condition=${String(o["condition"] ?? "?")}`,
          );
        candidatos.push({
          item,
          url: urlDaOferta(cat, item),
          preco,
          sellerId,
          achadoNaBusca: catalogoPorNome,
          catalogo: cat,
          /* FRETE (Weslei, 25/09): R$ 57 com frete pago saía mais caro que
             R$ 86,90 com frete grátis. */
          freteGratis: freteDaOferta(o),
          custoFrete: custoFreteDaOferta(o),
          lojaOficial: "official_store_id" in o ? o["official_store_id"] != null : null,
        });
      }
    }

    /* 3. A oferta que o cliente estava vendo. O preço é o que a extensão leu
          NA PÁGINA (o que o cliente vê e o que a tabela mostra); a lista da
          API só entra sem ele. Medido em 26/09 (Advocate): a API dava
          R$ 169,90 e a página R$ 147,81, e a economia saía R$ 25 onde era
          R$ 2,91. */
    const minha = candidatos.find((c) => c.item === itemAtual) ?? null;
    const preco = dica.preco ?? minha?.preco ?? null;

    /* 4. Nome de cada loja e o cupom dela no banco. */
    /* Nome de TODAS as lojas: loja mais cara com cupom pode sair mais barata
       no final (caso da Amobeleza). Os nomes ficam guardados, então isso só
       custa consulta na primeira vez que a loja aparece. */
    /* sellerId 0 = vendedor desconhecido (preço guardado): nunca vai para
       /users nem para apelidos_ml. */
    const sellers = [
      ...new Set([...candidatos].sort((a, b) => a.preco - b.preco).map((c) => c.sellerId)),
    ]
      .filter((id) => id > 0)
      .slice(0, 60);
    const nomes = await apelidos(sellers, trilha);
    const cupons = await cuponsPorNome(
      [...nomes.values(), dica.vendedor].filter(Boolean) as string[],
    );
    const cupomDe = (sellerId: number) => {
      const n = nomes.get(sellerId);
      return n ? (cupons.get(norm(n)) ?? null) : null;
    };

    const vendedorAqui = minha
      ? (nomes.get(minha.sellerId) ?? dica.vendedor ?? null)
      : (dica.vendedor ?? null);
    const cupomAqui = minha
      ? cupomDe(minha.sellerId)
      : dica.vendedor
        ? (cupons.get(norm(dica.vendedor)) ?? null)
        : null;
    const economiaAqui = economiaDoCupom(cupomAqui, preco) ?? 0;
    const finalAtual = preco != null ? preco - economiaAqui : null;
    const freteAqui = minha?.freteGratis ?? null;
    const produto = {
      item: itemAtual,
      titulo,
      imagem: fichas.get(catalogo)?.imagem ?? null,
      preco,
      vendedor: vendedorAqui,
      freteGratis: freteAqui,
      lojaOficial: minha?.lojaOficial ?? null,
    };
    const item = minha ? { id: minha.item, seller_id: minha.sellerId } : null;
    const ehMinhaLoja = (sellerId: number) =>
      (item && sellerId === item.seller_id) ||
      (!!dica.vendedor &&
        !!nomes.get(sellerId) &&
        norm(nomes.get(sellerId)) === norm(dica.vendedor));

    if (finalAtual == null) {
      return {
        procurou: false,
        motivo: "não consegui o preço do anúncio",
        produto,
        opcoes: [],
        fonte: "api-oficial",
        trilha,
      };
    }

    /* 4. Escolha pelo CUSTO TOTAL (B3): mais barata por pelo menos R$ 2 no
          total, ou com cupom quando a loja do cliente não tem (sem sair mais
          cara no total). Nunca a própria loja. */
    /* Mesma loja do link colado: só entra quando é OUTRO anúncio dela mais
       barato (Camelo, 25/09: R$ 78,54 x R$ 86,90 no anúncio colado). */
    const foraDaComparacao = (c: Candidato) =>
      c.item === itemAtual ||
      (ehMinhaLoja(c.sellerId) && !(preco != null && preco - c.preco >= 0.5));
    const custoFreteAqui = minha?.custoFrete ?? null;
    const totalAtual = custoTotalDaOferta({
      final: finalAtual,
      freteGratis: freteAqui,
      custoFrete: custoFreteAqui,
    });
    const opcoes = escolherOpcoes(
      candidatos.map((c) => ({
        item: c.item,
        url: c.url,
        preco: c.preco,
        sellerId: c.sellerId,
        economiaCupom: economiaDoCupom(cupomDe(c.sellerId), c.preco) ?? 0,
        achadoNaBusca: c.achadoNaBusca,
        catalogo: c.catalogo,
        freteGratis: c.freteGratis,
        custoFrete: c.custoFrete,
        lojaOficial: c.lojaOficial,
        mesmaLoja: Boolean(ehMinhaLoja(c.sellerId)),
        ehItemAtual: c.item === itemAtual,
      })),
      { precoAtual: preco, finalAtual, totalAtual, economiaAqui, freteAqui },
    ).map((e): Opcao => {
      const cupom = cupomDe(e.sellerId);
      const temCupom = e.economia > 0;
      return {
        item: e.item,
        url: e.url,
        vendedor: nomes.get(e.sellerId) ?? null,
        preco: e.preco,
        economia: e.economia,
        final: e.final,
        cupom:
          temCupom && cupom
            ? {
                id: cupom.id,
                titulo: cupom.desconto,
                teto: cupom.sem_teto ? null : cupom.teto,
                minimo: cupom.compra_min,
                vence: cupom.vence,
              }
            : null,
        ganho: e.ganho,
        finalAtual,
        motivo: e.motivo,
        achadoNaBusca: e.achadoNaBusca,
        imagem: fichas.get(e.catalogo)?.imagem ?? null,
        nomeCatalogo: fichas.get(e.catalogo)?.nome ?? null,
        freteGratis: e.freteGratis,
        custoFrete: e.custoFrete,
        total: e.total,
        mesmaLoja: e.mesmaLoja,
        lojaOficial: e.lojaOficial,
      };
    });
    /* Referências pelo custo total também: a tabela mostra quanto o cliente
       pagaria a mais em cada loja, com o frete dentro. */
    const refPorLoja = new Map<number, NonNullable<Comparacao["referencias"]>[number]>();
    for (const c of candidatos) {
      if (foraDaComparacao(c)) continue;
      const cupom = cupomDe(c.sellerId);
      const economia = economiaDoCupom(cupom, c.preco) ?? 0;
      const final = arredonda(c.preco - economia);
      const total = custoTotalDaOferta({
        final,
        freteGratis: c.freteGratis,
        custoFrete: c.custoFrete,
      });
      const atual = refPorLoja.get(c.sellerId);
      if (
        atual &&
        compararPorCustoTotal(
          { total, final, economia },
          { total: atual.total, final: atual.final, economia: 0 },
        ) >= 0
      )
        continue;
      const diferenca =
        total != null && totalAtual != null
          ? arredonda(total - totalAtual)
          : arredonda(final - finalAtual);
      refPorLoja.set(c.sellerId, {
        vendedor: nomes.get(c.sellerId) ?? null,
        preco: c.preco,
        final,
        url: c.url,
        imagem: fichas.get(c.catalogo)?.imagem ?? null,
        nomeCatalogo: fichas.get(c.catalogo)?.nome ?? null,
        porNome: c.achadoNaBusca,
        freteGratis: c.freteGratis,
        custoFrete: c.custoFrete,
        total,
        mesmaLoja: Boolean(ehMinhaLoja(c.sellerId)),
        lojaOficial: c.lojaOficial,
        diferenca,
        cupom: economia ? (cupom?.desconto ?? null) : null,
      });
    }
    const referencias = ordenarPorCustoTotal([...refPorLoja.values()]).slice(0, 6);

    trilha.push(
      `catalogos=${catalogos.join(",")} ofertas=${candidatos.length} final-aqui=${finalAtual} total-aqui=${totalAtual ?? "?"} frete-conhecido=${candidatos.filter((c) => c.freteGratis != null).length} frete-aqui=${freteAqui}`,
    );
    /* Cada loja vista e o que ela daria, para conferir depois por que uma
       loja não virou opção. */
    for (const c of [...candidatos].sort((a, b) => a.preco - b.preco).slice(0, 30)) {
      const cupom = cupomDe(c.sellerId);
      trilha.push(
        `loja ${nomes.get(c.sellerId) ?? c.sellerId} ${c.item} R$${c.preco} frete=${c.freteGratis == null ? "?" : c.freteGratis ? "gratis" : "pago"} cupom=${cupom ? cupom.desconto : "-"} final=${Math.round((c.preco - (economiaDoCupom(cupom, c.preco) ?? 0)) * 100) / 100} total=${custoTotalDaOferta({ final: Math.round((c.preco - (economiaDoCupom(cupom, c.preco) ?? 0)) * 100) / 100, freteGratis: c.freteGratis, custoFrete: c.custoFrete }) ?? "?"}`,
      );
    }
    return {
      procurou: true,
      motivo: null,
      produto,
      opcoes,
      referencias,
      fonte: usouAlternativa ? "alternativa" : "api-oficial",
      trilha,
      catalogoPorNome,
    };
  } catch (e) {
    const status = e instanceof ErroApiMl ? e.status : 0;
    const motivo =
      status === 401 || status === 403
        ? "a API oficial do Mercado Livre pediu autorização (configurar o aplicativo)"
        : status === 429
          ? "limite de consultas da API oficial atingido"
          : "a API oficial do Mercado Livre não respondeu";
    trilha.push(`erro ${statusDe(e)}`);
    return { procurou: false, motivo, produto: null, opcoes: [], fonte: "api-oficial", trilha };
  }
}
