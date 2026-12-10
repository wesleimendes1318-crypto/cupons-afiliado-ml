import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

/* CATEGORIAS ZERADAS (10/12): Roupas e agasalhos (0 no índice 39), Tênis (0,
   índice 174) e Pet shop (0, índice 148) — a contagem viva contava e a lista
   voltava []. Causa 1: em_alta_por_no ainda tinha a janela de 3 dias sobre
   em_alta_catalogo, parada em 23/11 (migration 20261210020000 tira a janela;
   o SQL não roda aqui, só o TypeScript). Causa 2: a consulta de nó da página
   de categoria pede os produtos pelo nome de exibição, e o portão E do #212
   ("Roupas e agasalhos" tem de estar no título) zerava a perna viva — o
   nome do nó não é uma consulta por texto. */

mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {};
      /* Mesma lista dos outros mocks do repo (09/12): o mock.module vaza
         entre arquivos no `bun test`, e um mock sem `.eq`/`.maybeSingle`
         quebrava o telegram-setup.test.ts (`.eq is not a function`). */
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

const { buscaGuiada, ehConsultaDeNo, __limparEstadoBuscaParaTeste } =
  await import("@/lib/busca-guiada");
const { extrairIntencaoRapida } = await import("@/lib/busca-intencao");
const { sugerirTermos } = await import("@/lib/relevancia-busca");

describe("ehConsultaDeNo", () => {
  test("nome de exibição do nó, exato ou com caixa/acentos diferentes", () => {
    expect(ehConsultaDeNo("Roupas e agasalhos", "Roupas e agasalhos")).toBe(true);
    expect(ehConsultaDeNo("roupas e agasalhos", "Roupas e Agasalhos")).toBe(true);
    expect(ehConsultaDeNo("Pet shop", "Pet shop")).toBe(true);
    expect(ehConsultaDeNo("Tênis", "Tenis")).toBe(true);
  });

  test("busca digitada pelo visitante nunca é consulta de nó", () => {
    expect(ehConsultaDeNo("anti mofo", "Desumidificadores")).toBe(false);
    expect(ehConsultaDeNo("Tênis", "Calçados")).toBe(false);
    expect(ehConsultaDeNo("Tênis", null)).toBe(false);
    expect(ehConsultaDeNo("Tênis", undefined)).toBe(false);
  });
});

describe("Você quis dizer (10/12, item 3: não é bug)", () => {
  test("termo com sugestão real recebe o chip", () => {
    expect(sugerirTermos("mofo")).toContain("Desumidificadores");
  });

  test("termo sem sentido não recebe sugestão inventada", () => {
    expect(sugerirTermos("zxqvkjwplm")).toEqual([]);
  });
});

describe("consulta de nó na buscaGuiada (ML e estoque mockados)", () => {
  const CAMISETA = {
    id: "MLB111111111",
    name: "Camiseta Masculina Básica Algodão Preta",
    domain_id: "MLB-T_SHIRTS",
    pictures: [{ url: "https://example.com/camiseta.jpg" }],
    attributes: [],
    buy_box_winner: {
      price: 89.9,
      item_id: "MLB100000001",
      currency_id: "BRL",
      seller_id: 7,
    },
  };
  const RACAO = {
    id: "MLB222222222",
    name: "Ração para Cães Adultos 10kg Frango",
    domain_id: "MLB-PET_FOOD",
    pictures: [{ url: "https://example.com/racao.jpg" }],
    attributes: [],
    buy_box_winner: {
      price: 129.9,
      item_id: "MLB200000001",
      currency_id: "BRL",
      seller_id: 9,
    },
  };

  /* Estoque vazio: a perna viva depende só do catálogo (o fallback não tem
     sementes e o estoque próprio rejeita "sem banco"). */
  const dbVazio = {
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "ilike", "order", "limit", "eq", "gte"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => void) => ok({ data: [] });
      return q;
    },
  };

  const fetchOriginal = globalThis.fetch;
  beforeEach(() => {
    __limparEstadoBuscaParaTeste();
    globalThis.fetch = (async (url: string) => {
      const u = String(url);
      /* Previsão de domínio: só "pet shop" prevê um domínio; o resto não
         prevê nada e a perna usa o tipo da busca no título. */
      if (u.includes("domain_discovery"))
        return u.includes("pet")
          ? { ok: true, status: 200, json: async () => [{ category_id: "MLB1234", domain_id: "MLB-PET_FOOD" }] }
          : { ok: true, status: 200, json: async () => [] };
      /* /items é 403 como em produção: o preço vem do buy-box winner que a
         leitura do catálogo já trouxe (alternativa de 09/12). */
      if (u.includes("/items?limit=5"))
        return { ok: false, status: 403, json: async () => ({}) };
      if (u.includes("/products/search"))
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: u.includes("camiseta") ? [CAMISETA] : u.includes("pet") ? [RACAO] : [],
          }),
        };
      if (u.includes("/sites/MLB/search"))
        return { ok: true, status: 200, json: async () => ({ results: [] }) };
      if (u.includes("/highlights/"))
        return { ok: true, status: 200, json: async () => ({ content: [] }) };
      if (u.includes("/products/MLB111111111"))
        return { ok: true, status: 200, json: async () => CAMISETA };
      if (u.includes("/products/MLB222222222"))
        return { ok: true, status: 200, json: async () => RACAO };
      return { ok: false, status: 404, json: async () => ({}) };
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchOriginal;
  });

  test("Pet shop com consultaNo: a ração entra com preço", async () => {
    const r = await buscaGuiada("Pet shop", null, 0, extrairIntencaoRapida("Pet shop"), {
      db: dbVazio,
      consultaNo: true,
    });
    const achada = r.resultados.find((x) => x.produto === "MLB222222222");
    expect(achada).toBeDefined();
    expect(achada!.preco).toBe(129.9);
  });

  test("Pet shop sem consultaNo: o portão E do #212 continua valendo", async () => {
    const r = await buscaGuiada("Pet shop", null, 0, extrairIntencaoRapida("Pet shop"), {
      db: dbVazio,
    });
    expect(r.resultados.find((x) => x.produto === "MLB222222222")).toBeUndefined();
  });

  test("Roupas e agasalhos com consultaNo: a camiseta entra com preço", async () => {
    const r = await buscaGuiada(
      "Roupas e agasalhos",
      null,
      0,
      extrairIntencaoRapida("Roupas e agasalhos"),
      { db: dbVazio, consultaNo: true },
    );
    const achada = r.resultados.find((x) => x.produto === "MLB111111111");
    expect(achada).toBeDefined();
    expect(achada!.preco).toBe(89.9);
  });
});
