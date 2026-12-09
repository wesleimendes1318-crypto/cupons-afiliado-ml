import { describe, expect, test } from "bun:test";

import { vereditoDoCartao } from "../src/lib/resumo-meus-precos";
import { filtrarPontosPorPeriodo, vereditoDoPreco } from "../src/lib/veredito-preco";

/* M1/M2 (09/12/2026, auditoria de valores divergentes): o selo "vale a pena
   comprar agora?" do cartão de Meus preços usava a série inteira (até 90
   dias) e comparava com o preco_atual da coluna — que fica velho entre
   conferências — enquanto o gráfico mostra só o período selecionado.
   A partir daqui o selo usa o último ponto da série como agora (M1) e só
   os pontos do período selecionado no gráfico (M2). O "agora" é fixo nos
   testes (09/12/2026 18:03, hora da última leitura do caso Omo). */
const DIA = 86400000;
const AGORA = new Date("2026-12-09T18:03:00-03:00").getTime();
const pt = (diasAtras: number, p: number) => ({
  p,
  em: new Date(AGORA - diasAtras * DIA).toISOString(),
});
/* toLocaleString("pt-BR") separa "R$" do valor com espaço inquebrável. */
const texto = (v: { texto: string } | null) => (v?.texto ?? "").replace(/ /g, " ");

describe("M1: o selo usa o último ponto da série como agora, não a coluna", () => {
  test("coluna velha (44,50) não vira selo de menor preço quando a última leitura é 74,09", () => {
    const item = {
      preco_atual: 44.5,
      preco_ao_seguir: 87.7,
      menor_preco: 44.5,
      maior_preco: 129.9,
      ultima_leitura: "2026-12-09T16:05:00-03:00",
      historico: [pt(0, 74.09), pt(24, 44.5), pt(47, 129.9), pt(40, 87.7)],
    };
    const v = vereditoDoCartao(item, "tudo", AGORA);
    expect(v?.tipo).toBe("media");
    expect(v?.texto).not.toContain("Menor preço");
    /* É o veredito com agora = 74,09 (último ponto), não com a coluna. */
    expect(v).toEqual(vereditoDoPreco(item.historico, 74.09));
    expect(vereditoDoPreco(item.historico, 44.5)?.tipo).toBe("menor");
  });

  test("quando a última leitura É o mínimo, o selo aparece mesmo com a coluna mais alta", () => {
    const item = {
      preco_atual: 74.09,
      preco_ao_seguir: 129.9,
      menor_preco: 74.09,
      maior_preco: 129.9,
      ultima_leitura: "2026-11-15T10:00:00-03:00",
      historico: [pt(47, 129.9), pt(40, 87.7), pt(24, 74.09), pt(0, 44.5)],
    };
    const v = vereditoDoCartao(item, "tudo", AGORA);
    expect(v?.tipo).toBe("menor");
    expect(v?.texto).toContain("Menor preço dos últimos 47 dias!");
  });
});

describe("M2: com período selecionado, o selo calcula só desse período", () => {
  /* Mínimo antigo (50,00 há 80 dias) fora da janela de 7 dias; nos últimos
     7 dias a última leitura (95,00) é o menor. O gráfico de 7 dias diz
     "menor: R$ 95,00" e o selo tem de dizer o mesmo. */
  const item = {
    preco_atual: 95,
    preco_ao_seguir: 120,
    menor_preco: 50,
    maior_preco: 120,
    ultima_leitura: new Date(AGORA).toISOString(),
    historico: [
      pt(80, 50),
      pt(70, 120),
      pt(60, 110),
      pt(6, 100),
      pt(4, 102),
      pt(2, 98),
      pt(0, 95),
    ],
  };

  test("em 'tudo', o selo vê o mínimo antigo (50,00) e não diz que é o menor", () => {
    const v = vereditoDoCartao(item, "tudo", AGORA);
    expect(v?.tipo).toBe("media");
    expect(texto(v)).toContain("R$ 50,00");
  });

  test("em '7 dias', o selo vê só a janela e diz que é o menor preço dela", () => {
    const v = vereditoDoCartao(item, "7", AGORA);
    expect(v?.tipo).toBe("menor");
    expect(v?.texto).toContain("Menor preço dos últimos 6 dias!");
  });

  test("em '7 dias', a média é só da janela: acima dela, o selo é 'alto'", () => {
    const alto = {
      ...item,
      historico: [pt(80, 200), pt(70, 210), pt(6, 100), pt(4, 100), pt(2, 100), pt(0, 106)],
    };
    expect(vereditoDoCartao(alto, "tudo", AGORA)?.tipo).toBe("media");
    const v = vereditoDoCartao(alto, "7", AGORA);
    expect(v?.tipo).toBe("alto");
    /* Média recente (100 + 100 + 100 + 106) / 4 = 101,50 — não a média
       da série inteira (136,00), que diria que está na média. */
    expect(texto(v)).toContain("R$ 101,50");
    expect(texto(v)).not.toContain("136");
  });
});

describe("sem-dados continua funcionando (Fase 1)", () => {
  test("série com menos de 4 leituras não opina", () => {
    const item = {
      preco_atual: 90,
      preco_ao_seguir: 100,
      menor_preco: 90,
      maior_preco: 100,
      ultima_leitura: new Date(AGORA).toISOString(),
      historico: [pt(10, 100), pt(5, 95), pt(0, 90)],
    };
    const v = vereditoDoCartao(item, "tudo", AGORA);
    expect(v?.tipo).toBe("sem-dados");
    expect(v?.texto).toContain("Sem histórico suficiente");
  });

  test("série com menos de 3 dias não opina", () => {
    const item = {
      preco_atual: 90,
      preco_ao_seguir: 100,
      menor_preco: 90,
      maior_preco: 100,
      ultima_leitura: new Date(AGORA).toISOString(),
      historico: [
        { p: 100, em: new Date(AGORA - 36 * 3600000).toISOString() },
        { p: 95, em: new Date(AGORA - 24 * 3600000).toISOString() },
        { p: 92, em: new Date(AGORA - 12 * 3600000).toISOString() },
        { p: 90, em: new Date(AGORA).toISOString() },
      ],
    };
    expect(vereditoDoCartao(item, "tudo", AGORA)?.tipo).toBe("sem-dados");
  });

  test("janela de 7 dias com poucos pontos vira sem-dados mesmo com série longa", () => {
    const item = {
      preco_atual: 95,
      preco_ao_seguir: 120,
      menor_preco: 95,
      maior_preco: 120,
      ultima_leitura: new Date(AGORA).toISOString(),
      historico: [pt(80, 100), pt(70, 110), pt(60, 105), pt(50, 120), pt(6, 98), pt(0, 95)],
    };
    expect(vereditoDoCartao(item, "tudo", AGORA)?.tipo).toBe("menor");
    const v = vereditoDoCartao(item, "7", AGORA);
    expect(v?.tipo).toBe("sem-dados");
    expect(v?.texto).toContain("Sem histórico suficiente");
  });

  test("sem histórico, vale a coluna como agora e o selo diz sem-dados (não some)", () => {
    const item = {
      preco_atual: 44.5,
      preco_ao_seguir: 87.7,
      menor_preco: 44.5,
      maior_preco: null,
      ultima_leitura: "2026-12-09T16:05:00-03:00",
      historico: [],
    };
    expect(vereditoDoCartao(item, "tudo", AGORA)?.tipo).toBe("sem-dados");
    expect(
      vereditoDoCartao({ ...item, preco_atual: null }, "tudo", AGORA),
    ).toBeNull();
  });
});

describe("filtrarPontosPorPeriodo (a regra que gráfico e selo compartilham)", () => {
  test("ponto exatamente no corte entra; 1 ms antes, não", () => {
    const pontos = [
      { p: 50, em: new Date(AGORA - 7 * DIA).toISOString() },
      { p: 60, em: new Date(AGORA - 7 * DIA - 1).toISOString() },
      pt(0, 70),
    ];
    expect(filtrarPontosPorPeriodo(pontos, "7", AGORA).map((x) => x.p)).toEqual([50, 70]);
  });

  test("'tudo' devolve a série inteira ordenada, sem os pontos inválidos", () => {
    const pontos = [pt(0, 70), { p: 0, em: new Date(AGORA).toISOString() }, pt(10, 50)];
    expect(filtrarPontosPorPeriodo(pontos, "tudo", AGORA).map((x) => x.p)).toEqual([50, 70]);
  });
});
