/* COMPARE COM CLAREZA: OS 3 MARKETPLACES (Weslei, 09/10: "deve fazer a mesma
   analise em cada player e por fim comparar os 3 players"; 10/10: nova tela
   e "exemplo de tabela final"). No fim do resultado, em largura inteira:
   1. "Mesmo produto | N ofertas confirmadas nesta análise": tabela com uma
      coluna por marketplace (Mercado Livre = a recomendação da tela) e as
      linhas Correspondência, Produto, Frete, Total, Vendedor e Ação. Só
      disputa a "Melhor escolha" quem tem o custo total confirmado (src/lib/
      comparacao-marketplaces.ts); Prime é só para assinantes. Espaço
      estreito (celular): um cartão por marketplace (container query).
   2. "Alternativas parecidas": os parecidos da Amazon e da Shopee em cartões
      horizontais (foto, marca, o que difere, qualidade, desvantagens, preço,
      frete e botão).
   SOB DEMANDA (10/10): a Amazon e a Shopee só são buscadas quando o
   cliente toca em "Comparar também na Amazon e na Shopee" ou "Ver preço";
   até lá, valores borrados.
   Botão "Comprar com segurança" no computador e "Abrir no app" no celular,
   com o link de afiliado do próprio marketplace; sem link pronto no Mercado
   Livre, gera no clique (VerNaLoja);
   sem preço capturado na Amazon, "Conferir na loja" (busca com a tag). Nunca
   "Ver no Mercado Livre/na Amazon/na Shopee". Marketplace identificado só
   pelo NOME e pelo endereço da loja, em texto: sem logotipo e sem as cores
   das marcas (Weslei, 10/10: "use a medida que me resguarde dos termos de
   uso de cada afiliado, mas que seja possível identificar o player"). A
   Amazon roda no servidor (API oficial ou SerpAPI, 10/12); a Shopee só
   pela extensão, na sessão logada. Sem a extensão neste navegador, o botão
   da Shopee vira o aviso (useExtensao, ping/pong com a ponte); aqui o site
   só lê o resultado da extensão. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Info,
  LoaderCircle,
  MapPin,
  Minus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  TriangleAlert,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { ehLinkDeCompra, urlBuscaAmazon } from "@/lib/afiliado";
import type { LojaExterna } from "@/lib/coletor-multiloja";
import {
  celulaDoFrete,
  comparacaoDoParecido,
  decidirEntreMarketplaces,
  detalhesDoParecido,
  diferencaContraColado,
  ENDERECO_DO_JOGADOR,
  linhaDoFrete,
  marcaDoParecido,
  melhorDoMarketplace,
  NOME_DO_JOGADOR,
  ofertaExterna,
  ORDEM_DAS_COLUNAS,
  qualidadeDoCartao,
  rotuloDaRelacao,
  totalConfirmado,
  type Jogador,
  type OfertaDoJogador,
} from "@/lib/comparacao-marketplaces";
import { limparResultado, type RespostaMultiloja } from "@/lib/multiloja-resultado";
import { precoMuitoAbaixo } from "@/lib/preco-suspeito";
import { termoDeBuscaExterna } from "@/lib/termo-busca-externa";
import { VerDetalhesVitrine } from "@/components/DetalhesVitrine";
import { Avaliacoes } from "@/components/Avaliacoes";
import { BarraDeLojas } from "@/components/BarraDeLojas";
import type { Dispositivo } from "@/components/BuscaPorLink";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type Estado = "carregando" | "sob_demanda" | "aguardando" | "pronto" | "inativo";
type Mk = "amazon" | "shopee";

export type ColadoParaComparar = {
  titulo: string | null;
  preco: number | null;
  /* Produto + frete quando o frete do colado é conhecido; senão null. */
  totalConfirmado: number | null;
};

/* Um vendedor do mesmo produto na tabela por site (Weslei, 02/11: "compare
   1 player e os próprios vendedores"). total = custo final confirmado
   (produto + frete + tributos lidos) ou null. */
export type VendedorNaTabela = {
  chave: string;
  loja: string;
  preco: number;
  freteGratis: boolean | null;
  custoFrete: number | null;
  internacional?: boolean | null;
  tributos?: number | null;
  total: number | null;
  link: string | null;
  urlLoja?: string | null;
  colado?: boolean;
  melhor?: boolean;
};

type Aba = "sites" | Jogador;

function TabelaVendedores({
  vendedores,
  base,
  gerarLink,
  vazio,
  dispositivo = "computador",
}: {
  vendedores: VendedorNaTabela[];
  /* O anúncio colado como primeira coluna (base da comparação). */
  base: VendedorNaTabela | null;
  gerarLink?: ((url: string) => ReactNode) | undefined;
  vazio: ReactNode;
  /* Aparelho de quem está vendo: no celular o botão de compra diz
     "Abrir no app". */
  dispositivo?: Dispositivo;
}) {
  if (vendedores.length === 0) return <div className="mt-3">{vazio}</div>;
  const cols = base ? [base, ...vendedores.filter((v) => !v.colado)] : vendedores;
  const temTributo = cols.some((c) => c.internacional === true);
  const fundo = (c: VendedorNaTabela) => (c.melhor ? "bg-success/10 " : "");
  const linha = (rotulo: string, valor: (c: VendedorNaTabela) => ReactNode, forte = false) => (
    <tr>
      <th
        scope="row"
        className="sticky left-0 z-10 border-t border-border bg-card px-3 py-2.5 text-left text-[12px] font-medium text-secondary-ink"
      >
        {rotulo}
      </th>
      {cols.map((c) => (
        <td
          key={c.chave}
          className={
            "border-t border-border px-3 py-2.5 align-top tabular-nums [overflow-wrap:anywhere] " +
            fundo(c) +
            (forte ? "font-bold" : "")
          }
        >
          {valor(c)}
        </td>
      ))}
    </tr>
  );
  return (
    <div className="mt-3 overflow-x-auto rounded-2xl border border-border">
      <table
        className="w-full border-separate border-spacing-0 text-[13px]"
        style={{ minWidth: `${120 + cols.length * 150}px` }}
      >
        <thead>
          <tr>
            <th className="sticky left-0 z-10 w-28 bg-card" />
            {cols.map((c) => (
              <th
                key={c.chave}
                className={"min-w-[150px] px-3 py-2.5 text-left align-bottom " + fundo(c)}
              >
                {c.melhor && <SeloMelhor />}
                {c.total == null && !c.colado && (
                  <span className="block text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    Custo a confirmar
                  </span>
                )}
                <span className="block font-semibold [overflow-wrap:anywhere]">
                  {c.colado ? "O seu" : c.loja}
                </span>
                {c.colado && (
                  <span className="block text-[11px] font-normal text-secondary-ink">{c.loja}</span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linha("Produto", (c) => brl(c.preco))}
          {temTributo &&
            linha("Tributos", (c) =>
              c.internacional === true
                ? c.tributos != null
                  ? brl(c.tributos)
                  : "Não informados"
                : "Nenhum",
            )}
          {linha("Frete", (c) => celulaDoFrete({ ...c, notaFrete: null, prime: false }))}
          {linha("Custo final", (c) => (c.total != null ? brl(c.total) : "A confirmar"), true)}
          {linha("Ação", (c) =>
            c.colado ? (
              <span className="text-[11px] text-secondary-ink">Base da comparação</span>
            ) : c.link ? (
              <BotaoComprar link={c.link} origem="comparacao_vendedores" compacto dispositivo={dispositivo} />
            ) : c.urlLoja && gerarLink ? (
              <div className="w-full">{gerarLink(c.urlLoja)}</div>
            ) : (
              <span className="text-secondary-ink">—</span>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

/* SOB DEMANDA (Weslei, 10/10: "para não gastar muitas requisições"): a
   Amazon e a Shopee só são buscadas quando o cliente pede (pedir_multiloja,
   com a chave do pedido). Antes disso a rota responde sobDemanda e a tela
   mostra os valores borrados com o botão. Depois do pedido, pergunta à rota
   enquanto a extensão compara (medido em 10/10: de 35 s a 2 min e 22 s). */
function useMultiloja(pedidoId: number | null, chave: string | null, tituloColado: string | null) {
  const [r, setR] = useState<{
    estado: Estado;
    dados: RespostaMultiloja | null;
    aviso: string | null;
    /* UM MARKETPLACE POR VEZ (Weslei, 23/10: "não deve pesquisar em todos
       de uma vez, mas sim no marketplace escolhido"): os que o cliente pediu
       e ainda estão sendo conferidos, com a hora em que a busca começou. */
    pendentes: Partial<Record<Mk, number>>;
  }>({ estado: "carregando", dados: null, aviso: null, pendentes: {} });
  const [rodada, setRodada] = useState(0);
  useEffect(() => {
    if (pedidoId == null) {
      setR({ estado: "inativo", dados: null, aviso: null, pendentes: {} });
      return;
    }
    let vivo = true;
    let tentativas = 0;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const consultar = async () => {
      tentativas += 1;
      try {
        const resp = await fetch("/api/public/multiloja", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pedido: pedidoId }),
        });
        const j = (await resp.json().catch(() => null)) as
          | (RespostaMultiloja & {
              aguardar?: boolean;
              sobDemanda?: boolean;
              semResposta?: boolean;
            })
          | null;
        if (!vivo) return;
        if (j?.sobDemanda) {
          setR({
            estado: "sob_demanda",
            dados: null,
            aviso: j.semResposta ? "A busca não respondeu agora. Tente de novo." : null,
            pendentes: {},
          });
          return;
        }
        if (!j?.ativo) {
          setR({ estado: "inativo", dados: null, aviso: null, pendentes: {} });
          return;
        }
        const temDados = j.lojas?.length > 0 || Boolean(j.resumo);
        /* 1º minuto a cada 5 s; depois a cada 15 s, até a rota parar de
           pedir espera (ela desiste 6 min depois do pedido). */
        if (j.aguardar && tentativas < 38) {
          const lista = j.pendentes?.length ? j.pendentes : null;
          setR((x) => {
            const pendentes: Partial<Record<Mk, number>> = {};
            for (const mk of lista ?? (Object.keys(x.pendentes) as Mk[]))
              pendentes[mk] = x.pendentes[mk] ?? Date.now();
            return {
              estado: temDados ? "pronto" : "aguardando",
              dados: temDados ? limparResultado(j, tituloColado) : x.dados,
              aviso: null,
              pendentes,
            };
          });
          espera = setTimeout(() => void consultar(), tentativas < 12 ? 5_000 : 15_000);
          return;
        }
        setR({
          estado: temDados ? "pronto" : "sob_demanda",
          dados: temDados ? limparResultado(j, tituloColado) : null,
          aviso: j.semResposta ? "A busca não respondeu agora. Tente de novo." : null,
          pendentes: {},
        });
      } catch {
        if (vivo) setR({ estado: "inativo", dados: null, aviso: null, pendentes: {} });
      }
    };
    void consultar();
    return () => {
      vivo = false;
      if (espera) clearTimeout(espera);
    };
  }, [pedidoId, rodada, tituloColado]);

  const pedir = useCallback(
    async (mk: Mk) => {
      if (pedidoId == null || !chave) return;
      /* A coluna escolhida já mostra a busca; as outras ficam como estão. */
      setR((x) => ({
        ...x,
        estado: x.dados ? "pronto" : "aguardando",
        aviso: null,
        pendentes: { ...x.pendentes, [mk]: x.pendentes[mk] ?? Date.now() },
      }));
      const desfazer = (aviso: string) =>
        setR((x) => {
          const pendentes = { ...x.pendentes };
          delete pendentes[mk];
          return {
            ...x,
            estado: x.dados ? "pronto" : "sob_demanda",
            aviso,
            pendentes,
          };
        });
      try {
        const { data, error } = await supabase.rpc(
          "pedir_multiloja" as never,
          { p_pedido: pedidoId, p_chave: chave, p_marketplace: mk } as never,
        );
        const d = data as { ok?: boolean; motivo?: string } | null;
        if (error || !d?.ok) {
          desfazer(
            d?.motivo === "limite"
              ? "Muitas buscas ao mesmo tempo agora. Tente em instantes."
              : d?.motivo === "sem_foto"
                ? "Ainda não li a foto e o nome deste anúncio para conferir em outra loja. Toque em Atualizar comparação e tente de novo."
                : "Não deu para pedir a busca agora. Tente de novo.",
          );
          return;
        }
        /* Cutuca a extensão na hora (sem ela, o alarme de 1 min cobre). */
        try {
          window.postMessage(
            { de: "cupons-afiliado-ml", tipo: "pedido-novo", id: pedidoId },
            window.location.origin,
          );
        } catch {
          /* sem extensão: o alarme cobre */
        }
        setRodada((x) => x + 1);
      } catch {
        desfazer("Não deu para pedir a busca agora. Tente de novo.");
      }
    },
    [pedidoId, chave],
  );
  return { ...r, pedir };
}

/* Segundos desde o começo da busca (o relógio da coluna que está buscando). */
function useSegundos(desde: number | undefined) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (desde == null) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [desde]);
  return desde == null ? 0 : Math.max(0, Math.round((agora - desde) / 1000));
}

/* EXTENSÃO PRESENTE? (10/12, UX honesta): a ponte avisa que está viva com
   postMessage 'pronta' ao carregar a página, e responde ao 'ping-extensao'
   quando o componente monta depois (navegação interna). Sem resposta em
   3 s, assume ausente. null = ainda apurando (os botões ficam como hoje,
   sem piscar aviso). Com a extensão, nada muda; sem ela, os botões da
   Shopee viram o aviso (a Amazon roda no servidor, via SerpAPI). */
function useExtensao() {
  const [temExtensao, setTemExtensao] = useState<boolean | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const origem = window.location.origin;
    const aoOuvir = (evento: MessageEvent) => {
      if (evento.source !== window || evento.origin !== origem) return;
      const d = evento.data as { de?: unknown; tipo?: unknown } | null;
      if (d && d.de === "extensao-cupons-ml" && d.tipo === "pronta") setTemExtensao(true);
    };
    window.addEventListener("message", aoOuvir);
    try {
      window.postMessage({ de: "cupons-afiliado-ml", tipo: "ping-extensao" }, origem);
    } catch {
      /* sem extensão: o prazo abaixo marca ausente */
    }
    const t = setTimeout(() => setTemExtensao((x) => (x === null ? false : x)), 3000);
    return () => {
      window.removeEventListener("message", aoOuvir);
      clearTimeout(t);
    };
  }, []);
  return temExtensao;
}

/* Aviso no lugar do botão da Shopee quando a extensão não está neste
   navegador. A extensão não está na Chrome Web Store (só no notebook do
   Weslei), então o aviso só explica, sem prometer instalação. */
const AVISO_SEM_EXTENSAO =
  "A busca na Shopee é feita pela extensão do Melhor Escolha, que não está neste navegador.";

const semMovimento = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Situacao =
  | "mesmo"
  | "sob_demanda"
  | "conferindo"
  | "carregando"
  | "nao_localizado"
  | "nao_consultado"
  | "indisponivel"
  | "sem_preco";

type Coluna = {
  jogador: Jogador;
  oferta: OfertaDoJogador | null;
  /* Outras ofertas do mesmo produto no mesmo marketplace. */
  extras: number;
  situacao: Situacao;
  /* Há parecido deste marketplace em "Alternativas parecidas". */
  temAlternativa: boolean;
  suspeito: boolean;
  /* Busca em andamento neste marketplace: quando começou. */
  desde?: number | undefined;
};

const TEXTO_DA_SITUACAO: Record<Exclude<Situacao, "mesmo">, [string, string]> = {
  sob_demanda: ["Ainda não comparado", "toque em Comparar aqui"],
  conferindo: ["Conferindo", "de 30 s a 2 min"],
  carregando: ["", ""],
  nao_localizado: ["Não localizado", "nesta análise"],
  nao_consultado: ["Não consultado", "nesta análise"],
  indisponivel: ["Conferência", "indisponível agora"],
  sem_preco: ["Sem preço lido", ""],
};

/* Fundo da linha Total (como no exemplo: a linha que decide). */
const FUNDO_TOTAL = "bg-[#f3f6fb] dark:bg-white/[0.06]";

/* Valor que está chegando: barra com brilho que atravessa (esqueleto). */
function Esqueleto({ largura = "w-16" }: { largura?: string }) {
  return (
    <span className="inline-flex items-center">
      <span aria-hidden="true" className={"esqueleto inline-block h-3.5 rounded-full " + largura} />
      <span className="sr-only">Buscando</span>
    </span>
  );
}

/* BUSCA EM ANDAMENTO (Weslei, 23/10: "melhore a animação de busca"): o
   marketplace escolhido gira, diz o que está fazendo e há quanto tempo,
   contra o tempo medido (de 30 s a 2 min); o resto da coluna brilha no
   lugar onde o preço vai aparecer. Nada de prazo inventado. */
function Buscando({ c }: { c: Coluna }) {
  const s = useSegundos(c.desde);
  return (
    <span className="inline-flex items-center gap-2 text-left" role="status" aria-live="polite">
      <LoaderCircle
        className="animate-giro-calmo size-5 shrink-0 text-[#0071e3]"
        aria-hidden="true"
      />
      <span className="flex flex-col leading-tight">
        <span className="font-semibold">Buscando o mesmo produto</span>
        <span className="text-[11px] text-secondary-ink tabular-nums">
          {s > 0 ? `há ${s} s · ` : ""}leva de 30 s a 2 min
        </span>
      </span>
    </span>
  );
}

/* Faixa que corre sob o nome do marketplace enquanto ele é buscado. */
function BarraDeBusca() {
  return (
    <span
      aria-hidden="true"
      className="relative mt-1 block h-1 w-24 overflow-hidden rounded-full bg-[#0071e3]/15"
    >
      <span className="animate-barra-busca absolute inset-y-0 left-0 w-1/3 rounded-full bg-[#0071e3]" />
    </span>
  );
}

function Correspondencia({ c }: { c: Coluna }) {
  if (c.situacao === "conferindo") return <Buscando c={c} />;
  if (c.situacao === "carregando") return <Esqueleto largura="w-24" />;
  if (c.situacao === "mesmo")
    return (
      <span className="inline-flex items-center gap-2 font-semibold">
        <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-white">
          <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
        </span>
        <span className="whitespace-nowrap">Mesmo produto</span>
      </span>
    );
  const [l1, l2] = TEXTO_DA_SITUACAO[c.situacao];
  return (
    <span className="inline-flex items-center gap-2 text-left">
      <span
        className={
          "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-neutral-300 text-white dark:bg-white/25"
        }
      >
        <Minus className="size-3.5" strokeWidth={3} aria-hidden="true" />
      </span>
      <span className="flex flex-col leading-tight">
        <span className="font-semibold">{l1}</span>
        {l2 && <span className="text-[11px] text-secondary-ink">{l2}</span>}
      </span>
    </span>
  );
}

/* Botão de compra (10/12, Weslei: no celular, "Abrir no app"): mesma regra
   de textoDoBotao em BuscaPorLink: no celular o link abre o app da loja;
   no computador abre o site. "app-interno" fica com o texto do computador. */
function textoBotaoComprar(d: Dispositivo) {
  return d === "celular" ? "Abrir no app" : "Comprar com segurança";
}

function BotaoComprar({
  link,
  origem,
  compacto = false,
  dispositivo = "computador",
}: {
  link: string;
  origem: string;
  /* Coluna estreita (preço do cartão): mesmo texto, ícones e espaços menores. */
  compacto?: boolean;
  /* Aparelho de quem está vendo (vem do pai): no celular o botão diz
     "Abrir no app". */
  dispositivo?: Dispositivo;
}) {
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer sponsored"
      data-origem={origem}
      className={
        /* Contorno: o único botão verde cheio da tela é o da recomendação. */
        "flex w-full min-w-0 items-center justify-center rounded-xl border border-success/50 bg-card py-2.5 font-semibold text-success transition-colors duration-200 ease-out hover:bg-success/10 " +
        (compacto ? "gap-1 px-2 text-[12px]" : "gap-1.5 px-2.5 text-[13px]")
      }
    >
      <ShieldCheck
        className={(compacto ? "size-3.5" : "size-4") + " shrink-0"}
        aria-hidden="true"
      />
      <span className="whitespace-nowrap">{textoBotaoComprar(dispositivo)}</span>
      <ArrowUpRight
        className={(compacto ? "size-3.5" : "size-4") + " shrink-0"}
        aria-hidden="true"
      />
    </a>
  );
}

const BOTAO_SECUNDARIO =
  "flex w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2.5 text-[13px] font-semibold text-foreground transition-colors duration-200 ease-out hover:bg-muted";

/* "Conferir na loja": busca da Amazon com a tag, quando não há preço
   capturado (nunca é compra direta e nunca leva o nome da loja). */
function ConferirNaLoja({ titulo }: { titulo: string | null }) {
  const link = titulo ? urlBuscaAmazon(termoDeBuscaExterna(titulo)) : null;
  if (!link) return <span className="text-secondary-ink">—</span>;
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer sponsored"
      data-origem="comparacao_amazon_busca"
      className={BOTAO_SECUNDARIO}
    >
      <Search className="size-4 shrink-0" aria-hidden="true" />
      Conferir na loja
    </a>
  );
}

/* Valor ainda não buscado: borrado, sem número de verdade por trás. */
function Borrado({ largura = "w-16" }: { largura?: string }) {
  return (
    <span className="inline-flex items-center">
      <span
        aria-hidden="true"
        className={
          "inline-block h-3.5 select-none rounded-full bg-neutral-300/80 blur-[3px] dark:bg-white/20 " +
          largura
        }
      />
      <span className="sr-only">Disponível ao comparar</span>
    </span>
  );
}

function Acao({
  c,
  colado,
  gerarLink,
  verAlternativa,
  pedir,
  podePedir,
  dispositivo = "computador",
  temExtensao,
}: {
  c: Coluna;
  colado: ColadoParaComparar;
  gerarLink?: ((url: string) => ReactNode) | undefined;
  verAlternativa: (j: Jogador) => void;
  pedir: (mk: Mk) => void;
  podePedir: boolean;
  /* Aparelho de quem está vendo: no celular o botão de compra diz
     "Abrir no app". */
  dispositivo?: Dispositivo;
  /* null = ainda apurando: o botão fica como hoje até a resposta chegar. */
  temExtensao?: boolean | null;
}) {
  const o = c.oferta;
  const mk = c.jogador === "mercadolivre" ? null : c.jogador;
  /* Zero dead end (27/11): while the Amazon check runs, the tagged Amazon
     search is already clickable. */
  if (c.situacao === "conferindo" && c.jogador === "amazon")
    return <ConferirNaLoja titulo={colado.titulo} />;
  if (c.situacao === "conferindo" || c.situacao === "carregando")
    return (
      <span
        aria-hidden="true"
        className="esqueleto flex h-10 w-full items-center justify-center rounded-xl"
      />
    );
  if (c.situacao === "indisponivel" && mk && podePedir)
    return (
      <button type="button" onClick={() => pedir(mk)} className={BOTAO_SECUNDARIO}>
        <Search className="size-4 shrink-0" aria-hidden="true" />
        Tentar de novo
      </button>
    );
  if (c.situacao === "sob_demanda" && mk)
    /* Shopee sem extensão: a busca dela só existe na extensão; sem ela o
       botão giraria 6 min e falharia. A Amazon roda no servidor. */
    return mk === "shopee" && temExtensao === false ? (
      <span className="text-[11px] leading-snug text-secondary-ink">{AVISO_SEM_EXTENSAO}</span>
    ) : podePedir ? (
      <button
        type="button"
        onClick={() => pedir(mk)}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#0071e3]/40 bg-[#0071e3]/5 px-3 py-2.5 text-[13px] font-semibold text-[#0058b0] transition-colors duration-200 ease-out hover:bg-[#0071e3]/10 dark:text-[#6cb4ff]"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        Comparar aqui
      </button>
    ) : (
      <span className="text-[11px] text-secondary-ink">Atualize a comparação para ver</span>
    );
  if (o?.link) return <BotaoComprar link={o.link} origem={`comparacao_${c.jogador}`} dispositivo={dispositivo} />;
  if (o && o.urlLoja && gerarLink) return <div className="w-full">{gerarLink(o.urlLoja)}</div>;
  if (!o && c.temAlternativa)
    return (
      <button type="button" onClick={() => verAlternativa(c.jogador)} className={BOTAO_SECUNDARIO}>
        Ver alternativa
        <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
      </button>
    );
  if (!o && c.jogador === "amazon") return <ConferirNaLoja titulo={colado.titulo} />;
  return <span className="text-secondary-ink">—</span>;
}

function Vendedor({ c, direita = false }: { c: Coluna; direita?: boolean }) {
  const o = c.oferta;
  if (!o) return <span className="text-secondary-ink">—</span>;
  return (
    <span
      className={"flex flex-col gap-0.5 " + (direita ? "items-end text-right" : "items-center")}
    >
      <span className="max-w-full [overflow-wrap:anywhere]">{o.loja ?? "Não informado"}</span>
      {o.ehColado && (
        <span className="text-[11px] text-secondary-ink">o anúncio que você colou</span>
      )}
      {o.oficial && (
        <span className="rounded-full bg-[#e8f1fd] px-2 py-0.5 text-[10px] font-bold text-[#0058b0]">
          Loja oficial
        </span>
      )}
      {c.extras > 0 && (
        <span className="text-[11px] text-secondary-ink">
          +{c.extras} {c.extras === 1 ? "oferta" : "ofertas"} do mesmo produto
        </span>
      )}
      {c.suspeito && (
        <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
          Preço muito abaixo das outras lojas: confira o vendedor antes de comprar.
        </span>
      )}
    </span>
  );
}

function Total({
  c,
  colado,
  direita = false,
}: {
  c: Coluna;
  colado: ColadoParaComparar;
  direita?: boolean;
}) {
  const o = c.oferta;
  if (!o) return <span className="text-secondary-ink">—</span>;
  const t = totalConfirmado(o);
  const dif = diferencaContraColado(o, colado);
  return (
    <span
      className={"flex flex-col gap-0.5 " + (direita ? "items-end text-right" : "items-center")}
    >
      {t != null ? (
        <strong className="text-xl font-bold tracking-tight tabular-nums">{brl(t)}</strong>
      ) : (
        <span className="font-semibold text-secondary-ink">A confirmar</span>
      )}
      {dif && (
        <span className="max-w-[15rem] text-balance text-[11px] font-normal text-secondary-ink">
          {dif}
        </span>
      )}
    </span>
  );
}

function SeloMelhor() {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-success px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
      <span className="animate-fogo inline-block" aria-hidden="true">
        🔥
      </span>
      Melhor escolha
    </span>
  );
}

function SeloMenorNoProduto() {
  return (
    <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-center text-[10px] font-bold leading-tight text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      Menor preço no produto (frete a confirmar)
    </span>
  );
}

function SeloPrime() {
  return (
    <span className="rounded-full bg-[#e8f1fd] px-2 py-0.5 text-[10px] font-bold text-[#0058b0]">
      Prime
    </span>
  );
}

/* Nome do marketplace em texto + endereço da loja: identifica sem logotipo. */
function NomeDoMarketplace({ j, grande = false }: { j: Jogador; grande?: boolean }) {
  return (
    <span className="flex flex-col leading-tight">
      <span className={(grande ? "text-[15px]" : "text-sm") + " font-bold"}>
        {NOME_DO_JOGADOR[j]}
      </span>
      <span className="text-[10px] font-normal text-secondary-ink">{ENDERECO_DO_JOGADOR[j]}</span>
    </span>
  );
}

function CartaoAlternativa({
  l,
  colado,
  ancora,
  destacado,
  dispositivo = "computador",
}: {
  l: LojaExterna;
  colado: ColadoParaComparar;
  ancora: string | undefined;
  destacado: boolean;
  /* Aparelho de quem está vendo: no celular o botão de compra diz
     "Abrir no app". */
  dispositivo?: Dispositivo;
}) {
  const o = ofertaExterna(l);
  const marca = marcaDoParecido(l.muda);
  const detalhes = detalhesDoParecido(l.muda);
  const porExtenso = comparacaoDoParecido(l.muda);
  const qualidade = qualidadeDoCartao(l.qualidade);
  const dif = diferencaContraColado(o, colado);
  const desv = l.desvantagens ?? [];
  return (
    <li
      id={ancora}
      className={
        "@container/cartao group scroll-mt-24 rounded-2xl border bg-card p-3 shadow-sm transition-all duration-200 ease-out hover:shadow-md motion-safe:hover:-translate-y-0.5 sm:p-4 " +
        (destacado ? "border-[#0071e3] ring-2 ring-[#0071e3]/40" : "border-border")
      }
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <NomeDoMarketplace j={l.marketplace} grande />
        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {rotuloDaRelacao(l)}
        </span>
        {l.mesmaFoto && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-secondary-ink">
            Mesma foto do anúncio colado
          </span>
        )}
      </div>
      <div className="mt-3 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-3 [grid-template-areas:'foto_info'_'preco_preco'] @md/cartao:grid-cols-[5.5rem_minmax(0,1fr)_minmax(11rem,auto)] @md/cartao:[grid-template-areas:'foto_info_preco']">
        <div className="relative h-24 overflow-hidden rounded-xl bg-white [grid-area:foto]">
          {l.imagem ? (
            <VerDetalhesVitrine
              modal
              chave={`${l.marketplace}:${l.id}`}
              titulo={l.titulo}
              imagem={l.imagem}
              preco={l.preco}
              link={l.link}
              className="absolute inset-0"
              gatilho={
                <img
                  src={l.imagem}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-contain p-1.5 transition-transform duration-200 ease-out motion-safe:group-hover:scale-[1.02]"
                />
              }
            />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-[11px] text-secondary-ink">
              Sem foto
            </span>
          )}
        </div>
        <div className="min-w-0 [grid-area:info]">
          <p className="line-clamp-2 text-[14px] font-bold leading-snug">{l.titulo}</p>
          <Avaliacoes a={l.avaliacoes} className="mt-1 flex" />
          <ul className="mt-1.5 space-y-1 text-[12px] leading-snug text-secondary-ink">
            <li className="flex gap-1.5">
              <Tag className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{marca ? `Marca: ${marca}` : "Marca não informada"}</span>
            </li>
            <li className="flex gap-1.5" title={porExtenso.join("; ") || undefined}>
              <SlidersHorizontal className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">
                {detalhes.length ? detalhes.join(" · ") : "Confira as características no anúncio"}
              </span>
            </li>
            <li
              className={
                "flex gap-1.5 " +
                (qualidade.nivel === "inferior"
                  ? "text-red-700 dark:text-red-300"
                  : qualidade.nivel === "incerta"
                    ? ""
                    : "text-success")
              }
              title={l.qualidadeMotivo ?? undefined}
            >
              {qualidade.nivel === "incerta" ? (
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              ) : qualidade.nivel === "inferior" ? (
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{qualidade.texto}</span>
            </li>
            {desv.length > 0 && (
              <li className="flex gap-1.5 text-red-700 dark:text-red-300">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  Desvantagens em relação ao seu: {desv.join("; ")}
                </span>
              </li>
            )}
          </ul>
        </div>
        <div className="flex flex-col justify-center [grid-area:preco] @md/cartao:border-l @md/cartao:border-border @md/cartao:pl-4">
          <p className="text-2xl font-bold tracking-tight tabular-nums">{brl(l.preco)}</p>
          <p className="text-[12px] text-secondary-ink">{linhaDoFrete(o)}</p>
          {dif && <p className="text-[11px] text-secondary-ink">{dif}</p>}
          {o.link && (
            <div className="mt-2">
              <BotaoComprar link={o.link} origem={`alternativa_${l.marketplace}`} compacto dispositivo={dispositivo} />
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

const ROTULOS = ["Correspondência", "Produto", "Frete", "Total", "Vendedor", "Ação"] as const;

const NOME_CURTO: Record<Jogador, string> = {
  mercadolivre: "ML",
  amazon: "Amazon",
  shopee: "Shopee",
};

/* PLACAR NO TOPO (Weslei, 07/11): the decision in one sentence. Savings in
   reais only when BOTH totals (product + shipping) are confirmed; otherwise
   only the winner and its confirmed total. */
function PlacarDecisaoTopo({
  vencedor,
  totalMl,
  outrosComparados,
  acao,
}: {
  vencedor: OfertaDoJogador;
  totalMl: number | null;
  outrosComparados: boolean;
  acao: ReactNode;
}) {
  const t = totalConfirmado(vencedor);
  const ehMl = vencedor.jogador === "mercadolivre";
  const economia =
    !ehMl && t != null && totalMl != null ? Math.round((totalMl - t) * 100) / 100 : null;
  const titulo =
    economia != null && economia > 5
      ? `Economize ${brl(economia)} comprando na ${NOME_DO_JOGADOR[vencedor.jogador]}!`
      : ehMl && outrosComparados
        ? "Você já encontrou a melhor escolha no Mercado Livre!"
        : `Melhor escolha: ${NOME_DO_JOGADOR[vencedor.jogador]}`;
  const sub =
    economia != null && economia > 5
      ? `Mesmo produto, conferido pela foto. Total de ${brl(t as number)} já com o frete, contra ${brl(totalMl as number)} no Mercado Livre.`
      : t != null
        ? `Mesmo produto. Total de ${brl(t)} confirmado, já com o frete.`
        : "";
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-success/30 bg-success/[0.07] p-3.5 @xl:flex-row @xl:items-center @xl:justify-between sm:p-4">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-success text-white">
          <Check className="size-5" strokeWidth={3} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[17px] font-bold leading-snug tracking-tight text-foreground [overflow-wrap:anywhere]">
            {titulo}
          </p>
          {sub && <p className="mt-0.5 text-[13px] leading-snug text-secondary-ink">{sub}</p>}
        </div>
      </div>
      <div className="w-full @xl:w-60 @xl:shrink-0">{acao}</div>
    </div>
  );
}

function SeletorLojasFlutuante({
  colunas,
  vencedor,
  ir,
}: {
  colunas: Coluna[];
  vencedor: Jogador | null;
  ir: (j: Jogador) => void;
}) {
  return (
    <BarraDeLojas
      className="top-[7.25rem] sm:top-[8.25rem]"
      ir={(k) => ir(k as Jogador)}
      itens={colunas.map((c) => ({
        chave: c.jogador,
        nome: NOME_DO_JOGADOR[c.jogador],
        curto: NOME_CURTO[c.jogador],
        valor: c.oferta
          ? (totalConfirmado(c.oferta) ?? c.oferta.preco)
          : c.situacao === "sob_demanda"
            ? "Comparar"
            : "—",
        vence: vencedor === c.jogador,
      }))}
    />
  );
}

export function ComparacaoMarketplaces({
  pedidoId,
  colado,
  melhorMl,
  precosMl,
  cep,
  gerarLink,
  chavePedido,
  vendedoresMl = [],
  dispositivo = "computador",
}: {
  pedidoId: number | null;
  colado: ColadoParaComparar;
  /* A recomendação do Mercado Livre na tela (mesmo produto). */
  melhorMl: OfertaDoJogador | null;
  /* Preços do mesmo produto no Mercado Livre (anúncio colado + lojas da
     tabela): contagem de ofertas e aviso de preço muito abaixo. */
  precosMl: number[];
  /* CEP do frete simulado, quando houver. */
  cep?: string | null;
  /* Botão que gera o link de afiliado no clique (Mercado Livre sem link). */
  gerarLink?: (url: string) => ReactNode;
  /* Chave do pedido: só com ela o cliente pede a busca na Amazon e na Shopee. */
  chavePedido?: string | null;
  /* Todos os vendedores do mesmo produto no Mercado Livre, já na ordem do
     custo final (aba "Mercado Livre" da tabela). */
  vendedoresMl?: VendedorNaTabela[];
  /* Aparelho de quem está vendo (vem de BuscaPorLink, que calcula com
     useDispositivo): no celular o botão de compra diz "Abrir no app". */
  dispositivo?: Dispositivo;
}) {
  const { estado, dados, aviso, pendentes, pedir } = useMultiloja(
    pedidoId,
    chavePedido ?? null,
    colado.titulo ?? null,
  );
  const podePedir = Boolean(chavePedido);
  const temExtensao = useExtensao();
  const [aba, setAba] = useState<Aba>("sites");
  const [destaque, setDestaque] = useState<Jogador | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [focoLoja, setFocoLoja] = useState<Jogador | null>(null);
  const timerLoja = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timerLoja.current), []);
  const irParaLoja = useCallback((j: Jogador) => {
    /* Desktop column or phone card: whichever is rendered (the other is display:none). */
    const el = [`coluna-${j}`, `cartao-${j}`]
      .map((id) => document.getElementById(id))
      .find((e) => e && e.offsetParent !== null);
    if (!el) return;
    el.scrollIntoView({ behavior: semMovimento() ? "auto" : "smooth", block: "start" });
    setFocoLoja(j);
    clearTimeout(timerLoja.current);
    timerLoja.current = setTimeout(() => setFocoLoja(null), 1800);
  }, []);
  const verAlternativa = useCallback((j: Jogador) => {
    const el = document.getElementById(`alternativa-${j}`);
    if (!el) return;
    el.scrollIntoView({ behavior: semMovimento() ? "auto" : "smooth", block: "center" });
    setDestaque(j);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDestaque(null), 1800);
  }, []);

  if (pedidoId == null) return null;
  const lojas = dados?.lojas ?? [];
  const ml =
    melhorMl && melhorMl.link && !ehLinkDeCompra(melhorMl.link, "mercadolivre")
      ? { ...melhorMl, link: null }
      : melhorMl;
  const amazon = melhorDoMarketplace(lojas, "amazon");
  const shopee = melhorDoMarketplace(lojas, "shopee");
  const decisao = decidirEntreMarketplaces([ml, amazon, shopee]);
  const v = decisao.vencedor;
  const m = decisao.menorNoProduto;
  const mesmosExternos = lojas.filter(
    (l) => l.relacao === "mesmo" && ehLinkDeCompra(l.link, l.marketplace),
  );
  const precosDoMesmo = [...precosMl, ...mesmosExternos.map((l) => l.preco)];
  const parecidos = lojas
    .filter((l) => l.relacao === "parecido" && ehLinkDeCompra(l.link, l.marketplace))
    .sort(
      (a, b) =>
        (b.mesmaFoto ? 1 : 0) - (a.mesmaFoto ? 1 : 0) ||
        (b.semelhanca ?? 0) - (a.semelhanca ?? 0) ||
        a.preco - b.preco,
    );
  const consultado = (mk: Mk) =>
    Boolean(dados?.resumo?.[mk]) || lojas.some((l) => l.marketplace === mk);
  const vendedoresDe = (mk: Mk): VendedorNaTabela[] =>
    mesmosExternos
      .filter((l) => l.marketplace === mk)
      .map((l) => {
        const o = ofertaExterna(l);
        return {
          chave: `${mk}:${l.id}`,
          loja: o.loja ?? NOME_DO_JOGADOR[mk],
          preco: o.preco,
          freteGratis: o.freteGratis,
          custoFrete: o.custoFrete,
          total: totalConfirmado(o),
          link: o.link,
        };
      })
      .sort((a, b) => (a.total ?? 1e12) - (b.total ?? 1e12) || a.preco - b.preco);
  const baseColado: VendedorNaTabela | null =
    colado.preco != null
      ? {
          chave: "colado",
          loja: "Mercado Livre",
          preco: colado.preco,
          freteGratis: colado.totalConfirmado === colado.preco ? true : null,
          custoFrete:
            colado.totalConfirmado != null && colado.totalConfirmado > colado.preco
              ? Math.round((colado.totalConfirmado - colado.preco) * 100) / 100
              : null,
          total: colado.totalConfirmado,
          link: null,
          colado: true,
        }
      : null;
  const falhou = (mk: Mk) =>
    dados?.resumo?.[mk]?.incompleto === true ||
    (dados?.incompleto === true && !dados?.resumo?.[mk]);

  const colunas: Coluna[] = ORDEM_DAS_COLUNAS.map((j) => {
    const oferta = j === "mercadolivre" ? ml : j === "amazon" ? amazon : shopee;
    /* Cada marketplace no seu estado: o que o cliente pediu e está sendo
       conferido busca; o que ele não pediu continua borrado com o botão. */
    const situacao: Situacao = oferta
      ? "mesmo"
      : j === "mercadolivre"
        ? "sem_preco"
        : pendentes[j] != null
          ? "conferindo"
          : estado === "carregando"
            ? "carregando"
            : falhou(j)
              ? "indisponivel"
              : consultado(j)
                ? "nao_localizado"
                : estado === "inativo"
                  ? "nao_consultado"
                  : "sob_demanda";
    return {
      jogador: j,
      oferta,
      extras:
        j === "mercadolivre"
          ? 0
          : Math.max(0, mesmosExternos.filter((l) => l.marketplace === j).length - 1),
      situacao,
      desde: j === "mercadolivre" ? undefined : pendentes[j],
      temAlternativa: j !== "mercadolivre" && parecidos.some((l) => l.marketplace === j),
      suspeito:
        j !== "mercadolivre" && oferta != null && precoMuitoAbaixo(oferta.preco, precosDoMesmo),
    };
  });
  const totalOfertas = precosMl.length + mesmosExternos.length;
  const resumo = dados?.resumo;
  const leitura = (["amazon", "shopee"] as const)
    .map((mk) => {
      const r = resumo?.[mk];
      if (!r) return null;
      return r.lidas
        ? `${NOME_DO_JOGADOR[mk]}: li ${r.lidas} ${r.lidas === 1 ? "resultado" : "resultados"}` +
            (r.conferidas ? ` e conferi ${r.conferidas} pela foto` : "")
        : `${NOME_DO_JOGADOR[mk]}: nenhum resultado lido`;
    })
    .filter(Boolean)
    .join(" · ");
  const ehVencedor = (c: Coluna) => v != null && v.jogador === c.jogador;
  const ehMenor = (c: Coluna) => m != null && m.jogador === c.jogador;
  /* Âncora do "Ver alternativa": o 1º parecido de cada marketplace. */
  const ancoras = new Map<string, string>();
  for (const l of parecidos)
    if (![...ancoras.values()].includes(`alternativa-${l.marketplace}`))
      ancoras.set(`${l.marketplace}:${l.id}`, `alternativa-${l.marketplace}`);
  const busca = colado.titulo ? termoDeBuscaExterna(colado.titulo) : "";
  const buscando = (Object.keys(pendentes) as Mk[]).filter((mk) => pendentes[mk] != null);
  const aPedir = colunas
    .filter((c) => c.situacao === "sob_demanda" && c.jogador !== "mercadolivre")
    .map((c) => c.jogador as Mk);
  /* Amazon e Shopee ainda não pedidas: só o convite, sem repetir a oferta do
     Mercado Livre (já está na recomendação) numa tabela de colunas vazias. */
  const compacto =
    aPedir.length === 2 && buscando.length === 0 && lojas.length === 0 && estado !== "carregando";

  /* Conteúdo de cada linha da tabela, por coluna. Ainda não buscado (sob
     demanda): valores borrados e "Ver preço". */
  const celula = (c: Coluna, rotulo: (typeof ROTULOS)[number]): ReactNode => {
    const o = c.oferta;
    const borrado = c.situacao === "sob_demanda";
    if (
      (c.situacao === "conferindo" || c.situacao === "carregando") &&
      rotulo !== "Correspondência" &&
      rotulo !== "Ação"
    )
      return (
        <Esqueleto
          largura={
            rotulo === "Total"
              ? "w-20"
              : rotulo === "Vendedor"
                ? "w-24"
                : rotulo === "Frete"
                  ? "w-12"
                  : "w-16"
          }
        />
      );
    switch (rotulo) {
      case "Correspondência":
        return <Correspondencia c={c} />;
      case "Produto":
        return borrado ? (
          <Borrado />
        ) : o ? (
          <span className="tabular-nums">{brl(o.preco)}</span>
        ) : (
          <span className="text-secondary-ink">—</span>
        );
      case "Frete":
        return borrado ? (
          <Borrado largura="w-12" />
        ) : o ? (
          <span>{celulaDoFrete(o)}</span>
        ) : (
          <span className="text-secondary-ink">—</span>
        );
      case "Total":
        return borrado ? <Borrado largura="w-20" /> : <Total c={c} colado={colado} />;
      case "Vendedor":
        return borrado ? <Borrado largura="w-24" /> : <Vendedor c={c} />;
      case "Ação":
        return (
          <Acao
            c={c}
            colado={colado}
            gerarLink={gerarLink}
            verAlternativa={verAlternativa}
            pedir={(mk) => void pedir(mk)}
            podePedir={podePedir}
            dispositivo={dispositivo}
            temExtensao={temExtensao}
          />
        );
    }
  };

  return (
    <section
      aria-label="Compare com clareza: Mercado Livre, Amazon e Shopee"
      className="@container mt-6"
      data-origem="comparacao_marketplaces"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-2xl font-bold tracking-tight">Compare com clareza.</h3>
          <p className="text-[15px] text-secondary-ink">
            Veja preço, frete e diferenças em cada loja.
          </p>
          {busca && (
            <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[13px]">
              <Search className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
              <span className="shrink-0 text-secondary-ink">Sua busca:</span>
              <strong className="truncate">{busca}</strong>
            </p>
          )}
        </div>
        {cep && (
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-[12px] shadow-sm">
            <MapPin className="size-4 text-[#0071e3]" aria-hidden="true" />
            Entrega: CEP {cep}
          </span>
        )}
      </div>
      <p className="mt-1 text-[11px] text-secondary-ink">
        {buscando.length > 0
          ? `Conferindo o mesmo produto e a qualidade na ${buscando.map((mk) => NOME_DO_JOGADOR[mk]).join(" e na ")}: costuma levar de 30 segundos a 2 minutos.`
          : !leitura && (estado === "sob_demanda" || estado === "carregando")
            ? "Comparei no Mercado Livre. Escolha em qual outra loja quer comparar."
            : leitura || "A mesma análise em cada marketplace."}
      </p>

      {/* MESMO PRODUTO: entre sites ou entre os vendedores de um site. */}
      <div className="mt-3 rounded-3xl border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:p-5">
        <div
          role="tablist"
          aria-label="O que comparar"
          className="-mx-1 mb-3 flex gap-1 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {(
            [
              ["sites", "Entre sites"],
              ["mercadolivre", `Mercado Livre · ${vendedoresMl.filter((v) => !v.colado).length}`],
              [
                "amazon",
                `Amazon${consultado("amazon") ? ` · ${vendedoresDe("amazon").length}` : ""}`,
              ],
              [
                "shopee",
                `Shopee${consultado("shopee") ? ` · ${vendedoresDe("shopee").length}` : ""}`,
              ],
            ] as const
          ).map(([v, r]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={aba === v}
              onClick={() => setAba(v)}
              className={
                "min-h-9 shrink-0 rounded-full px-4 text-[13px] font-semibold transition-colors duration-200 " +
                (aba === v
                  ? "bg-foreground text-background"
                  : "bg-muted text-secondary-ink hover:text-foreground")
              }
            >
              {r}
            </button>
          ))}
        </div>
        {aba !== "sites" ? (
          <>
            <p className="text-[13px] text-secondary-ink">
              {aba === "mercadolivre"
                ? "Todos os vendedores do mesmo produto, do menor para o maior custo final. Importado sem tributos lidos fica no fim."
                : `Os vendedores do mesmo produto na ${NOME_DO_JOGADOR[aba]}, conferidos pela foto.`}
            </p>
            <TabelaVendedores
              vendedores={aba === "mercadolivre" ? vendedoresMl : vendedoresDe(aba)}
              base={aba === "mercadolivre" ? null : baseColado}
              gerarLink={gerarLink}
              dispositivo={dispositivo}
              vazio={
                aba === "mercadolivre" ? (
                  <p className="text-[13px] text-secondary-ink">
                    Sem outras lojas do mesmo produto.
                  </p>
                ) : pendentes[aba] != null ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-[13px] text-secondary-ink">
                      Buscando na {NOME_DO_JOGADOR[aba]}: leva de 30 segundos a 2 minutos.
                      {aba === "amazon" && " Enquanto isso, você já pode ver a busca na loja."}
                    </p>
                    {aba === "amazon" && (
                      <div className="w-full max-w-xs">
                        <ConferirNaLoja titulo={colado.titulo} />
                      </div>
                    )}
                  </div>
                ) : consultado(aba) ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-[13px] text-secondary-ink">
                      Não localizei o mesmo produto na {NOME_DO_JOGADOR[aba]} nesta análise.
                    </p>
                    {aba === "amazon" && (
                      <div className="w-full max-w-xs">
                        <ConferirNaLoja titulo={colado.titulo} />
                      </div>
                    )}
                  </div>
                ) : podePedir ? (
                  aba === "shopee" && temExtensao === false ? (
                    <p className="text-[13px] leading-snug text-secondary-ink">
                      {AVISO_SEM_EXTENSAO}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void pedir(aba)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-3.5 py-2.5 text-[13px] font-semibold text-white hover:brightness-95"
                    >
                      <Search className="size-4 shrink-0" aria-hidden="true" />
                      Comparar na {NOME_DO_JOGADOR[aba]}
                    </button>
                  )
                ) : (
                  <p className="text-[13px] text-secondary-ink">
                    Atualize a comparação para buscar.
                  </p>
                )
              }
            />
          </>
        ) : (
          <>
            {!compacto && (
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <strong className="text-xl tracking-tight">Mesmo produto</strong>
                <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden="true" />
                <span className="text-[13px] text-secondary-ink">
                  {totalOfertas} {totalOfertas === 1 ? "oferta confirmada" : "ofertas confirmadas"}{" "}
                  nesta análise
                </span>
              </p>
            )}
            {aPedir.length > 0 && estado !== "carregando" && (
              <div
                className={
                  (compacto ? "" : "mt-3 ") +
                  "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#0071e3]/20 bg-[#0071e3]/5 p-3"
                }
              >
                <p className="min-w-0 flex-1 text-[13px] leading-snug">
                  <strong>
                    {aPedir.length > 1
                      ? "Quer comparar em outra loja? Escolha onde buscar."
                      : `Quer comparar também na ${NOME_DO_JOGADOR[aPedir[0] as Mk]}?`}
                  </strong>{" "}
                  Eu busco o mesmo produto só na loja que você escolher e confiro a foto, as
                  características e a qualidade.
                  {aviso && (
                    <span className="mt-0.5 block text-[12px] font-semibold text-amber-800 dark:text-amber-300">
                      {aviso}
                    </span>
                  )}
                </p>
                {podePedir ? (
                  <div className="flex w-full flex-wrap gap-2 @xl:w-auto @xl:shrink-0">
                    {aPedir.map((mk) =>
                      mk === "shopee" && temExtensao === false ? (
                        <p
                          key={mk}
                          className="min-w-0 flex-1 basis-40 text-[13px] leading-snug text-secondary-ink @xl:flex-none @xl:basis-auto"
                        >
                          {AVISO_SEM_EXTENSAO}
                        </p>
                      ) : (
                        <button
                          key={mk}
                          type="button"
                          onClick={() => void pedir(mk)}
                          className="inline-flex min-w-0 flex-1 basis-40 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0071e3] px-3.5 py-2.5 text-center text-[13px] font-semibold text-white transition-all duration-200 ease-out hover:brightness-95 motion-safe:hover:-translate-y-px @xl:flex-none @xl:basis-auto"
                        >
                          <Search className="size-4 shrink-0" aria-hidden="true" />
                          Comparar na {NOME_DO_JOGADOR[mk]}
                        </button>
                      ),
                    )}
                  </div>
                ) : (
                  <span className="text-[12px] text-secondary-ink">
                    Atualize a comparação para buscar.
                  </span>
                )}
              </div>
            )}
            {!compacto && v && (
              <PlacarDecisaoTopo
                vencedor={v}
                totalMl={ml ? totalConfirmado(ml) : null}
                outrosComparados={
                  buscando.length === 0 && (consultado("amazon") || consultado("shopee"))
                }
                acao={(() => {
                  const c = colunas.find((x) => x.jogador === v.jogador);
                  return c ? (
                    <Acao
                      c={c}
                      colado={colado}
                      gerarLink={gerarLink}
                      verAlternativa={verAlternativa}
                      pedir={(mk) => void pedir(mk)}
                      podePedir={podePedir}
                      dispositivo={dispositivo}
                      temExtensao={temExtensao}
                    />
                  ) : null;
                })()}
              />
            )}
            {!compacto && decisao.ofertas.length > 1 && (
              <SeletorLojasFlutuante
                colunas={colunas}
                vencedor={v?.jogador ?? null}
                ir={irParaLoja}
              />
            )}
            {!compacto && m && (
              <div className="mt-2 space-y-1 text-xs leading-relaxed">
                {m && (
                  <p className="text-amber-900 dark:text-amber-200">
                    <strong>
                      Menor preço no produto (frete a confirmar): {NOME_DO_JOGADOR[m.jogador]}
                    </strong>
                    {v ? `, ${brl(v.preco - m.preco)} a menos no produto` : ""}.{" "}
                    {m.prime
                      ? "Frete grátis só para assinantes Prime: confira antes de comprar."
                      : "Confira o frete no anúncio antes de comprar."}
                  </p>
                )}
              </div>
            )}
            {!compacto && !v && !m && decisao.ofertas.length > 0 && buscando.length === 0 && (
              <p className="mt-2 text-xs text-secondary-ink">
                Nenhum marketplace confirmou o custo total com o frete: compare o preço do produto e
                confira o frete no anúncio.
              </p>
            )}

            {/* Espaço largo: tabela; as linhas se alinham entre as colunas (subgrid). */}
            {!compacto && (
              <div
                className="mt-4 hidden grid-flow-col grid-cols-[minmax(7.5rem,0.7fr)_repeat(3,minmax(0,1fr))] grid-rows-[repeat(7,auto)] text-[13px] @2xl:grid"
                role="group"
                aria-label="Mesmo produto nos 3 marketplaces"
              >
                <div className="row-span-7 grid grid-rows-subgrid">
                  <span aria-hidden="true" />
                  {ROTULOS.map((r, i) => (
                    <span
                      key={r}
                      className={
                        "flex items-center border-l border-t border-border px-4 py-3 " +
                        (r === "Total"
                          ? FUNDO_TOTAL + " font-bold text-foreground"
                          : "bg-muted/60 font-medium text-secondary-ink") +
                        (i === 0 ? " rounded-tl-xl" : "") +
                        (i === ROTULOS.length - 1 ? " rounded-bl-xl border-b" : "")
                      }
                    >
                      {r}
                    </span>
                  ))}
                </div>
                {colunas.map((c, idx) => (
                  <div
                    key={c.jogador}
                    id={`coluna-${c.jogador}`}
                    role="group"
                    aria-label={NOME_DO_JOGADOR[c.jogador]}
                    className={
                      "relative row-span-7 grid scroll-mt-56 grid-rows-subgrid rounded-xl transition-shadow duration-300 " +
                      (focoLoja === c.jogador ? "ring-2 ring-[#0071e3]/50" : "")
                    }
                  >
                    <span
                      className={
                        "mx-px flex flex-col items-center justify-end gap-1 rounded-t-xl px-3 pb-2.5 pt-2 text-center " +
                        (ehVencedor(c)
                          ? "bg-success/10"
                          : c.situacao === "conferindo"
                            ? "bg-[#0071e3]/[0.07]"
                            : "bg-muted")
                      }
                    >
                      {ehVencedor(c) && <SeloMelhor />}
                      <NomeDoMarketplace j={c.jogador} grande />
                      {c.situacao === "conferindo" && <BarraDeBusca />}
                      {(c.oferta?.prime || ehMenor(c)) && (
                        <span className="flex flex-wrap justify-center gap-1">
                          {c.oferta?.prime && <SeloPrime />}
                          {ehMenor(c) && <SeloMenorNoProduto />}
                        </span>
                      )}
                    </span>
                    {ROTULOS.map((r, i) => (
                      <span
                        key={r}
                        className={
                          "flex min-w-0 items-center justify-center border-r border-t border-border px-3 py-3 text-center " +
                          (r === "Total"
                            ? FUNDO_TOTAL
                            : ehVencedor(c)
                              ? "bg-success/[0.04]"
                              : "bg-card") +
                          (i === ROTULOS.length - 1 ? " border-b" : "") +
                          (i === ROTULOS.length - 1 && (idx === colunas.length - 1 || ehVencedor(c))
                            ? " rounded-b-xl"
                            : "")
                        }
                      >
                        {celula(c, r)}
                      </span>
                    ))}
                    {/* Moldura do vencedor desenhada POR DENTRO da coluna: nada
                    sai da tabela nem passa por cima das colunas vizinhas. */}
                    {ehVencedor(c) && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-inset ring-success/55"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Espaço estreito (celular): um cartão por marketplace. */}
            {!compacto && (
              <ul className="mt-4 space-y-3 @2xl:hidden">
                {colunas.map((c) => (
                  <li
                    key={c.jogador}
                    id={`cartao-${c.jogador}`}
                    className={
                      "scroll-mt-48 rounded-2xl border bg-card p-3 transition-shadow duration-300 " +
                      (focoLoja === c.jogador ? "outline outline-2 outline-[#0071e3]/50 " : "") +
                      (ehVencedor(c)
                        ? "border-success/60 shadow-lg shadow-success/15 ring-2 ring-success/40"
                        : "border-border")
                    }
                  >
                    {(ehVencedor(c) || ehMenor(c) || c.oferta?.prime) && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {ehVencedor(c) && <SeloMelhor />}
                        {ehMenor(c) && <SeloMenorNoProduto />}
                        {c.oferta?.prime && <SeloPrime />}
                      </div>
                    )}
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                      <span className="min-w-[7rem]">
                        <NomeDoMarketplace j={c.jogador} grande />
                        {c.situacao === "conferindo" && <BarraDeBusca />}
                      </span>
                      <span className="ml-auto shrink-0 text-[13px]">
                        <Correspondencia c={c} />
                      </span>
                    </div>
                    {(c.oferta ||
                      c.situacao === "sob_demanda" ||
                      c.situacao === "conferindo" ||
                      c.situacao === "carregando") && (
                      <dl className="mt-3 overflow-hidden rounded-xl border border-border text-[13px]">
                        {(["Produto", "Frete", "Total", "Vendedor"] as const).map((r) => (
                          <div
                            key={r}
                            className={
                              "flex items-start justify-between gap-3 border-t border-border px-3 py-2 first:border-t-0 " +
                              (r === "Total" ? FUNDO_TOTAL : "")
                            }
                          >
                            <dt
                              className={
                                "shrink-0 " +
                                (r === "Total" ? "font-bold" : "font-medium text-secondary-ink")
                              }
                            >
                              {r}
                            </dt>
                            <dd className="min-w-0 text-right">
                              {c.situacao === "sob_demanda" ||
                              c.situacao === "conferindo" ||
                              c.situacao === "carregando" ? (
                                celula(c, r)
                              ) : r === "Total" ? (
                                <Total c={c} colado={colado} direita />
                              ) : r === "Vendedor" ? (
                                <Vendedor c={c} direita />
                              ) : (
                                celula(c, r)
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    <div className="mt-3">
                      <Acao
                        c={c}
                        colado={colado}
                        gerarLink={gerarLink}
                        verAlternativa={verAlternativa}
                        pedir={(mk) => void pedir(mk)}
                        podePedir={podePedir}
                        dispositivo={dispositivo}
                        temExtensao={temExtensao}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {/* ALTERNATIVAS PARECIDAS */}
      {parecidos.length > 0 && (
        <div className="mt-6">
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <strong className="text-xl tracking-tight">Alternativas parecidas</strong>
            <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden="true" />
            <span className="text-[13px] text-secondary-ink">
              São produtos diferentes. Confira as características.
            </span>
          </p>
          <ul className="mt-3 grid gap-3 @3xl:grid-cols-2">
            {parecidos.map((l) => (
              <CartaoAlternativa
                key={`${l.marketplace}:${l.id}`}
                l={l}
                colado={colado}
                ancora={ancoras.get(`${l.marketplace}:${l.id}`)}
                destacado={destaque === l.marketplace && ancoras.has(`${l.marketplace}:${l.id}`)}
                dispositivo={dispositivo}
              />
            ))}
          </ul>
        </div>
      )}

      <p className="mt-4 text-center text-[11px] leading-relaxed text-secondary-ink">
        Links de afiliado. Frete e condições dependem do CEP (na Amazon e na Shopee, confira no
        anúncio). Valores de referência conferidos no momento da análise. Site independente, sem
        vínculo com Mercado Livre, Amazon ou Shopee; as marcas pertencem aos seus titulares.
      </p>
    </section>
  );
}
