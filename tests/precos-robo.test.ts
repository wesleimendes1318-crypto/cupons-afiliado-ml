import { describe, expect, test } from "bun:test";
import { aplicarPrecosDoRobo, comPrecosDoRobo, soComPreco } from "@/lib/precos-robo";
import type { ResultadoBusca } from "@/lib/busca-guiada";

/* Weslei, 27/11: "pode adicionar os valores! sempre deve ter!". Only a real,
   recent, national buy box price ever fills a card. */
const card = (produto: string, preco: number | null = null): ResultadoBusca => ({
  produto,
  item: preco == null ? "" : "MLB900",
  nome: `Air Fryer ${produto}`,
  imagem: null,
  preco,
  url: `https://www.mercadolivre.com.br/p/${produto}`,
});

describe("price robot on search cards (27/11)", () => {
  test("fills only cards without price, with the buy box item in the link", () => {
    const [a, b, c, d] = aplicarPrecosDoRobo(
      [card("MLB1"), card("MLB2", 300), card("MLB3"), card("MLB4")],
      [
        {
          produto: "MLB1",
          item: "MLB11",
          preco: "399.9",
          loja_oficial: true,
          internacional: false,
        },
        { produto: "MLB2", item: "MLB22", preco: 1, loja_oficial: false, internacional: false },
        { produto: "MLB3", item: "MLB33", preco: 250, loja_oficial: false, internacional: true },
      ],
    );
    expect(a).toMatchObject({ preco: 399.9, item: "MLB11", lojaOficial: true, freteGratis: null });
    expect(a!.url).toBe("https://www.mercadolivre.com.br/p/MLB1?pdp_filters=item_id%3AMLB11");
    expect(b!.preco).toBe(300); // already priced: untouched
    expect(c!.preco).toBeNull(); // international: never shown with a price
    expect(d!.preco).toBeNull(); // not read yet
  });

  test("a product the robot found with no seller is never shown (27/11)", () => {
    const linhas = [
      { produto: "MLB1", item: null, preco: null, loja_oficial: false, internacional: false, sem_vendedor: true },
      { produto: "MLB2", item: null, preco: null, loja_oficial: false, internacional: false, sem_vendedor: false },
    ];
    expect(aplicarPrecosDoRobo([card("MLB1"), card("MLB2"), card("MLB3", 50)], linhas).map((r) => r.produto)).toEqual(["MLB2", "MLB3"]);
  });

  test("a price outside the requested range drops the card", () => {
    const linhas = [
      { produto: "MLB1", item: "MLB11", preco: 900, loja_oficial: false, internacional: false },
    ];
    expect(aplicarPrecosDoRobo([card("MLB1")], linhas, { precoMax: 500 })).toHaveLength(0);
    expect(aplicarPrecosDoRobo([card("MLB1")], linhas, { precoMin: 1000 })).toHaveLength(0);
    expect(aplicarPrecosDoRobo([card("MLB1")], linhas, { precoMax: 1000 })).toHaveLength(1);
  });

  test("reads only fresh rows and survives a database error", async () => {
    let desde = "";
    const db = (erro: boolean) => ({
      from: () => ({
        select: () => ({
          in: () => ({
            gte: (_c: string, v: string) => {
              desde = v;
              return Promise.resolve(
                erro
                  ? { data: null, error: { message: "x" } }
                  : {
                      data: [
                        {
                          produto: "MLB1",
                          item: "MLB11",
                          preco: 50,
                          loja_oficial: false,
                          internacional: false,
                        },
                      ],
                      error: null,
                    },
              );
            },
          }),
        }),
      }),
    });
    const resposta = { resumo: "", buscas: [], resultados: [card("MLB1")], enfileirados: 0 };
    expect((await comPrecosDoRobo(db(false), resposta)).resultados[0]!.preco).toBe(50);
    expect(Date.now() - Date.parse(desde)).toBeGreaterThan(11.9 * 3600_000);
    expect(Date.now() - Date.parse(desde)).toBeLessThan(12.1 * 3600_000);
    // Hiding on (his card, 28/11 01:16): a card without a real price is not shown.
    expect((await comPrecosDoRobo(db(true), resposta)).resultados).toHaveLength(0);
    const misto = [card("MLB7", 120), card("MLB8")];
    expect(soComPreco(misto, true).map((r) => r.produto)).toEqual(["MLB7"]);
  });
});

describe("cached search re-run when nearly empty (28/11)", () => {
  test("under 8 cards and read over 30 min ago re-runs; otherwise cache", async () => {
    const { refazerCache } = await import("@/lib/precos-robo");
    const agora = Date.parse("2026-11-28T02:00:00Z");
    expect(refazerCache(0, "2026-11-28T01:09:00Z", agora)).toBe(true);
    expect(refazerCache(0, "2026-11-28T01:45:00Z", agora)).toBe(false);
    expect(refazerCache(12, "2026-11-28T00:00:00Z", agora)).toBe(false);
    expect(refazerCache(3, undefined, agora)).toBe(true);
  });
});

describe("server-side buy-box prices (09/12, alternative feed)", () => {
  test("stores only valid winner rows and refreshes the best sellers", async () => {
    const { gravarPrecosRobo } = await import("@/lib/precos-robo");
    const upserts: unknown[] = [];
    const updates: { args: unknown[]; produto: string }[] = [];
    const atuais = [{ produto: "MLB1", item: "MLB11", frete_gratis: true }];
    const db = {
      from: (tabela: string) => {
        const c: Record<string, (...a: unknown[]) => unknown> = {};
        c.select = () => c;
        c.in = () => Promise.resolve({ data: atuais, error: null });
        c.upsert = (...a: unknown[]) => {
          upserts.push(a[0]);
          return Promise.resolve({ error: null });
        };
        c.update = (...a: unknown[]) => ({
          eq: (_col: string, v: string) => {
            updates.push({ args: a, produto: v });
            return Promise.resolve({ error: null });
          },
        });
        void tabela;
        return c;
      },
    };
    const n = await gravarPrecosRobo(db as never, [
      { produto: "MLB1", item: "MLB11", preco: 90, loja_oficial: true },
      { produto: "MLB2", item: "MLB22", preco: 100 },
      { produto: "MLB3", item: null, preco: 50 }, // no winner listing: not stored
      { produto: "MLB4", item: "MLB44", preco: 0 }, // no price: not stored
      { produto: "x", item: "MLB55", preco: 50 }, // not a catalog id: not stored
      { produto: "MLB5", item: "MLB55", preco: 100, internacional: true }, // stored, but em_alta skips it
    ]);
    expect(n).toBe(3);
    expect((upserts[0] as { produto: string }[]).map((l) => l.produto)).toEqual(["MLB1", "MLB2", "MLB5"]);
    expect((upserts[0] as { origem: string }[]).map((l) => l.origem)).toEqual(["catalogo", "catalogo", "catalogo"]);
    expect(updates.map((u) => u.produto)).toEqual(["MLB1", "MLB2"]);
    /* Same winning listing keeps its shipping answer; a new one clears it. */
    expect((updates[0]?.args[0] as { frete_gratis: boolean | null }).frete_gratis).toBe(true);
    expect((updates[1]?.args[0] as { frete_gratis: boolean | null }).frete_gratis).toBeNull();
    expect((updates[0]?.args[0] as { atualizado_em: string }).atualizado_em).toBeTruthy();
  });
});

  test("without the origem column the price is still stored (retry without it)", async () => {
    const { gravarPrecosRobo } = await import("@/lib/precos-robo");
    const tentativas: unknown[][] = [];
    const db = {
      from: (tabela: string) => {
        const c: Record<string, (...a: unknown[]) => unknown> = {};
        c.select = () => c;
        c.in = () => Promise.resolve({ data: [], error: null });
        c.upsert = (...a: unknown[]) => {
          tentativas.push(a[0] as unknown[]);
          // First call (with origem) fails: column does not exist yet.
          if (tentativas.length === 1) return Promise.resolve({ error: { message: "column origem does not exist" } });
          return Promise.resolve({ error: null });
        };
        c.update = () => ({ eq: () => Promise.resolve({ error: null }) });
        void tabela;
        return c;
      },
    };
    const n = await gravarPrecosRobo(db as never, [{ produto: "MLB1", item: "MLB11", preco: 90 }]);
    expect(n).toBe(1);
    expect(tentativas.length).toBe(2);
    expect((tentativas[1]![0] as { origem?: string }).origem).toBeUndefined();
  });
