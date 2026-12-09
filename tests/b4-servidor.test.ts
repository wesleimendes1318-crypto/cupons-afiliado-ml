import { describe, expect, mock, test } from "bun:test";

/* B4-servidor (09/12): o servidor valida a análise e os links de compra com
   a variante verificada antes de devolver. Códigos do teste, os mesmos do
   stream B4 (tests/afiliado.test.ts): meli.la/2sfJJDp é do Weslei
   (docs/regras/afiliado-e-extensao.md); o resto é de terceiro. */
import {
  analiseSoComAfiliadoVerificada,
  ehLinkDeCompraVerificado,
  soAfiliadoVerificado,
  type BuscarEncurtado,
  type CodigosAfiliado,
} from "../src/lib/afiliado";
import { decisaoDaTela, opcoesDaAnalise } from "../src/lib/ajudar-escolher";
import { mensagemDaComparacao } from "../src/lib/telegram";
import { limparResultadoVerificado } from "../src/lib/multiloja-resultado";
import { destinoDoBotaoVerificado } from "../src/lib/alertas-email";
import { limparRespostaVerificada } from "../src/lib/copiloto-admin";
import { itensComAfiliadoVerificado } from "../src/routes/api/public/lista-compartilhada";
import type { ItemDesejo } from "../src/lib/lista-desejos";

const CODIGOS: CodigosAfiliado = {
  meliLa: ["2sfJJDp", "9AbCdEf"],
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

/* Análise guardada com o link dele numa loja, de terceiro nas outras. */
const ANALISE = {
  titulo: "Fone JBL Tune 520BT",
  preco: 100,
  vendedor: "loja do anúncio",
  freteGratis: true,
  outraLoja: { link: "https://meli.la/2sfJJDp" },
  outrasLojas: [
    { link: "https://meli.la/AbC123", preco: 80, final: 80, vendedor: "terceiro" },
    { link: "https://meli.la/9AbCdEf", preco: 90, final: 90, vendedor: "loja dele" },
  ],
  parecidos: [{ link: "https://meli.la/Xyz9", preco: 70, titulo: "Fone parecido" }],
  referencias: [{ link: "https://meli.la/QqQ1", preco: 85, final: 85, vendedor: "ref" }],
};
const URL_COLADO =
  "https://www.mercadolivre.com.br/p/MLB23095587?pdp_filters=item_id%3AMLB5141126371";

describe("bot do Telegram: a mensagem só sai com o link do Weslei", () => {
  test("link de terceiro some da análise e da mensagem", async () => {
    const verificada = await analiseSoComAfiliadoVerificada(ANALISE, URL_COLADO, CODIGOS);
    expect(verificada.outraLoja?.link).toBe("https://meli.la/2sfJJDp");
    expect(verificada.outrasLojas?.map((o) => o.link)).toEqual([
      null,
      "https://meli.la/9AbCdEf",
    ]);
    expect(verificada.parecidos?.[0]?.link).toBeNull();
    expect(verificada.referencias?.[0]?.link).toBeNull();
    const link = await soAfiliadoVerificado("https://meli.la/2sfJJDp", {
      codigos: CODIGOS,
    });
    const opcoes = opcoesDaAnalise(verificada, link);
    expect(opcoes.every((o) => !o.link.includes("AbC123"))).toBe(true);
    expect(opcoes.every((o) => !o.link.includes("Xyz9"))).toBe(true);
    expect(opcoes.every((o) => !o.link.includes("QqQ1"))).toBe(true);
    const { texto } = mensagemDaComparacao(verificada, link, URL_COLADO);
    expect(texto).not.toContain("AbC123");
    expect(texto).not.toContain("Xyz9");
    expect(texto).not.toContain("QqQ1");
    expect(texto).toContain("https://meli.la/9AbCdEf");
  });

  test("link colado de terceiro não vira opção nem compra pelo bot", async () => {
    const verificada = await analiseSoComAfiliadoVerificada(
      ANALISE,
      "https://meli.la/AbC123",
      CODIGOS,
    );
    const link = await soAfiliadoVerificado("https://meli.la/AbC123", {
      colado: "https://meli.la/AbC123",
      codigos: CODIGOS,
    });
    expect(link).toBeNull();
    const opcoes = opcoesDaAnalise(verificada, link);
    expect(opcoes.some((o) => o.tipo === "colado")).toBe(false);
    expect(opcoes.every((o) => !o.link.includes("AbC123"))).toBe(true);
    const { texto } = mensagemDaComparacao(verificada, link, "https://meli.la/AbC123");
    /* O colado só aparece codificado no endereço da comparação no site (que
       gera o link do Weslei no clique); nunca como link de compra. */
    expect(texto).not.toContain("https://meli.la/AbC123");
    expect(texto).not.toContain("👉 https://meli.la/AbC123");
    expect(texto).toContain("https://melhorescolha.io/?link=");
  });
});

describe("garimpo e ajuda a escolher: sem dono provado, não há opção", () => {
  test("só com link de terceiro, nenhuma opção com link sobrevive", async () => {
    const soTerceiro = {
      ...ANALISE,
      outrasLojas: [{ link: "https://meli.la/AbC123", preco: 80, final: 80 }],
      parecidos: [],
      referencias: [],
    };
    const verificada = await analiseSoComAfiliadoVerificada(soTerceiro, URL_COLADO, CODIGOS);
    const link = await soAfiliadoVerificado("https://meli.la/AbC123", { codigos: CODIGOS });
    expect(link).toBeNull();
    const opcoes = opcoesDaAnalise(verificada, link);
    expect(opcoes.filter((o) => o.tipo === "mesmo")).toEqual([]);
    const { melhorMesmo } = decisaoDaTela(opcoes);
    expect(melhorMesmo).toBeNull();
  });

  test("com o link dele, a melhor opção é a dele", async () => {
    const verificada = await analiseSoComAfiliadoVerificada(ANALISE, URL_COLADO, CODIGOS);
    const link = await soAfiliadoVerificado("https://meli.la/2sfJJDp", {
      codigos: CODIGOS,
    });
    const opcoes = opcoesDaAnalise(verificada, link);
    const { melhorMesmo } = decisaoDaTela(opcoes);
    expect(melhorMesmo?.link).toBe("https://meli.la/9AbCdEf");
  });
});

describe("multiloja: o resultado servido só traz o link do Weslei", () => {
  const loja = (link: string, preco: number, marketplace: "amazon" | "shopee") => ({
    marketplace,
    relacao: "mesmo" as const,
    titulo: "Fone JBL Tune 520BT",
    preco,
    link,
    imagem:
      marketplace === "amazon"
        ? "https://m.media-amazon.com/images/I/71x.jpg"
        : "https://cf.shopee.com.br/file/abc.jpg",
  });
  test("tag de terceiro e curto sem dono caem; o dele passa", async () => {
    const comTag = redireciona("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20");
    const r = await limparResultadoVerificado(
      {
        ativo: true,
        lojas: [
          loja("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20", 100, "amazon"),
          loja("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=outro-20", 90, "amazon"),
          loja("https://amzn.to/3xYzAbc", 95, "amazon"),
          loja("https://s.shopee.com.br/AbC123", 80, "shopee"),
          loja("https://s.shopee.com.br/XyZ9", 70, "shopee"),
        ],
      },
      null,
      { codigos: CODIGOS, buscar: comTag },
    );
    expect(r.lojas.map((l) => l.link)).toEqual([
      "https://s.shopee.com.br/AbC123",
      "https://amzn.to/3xYzAbc",
      "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20",
    ]);
  });

  test("curto que não resolve cai", async () => {
    const r = await limparResultadoVerificado(
      { ativo: true, lojas: [loja("https://amzn.to/3xYzAbc", 95, "amazon")] },
      null,
      { codigos: CODIGOS, buscar: naoResolve },
    );
    expect(r.lojas).toEqual([]);
  });
});

describe("alerta por e-mail: o botão só sai com o link do Weslei", () => {
  test("terceiro cai para a comparação no site; o dele vira compra", async () => {
    const terceiro = await destinoDoBotaoVerificado(
      "https://meli.la/AbC123",
      "https://www.mercadolivre.com.br/p/MLB1",
      { codigos: CODIGOS },
    );
    expect(terceiro.href).toMatch(/\/\?link=/);
    expect(terceiro.texto).not.toBe("Comprar com segurança");
    const dele = await destinoDoBotaoVerificado(
      "https://meli.la/2sfJJDp",
      "https://www.mercadolivre.com.br/p/MLB1",
      { codigos: CODIGOS },
    );
    expect(dele).toEqual({ href: "https://meli.la/2sfJJDp", texto: "Comprar com segurança" });
  });
});

describe("lista compartilhada: link de terceiro não é guardado", () => {
  const item = (linkAfiliado: string | null, url: string | null): ItemDesejo => ({
    id: "MLB1",
    titulo: "Fone JBL Tune 520BT",
    preco: 100,
    foto: null,
    url,
    linkAfiliado,
    loja: "mercadolivre",
    adicionadoEm: "2026-12-09T00:00:00Z",
  });
  test("terceiro some; sem endereço, o item sai; o dele fica", async () => {
    const comTag = redireciona("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20");
    const itens = await itensComAfiliadoVerificado(
      [
        item("https://meli.la/2sfJJDp", "https://www.mercadolivre.com.br/p/MLB1"),
        item("https://meli.la/AbC123", "https://www.mercadolivre.com.br/p/MLB1"),
        item("https://meli.la/AbC123", null),
        {
          ...item(
            "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=outro-20",
            "https://www.mercadolivre.com.br/p/MLB1",
          ),
          loja: "amazon",
        },
        {
          ...item("https://amzn.to/3xYzAbc", "https://www.mercadolivre.com.br/p/MLB1"),
          loja: "amazon",
        },
      ],
      { codigos: CODIGOS, buscar: comTag },
    );
    expect(itens.map((i) => i.linkAfiliado)).toEqual([
      "https://meli.la/2sfJJDp",
      null,
      null,
      "https://amzn.to/3xYzAbc",
    ]);
    expect(itens).toHaveLength(4);
  });
});

describe("copiloto: o texto só mantém o link do Weslei", () => {
  test("terceiro e endereço comum viram [link de afiliado]; o dele fica", async () => {
    const comTag = redireciona("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=melhoresc0fff-20");
    const t = await limparRespostaVerificada(
      "Veja https://meli.la/2sfJJDp e https://meli.la/AbC123 e https://amzn.to/3xYzAbc e https://produto.mercadolivre.com.br/MLB-1",
      { codigos: CODIGOS, buscar: comTag },
    );
    expect(t).toContain("https://meli.la/2sfJJDp");
    expect(t).toContain("https://amzn.to/3xYzAbc");
    expect(t).not.toContain("AbC123");
    expect(t).not.toContain("produto.mercadolivre");
    expect(t).toContain("[link de afiliado]");
  });
});

/* Alerta no Telegram: o botão de compra só sai com o link do Weslei. O
   banco e o Telegram são falsos; o que vale é o corpo enviado. */
const POR_TABELA: Record<string, unknown> = {
  sinc_config: [{ chave: "afiliado_meli_la_codigos", valor: "2sfJJDp" }],
  geracoes: [],
  monitor_telegram: [
    { codigo: "c1", monitor_id: 1, navegador: "n1", chat_id: 123, aviso_preco: null },
  ],
  monitor_precos: {
    titulo: "Fone JBL Tune 520BT",
    url: "https://www.mercadolivre.com.br/p/MLB1",
    link: "https://meli.la/AbC123",
    preco_atual: 90,
    preco_pix: null,
    ultima_leitura: "2026-12-09T10:00:00Z",
    disponivel: true,
  },
  monitor_seguidores: { preco_alvo: null, preco_ao_seguir: 100 },
};
const consulta = (tabela: string) => {
  const q: Record<string, unknown> = {};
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
    "like",
    "update",
  ])
    q[m] = () => q;
  q.maybeSingle = async () => ({ data: POR_TABELA[tabela] ?? null });
  q.single = async () => ({ data: POR_TABELA[tabela] ?? null });
  q.then = (ok: (v: unknown) => void) => ok({ data: POR_TABELA[tabela] ?? null });
  return q;
};
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: consulta, rpc: async () => ({ data: null }) },
}));
const { enviarAlertas } = await import("../src/lib/alertas-telegram");

describe("alerta no Telegram: o botão de compra só sai com o link do Weslei", () => {
  const fetchOriginal = globalThis.fetch;
  const corpos: Array<Record<string, unknown>> = [];
  const tokenOriginal = process.env["API_TELEGRAM"];

  test("terceiro não vira botão de compra; o dele vira", async () => {
    process.env["API_TELEGRAM"] = "token-teste";
    globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
      corpos.push(JSON.parse(String(init?.body ?? "{}")));
      return Response.json({ ok: true, result: { message_id: 1 } });
    }) as unknown as typeof fetch;
    try {
      const db = { from: consulta } as never;
      const r1 = await enviarAlertas(db);
      expect(r1.enviados).toBe(1);
      const texto1 = JSON.stringify(corpos[0]);
      expect(texto1).not.toContain("AbC123");
      expect(texto1).toContain("Comparar com outras lojas");
      corpos.length = 0;
      (POR_TABELA["monitor_precos"] as Record<string, unknown>)["link"] =
        "https://meli.la/2sfJJDp";
      const r2 = await enviarAlertas(db);
      expect(r2.enviados).toBe(1);
      const texto2 = JSON.stringify(corpos[0]);
      expect(texto2).toContain("https://meli.la/2sfJJDp");
      expect(texto2).toContain("Comprar com segurança");
    } finally {
      globalThis.fetch = fetchOriginal;
      if (tokenOriginal === undefined) delete process.env["API_TELEGRAM"];
      else process.env["API_TELEGRAM"] = tokenOriginal;
    }
  });
});
