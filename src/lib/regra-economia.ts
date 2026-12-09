/* DESCONTO REAL (régua única do canal, da vitrine sazonal e do preparo):
   - R$ 30 ou mais no CUSTO TOTAL; ou
   - EXCEÇÃO PARA PRODUTO BARATO (Weslei, 05/10: "pelo menos 20% e pelo
     menos R$ 10 de economia"): R$ 10 ou mais E 20% ou mais do custo total
     do anúncio comparado (booster de R$ 19 por R$ 16 não passa; kit de
     R$ 85,99 por R$ 59,85 passa).
   Economia sempre no CUSTO TOTAL (produto + frete), contra o anúncio
   comparado. Uma economia de R$ 30 no produto some quando o frete da oferta
   é R$ 35 mais caro que o do comparado: não é economia real (B3/N2,
   09/12/2026). Quem chama sem frete conhecido passa os valores do produto
   (frete grátis ou desconhecido: o total é o preço). */
import { custoTotalDaOferta, type OfertaComCusto } from "@/lib/internacional";

export const ECONOMIA_MINIMA = 30;
export const ECONOMIA_MINIMA_BARATO = 10;
export const PERCENTUAL_MINIMO_BARATO = 0.2;

/** A economia (no custo total) passa na régua? `economiaTotal` é o quanto o
 *  cliente paga a menos no total (produto + frete) e `custoTotalBase` é o
 *  custo total do anúncio comparado. */
export function descontoReal(
  economiaTotal: number | null | undefined,
  custoTotalBase: number | null | undefined,
) {
  if (economiaTotal == null || !Number.isFinite(economiaTotal) || economiaTotal <= 0)
    return false;
  if (economiaTotal >= ECONOMIA_MINIMA) return true;
  return (
    economiaTotal >= ECONOMIA_MINIMA_BARATO &&
    custoTotalBase != null &&
    custoTotalBase > 0 &&
    economiaTotal / custoTotalBase >= PERCENTUAL_MINIMO_BARATO
  );
}

/** Economia no custo total entre o anúncio comparado e a oferta: total da
 *  base menos total da oferta. null quando um dos totais é desconhecido
 *  (frete pago sem valor ou internacional sem tributos lidos). */
export function economiaNoTotal(
  base: OfertaComCusto,
  oferta: OfertaComCusto,
): number | null {
  const totalBase = custoTotalDaOferta(base);
  const totalOferta = custoTotalDaOferta(oferta);
  if (totalBase == null || totalOferta == null) return null;
  return Math.round((totalBase - totalOferta) * 100) / 100;
}

/** A oferta é economia real no custo total? Sem total conhecido dos dois
 *  lados, não afirma: devolve false. */
export function descontoRealNoTotal(
  base: OfertaComCusto,
  oferta: OfertaComCusto,
): boolean {
  const economia = economiaNoTotal(base, oferta);
  if (economia == null) return false;
  return descontoReal(economia, custoTotalDaOferta(base));
}
