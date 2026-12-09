import assert from "node:assert/strict";
import test from "node:test";

import {
  analiseSoComAfiliado,
  analiseSoComAfiliadoVerificada,
  codigoMeliLa,
  donoProvado,
  ehLinkDeAfiliado,
  ehLinkDeAfiliadoAmazon,
  ehLinkDeAfiliadoShopee,
  ehLinkDeCompra,
  ehLinkDeCompraVerificado,
  gerarUrlAfiliadoAmazon,
  resolverEncurtado,
  soAfiliado,
  soAfiliadoVerificado,
  urlBuscaAmazon,
  marketplaceDoLink,
  type BuscarEncurtado,
  type CodigosAfiliado,
} from "../src/lib/afiliado";

test("trava do Mercado Livre continua só meli.la", () => {
  assert.equal(ehLinkDeAfiliado("https://meli.la/1AbC"), true);
  assert.equal(
    ehLinkDeAfiliado("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20"),
    false,
  );
  assert.equal(ehLinkDeCompra("https://amzn.to/3xYz", "mercadolivre"), false);
});

test("Amazon: só com a tag do Weslei ou amzn.to", () => {
  assert.equal(
    ehLinkDeAfiliadoAmazon("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20"),
    true,
  );
  assert.equal(
    ehLinkDeAfiliadoAmazon("https://amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20&th=1"),
    true,
  );
  assert.equal(ehLinkDeAfiliadoAmazon("https://amzn.to/3xYzAbc"), true);
  assert.equal(
    ehLinkDeAfiliadoAmazon("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=outro-20"),
    false,
  );
  assert.equal(ehLinkDeAfiliadoAmazon("https://www.amazon.com.br/dp/B0ABCDEFGH"), false);
  assert.equal(
    ehLinkDeAfiliadoAmazon(
      "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20&tag=outro-20",
    ),
    false,
  );
  assert.equal(
    ehLinkDeAfiliadoAmazon("http://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20"),
    false,
  );
  assert.equal(
    ehLinkDeAfiliadoAmazon("https://www.amazon.com/dp/B0ABCDEFGH?tag=melhoresc0fff-20"),
    false,
  );
  assert.equal(
    ehLinkDeAfiliadoAmazon("https://amazon.com.br.golpe.com/dp/B0ABCDEFGH?tag=melhoresc0fff-20"),
    false,
  );
});

test("Shopee: só o encurtado do programa", () => {
  assert.equal(ehLinkDeAfiliadoShopee("https://s.shopee.com.br/AbC123"), true);
  assert.equal(ehLinkDeAfiliadoShopee("https://shope.ee/AbC123"), true);
  assert.equal(ehLinkDeAfiliadoShopee("https://shopee.com.br/produto-i.1.2"), false);
});

test("marketplace pelo link", () => {
  assert.equal(marketplaceDoLink("https://meli.la/1AbC"), "mercadolivre");
  assert.equal(marketplaceDoLink("https://amzn.to/3xYz"), "amazon");
  assert.equal(marketplaceDoLink("https://s.shopee.com.br/AbC"), "shopee");
  assert.equal(marketplaceDoLink("https://exemplo.com/x"), null);
});

test("gera link da Amazon limpo com a tag", () => {
  assert.equal(
    gerarUrlAfiliadoAmazon(
      "https://www.amazon.com.br/Fone-JBL/dp/b0abcdefgh/ref=sr_1_1?crid=X&tag=outro-20",
    ),
    "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20",
  );
  assert.equal(
    gerarUrlAfiliadoAmazon("https://www.amazon.com.br/gp/product/B0ABCDEFGH"),
    "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20",
  );
  assert.equal(gerarUrlAfiliadoAmazon("https://www.amazon.com.br/s?k=fone"), null);
  assert.equal(gerarUrlAfiliadoAmazon("https://www.amazon.com/dp/B0ABCDEFGH"), null);
  const gerado = gerarUrlAfiliadoAmazon("https://amazon.com.br/dp/B0ABCDEFGH");
  assert.equal(ehLinkDeAfiliadoAmazon(gerado), true);
});

test("Amazon: ASIN puro e termo de busca com a tag (Conferir na Amazon)", () => {
  assert.equal(
    gerarUrlAfiliadoAmazon("B0ABCDEFGH"),
    "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20",
  );
  assert.equal(
    gerarUrlAfiliadoAmazon("b0abcdefgh"),
    "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20",
  );
  const busca = gerarUrlAfiliadoAmazon("Fone JBL Tune 520BT");
  assert.equal(
    busca,
    "https://www.amazon.com.br/s?k=Fone%20JBL%20Tune%20520BT&tag=melhoresc0fff-20",
  );
  assert.equal(ehLinkDeAfiliadoAmazon(busca), true);
  assert.equal(
    urlBuscaAmazon("  a&b=c  "),
    "https://www.amazon.com.br/s?k=a%26b%3Dc&tag=melhoresc0fff-20",
  );
  assert.equal(ehLinkDeAfiliadoAmazon(urlBuscaAmazon("tag=outro-20")), true);
  assert.equal(urlBuscaAmazon("   "), null);
  assert.equal(gerarUrlAfiliadoAmazon(""), null);
  assert.equal(gerarUrlAfiliadoAmazon("amazon.com.br/dp/B0ABCDEFGH"), null);
  assert.equal(gerarUrlAfiliadoAmazon("https://golpe.com/dp/B0ABCDEFGH"), null);
});

test("soAfiliado: meli.la de terceiro colado nunca volta como link de compra (31/10)", () => {
  assert.equal(soAfiliado("https://meli.la/AbC123", "https://meli.la/AbC123"), null);
  assert.equal(soAfiliado("https://meli.la/AbC123", "Olha isto: https://meli.la/AbC123 boa"), null);
  assert.equal(
    soAfiliado("https://meli.la/Xyz9", "https://meli.la/AbC123"),
    "https://meli.la/Xyz9",
  );
  assert.equal(soAfiliado("https://meli.la/AbC", "https://meli.la/AbC123"), "https://meli.la/AbC");
  assert.equal(
    soAfiliado("https://meli.la/AbC123", "https://produto.mercadolivre.com.br/MLB-1"),
    "https://meli.la/AbC123",
  );
  assert.equal(soAfiliado("https://meli.la/AbC123"), "https://meli.la/AbC123");
});

/* DONO (B4, 09/12): o caminho não-colado prova o dono. Códigos do teste:
   meli.la/2sfJJDp é do Weslei (docs/regras/afiliado-e-extensao.md: gerado
   pelo endereço MLB-5141126371); o resto é de terceiro. */
const CODIGOS: CodigosAfiliado = {
  meliLa: ["2sfJJDp"],
  amazonTag: "melhoresc0fff-20",
  shopeeId: "123456",
  shopeeCodigos: ["AbC123"],
};

const redireciona = (destino: string): BuscarEncurtado =>
  (async (url: string) => ({
    status: url === destino ? 200 : 301,
    headers: {
      get: (nome: string) =>
        nome.toLowerCase() === "location" && url !== destino ? destino : null,
    },
  })) as BuscarEncurtado;

const naoResolve: BuscarEncurtado = (async () => ({
  status: 404,
  headers: { get: () => null },
})) as BuscarEncurtado;

test("dono: meli.la de terceiro sem colado é rejeitado; o dele passa (B4)", async () => {
  assert.equal(await soAfiliadoVerificado("https://meli.la/AbC123", { codigos: CODIGOS }), null);
  assert.equal(
    await soAfiliadoVerificado("https://meli.la/2sfJJDp", { codigos: CODIGOS }),
    "https://meli.la/2sfJJDp",
  );
  assert.equal(soAfiliado("https://meli.la/AbC123", null, CODIGOS), null);
  assert.equal(soAfiliado("https://meli.la/2sfJJDp", null, CODIGOS), "https://meli.la/2sfJJDp");
  /* O dele colado continua fora: nunca volta como link de compra. */
  assert.equal(
    await soAfiliadoVerificado("https://meli.la/2sfJJDp", {
      codigos: CODIGOS,
      colado: "https://meli.la/2sfJJDp",
    }),
    null,
  );
  assert.equal(codigoMeliLa("https://meli.la/2sfJJDp"), "2sfJJDp");
  assert.equal(codigoMeliLa("https://www.amazon.com.br/dp/B0ABCDEFGH"), null);
});

test("dono: amzn.to só passa resolvendo para a tag dele (B4)", async () => {
  const comTag = redireciona("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20");
  const outraTag = redireciona("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=outro-20");
  assert.equal(
    await ehLinkDeCompraVerificado("https://amzn.to/3xYzAbc", "amazon", {
      codigos: CODIGOS,
      buscar: comTag,
    }),
    true,
  );
  assert.equal(
    await ehLinkDeCompraVerificado("https://amzn.to/3xYzAbc", "amazon", {
      codigos: CODIGOS,
      buscar: outraTag,
    }),
    false,
  );
  assert.equal(
    await ehLinkDeCompraVerificado("https://amzn.to/3xYzAbc", "amazon", {
      codigos: CODIGOS,
      buscar: naoResolve,
    }),
    false,
  );
  assert.equal(donoProvado("https://amzn.to/3xYzAbc", CODIGOS), false);
  assert.equal(
    donoProvado("https://amzn.to/3xYzAbc", CODIGOS, {
      resolvido: "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20",
    }),
    true,
  );
});

test("dono: shopee com ID de terceiro é rejeitado; o dele passa (B4)", async () => {
  const idDele = redireciona("https://shopee.com.br/produto-i.1.2?af_siteid=123456");
  const idTerceiro = redireciona("https://shopee.com.br/produto-i.1.2?af_siteid=999999");
  assert.equal(
    await ehLinkDeCompraVerificado("https://s.shopee.com.br/XyZ9", "shopee", {
      codigos: CODIGOS,
      buscar: idDele,
    }),
    true,
  );
  assert.equal(
    await ehLinkDeCompraVerificado("https://s.shopee.com.br/XyZ9", "shopee", {
      codigos: CODIGOS,
      buscar: idTerceiro,
    }),
    false,
  );
  assert.equal(
    await ehLinkDeCompraVerificado("https://s.shopee.com.br/XyZ9", "shopee", {
      codigos: CODIGOS,
      buscar: naoResolve,
    }),
    false,
  );
  /* Código curto dele na lista passa sem resolver. */
  assert.equal(
    await ehLinkDeCompraVerificado("https://s.shopee.com.br/AbC123", "shopee", {
      codigos: CODIGOS,
      buscar: naoResolve,
    }),
    true,
  );
  assert.equal(
    donoProvado("https://shope.ee/XyZ9", CODIGOS, {
      resolvido: "https://shopee.com.br/produto-i.1.2?af_siteid=999999",
    }),
    false,
  );
});

test("resolverEncurtado segue o location e falha fechado", async () => {
  assert.equal(
    await resolverEncurtado(
      "https://amzn.to/3xYz",
      redireciona("https://www.amazon.com.br/dp/B0ABCDEFGH"),
    ),
    "https://www.amazon.com.br/dp/B0ABCDEFGH",
  );
  assert.equal(await resolverEncurtado("https://amzn.to/3xYz", naoResolve), null);
});

test("limparItem com colado: o colado nunca volta; sem dono provado, cai (B4)", async () => {
  const analise = {
    titulo: "Fone",
    outraLoja: { link: "https://meli.la/AbC123" },
    outrasLojas: [{ link: "https://meli.la/Xyz9" }],
    parecidos: [],
    referencias: [],
  };
  const limpa = analiseSoComAfiliado(analise, "https://meli.la/AbC123");
  assert.equal(limpa.outraLoja?.link, null);
  /* Sem códigos, vale só o formato + colado (pré-filtro). */
  assert.equal(limpa.outrasLojas?.[0]?.link, "https://meli.la/Xyz9");
  const verificada = await analiseSoComAfiliadoVerificada(
    analise,
    "https://meli.la/AbC123",
    CODIGOS,
  );
  assert.equal(verificada.outraLoja?.link, null);
  /* Xyz9 não está na lista dele: cai na limpeza verificada. */
  assert.equal(verificada.outrasLojas?.[0]?.link, null);
  const dele = await analiseSoComAfiliadoVerificada(
    { ...analise, outrasLojas: [{ link: "https://meli.la/2sfJJDp" }] },
    "https://meli.la/AbC123",
    CODIGOS,
  );
  assert.equal(dele.outrasLojas?.[0]?.link, "https://meli.la/2sfJJDp");
});
