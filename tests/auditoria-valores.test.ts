import { describe, expect, spyOn, test } from "bun:test";
import { decisaoDaTela, escolhaCalculada, opcoesDaAnalise } from "@/lib/ajudar-escolher";
import type { ResultadoBusca } from "@/lib/busca-guiada";
import { compararPorCustoTotal, custoTotalDoGarimpo } from "@/lib/garimpo-cliente";
import { custoTotalDaOferta } from "@/lib/internacional";
import { escolherOpcoes } from "@/lib/mesmo-produto";
import type { CandidatoEscolha, ContextoEscolha } from "@/lib/mesmo-produto";
import { conferidoHoje, ofertaDo } from "@/lib/ofertas-vitrine";
import type { ItemVitrine } from "@/lib/ofertas-vitrine";
import { rotuloMercadoLivre } from "@/lib/placar-garimpo";
import { aplicarPrecosDoRobo } from "@/lib/precos-robo";

/* Auditoria de valores divergentes (09/12/2026): cada teste reproduz uma
   divergência encontrada — antes da correção, ele falha. */

/* moeda()/brl() usam espaço inquebrável (U+00A0) depois de "R$". */
const semNbsp = (s: string | null | undefined) => (s ?? "").replace(/ /g, " ");
const HOJE = "2026-12-09";

const loja = (
  vendedor: string,
  final: number,
  prazoAte?: string | null,
  extra: Record<string, unknown> = {},
) => ({
  vendedor,
  final,
  freteGratis: true,
  link: `https://meli.la/1${vendedor}`,
  ...(prazoAte ? { prazoAte } : {}),
  ...extra,
});

const analise = (outras: unknown[], extraColado: Record<string, unknown> = {}) => ({
  titulo: "Fone de ouvido Bluetooth",
  preco: 100,
  freteGratis: true,
  outrasLojas: outras,
  ...extraColado,
});

const decidir = (
  outras: unknown[],
  extraColado: Record<string, unknown> = {},
  precos: number[] | null = null,
) =>
  decisaoDaTela(
    opcoesDaAnalise(analise(outras, extraColado), "https://meli.la/1COLADO"),
    null,
    precos,
    HOJE,
  );

const decidirSemColado = (outras: unknown[], precos: number[] | null = null) =>
  decisaoDaTela(
    opcoesDaAnalise(
      { titulo: "Fone de ouvido Bluetooth", preco: null, outrasLojas: outras },
      "https://meli.la/1COLADO",
    ),
    null,
    precos,
    HOJE,
  );

const escolher = (
  outras: unknown[],
  extraColado: Record<string, unknown> = {},
  precos: number[] | null = null,
) =>
  escolhaCalculada(
    opcoesDaAnalise(analise(outras, extraColado), "https://meli.la/1COLADO"),
    precos,
  );

describe("C1 — 'no total' só com os dois totais confirmados", () => {
  test("uma opção só, total desconhecido: 'melhor preço', nunca 'melhor total'", () => {
    const d = decidir([], { freteGratis: false, custoFrete: null });
    expect(d.motivo).toContain("Melhor preço entre as opções comparadas");
    expect(d.motivo).not.toContain("total");
  });

  test("vencedora com total, segunda sem: a diferença é 'no produto'", () => {
    const d = decidir([loja("LOJAA", 90)], { freteGratis: false, custoFrete: null });
    expect(d.melhorMesmo?.loja).toBe("LOJAA");
    expect(semNbsp(d.motivo)).toContain("R$ 10,00 mais barato no produto que a segunda opção");
    expect(semNbsp(d.motivoSegunda)).toBe("Perdeu por R$ 10,00 no produto.");
  });
});

describe("C2 — resumo do consultor com total desconhecido", () => {
  test("economia contra o colado sem total: 'a menos no produto'", () => {
    const ajuda = escolher([loja("LOJAA", 90)], { freteGratis: false, custoFrete: null });
    expect(semNbsp(ajuda?.resumo)).toContain("R$ 10,00 a menos no produto");
    expect(ajuda?.resumo).not.toContain("no total");
  });
});

describe("C3 — ranking sem total confirmado: total desconhecido por último", () => {
  test("sem colado, a mais barata no produto com frete desconhecido não vence", () => {
    const d = decidirSemColado(
      [
        loja("LOJAA", 80, null, { freteGratis: false, custoFrete: null }),
        loja("LOJAB", 95),
        loja("LOJAC", 90),
      ],
      [200, 200, 200],
    );
    expect(d.melhorMesmo?.loja).toBe("LOJAC");
  });
});

describe("C4 — mesma régua na tela e no bot", () => {
  test("a base da régua muda o vencedor: sem ela, R$ 60 vence; com ela, não", () => {
    const semBase = decidir([loja("LOJAA", 60)]);
    expect(semBase.melhorMesmo?.loja).toBe("LOJAA");
    const comBase = decidir([loja("LOJAA", 60)], {}, [100, 60, 100, 100]);
    expect(comBase.melhorMesmo?.tipo).toBe("colado");
  });
});

describe("D1 — frete pago sem valor não tem total", () => {
  test("custoTotalDaOferta é null com frete pago sem valor conhecido", () => {
    expect(
      custoTotalDaOferta({ final: 100, freteGratis: false, custoFrete: null }),
    ).toBeNull();
    expect(custoTotalDaOferta({ final: 100, freteGratis: true, custoFrete: null })).toBe(100);
    expect(custoTotalDaOferta({ final: 100, freteGratis: false, custoFrete: 20 })).toBe(120);
  });
});

describe("E1 — garimpo ordena pelo custo total, não pelo produto", () => {
  test("R$ 90 + R$ 20 de frete perde para R$ 100 com frete grátis", () => {
    const cara = { preco: 90, freteGratis: false as const, custoFrete: 20 };
    const barata = { preco: 100, freteGratis: true as const, custoFrete: null };
    expect(custoTotalDoGarimpo(cara)).toBe(110);
    expect(custoTotalDoGarimpo(barata)).toBe(100);
    expect(compararPorCustoTotal(cara, barata)).toBeGreaterThan(0);
    expect(compararPorCustoTotal(barata, cara)).toBeLessThan(0);
  });

  test("total desconhecido nunca passa na frente de total conhecido", () => {
    const semTotal = { preco: 50, freteGratis: false as const, custoFrete: null };
    const comTotal = { preco: 100, freteGratis: true as const, custoFrete: null };
    expect(custoTotalDoGarimpo(semTotal)).toBeNull();
    expect(compararPorCustoTotal(semTotal, comTotal)).toBeGreaterThan(0);
  });
});

describe("F1 — rótulo do ML compara no total quando o outro tem frete", () => {
  test("ML R$ 105 não é '+R$ 5 que na Amazon' quando a Amazon custa R$ 120 no total", () => {
    const r = rotuloMercadoLivre(105, 130, [{ player: "amazon", preco: 100, total: 120 }]);
    expect(r.tipo).toBe("menor");
    expect(semNbsp(r.titulo)).toContain("Menor preço no Mercado Livre: R$ 105,00");
    expect(r.titulo).not.toContain("que na Amazon");
  });

  test("sem total do outro, o rótulo antigo (no produto) continua", () => {
    const r = rotuloMercadoLivre(105, 130, [{ player: "amazon", preco: 100 }]);
    expect(r.tipo).toBe("similar");
    expect(semNbsp(r.titulo)).toContain("+R$ 5,00 que na Amazon");
  });
});

const candidato = (over: Partial<CandidatoEscolha> & { item: string }): CandidatoEscolha => ({
  url: `https://www.mercadolivre.com.br/p/MLB1?pdp_filters=item_id%3A${over.item}`,
  preco: 100,
  sellerId: 1,
  economiaCupom: 0,
  achadoNaBusca: false,
  catalogo: "MLB1",
  freteGratis: true,
  custoFrete: null,
  lojaOficial: null,
  mesmaLoja: false,
  ehItemAtual: false,
  ...over,
});

const ctxEscolha = (over: Partial<ContextoEscolha> = {}): ContextoEscolha => ({
  precoAtual: 140,
  finalAtual: 140,
  totalAtual: 140,
  economiaAqui: 0,
  freteAqui: true,
  ...over,
});

describe("G1 — opção de total desconhecido fica na tabela, sem economia", () => {
  test("frete pago sem valor: continua na lista, mas com ganho zero", () => {
    const opcoes = escolherOpcoes(
      [
        candidato({ item: "MLB-E", sellerId: 1, preco: 100, freteGratis: false, custoFrete: null }),
        candidato({ item: "MLB-B", sellerId: 2, preco: 115, freteGratis: true }),
      ],
      ctxEscolha({ freteAqui: false }),
    );
    expect(opcoes.map((o) => o.item)).toEqual(["MLB-B", "MLB-E"]);
    expect(opcoes[1]?.total).toBeNull();
    expect(opcoes[1]?.ganho).toBe(0);
  });
});

const itemVitrine = (over: Partial<ItemVitrine> = {}): ItemVitrine => ({
  chave: "MLB1",
  titulo: "Air Fryer",
  imagem: null,
  loja: "Loja A",
  preco: 100,
  url_produto: "https://www.mercadolivre.com.br/p/MLB1",
  melhor_loja: "Loja B",
  melhor_preco: 80,
  melhor_link: null,
  economia: 40,
  visto_em: new Date().toISOString(),
  alt_preco: null,
  alt_economia: null,
  alt_titulo: null,
  alt_link: null,
  alt_loja: null,
  alt_frete_gratis: null,
  ...over,
});

describe("H1 — economia da vitrine bate com os preços do cartão", () => {
  test("colado R$ 100, melhor R$ 80, ganho no total R$ 40: o cartão diz R$ 20 a menos", () => {
    const oferta = ofertaDo(itemVitrine());
    expect(oferta?.preco).toBe(80);
    expect(oferta?.antes).toBe(100);
    expect(oferta?.economia).toBe(20);
  });
});

describe("H2 — 'conferido hoje' é o dia do calendário em Brasília", () => {
  test("ontem às 19 h, visto hoje às 18 h: não é hoje", () => {
    const agora = spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-09T21:00:00Z"));
    try {
      expect(conferidoHoje("2026-12-08T22:00:00Z")).toBe(false);
      expect(conferidoHoje("2026-12-09T10:00:00Z")).toBe(true);
    } finally {
      agora.mockRestore();
    }
  });
});

const cardBusca = (produto: string, preco: number | null = null): ResultadoBusca => ({
  produto,
  item: preco == null ? "" : "MLB900",
  nome: `Air Fryer ${produto}`,
  imagem: null,
  preco,
  url: `https://www.mercadolivre.com.br/p/${produto}`,
});

describe("J1 — preço do robô carrega a hora da leitura dele", () => {
  test("a leitura do robô (11 h atrás) não herda a hora da resposta", () => {
    const [a] = aplicarPrecosDoRobo(
      [cardBusca("MLB1")],
      [
        {
          produto: "MLB1",
          item: "MLB11",
          preco: "399.9",
          loja_oficial: true,
          internacional: false,
          lido_em: "2026-12-09T10:00:00Z",
        },
      ],
    );
    expect(a?.preco).toBe(399.9);
    expect(a?.precoLidoEm).toBe("2026-12-09T10:00:00Z");
  });
});
