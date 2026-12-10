/* ROLAGEM DE NAVEGAÇÃO (09/12, bug "o site sempre leva para o final da
   página"): cada página abre no topo. A restauração de rolagem do roteador
   salvava a posição por endereço no sessionStorage e a devolvia em toda
   reabertura da aba e em toda volta — como o usuário sai das páginas longas
   lá embaixo, ele sempre caía no fim. Com a restauração desligada
   (src/router.tsx) e o navegador em "manual" (script no <head> do layout
   raiz, antes da primeira pintura), este é o único lugar que move a rolagem
   da janela ao navegar: topo, ou a âncora quando há #... no endereço.
   Só o endereço (caminho + âncora) dispara: a comparação grava ?link= no
   mesmo caminho e cuida da própria rolagem, e este efeito não a toca. */

/** Leva a janela ao topo, ou até o elemento da âncora quando ela existe. */
export function irParaTopo(ancora?: string | null): void {
  if (typeof document !== "undefined" && ancora) {
    const el = document.getElementById(ancora);
    if (el) {
      el.scrollIntoView();
      return;
    }
  }
  if (typeof window !== "undefined") window.scrollTo(0, 0);
}

/** O navegador nunca restaura a posição salva ao recarregar (09/12). */
export function desligarRestauracaoDoNavegador(): void {
  try {
    history.scrollRestoration = "manual";
  } catch {
    /* sem history (SSR): nada a desligar */
  }
}
