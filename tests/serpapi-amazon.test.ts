import assert from "node:assert/strict";
import test from "node:test";

import {
  _limparCotaSerpapiAmazon,
  amazonSerpapiConfigurada,
  anunciosAmazonPeloGoogle,
} from "../src/lib/busca-google";
import { servidorCobre } from "../src/lib/coletor-multiloja";
import { RE_FOTO_GOOGLE } from "../src/lib/conferir-produto";
import { limparResultado } from "../src/lib/multiloja-resultado";

function respostaSerpapi() {
  return {
    organic_results: [
      {
        link: "https://www.amazon.com.br/Echo-Dot-Amazon/dp/B09B8V1LZ3?ref_=test",
        title: "Echo Dot (5ª Geração) Amazon | Alexa | Preto",
        thumbnail: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcEchoDot",
        rich_snippet: { top: { detected_extensions: { price: 459, extracted_price: 459 } } },
        snippet: "Echo Dot 5ª geração R$ 459,00",
      },
      {
        link: "https://www.amazon.com.br/Echo-Dot-Amazon/dp/B09B8V1LZ3?ref_=duplicado",
        title: "Echo Dot (5ª Geração) Amazon | Alexa | Preto",
        thumbnail: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcEchoDot2",
        rich_snippet: { top: { detected_extensions: { price: 459 } } },
        snippet: "Echo Dot 5ª geração R$ 459,00",
      },
      {
        link: "https://www.amazon.com.br/Echo-Pop-Amazon/dp/B09B8V1LZ4",
        title: "Echo Pop Amazon | Alexa | Branco",
        thumbnail: "https://encrypted-tbn1.gstatic.com/images?q=tbn:ANd9GcEchoPop",
        snippet: "Echo Pop por R$ 399,00",
      },
      {
        link: "https://www.amazon.com.br/s?k=echo+dot",
        title: "Busca por echo dot na Amazon",
        thumbnail: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcBusca",
        rich_snippet: { top: { detected_extensions: { price: 100 } } },
      },
      {
        link: "https://www.amazon.com.br/Echo-Show-Amazon/dp/B09B8V1LZ5",
        title: "Echo Show Amazon | Alexa | Preto",
        thumbnail: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcEchoShow",
        snippet: "Echo Show sem preço no snippet",
      },
      {
        link: "https://www.amazon.com.br/Echo-Spot-Amazon/dp/B09B8V1LZ6",
        title: "Echo Spot Amazon | Alexa | Preto",
        rich_snippet: { top: { detected_extensions: { price: 479 } } },
        snippet: "Echo Spot R$ 479,00",
      },
      {
        link: "https://www.mercadolivre.com.br/echo-dot-5-MLB123456",
        title: "Echo Dot 5 no Mercado Livre",
        thumbnail: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcML",
        rich_snippet: { top: { detected_extensions: { price: 412.5 } } },
      },
    ],
  };
}

function mockSerpapi() {
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = (async () => {
    chamadas += 1;
    return Response.json(respostaSerpapi());
  }) as typeof fetch;
  return {
    chamadas: () => chamadas,
    restaurar: () => {
      globalThis.fetch = original;
    },
  };
}

test("sem SERPAPI_KEY: nada é buscado e nada é chamado", async () => {
  delete process.env["SERPAPI_KEY"];
  _limparCotaSerpapiAmazon();
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = (async () => {
    chamadas += 1;
    return new Response("{}");
  }) as typeof fetch;
  try {
    assert.equal(amazonSerpapiConfigurada(), false);
    assert.deepEqual(await anunciosAmazonPeloGoogle("Echo Dot 5"), []);
    assert.equal(chamadas, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("SerpAPI Amazon: mapeia ASIN, preço, link com a tag e foto do Google", async () => {
  process.env["SERPAPI_KEY"] = "teste";
  _limparCotaSerpapiAmazon();
  const mock = mockSerpapi();
  try {
    assert.equal(amazonSerpapiConfigurada(), true);
    const lista = await anunciosAmazonPeloGoogle("Echo Dot 5");
    /* Duplicata (mesmo ASIN), busca sem ASIN, sem preço e sem miniatura saem;
       ML fora do host sai. Sobram Echo Dot 5 e Echo Pop. */
    assert.equal(lista.length, 2);
    const dot = lista[0]!;
    assert.equal(dot.marketplace, "amazon");
    assert.equal(dot.id, "B09B8V1LZ3");
    assert.equal(dot.preco, 459);
    assert.equal(dot.link, "https://www.amazon.com.br/dp/B09B8V1LZ3?tag=melhoresc0fff-20");
    assert.equal(dot.imagem, "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcEchoDot");
    assert.equal(dot.fotoGoogle, true);
    assert.equal(lista[1]!.id, "B09B8V1LZ4");
    assert.equal(lista[1]!.preco, 399);
    assert.equal(mock.chamadas(), 1);
  } finally {
    mock.restaurar();
    delete process.env["SERPAPI_KEY"];
  }
});

test("SerpAPI Amazon: cache de 6 h não gasta busca; cota diária trava na 5ª", async () => {
  process.env["SERPAPI_KEY"] = "teste";
  _limparCotaSerpapiAmazon();
  const mock = mockSerpapi();
  try {
    await anunciosAmazonPeloGoogle("Echo Dot 5");
    await anunciosAmazonPeloGoogle("Echo Dot 5");
    assert.equal(mock.chamadas(), 1);
    await anunciosAmazonPeloGoogle("Echo Pop");
    await anunciosAmazonPeloGoogle("Echo Show");
    await anunciosAmazonPeloGoogle("Echo Spot");
    assert.equal(mock.chamadas(), 4);
    /* 5ª busca nova no mesmo dia: sem chamar a API. */
    assert.deepEqual(await anunciosAmazonPeloGoogle("Kindle Paperwhite"), []);
    assert.equal(mock.chamadas(), 4);
  } finally {
    mock.restaurar();
    delete process.env["SERPAPI_KEY"];
  }
});

test("servidorCobre: Amazon pela SerpAPI, Shopee só pela API oficial", () => {
  delete process.env["AMAZON_CREATORS_CREDENTIAL_ID"];
  delete process.env["AMAZON_CREATORS_CREDENTIAL_SECRET"];
  delete process.env["SHOPEE_AFFILIATE_APP_ID"];
  delete process.env["SHOPEE_AFFILIATE_SECRET"];
  delete process.env["SERPAPI_KEY"];
  assert.equal(servidorCobre("amazon"), false);
  assert.equal(servidorCobre("shopee"), false);
  process.env["SERPAPI_KEY"] = "teste";
  assert.equal(servidorCobre("amazon"), true);
  assert.equal(servidorCobre("shopee"), false);
  delete process.env["SERPAPI_KEY"];
});

test("RE_FOTO_GOOGLE: só miniatura do Google, nunca outro host", () => {
  assert.equal(
    RE_FOTO_GOOGLE.test("https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcX"),
    true,
  );
  assert.equal(
    RE_FOTO_GOOGLE.test("https://encrypted-tbn3.gstatic.com/images?q=tbn:ANd9GcX"),
    true,
  );
  assert.equal(RE_FOTO_GOOGLE.test("https://lh3.googleusercontent.com/p/AF1QipN"), true);
  assert.equal(RE_FOTO_GOOGLE.test("https://m.media-amazon.com/images/I/xx.jpg"), false);
  assert.equal(RE_FOTO_GOOGLE.test("https://evil-gstatic.com/images/x.jpg"), false);
  assert.equal(RE_FOTO_GOOGLE.test("https://example.com/foto.jpg"), false);
});

test("limparResultado: miniatura do Google só passa com fotoGoogle", () => {
  const base = {
    ativo: true,
    lojas: [
      {
        marketplace: "amazon",
        id: "B09B8V1LZ3",
        titulo: "Echo Dot (5ª Geração) Amazon",
        preco: 459,
        link: "https://www.amazon.com.br/dp/B09B8V1LZ3?tag=melhoresc0fff-20",
        imagem: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcEchoDot",
        loja: null,
        freteGratis: null,
        custoFrete: null,
        notaFrete: null,
        selos: [],
        relacao: "mesmo",
        muda: null,
        semelhanca: 95,
        qualidade: "equivalente",
      },
    ],
  };
  const comMarca = limparResultado({ ...base, lojas: [{ ...base.lojas[0]!, fotoGoogle: true }] });
  assert.equal(comMarca.lojas.length, 1);
  assert.equal(
    comMarca.lojas[0]!.imagem,
    "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcEchoDot",
  );
  const semMarca = limparResultado(base);
  assert.equal(semMarca.lojas.length, 1);
  assert.equal(semMarca.lojas[0]!.imagem, null);
});
