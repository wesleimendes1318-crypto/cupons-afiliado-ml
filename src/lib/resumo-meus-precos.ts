/* MEUS PREÇOS — RESUMO DE UMA CONSULTA (Weslei, 09/12/2026, bug do Omo 7 L):
   o cartão mostrava R$ 44,50 em destaque enquanto o gráfico marcava
   R$ 74,09 na última leitura, e o selo de "menor preço" aparecia junto.
   Causa: o preço em destaque, a queda e o "conferido há" vinham da coluna
   preco_atual/ultima_leitura de monitor_precos, mas o histórico vem de
   precos_vistos — e toda pesquisa no site grava ali uma leitura nova
   (registrar_produto_visto) sem tocar no monitor. Até a próxima conferência
   do monitor (3 a 12 h depois), as duas fontes divergem.
   Regra a partir daqui: numa consulta, TUDO deriva da leitura mais
   recente do histórico — preço atual, queda desde o início, veredito e
   "conferido há". A coluna só vale quando não há histórico. O mínimo do
   período continua existindo como estatística (menorVisto), nunca como
   preço atual. Função pura, sem acesso ao banco, para poder testar.
   M1/M2 (09/12/2026): o veredito do cartão (vereditoDoCartao) usa como
   agora o último ponto da série — nunca a coluna — e só os pontos do
   período selecionado no gráfico, para o selo bater com o que o gráfico
   mostra. A série ainda pode misturar vendedores até a migration M0 ser
   aplicada no banco; aqui a correção é só no cálculo do cartão. */

import {
  filtrarPontosPorPeriodo,
  vereditoDoPreco,
  type PeriodoHistorico,
  type Veredito,
} from "./veredito-preco";

export type PontoPreco = { p: number; em: string };

export type LeituraAcompanhada = {
  preco_atual: number | null;
  preco_ao_seguir: number | null;
  menor_preco: number | null;
  /** Opcional: nem todo Item declara; só vale como fallback. */
  maior_preco?: number | null;
  ultima_leitura: string | null;
  historico: PontoPreco[] | null | undefined;
};

export type ResumoAcompanhamento = {
  /** Preço da leitura mais recente do histórico; sem histórico, a coluna. */
  precoAtual: number | null;
  /** Carimbo da leitura mais recente do histórico; sem histórico, a coluna. */
  conferidoEm: string | null;
  /** Menor preço visto em todas as leituras conhecidas (histórico + coluna). */
  menorVisto: number | null;
  /** Maior preço visto em todas as leituras conhecidas (histórico + coluna). */
  maiorVisto: number | null;
  /** Variação em reais desde que começou a acompanhar (negativa = caiu). */
  variacao: number | null;
};

function pontoValido(x: PontoPreco): boolean {
  return x.p > 0 && !Number.isNaN(new Date(x.em).getTime());
}

/** A leitura mais recente do histórico, pela data — não pela ordem do vetor. */
export function ultimaLeitura(historico: PontoPreco[] | null | undefined): PontoPreco | null {
  const validos = (historico ?? []).filter(pontoValido);
  if (validos.length === 0) return null;
  validos.sort((a, b) => new Date(a.em).getTime() - new Date(b.em).getTime());
  return validos[validos.length - 1]!;
}

export function resumoDoAcompanhamento(i: LeituraAcompanhada): ResumoAcompanhamento {
  const ultima = ultimaLeitura(i.historico);
  const precoAtual = ultima?.p ?? i.preco_atual;
  const conferidoEm = ultima?.em ?? i.ultima_leitura;
  const precos = (i.historico ?? []).filter(pontoValido).map((x) => x.p);
  if (i.menor_preco != null) precos.push(i.menor_preco);
  const menorVisto = precos.length ? Math.min(...precos) : null;
  const precosMax = (i.historico ?? []).filter(pontoValido).map((x) => x.p);
  if (i.maior_preco != null) precosMax.push(i.maior_preco);
  const maiorVisto = precosMax.length ? Math.max(...precosMax) : null;
  const variacao =
    precoAtual != null && i.preco_ao_seguir != null
      ? Math.round((precoAtual - i.preco_ao_seguir) * 100) / 100
      : null;
  return { precoAtual, conferidoEm, menorVisto, maiorVisto, variacao };
}

/** O selo "vale a pena comprar agora?" do cartão, na mesma base do gráfico.
    M1: o agora é o preço da última leitura do histórico (resumo), nunca a
    coluna preco_atual — que fica velha entre conferências. M2: mínimo,
    média e "últimos N dias" saem só dos pontos do período selecionado, os
    mesmos que o gráfico desenha. Sem histórico, vale a coluna como agora e
    a série vazia vira sem-dados (Fase 1); sem preço nenhum, null (sem selo). */
export function vereditoDoCartao(
  i: LeituraAcompanhada,
  periodo: PeriodoHistorico = "tudo",
  agoraMs: number = Date.now(),
): Veredito | null {
  const agora = resumoDoAcompanhamento(i).precoAtual;
  return vereditoDoPreco(
    filtrarPontosPorPeriodo(i.historico ?? [], periodo, agoraMs),
    agora,
  );
}
