import { describe, expect, test } from "bun:test";

import { resumoDoAcompanhamento } from "../src/lib/resumo-meus-precos";
import { vereditoDoPreco } from "../src/lib/veredito-preco";

/* Bug do Omo 7 L (09/12/2026, print "Meus preços" 18:05): o cartão mostrava
   R$ 44,50 em destaque, "Caiu R$ 43,20" e o selo de menor preço, enquanto o
   gráfico marcava R$ 74,09 na última leitura (09/12, 18:03). A coluna
   preco_atual/ultima_leitura estava velha (última conferência do monitor
   ~16:05) e a pesquisa das 18:03 só tinha gravado em precos_vistos.
   Tudo aqui deriva da leitura mais recente do histórico, nunca da coluna. */
const OMO = {
  preco_atual: 44.5,
  preco_ao_seguir: 87.7,
  menor_preco: 44.5,
  maior_preco: 129.9,
  ultima_leitura: "2026-12-09T16:05:00-03:00",
  historico: [
    { p: 74.09, em: "2026-12-09T18:03:00-03:00" },
    { p: 44.5, em: "2026-11-15T10:00:00-03:00" },
    { p: 129.9, em: "2026-10-23T09:00:00-03:00" },
    { p: 87.7, em: "2026-10-30T09:00:00-03:00" },
  ],
};

describe("Meus preços: valores da última leitura", () => {
  test("(a) destaque é a última leitura (74,09), não o mínimo do período", () => {
    const r = resumoDoAcompanhamento(OMO);
    expect(r.precoAtual).toBe(74.09);
    expect(r.menorVisto).toBe(44.5);
  });

  test("(a) selo de menor preço NÃO aparece quando a última leitura não é o mínimo", () => {
    const r = resumoDoAcompanhamento(OMO);
    const v = vereditoDoPreco(OMO.historico, r.precoAtual);
    expect(v?.tipo).not.toBe("menor");
    expect(v?.tipo).toBe("media");
    expect(v?.texto).not.toContain("Menor preço");
  });

  test("(b) queda desde o início usa a última leitura (87,70 − 74,09 = 13,61)", () => {
    expect(resumoDoAcompanhamento(OMO).variacao).toBe(-13.61);
  });

  test("(c) conferido usa o carimbo da última leitura (18:03), não o da coluna (16:05)", () => {
    const r = resumoDoAcompanhamento(OMO);
    expect(r.conferidoEm).toBe("2026-12-09T18:03:00-03:00");
    expect(r.maiorVisto).toBe(129.9);
  });

  test("(d) quando a última leitura É o mínimo, o selo aparece", () => {
    const item = {
      ...OMO,
      preco_atual: 74.09,
      historico: [
        { p: 129.9, em: "2026-10-23T09:00:00-03:00" },
        { p: 87.7, em: "2026-10-30T09:00:00-03:00" },
        { p: 74.09, em: "2026-11-15T10:00:00-03:00" },
        { p: 44.5, em: "2026-12-09T18:03:00-03:00" },
      ],
    };
    const r = resumoDoAcompanhamento(item);
    expect(r.precoAtual).toBe(44.5);
    expect(vereditoDoPreco(item.historico, r.precoAtual)?.tipo).toBe("menor");
  });

  test("sem histórico, vale a coluna (nada quebrou para quem ainda não tem leituras)", () => {
    const r = resumoDoAcompanhamento({ ...OMO, historico: [] });
    expect(r.precoAtual).toBe(44.5);
    expect(r.conferidoEm).toBe("2026-12-09T16:05:00-03:00");
    expect(r.menorVisto).toBe(44.5);
    expect(r.variacao).toBe(-43.2);
  });

  test("leitura nova abaixo do menor da coluna vira o menor visto", () => {
    const r = resumoDoAcompanhamento({
      ...OMO,
      historico: [
        ...OMO.historico,
        { p: 40.0, em: "2026-12-09T18:04:00-03:00" },
      ],
    });
    expect(r.precoAtual).toBe(40.0);
    expect(r.menorVisto).toBe(40.0);
  });
});
