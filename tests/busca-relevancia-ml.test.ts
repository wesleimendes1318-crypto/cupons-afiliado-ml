import { afterAll, describe, expect, mock, test } from "bun:test";

import { nomeTemOTipo } from "@/lib/termo-busca";
import {
  algumTermoCasa,
  casaComAConsulta,
  pluralDe,
  singularDe,
  sugerirTermos,
  termosSignificativos,
} from "@/lib/relevancia-busca";
import { resultadosDaBuscaPublica } from "@/lib/busca-guiada";
import { ordemInicial, ORDENS_BUSCA } from "@/lib/busca-resultados";

/* RELEVÂNCIA (09/12, "anti mofo" devolveu copo térmico; "ventilador"
   devolveu zero): a busca casa o pedido com o PRODUTO — todos os termos
   significativos, singular/plural, ordem livre, sinônimos do catálogo.
   Nada casa → vazio com sugestões, nunca enchimento. */

describe("régua pura: todos os termos, sem OU", () => {
  test("anti mofo nunca devolve copo térmico", () => {
    const copo1 = "Copo Térmico Café Chá Garrafa Anti-vazamento Inox 500ml Hot Cor Preto Liso";
    const copo2 = "Copo térmica 600ml inox anti-vazamento para café/chá/bebidas preto lisa";
    expect(casaComAConsulta(copo1, "anti mofo")).toBe(false);
    expect(casaComAConsulta(copo2, "anti mofo")).toBe(false);
    expect(casaComAConsulta("Copo Térmico Anti-vazamento", "mofo")).toBe(false);
  });

  test("anti mofo casa com desumidificador, tinta e o composto", () => {
    expect(
      casaComAConsulta(
        "Secar Antimofo 12 Unid. Anti Mofo Secar 80g Natural Desumidificador Gavetas Cor Laranja",
        "anti mofo",
      ),
    ).toBe(true);
    expect(casaComAConsulta("Tinta Anti-mofo Coral 3,6L Branca", "anti mofo")).toBe(true);
    expect(casaComAConsulta("Desumidificador Antimofo Secar 80g", "mofo")).toBe(true);
    expect(casaComAConsulta("Desumidificador de Ar 12L", "anti mofo")).toBe(false);
  });

  test("ventilador casa com ventiladores (singular/plural)", () => {
    expect(casaComAConsulta("Ventilador de Mesa 40cm Mondial Turbo 6 Velocidades", "ventilador")).toBe(true);
    expect(casaComAConsulta("Ventiladores de Teto Arno 3 Pás", "ventilador")).toBe(true);
    expect(casaComAConsulta("Ventilador de Mesa 40cm", "ventiladores")).toBe(true);
  });

  test("número exige igualdade exata", () => {
    expect(casaComAConsulta("Apple iPhone 13 128GB", "iphone 13")).toBe(true);
    expect(casaComAConsulta("Apple iPhone 12 64GB", "iphone 13")).toBe(false);
    expect(casaComAConsulta("Apple iPhone 128GB", "iphone 13")).toBe(false);
    expect(casaComAConsulta("Echo Dot 5ª Geração Smart Speaker Alexa", "echo dot 5")).toBe(true);
    expect(casaComAConsulta("Echo Pop Smart Speaker Alexa", "echo dot 5")).toBe(false);
    expect(casaComAConsulta("Smart TV 55 4K", "tv 55")).toBe(true);
    expect(casaComAConsulta("Smart TV 50 4K", "tv 55")).toBe(false);
  });

  test("2+ termos exigem todos; ordem não pesa", () => {
    expect(casaComAConsulta("Geladeira Brastemp Frost Free Inverse 375L", "geladeira frost free")).toBe(true);
    expect(casaComAConsulta("Geladeira Brastemp Inverse 375L", "geladeira frost free")).toBe(false);
    expect(casaComAConsulta("Frost Free Geladeira Brastemp", "geladeira frost free")).toBe(true);
    expect(casaComAConsulta("Lava E Seca Samsung 11kg Inox 220v", "lava e seca 11kg")).toBe(true);
    expect(casaComAConsulta("Pé Nivelador De Borracha Para Lava E Seca", "lava e seca 11kg")).toBe(false);
    expect(casaComAConsulta("Capa Magsafe Transparente Para iPhone 17 Pro Max", "capinha iphone 17 pro max")).toBe(true);
  });

  test("sinônimos óbvios do catálogo", () => {
    expect(casaComAConsulta("Refrigerador Brastemp Frost Free", "geladeira")).toBe(true);
    expect(casaComAConsulta("Frigobar Consul 76L", "geladeira")).toBe(true);
    expect(casaComAConsulta("Camiseta Masculina Algodão", "camiseta para homem")).toBe(true);
    expect(casaComAConsulta("Smart TV 55 UHD 4K", "tv 4k")).toBe(true);
  });

  test("intenção genérica não bloqueia nada", () => {
    expect(termosSignificativos("presente para mãe")).toEqual([]);
    expect(termosSignificativos("presente")).toEqual([]);
    expect(casaComAConsulta("Qualquer Produto", "presente para mãe")).toBe(true);
    expect(termosSignificativos("anti mofo")).toEqual(["anti", "mofo"]);
    expect(termosSignificativos("iphone 13")).toEqual(["iphone", "13"]);
  });

  test("cômodo depois de 'para' é contexto, não produto", () => {
    expect(termosSignificativos("tomada para banheiro")).toEqual(["tomada"]);
    expect(casaComAConsulta("Tomada 2p+t 10a Branca Pial Plus", "tomada para banheiro")).toBe(
      true,
    );
    expect(casaComAConsulta("Tomada 20a Com Tampa Para Banheiro Ip54", "tomada para banheiro")).toBe(
      true,
    );
    /* "cozinha" é o produto quando não vem depois de "para". */
    expect(termosSignificativos("cozinha compacta")).toEqual(["cozinha", "compacta"]);
  });

  test("classe genérica não é termo ('máquina lava e seca' é 'lava e seca')", () => {
    expect(termosSignificativos("maquina lava e seca barata")).toEqual(["lava", "seca"]);
    expect(casaComAConsulta("Lava e Seca Midea HealthGuard 11kg LSE11", "maquina lava e seca")).toBe(
      true,
    );
    expect(casaComAConsulta("Lavadora e Secadora LG VC4 11kg Inox", "maquina lava e seca")).toBe(
      true,
    );
    expect(casaComAConsulta("Cafeteira Elétrica 220V", "maquina de cafe")).toBe(true);
  });

  test("singular/plural", () => {
    expect(singularDe("ventiladores")).toBe("ventilador");
    expect(singularDe("desumidificadores")).toBe("desumidificador");
    expect(singularDe("moveis")).toBe("movel");
    expect(singularDe("coracoes")).toBe("coracao");
    expect(pluralDe("ventilador")).toBe("ventiladores");
    expect(pluralDe("copo")).toBe("copos");
  });
});

describe("sugestões quando nada casa", () => {
  test("ventilador sugere Ventiladores", () => {
    const s = sugerirTermos("ventilador");
    expect(s.some((x) => /ventiladores/i.test(x))).toBe(true);
  });

  test("anti mofo sugere Desumidificadores", () => {
    const s = sugerirTermos("anti mofo");
    expect(s).toContain("Desumidificadores");
  });

  test("termo sem sentido não sugere nada inventado", () => {
    expect(sugerirTermos("zxqvkjwplm")).toEqual([]);
  });

  test("mais vendidos: basta algum termo (OU) — a categoria é o sinal principal", () => {
    expect(algumTermoCasa("Pisca Pisca 100 Leds Natal", "guirlanda natal")).toBe(true);
    expect(algumTermoCasa("Ventilador de Mesa 40cm", "guirlanda natal")).toBe(false);
    expect(algumTermoCasa("Desumidificador de Ar 12L", "anti mofo")).toBe(false);
  });
});

describe("nomeTemOTipo: plural em -es (09/12, ventilador zerou)", () => {
  test("ventilador casa com ventiladores", () => {
    expect(nomeTemOTipo("Ventiladores de Teto Arno 3 Pás", "ventilador")).toBe(true);
    expect(nomeTemOTipo("Ventilador de Mesa 40cm", "ventiladores")).toBe(true);
    expect(nomeTemOTipo("Desumidificadores de Ar 12L", "desumidificador")).toBe(true);
  });
});

describe("perna pública com a régua (ordem preservada, só filtra)", () => {
  const PAYLOAD = {
    results: [
      {
        id: "MLB23434836",
        title: "Secar Antimofo 12 Unid. Anti Mofo Secar 80g Natural Desumidificador Gavetas Cor Laranja",
        price: 78.9,
        catalog_product_id: "MLB23434836",
        condition: "new",
      },
      {
        id: "MLB78958752",
        title: "Copo Térmico Caneca Garrafa 1,2L 1200ml Inox Com Alça Tampa Anti-vazamento Canudo Inox Parede Dupla Quente Fria Carro Ac",
        price: 44.77,
        catalog_product_id: "MLB78958752",
        condition: "new",
      },
      {
        id: "MLB75538670",
        title: "Copo térmica 600ml inox anti-vazamento para café/chá/bebidas preto lisa",
        price: 34.99,
        catalog_product_id: "MLB75538670",
        condition: "new",
      },
      {
        id: "MLB26750677",
        title: "Copo Térmico Café Chá Garrafa Anti-vazamento Inox 500ml Hot Cor Preto Liso",
        price: 25.88,
        catalog_product_id: "MLB26750677",
        condition: "new",
      },
    ],
  };

  test("anti mofo: só o antimofo sobrevive, na mesma ordem", () => {
    const r = resultadosDaBuscaPublica(PAYLOAD, { consulta: "anti mofo" });
    expect(r.map((x) => x.produto)).toEqual(["MLB23434836"]);
    expect(r[0]!.preco).toBe(78.9);
  });

  test("sem a consulta, o comportamento antigo se mantém (copos entram)", () => {
    const r = resultadosDaBuscaPublica(PAYLOAD, {});
    expect(r.length).toBe(4);
  });
});

describe("ordenação no espírito do ML: 3 opções, Mais relevantes padrão", () => {
  test("só Mais relevantes, Menor preço e Maior preço", () => {
    expect(ORDENS_BUSCA.map((o) => o.id)).toEqual(["relevancia", "menor-preco", "maior-preco"]);
  });

  test("padrão é Mais relevantes; barato continua indo para menor preço", () => {
    expect(ordemInicial("iphone 13")).toBe("relevancia");
    expect(ordemInicial("tv barata")).toBe("menor-preco");
    expect(ordemInicial("ventilador mais barato")).toBe("menor-preco");
  });
});

/* --- Fim a fim (09/12): ML e estoque mockados, mesma rota da produção. --- */

mock.module("@/lib/cheaper-inference", () => ({
  perguntarAoLlm: async () => ({ ok: false, texto: "" }),
}));
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {};
      /* Mesma lista dos outros mocks do repo (09/12): o mock.module vaza
         entre arquivos no `bun test`, e este mock sem `.eq`/`.maybeSingle`
         quebrava o telegram-setup.test.ts no CI (`.eq is not a function`).
         O `then` continua rejeitando ("sem banco"): é o cenário do teste. */
      for (const m of [
        "select",
        "gte",
        "lte",
        "not",
        "in",
        "or",
        "order",
        "ilike",
        "limit",
        "eq",
        "contains",
      ])
        q[m] = () => q;
      q.maybeSingle = async () => ({ data: null });
      q.single = async () => ({ data: null });
      q.then = (_ok: (v: unknown) => void, falha: (e: unknown) => void) =>
        falha(new Error("sem banco"));
      return q;
    },
    rpc: async () => ({ data: null }),
  },
}));
const { buscaGuiada, __limparEstadoBuscaParaTeste } = await import("@/lib/busca-guiada");
const { extrairIntencaoRapida } = await import("@/lib/busca-intencao");

const fetchOriginal = globalThis.fetch;
let cenario: "anti-mofo" | "ventilador-upgrade" | "ventilador-25" | "iphone-13" | "echo-dot-5" =
  "anti-mofo";

const COPOS = [
  {
    id: "MLB26750677",
    title: "Copo Térmico Café Chá Garrafa Anti-vazamento Inox 500ml Hot Cor Preto Liso",
    price: 25.88,
    catalog_product_id: "MLB26750677",
    condition: "new",
  },
  {
    id: "MLB75538670",
    title: "Copo térmica 600ml inox anti-vazamento para café/chá/bebidas preto lisa",
    price: 34.99,
    catalog_product_id: "MLB75538670",
    condition: "new",
  },
  {
    id: "MLB78958752",
    title: "Copo Térmico Caneca Garrafa 1,2L 1200ml Inox Com Alça Tampa Anti-vazamento Canudo Inox Parede Dupla Quente Fria Carro Ac",
    price: 44.77,
    catalog_product_id: "MLB78958752",
    condition: "new",
  },
];

const VENTILADORES_5 = [
  { id: "MLB5000", name: "Ventilador de Mesa 40cm Mondial Turbo 6 Velocidades" },
  { id: "MLB5001", name: "Ventilador de Teto Arno 3 Pas 127V Branco" },
  { id: "MLB5002", name: "Ventilador Coluna Britania 40cm 3 Velocidades" },
  { id: "MLB5003", name: "Ventilador de Mesa Cadence 30cm Bivolt" },
  { id: "MLB5004", name: "Ventilador Torre Mallory 90cm Controle Remoto" },
].map((p) => ({ ...p, domain_id: "MLB-VENTILADORES", buy_box_winner: null }));

const MARCAS25 = [
  "Mondial", "Arno", "Britania", "Cadence", "Mallory", "Philco", "Ventisol", "Faet",
  "Tramontina", "Oster", "Black Decker", "Electrolux", "Consul", "Brastemp", "LG",
  "Samsung", "TCL", "Agratto", "Elgin", "Ventilador Turbo", "Wap", "Multilaser",
  "Britânia", "Mondial", "Arno",
];
const VENTILADORES_25 = MARCAS25.map((m, k) => ({
  id: `MLB51${String(k).padStart(2, "0")}`,
  name: `Ventilador de Mesa 40cm ${m} Turbo ${k + 1} Velocidades`,
  domain_id: "MLB-VENTILADORES",
  buy_box_winner: null,
}));

const buscar = async (q: string) =>
  buscaGuiada(q, null, 0, extrairIntencaoRapida(q));

afterAll(() => {
  globalThis.fetch = fetchOriginal;
  /* Limpa o bloqueio de /items que os cenários disparam (o /items é 403 no
     stub): sem isto o arquivo seguinte herdaria o bloqueio de 10 min. */
  __limparEstadoBuscaParaTeste();
});

describe("fim a fim: anti mofo e ventilador (09/12)", () => {
  test("anti mofo: só o antimofo, nunca copo térmico", async () => {
    cenario = "anti-mofo";
    globalThis.fetch = stubFetch;
    const r = await buscar("anti mofo");
    expect(r.resultados.map((x) => x.nome)).toEqual([
      "Secar Antimofo 12 Unid. Anti Mofo Secar 80g Natural Desumidificador Gavetas Cor Laranja",
    ]);
    expect(r.resultados[0]!.preco).toBe(78.9);
  });

  test("ventilador: o cartão com preço substitui o sem preço do mesmo produto", async () => {
    cenario = "ventilador-upgrade";
    globalThis.fetch = stubFetch;
    const r = await buscar("ventilador");
    const comPreco = r.resultados.filter((x) => x.preco != null);
    expect(comPreco.map((x) => `${x.produto}:${x.preco}`)).toEqual([
      "MLB5000:129.9",
      "MLB5001:199.9",
      "MLB5002:159.9",
    ]);
    expect(r.resultados.some((x) => x.produto === "MLB5003" && x.preco == null)).toBe(true);
  });

  test("ventilador com 25 sem preço: a perna pública roda e traz preço", async () => {
    cenario = "ventilador-25";
    globalThis.fetch = stubFetch;
    const r = await buscar("ventilador");
    const comPreco = r.resultados.filter((x) => x.preco != null);
    expect(comPreco.map((x) => x.produto)).toEqual(["MLB6000", "MLB6001", "MLB6002"]);
    expect(r.resultados.every((x) => /ventilador/i.test(x.nome))).toBe(true);
  });

  test("regressão: iphone 13 não traz iphone 12", async () => {
    cenario = "iphone-13";
    globalThis.fetch = stubFetch;
    const r = await buscar("iphone 13");
    expect(r.resultados.map((x) => x.nome)).toEqual(["Apple iPhone 13 128GB Preto"]);
  });

  test("regressão: echo dot 5 não traz echo pop", async () => {
    cenario = "echo-dot-5";
    globalThis.fetch = stubFetch;
    const r = await buscar("echo dot 5");
    expect(r.resultados.map((x) => x.nome)).toEqual(["Echo Dot 5ª Geração Smart Speaker Alexa"]);
  });
});

function stubFetch(entrada: RequestInfo | URL): Promise<Response> {
  const u = new URL(String(entrada));
  if (u.pathname.includes("domain_discovery")) return Promise.resolve(Response.json([]));
  if (u.pathname.includes("/items")) return Promise.resolve(new Response("{}", { status: 403 }));
  if (u.pathname.startsWith("/highlights/"))
    return Promise.resolve(Response.json({ content: [] }));
  if (u.pathname === "/products/search") {
    const q = u.searchParams.get("q") ?? "";
    if (cenario === "anti-mofo" && q.includes("anti mofo"))
      return Promise.resolve(
        Response.json({
          results: [
            {
              id: "MLB23434836",
              name: "Secar Antimofo 12 Unid. Anti Mofo Secar 80g Natural Desumidificador Gavetas Cor Laranja",
              buy_box_winner: { price: 78.9, item_id: "MLB23434836" },
            },
          ],
        }),
      );
    if (cenario === "ventilador-upgrade" && q.includes("ventilador"))
      return Promise.resolve(Response.json({ results: VENTILADORES_5 }));
    if (cenario === "ventilador-25" && q.includes("ventilador"))
      return Promise.resolve(Response.json({ results: VENTILADORES_25 }));
    if (cenario === "iphone-13" && q.includes("iphone 13"))
      return Promise.resolve(
        Response.json({
          results: [
            {
              id: "MLB8000",
              name: "Apple iPhone 13 128GB Preto",
              buy_box_winner: { price: 3999, item_id: "MLB8000" },
            },
            {
              id: "MLB8001",
              name: "Apple iPhone 12 64GB Branco",
              buy_box_winner: { price: 2999, item_id: "MLB8001" },
            },
          ],
        }),
      );
    if (cenario === "echo-dot-5" && q.includes("echo dot 5"))
      return Promise.resolve(
        Response.json({
          results: [
            {
              id: "MLB8100",
              name: "Echo Dot 5ª Geração Smart Speaker Alexa",
              buy_box_winner: { price: 299.9, item_id: "MLB8100" },
            },
            {
              id: "MLB8101",
              name: "Echo Pop Smart Speaker Alexa",
              buy_box_winner: { price: 199.9, item_id: "MLB8101" },
            },
          ],
        }),
      );
    return Promise.resolve(Response.json({ results: [] }));
  }
  if (u.pathname === "/sites/MLB/search") {
    const q = u.searchParams.get("q") ?? "";
    if (cenario === "anti-mofo" && q.includes("anti mofo"))
      return Promise.resolve(Response.json({ results: COPOS }));
    if (cenario === "ventilador-upgrade" && q.includes("ventilador"))
      /* Mesmo produto do catálogo, com preço real de anúncio. */
      return Promise.resolve(
        Response.json({
          results: [
            {
              id: "MLB7000",
              title: "Ventilador de Mesa 40cm Mondial Turbo 6 Velocidades",
              price: 129.9,
              catalog_product_id: "MLB5000",
              condition: "new",
            },
            {
              id: "MLB7001",
              title: "Ventilador de Teto Arno 3 Pas 127V Branco",
              price: 199.9,
              catalog_product_id: "MLB5001",
              condition: "new",
            },
            {
              id: "MLB7002",
              title: "Ventilador Coluna Britania 40cm 3 Velocidades",
              price: 159.9,
              catalog_product_id: "MLB5002",
              condition: "new",
            },
          ],
        }),
      );
    if (cenario === "ventilador-25" && q.includes("ventilador"))
      return Promise.resolve(
        Response.json({
          results: [
            {
              id: "MLB6000",
              title: "Ventilador Portátil Recarregável USB",
              price: 59.9,
              catalog_product_id: "MLB6000",
              condition: "new",
            },
            {
              id: "MLB6001",
              title: "Ventilador de Parede Oscilante 50cm",
              price: 189.9,
              catalog_product_id: "MLB6001",
              condition: "new",
            },
            {
              id: "MLB6002",
              title: "Ventilador Climatizador de Ar Frio",
              price: 349.9,
              catalog_product_id: "MLB6002",
              condition: "new",
            },
          ],
        }),
      );
    return Promise.resolve(Response.json({ results: [] }));
  }
  if (u.pathname.startsWith("/products/"))
    return Promise.resolve(new Response("{}", { status: 404 }));
  return Promise.resolve(Response.json({}));
}
