/* LINK DE AFILIADO SEMPRE (Weslei, 26/09 e 05/10: "garanta que seja
   devolvido sempre o link que me gere comissão"). Só o encurtado do
   programa de afiliados (meli.la) é link de compra; qualquer outro endereço
   é descartado e o botão passa a gerar o link de afiliado no clique (o
   endereço do anúncio continua em `url`).

   DUAS CAMADAS (B4, 09/12): formato e dono. As funções `ehLinkDe*` e
   `ehLinkDeCompra` só provam o FORMATO (um meli.la bem-formado, um
   amazon.com.br com tag, um encurtado da Shopee): qualquer afiliado passa
   nelas, e elas só servem para classificar e para os caminhos de origem
   confiável (a API de afiliados da Shopee e a API da Amazon, chamadas com
   as credenciais do Weslei, e os links que a extensão gerou e gravou em
   `geracoes`). O DONO só é provado pela camada verificada abaixo
   (`donoProvado`, `soAfiliadoVerificado`, `analiseSoComAfiliadoVerificada`):
   o código meli.la tem que estar na lista dele (config no banco +
   `geracoes`), o amzn.to tem que resolver para um amazon.com.br com a tag
   dele, e o encurtado da Shopee tem que estar na lista dele ou resolver
   para um endereço com o ID de afiliado dele. Encurtado que não resolve,
   ou código que não é dele, NÃO vira link de compra: sem prova de dono,
   o botão gera o link dele no clique. */

import { ehTituloDeDesafio } from "@/lib/titulo-desafio";

/* FORMATO (não prova o dono): meli.la bem-formado, qualquer código. */
export const ehLinkDeAfiliado = (u: unknown): u is string =>
  typeof u === "string" && /^https:\/\/meli\.la\/[A-Za-z0-9]+\/?$/.test(u.trim());

/** O link, se for de afiliado; senão null. Com `colado`: o meli.la que o
    cliente colou nunca volta como link de compra (Weslei, 31/10: "converta
    links afiliados de terceiros para o meu"); o botão gera o DELE no clique.
    Com `codigos`: o dono é provado (o código tem que estar na lista dele);
    sem `codigos`, vale só o formato + colado (pré-filtro: quem exibe tem
    que usar a variante verificada, `soAfiliadoVerificado`). */
export const soAfiliado = (
  u: unknown,
  colado?: string | null,
  codigos?: CodigosAfiliado | null,
): string | null => {
  if (codigos)
    return donoProvado(u, codigos, { colado }) && typeof u === "string" ? u.trim() : null;
  return ehLinkDeAfiliado(u) && !mesmoMeliLa(u, colado) ? u.trim() : null;
};

/* O colado pode ser o texto todo do compartilhar ("Olha: https://meli.la/X"). */
const mesmoMeliLa = (link: string, colado: unknown) => {
  const codigo = /meli\.la\/([A-Za-z0-9]+)/i.exec(link)?.[1];
  return (
    !!codigo &&
    typeof colado === "string" &&
    new RegExp(`meli\\.la/${codigo}(?![A-Za-z0-9])`, "i").test(colado)
  );
};

/** Código do encurtado meli.la ("https://meli.la/2sfJJDp" -> "2sfJJDp"). */
export function codigoMeliLa(u: unknown): string | null {
  if (typeof u !== "string") return null;
  return /meli\.la\/([A-Za-z0-9]+)/i.exec(u.trim())?.[1] ?? null;
}

/** Código do encurtado da Shopee ("https://s.shopee.com.br/AbC123" -> "AbC123"). */
export function codigoCurtoShopee(u: unknown): string | null {
  if (typeof u !== "string") return null;
  return /(?:s\.shopee\.com\.br|shope\.ee)\/([A-Za-z0-9]+)/i.exec(u.trim())?.[1] ?? null;
}

type ComLink = { link?: string | null | undefined; vendedor?: string | null; loja?: string | null };

/* APELIDO DA CONTA NUNCA É LOJA (05/10, pedido 716: "Vendido por
   WESLEI.MENDES" num parecido pausado; a leitura logada pegou o apelido de
   quem estava logado). Trava do site, além da correção da extensão 1.149. */
const RE_APELIDO_DA_CONTA = /^\s*weslei[\s._-]*mendes\s*$/i;
export const nomeDeLojaValido = (n: unknown): string | null =>
  typeof n === "string" && n.trim() && !RE_APELIDO_DA_CONTA.test(n) ? n : null;

function limparItem<T extends ComLink>(
  x: T,
  colado?: string | null,
  codigos?: CodigosAfiliado | null,
): T {
  const saida = { ...x, link: soAfiliado(x.link, colado, codigos) };
  if ("vendedor" in x) saida.vendedor = nomeDeLojaValido(x.vendedor);
  if ("loja" in x) saida.loja = nomeDeLojaValido(x.loja);
  return saida;
}

function limparLista<T extends ComLink>(
  l: T[] | null | undefined,
  colado?: string | null,
  codigos?: CodigosAfiliado | null,
): T[] | null | undefined {
  return Array.isArray(l)
    ? l.map((x) => (x && typeof x === "object" ? limparItem(x, colado, codigos) : x))
    : l;
}

/** Tira da análise todo link que não é de afiliado (colado, lojas, parecidos, referências)
    e o título que é da página de verificação do Mercado Livre (pedidos antigos).
    `colado` é o link que o cliente colou (nunca volta como link de compra);
    `codigos` prova o dono (sem ele, vale só o formato + colado: quem exibe
    tem que usar `analiseSoComAfiliadoVerificada`). */
export function analiseSoComAfiliado<
  A extends {
    titulo?: string | null;
    vendedor?: string | null;
    outraLoja?: ComLink | null;
    outrasLojas?: ComLink[] | null;
    parecidos?: ComLink[] | null;
    referencias?: ComLink[] | null;
  },
>(a: A | null, colado?: string | null, codigos?: CodigosAfiliado | null): A | null {
  if (!a || typeof a !== "object") return a;
  return {
    ...a,
    ...(ehTituloDeDesafio(a.titulo) ? { titulo: null } : {}),
    ...("vendedor" in a ? { vendedor: nomeDeLojaValido(a.vendedor) } : {}),
    outraLoja: a.outraLoja ? limparItem(a.outraLoja, colado, codigos) : a.outraLoja,
    outrasLojas: limparLista(a.outrasLojas, colado, codigos),
    parecidos: limparLista(a.parecidos, colado, codigos),
    referencias: limparLista(a.referencias, colado, codigos),
  };
}

/* MULTI-MARKETPLACE (Weslei, 09/10: Amazon + Shopee). A trava acima
   continua só meli.la para tudo que é do Mercado Livre (anúncio de outra
   loja num campo do Mercado Livre é descartado). Para as ofertas de outro
   marketplace, cada uma só passa com o link de afiliado DELE (ver a camada
   verificada abaixo: encurtado sem dono provado não passa):
   - Amazon: amazon.com.br com tag=melhoresc0fff-20 (Associates) ou o
     encurtado amzn.to (que tem que resolver para a tag dele);
   - Shopee: encurtado do programa de afiliados (s.shopee.com.br, shope.ee)
     com o código ou o ID dele. */
export const TAG_AMAZON = "melhoresc0fff-20";

export type Marketplace = "mercadolivre" | "amazon" | "shopee";

const RE_AMAZON_CURTO = /^https:\/\/amzn\.to\/[A-Za-z0-9]+\/?$/;
const RE_SHOPEE_CURTO = /^https:\/\/(?:s\.shopee\.com\.br|shope\.ee)\/[A-Za-z0-9]+\/?$/;

function urlSegura(u: unknown): URL | null {
  if (typeof u !== "string") return null;
  try {
    const x = new URL(u.trim());
    return x.protocol === "https:" ? x : null;
  } catch {
    return null;
  }
}

/* FORMATO (não prova o dono): amazon.com.br com exatamente 1 tag igual à
   dele, ou amzn.to bem-formado (a tag dele só é provada resolvendo: ver
   `donoProvado` e `soAfiliadoVerificado`). */
export function ehLinkDeAfiliadoAmazon(u: unknown, tag = TAG_AMAZON): u is string {
  if (typeof u !== "string") return false;
  if (RE_AMAZON_CURTO.test(u.trim())) return true;
  const x = urlSegura(u);
  return (
    !!x &&
    /^(www\.)?amazon\.com\.br$/i.test(x.hostname) &&
    x.searchParams.getAll("tag").length === 1 &&
    x.searchParams.get("tag") === tag
  );
}

/* FORMATO (não prova o dono): encurtado da Shopee bem-formado, qualquer
   código. O dono só é provado por `donoProvado` (código na lista dele ou
   endereço resolvido com o ID dele). */
export const ehLinkDeAfiliadoShopee = (u: unknown): u is string =>
  typeof u === "string" && RE_SHOPEE_CURTO.test(u.trim());

/** Link de compra com o FORMATO de afiliado do marketplace indicado (ou de
    qualquer um). Formato não prova o dono: quem exibe usa
    `ehLinkDeCompraVerificado`. */
export function ehLinkDeCompra(u: unknown, de?: Marketplace): u is string {
  if (de === "mercadolivre") return ehLinkDeAfiliado(u);
  if (de === "amazon") return ehLinkDeAfiliadoAmazon(u);
  if (de === "shopee") return ehLinkDeAfiliadoShopee(u);
  return ehLinkDeAfiliado(u) || ehLinkDeAfiliadoAmazon(u) || ehLinkDeAfiliadoShopee(u);
}

export function marketplaceDoLink(u: unknown): Marketplace | null {
  if (ehLinkDeAfiliado(u)) return "mercadolivre";
  if (ehLinkDeAfiliadoAmazon(u)) return "amazon";
  if (ehLinkDeAfiliadoShopee(u)) return "shopee";
  return null;
}

/* DONO (B4, 09/12): os códigos do Weslei, lidos do banco (`sinc_config`,
   como já fazem `ml_chave_teste` e `cron_segredo`) mais os códigos que a
   extensão já gerou na conta dele (`geracoes.resultado`). Chaves:
   - `afiliado_amazon_tag`: tag Associates dele (padrão melhoresc0fff-20);
   - `afiliado_meli_la_codigos`: códigos meli.la dele, separados por vírgula
     (ex.: os gerados antes de `geracoes` existir);
   - `afiliado_shopee_id`: ID de afiliado Shopee dele (o que o endereço
     resolvido traz como parâmetro);
   - `afiliado_shopee_codigos`: códigos curtos Shopee dele, separados por
     vírgula (os que a API de afiliados gerou com as credenciais dele).
   Sem o código na lista (e sem o endereço resolvido com o ID dele), o link
   é de terceiro ou não dá para provar: não vira link de compra. */
export type CodigosAfiliado = {
  meliLa: string[];
  amazonTag: string;
  shopeeId: string | null;
  shopeeCodigos: string[];
};

export const CODIGOS_AFILIADO_PADRAO: CodigosAfiliado = {
  meliLa: [],
  amazonTag: TAG_AMAZON,
  shopeeId: null,
  shopeeCodigos: [],
};

let codigosMem: { valor: CodigosAfiliado; ate: number } | null = null;

/** Códigos do Weslei (banco, com cache de 1 minuto em memória). Sem banco,
    volta o padrão: tag da Amazon conhecida, nenhuma lista (meli.la e Shopee
    curto não passam sem prova). Só no servidor (import dinâmico). */
export async function carregarCodigosAfiliado(): Promise<CodigosAfiliado> {
  if (codigosMem && Date.now() < codigosMem.ate) return codigosMem.valor;
  const valor: CodigosAfiliado = {
    meliLa: [],
    amazonTag: TAG_AMAZON,
    shopeeId: null,
    shopeeCodigos: [],
  };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("sinc_config")
      .select("chave,valor")
      .in("chave", [
        "afiliado_amazon_tag",
        "afiliado_meli_la_codigos",
        "afiliado_shopee_id",
        "afiliado_shopee_codigos",
      ]);
    const cfg = Object.fromEntries(
      ((data ?? []) as Array<{ chave: string; valor: string }>).map((l) => [l.chave, l.valor]),
    ) as Record<string, string>;
    const lista = (s?: string) =>
      (s ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    valor.amazonTag = cfg["afiliado_amazon_tag"]?.trim() || TAG_AMAZON;
    valor.meliLa = lista(cfg["afiliado_meli_la_codigos"]);
    valor.shopeeId = cfg["afiliado_shopee_id"]?.trim() || null;
    valor.shopeeCodigos = lista(cfg["afiliado_shopee_codigos"]);
    /* Códigos que a extensão já gerou na conta dele: cada geração grava o
       meli.la em `geracoes.resultado`, então a lista é a prova de dono. */
    const { data: gerados } = await supabaseAdmin
      .from("geracoes")
      .select("resultado")
      .like("resultado", "https://meli.la/%")
      .order("criado_em", { ascending: false })
      .limit(5000);
    for (const l of (gerados ?? []) as Array<{ resultado?: string | null }>) {
      const codigo = codigoMeliLa(l.resultado);
      if (codigo && !valor.meliLa.some((c) => c.toLowerCase() === codigo.toLowerCase()))
        valor.meliLa.push(codigo);
    }
  } catch {
    /* sem banco: só o padrão; sem código conhecido, nada de meli.la passa */
  }
  codigosMem = { valor, ate: Date.now() + 60_000 };
  return valor;
}

/** Busca mínima para resolver encurtado (só status + `location`). */
export type BuscarEncurtado = (
  url: string,
  init?: RequestInit,
) => Promise<{ status: number; headers: { get(nome: string): string | null } }>;

/** Segue os redirecionamentos do encurtado (HEAD, GET se o HEAD for
    recusado) e devolve o endereço final, ou null quando não resolve
    (sem rede, sem `location`, laço, ou destino fora de https). */
export async function resolverEncurtado(
  u: string,
  buscar: BuscarEncurtado = fetch,
  saltosMax = 5,
): Promise<string | null> {
  let atual = u.trim();
  for (let salto = 0; salto < saltosMax; salto++) {
    let r: { status: number; headers: { get(nome: string): string | null } } | null = null;
    for (const metodo of ["HEAD", "GET"] as const) {
      try {
        r = await buscar(atual, {
          method: metodo,
          redirect: "manual",
          signal: AbortSignal.timeout(5_000),
        });
      } catch {
        return null;
      }
      if (r.status !== 405) break;
      r = null;
    }
    if (!r) return null;
    if (r.status >= 300 && r.status < 400) {
      const prox = r.headers.get("location");
      if (!prox) return null;
      try {
        atual = new URL(prox, atual).toString();
      } catch {
        return null;
      }
      if (!/^https:\/\//i.test(atual)) return null;
      continue;
    }
    if (r.status >= 200 && r.status < 300) return atual;
    return null;
  }
  return null;
}

export type ProvaDeDono = { colado?: string | null | undefined; resolvido?: string | null | undefined };

/** O link é do Weslei? Prova por marketplace, sem rede (o encurtado já tem
    que vir resolvido em `opts.resolvido`):
    - meli.la: o código está na lista dele e não é o que o cliente colou
      (resolver não prova nada aqui: o destino é o anúncio, sem o dono);
    - amazon.com.br: exatamente 1 tag, igual à dele;
    - amzn.to: só com o destino resolvido e com a tag dele;
    - Shopee curto: código na lista dele, ou destino resolvido em
      shopee.com.br trazendo o ID dele como valor de parâmetro.
    Sem prova, false: o link não pode ser exibido como link de compra. */
export function donoProvado(
  u: unknown,
  codigos: CodigosAfiliado,
  opts?: ProvaDeDono,
): boolean {
  if (typeof u !== "string") return false;
  const link = u.trim();
  if (ehLinkDeAfiliado(link)) {
    const codigo = codigoMeliLa(link);
    if (!codigo) return false;
    if (mesmoMeliLa(link, opts?.colado)) return false;
    return codigos.meliLa.some((c) => c.toLowerCase() === codigo.toLowerCase());
  }
  if (RE_AMAZON_CURTO.test(link)) {
    const destino = opts?.resolvido?.trim() ?? null;
    return !!destino && ehLinkDeAfiliadoAmazon(destino, codigos.amazonTag);
  }
  if (ehLinkDeAfiliadoAmazon(link, codigos.amazonTag)) return true;
  if (RE_SHOPEE_CURTO.test(link)) {
    const codigo = codigoCurtoShopee(link);
    if (codigo && codigos.shopeeCodigos.some((c) => c.toLowerCase() === codigo.toLowerCase()))
      return true;
    const destino = opts?.resolvido?.trim() ?? null;
    if (!destino || !codigos.shopeeId) return false;
    try {
      const x = new URL(destino);
      if (!/^(www\.)?shopee\.com\.br$/i.test(x.hostname)) return false;
      return [...x.searchParams.values()].includes(codigos.shopeeId);
    } catch {
      return false;
    }
  }
  return false;
}

/** Link de compra com o dono provado, do marketplace indicado (ou de
    qualquer um). Resolve os encurtados antes de conferir a tag/código. */
export async function ehLinkDeCompraVerificado(
  u: unknown,
  de?: Marketplace,
  opts?: ProvaDeDono & { codigos?: CodigosAfiliado | null | undefined; buscar?: BuscarEncurtado | undefined },
): Promise<boolean> {
  if (typeof u !== "string") return false;
  const link = u.trim();
  const codigos = opts?.codigos ?? (await carregarCodigosAfiliado());
  const mk = de ?? marketplaceDoLink(link);
  if (!mk || (de && mk !== de)) return false;
  if (mk === "mercadolivre") return donoProvado(link, codigos, { colado: opts?.colado });
  /* Código curto da Shopee na lista dele passa sem resolver (a lista é a
     prova); fora dela, só o endereço resolvido com o ID dele prova. */
  if (RE_SHOPEE_CURTO.test(link) && donoProvado(link, codigos, { colado: opts?.colado }))
    return true;
  let resolvido: string | null = null;
  if (RE_AMAZON_CURTO.test(link) || RE_SHOPEE_CURTO.test(link)) {
    resolvido = await resolverEncurtado(link, opts?.buscar ?? fetch);
    if (!resolvido) return false;
  }
  return donoProvado(link, codigos, { colado: opts?.colado, resolvido });
}

/** O link, se for do Weslei (dono provado); senão null. Com `colado`: o
    meli.la que o cliente colou nunca volta como link de compra. */
export async function soAfiliadoVerificado(
  u: unknown,
  opts?: ProvaDeDono & { codigos?: CodigosAfiliado | null | undefined; buscar?: BuscarEncurtado | undefined },
): Promise<string | null> {
  if (typeof u !== "string") return null;
  const ok = await ehLinkDeCompraVerificado(u, "mercadolivre", opts);
  return ok ? u.trim() : null;
}

async function limparItemVerificado<T extends ComLink>(
  x: T,
  colado?: string | null,
  codigos?: CodigosAfiliado | null,
): Promise<T> {
  const cfg = codigos ?? (await carregarCodigosAfiliado());
  const saida = { ...x, link: await soAfiliadoVerificado(x.link, { colado, codigos: cfg }) };
  if ("vendedor" in x) saida.vendedor = nomeDeLojaValido(x.vendedor);
  if ("loja" in x) saida.loja = nomeDeLojaValido(x.loja);
  return saida;
}

async function limparListaVerificada<T extends ComLink>(
  l: T[] | null | undefined,
  colado?: string | null,
  codigos?: CodigosAfiliado | null,
): Promise<T[] | null | undefined> {
  if (!Array.isArray(l)) return l;
  const saida: T[] = [];
  for (const x of l)
    saida.push(x && typeof x === "object" ? await limparItemVerificado(x, colado, codigos) : x);
  return saida;
}

/** `analiseSoComAfiliado`, com o dono provado em todos os links (colado,
    extensão, bot, vitrine): só o link do Weslei sobrevive; o resto vira
    null e o botão gera o dele no clique. Só no servidor. */
export async function analiseSoComAfiliadoVerificada<
  A extends {
    titulo?: string | null;
    vendedor?: string | null;
    outraLoja?: ComLink | null;
    outrasLojas?: ComLink[] | null;
    parecidos?: ComLink[] | null;
    referencias?: ComLink[] | null;
  },
>(a: A | null, colado?: string | null, codigos?: CodigosAfiliado | null): Promise<A | null> {
  if (!a || typeof a !== "object") return a;
  const cfg = codigos ?? (await carregarCodigosAfiliado());
  return {
    ...a,
    ...(ehTituloDeDesafio(a.titulo) ? { titulo: null } : {}),
    ...("vendedor" in a ? { vendedor: nomeDeLojaValido(a.vendedor) } : {}),
    outraLoja: a.outraLoja ? await limparItemVerificado(a.outraLoja, colado, cfg) : a.outraLoja,
    outrasLojas: await limparListaVerificada(a.outrasLojas, colado, cfg),
    parecidos: await limparListaVerificada(a.parecidos, colado, cfg),
    referencias: await limparListaVerificada(a.referencias, colado, cfg),
  };
}

/* ASIN (B0 + 8) ou ISBN-10 dos livros: o código do produto na Amazon. */
const RE_ASIN = /^(?:B0[A-Z0-9]{8}|\d{9}[\dX])$/i;

/** Link de afiliado da Amazon (Weslei, 09/10: tag melhoresc0fff-20):
    - ASIN puro ("B0ABCDEFGH") -> /dp/<ASIN>?tag=...;
    - endereço amazon.com.br com ASIN (/dp/, /gp/product/) -> o mesmo /dp/,
      limpo (sem rastreio de terceiros);
    - termo de busca (texto que não é endereço) -> /s?k=<termo>&tag=...
      (o "Conferir na Amazon" quando não há preço capturado);
    - endereço sem ASIN ou de outro domínio: null. */
export function gerarUrlAfiliadoAmazon(urlOuAsin: unknown, tag = TAG_AMAZON): string | null {
  if (typeof urlOuAsin !== "string") return null;
  const bruto = urlOuAsin.trim();
  if (!bruto) return null;
  const dp = (asin: string) =>
    `https://www.amazon.com.br/dp/${asin.toUpperCase()}?tag=${encodeURIComponent(tag)}`;
  if (RE_ASIN.test(bruto)) return dp(bruto);
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(bruto) && !/^(www\.)?amazon\./i.test(bruto))
    return urlBuscaAmazon(bruto, tag);
  const x = urlSegura(bruto);
  if (!x || !/^(www\.)?amazon\.com\.br$/i.test(x.hostname)) return null;
  const asin = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i.exec(
    x.pathname + "/",
  )?.[1];
  return asin ? dp(asin) : null;
}

/** Busca da Amazon com a tag (até 120 caracteres de termo). Sem termo: null. */
export function urlBuscaAmazon(termo: unknown, tag = TAG_AMAZON): string | null {
  if (typeof termo !== "string") return null;
  const t = termo.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!t) return null;
  return `https://www.amazon.com.br/s?k=${encodeURIComponent(t)}&tag=${encodeURIComponent(tag)}`;
}

/** Marketplace do link de afiliado ou do endereço do anúncio. */
export function marketplaceDe(u: string | null | undefined): Marketplace | null {
  if (!u) return null;
  const m = marketplaceDoLink(u);
  if (m) return m;
  if (/^https:\/\/([a-z0-9-]+\.)*mercadoli[vb]re\.com(\.br)?\//i.test(u)) return "mercadolivre";
  if (/^https:\/\/(www\.)?amazon\.com\.br\//i.test(u)) return "amazon";
  if (/^https:\/\/([a-z0-9-]+\.)*shopee\.com\.br\//i.test(u)) return "shopee";
  return null;
}

/** Ações do rodapé de "Ver fotos e detalhes" (Weslei, 02/11: nunca um beco
    sem saída). `comprar`: link de afiliado pronto (meli.la, Amazon com a tag,
    Shopee curto) ou, no Mercado Livre, o endereço para gerar o link no clique
    (VerNaLoja). `comparar`: endereço do produto para o comparador.
    Usa o formato (`ehLinkDeCompra`); quem exibe com o dono provado usa
    `acoesDoProdutoVerificadas`. */
export function acoesDoProduto(
  link: string | null | undefined,
  urlProduto: string | null | undefined,
): { comprar: { href: string } | { gerar: string } | null; comparar: string | null } {
  const abs = (u: string | null | undefined) =>
    !u
      ? null
      : /^\/p\/MLB\d+/i.test(u)
        ? `https://www.mercadolivre.com.br${u}`
        : /^https:\/\//i.test(u.trim())
          ? u.trim()
          : null;
  const url = abs(urlProduto);
  const comparar = url ?? abs(link);
  if (ehLinkDeCompra(link)) return { comprar: { href: link.trim() }, comparar };
  for (const u of [url, abs(link)]) {
    const m = marketplaceDe(u);
    if (m === "amazon") {
      const a = gerarUrlAfiliadoAmazon(u);
      if (a) return { comprar: { href: a }, comparar };
    }
    if (m === "mercadolivre" && u) return { comprar: { gerar: u }, comparar };
  }
  return { comprar: null, comparar };
}

/** `acoesDoProduto`, com o dono provado: o `comprar` só sai com o link do
    Weslei; sem prova, cai no "gerar no clique" (Mercado Livre) ou em null.
    Só no servidor. */
export async function acoesDoProdutoVerificadas(
  link: string | null | undefined,
  urlProduto: string | null | undefined,
  opts?: ProvaDeDono & { codigos?: CodigosAfiliado | null | undefined; buscar?: BuscarEncurtado | undefined },
): Promise<{ comprar: { href: string } | { gerar: string } | null; comparar: string | null }> {
  const abs = (u: string | null | undefined) =>
    !u
      ? null
      : /^\/p\/MLB\d+/i.test(u)
        ? `https://www.mercadolivre.com.br${u}`
        : /^https:\/\//i.test(u.trim())
          ? u.trim()
          : null;
  const url = abs(urlProduto);
  const comparar = url ?? abs(link);
  if (await ehLinkDeCompraVerificado(link, undefined, opts))
    return { comprar: { href: (link as string).trim() }, comparar };
  for (const u of [url, abs(link)]) {
    const m = marketplaceDe(u);
    if (m === "amazon") {
      const a = gerarUrlAfiliadoAmazon(u);
      if (a) return { comprar: { href: a }, comparar };
    }
    if (m === "mercadolivre" && u) return { comprar: { gerar: u }, comparar };
  }
  return { comprar: null, comparar };
}
