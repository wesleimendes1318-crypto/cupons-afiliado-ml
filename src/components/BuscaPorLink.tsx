/* BuscaPorLink — cole o link do anúncio, receba o link de afiliado do Weslei
   ============================================================================
   Por que existe um vai e vem em vez de uma chamada direta:

   O site NÃO consegue gerar link de afiliado do Mercado Livre. Isso exige a
   sessão logada do afiliado E que o POST saia de dentro de uma página do
   próprio mercadolivre.com.br (eles validam a origem). Nem o navegador do
   visitante nem o servidor conseguem fazer isso.

   Então: o site registra o pedido no banco (pedir_link), a extensão de
   navegador do Weslei pega esse pedido, resolve vendedor/preço/cupom e gera o
   link, devolve para o banco, e aqui a gente consulta até ficar pronto
   (consultar_pedido).

   Regra inegociável: em nenhuma hipótese mostramos a URL original como botão
   de compra. Mostrar a URL crua faria o Weslei perder a comissão. Se o link
   não sair, a pessoa tenta de novo em alguns minutos — nunca compra por fora.

   Não há WhatsApp aqui de propósito: o visitante resolve tudo sozinho, sem
   depender de o Weslei estar online para responder.
*/

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";

import { AcompanharPreco } from "@/components/AcompanharPreco";
import { SinoAcompanhar } from "@/components/BotoesCartao";
import { ComoFunciona } from "@/components/ComoFunciona";
import {
  BadgeCheck,
  Check,
  ClipboardPaste,
  ChevronDown,
  Copy,
  CreditCard,
  History,
  Lightbulb,
  Link2,
  LoaderCircle,
  Package,
  Pause,
  Play,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  TriangleAlert,
  ArrowUpRight,
  Truck,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  diferencaNaMesmaQuantidade,
  medidaDoTitulo,
  notaDeAlternativa,
  podeSerAlternativa,
  rotuloDaQuantidade,
  rotuloDaUnidade,
  type CustoBeneficio,
  type Medida,
} from "@/lib/alternativa";
import { SeloCep, useCepDestino, type Regiao } from "@/components/CepDestino";
import { AvisosDoPrazo, FiltroPrazo, usePrazos } from "@/components/FiltroPrazo";
import {
  custosDoMesmoProduto,
  precoMuitoAbaixo,
  semOfertasImpossiveis,
} from "@/lib/preco-suspeito";
import { vantagensDaOferta, type OfertaComVantagens } from "@/lib/vantagens-oferta";
import { seguraParaRecomendar } from "@/lib/recomendacao-segura";
import { aplicarPrazo, obterHojeBrasilia } from "@/lib/prazo-entrega";
import {
  aplicarEnvio,
  custoIncompleto,
  custoTotalDaOferta,
  ordenarPorCustoTotal,
  rotuloInternacional,
  tributosValidos,
} from "@/lib/internacional";
import { useEnvioInternacional } from "@/lib/internacional-cliente";
import { textoDoPagamento } from "@/lib/pagamento";
import { diferencasParaCliente, resumoParaCliente } from "@/lib/diferencas";
import { compararFichas, linhasLadoALado, mudaCompleta } from "@/lib/ficha";
import { roboAtivo } from "@/lib/robo";
import { atributoProduto, registrarAcaoVisitante } from "@/lib/perfil-visitante";
import {
  qualidadeAceita,
  qualidadeDoParecido,
  desvantagensDoParecido,
  textoDaQualidade,
  type Qualidade,
} from "@/lib/qualidade";
import { BotaoFoto, PainelFoto } from "@/components/BuscaPorFoto";
import {
  ComparacaoMarketplaces,
  type ColadoParaComparar,
  type VendedorNaTabela,
} from "@/components/ComparacaoMarketplaces";
import type { OfertaDoJogador } from "@/lib/comparacao-marketplaces";
import { useBuscaPorFoto } from "@/lib/busca-foto-cliente";
import { ConviteTelegram } from "@/components/ConviteTelegram";
import { LinkDeOutraLoja, type LinkIdentificadoTela } from "@/components/LinkDeOutraLoja";
import { SugestoesBusca, useSugestoesBusca } from "@/components/SugestoesBusca";
import { ResultadosDaBusca } from "@/components/BuscaGuiada";
import { buscarProdutos, type Resposta as RespostaBusca } from "@/lib/busca-guiada-cliente";
import { Avaliacoes } from "@/components/Avaliacoes";
import { BarraDeSecoes, type Secao } from "@/components/BarraDeSecoes";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Abertura, BotaoAbertura, RegiaoAbertura, useAbertura } from "@/components/Abertura";
import { avaliacoesValidas, notaEscrita, rotuloDasAvaliacoes, totalEscrito, type Avaliacoes as DadosAvaliacoes } from "@/lib/avaliacoes";
import {
  ContextoAvaliacoesPorItem,
  itemDaOferta,
  itemDoEndereco,
  useAvaliacoesPorItens,
} from "@/lib/avaliacoes-detalhe";
import {
  analisarLink,
  buscaDoMercadoLivre,
  nomeParaTela,
  textoEmVolta,
  type AnaliseLink,
} from "@/lib/analisar-link";
import {
  TROCA_DICA_MS,
  TROCA_MICRO_MS,
  dicasDaEspera,
  microEstadosDoLink,
  relogioDaEspera,
} from "@/lib/espera";
import { useAvisarOcupado } from "@/components/EsperaAtiva";
import { analiseSoComAfiliado, ehLinkDeAfiliado, soAfiliado } from "@/lib/afiliado";
import { ehTituloDeDesafio } from "@/lib/titulo-desafio";
import { semRecusados, useAnunciosRecusados } from "@/lib/anuncios-recusados";
import { fotoNitida } from "@/lib/foto";
import { VerDetalhesVitrine } from "@/components/DetalhesVitrine";
import { CoracaoDesejo } from "@/components/CoracaoDesejo";
import { LinkPronto } from "@/components/LinkPronto";
import { temporadasAtivas } from "@/lib/sazonal";
/* Herói da melhor opção (Fase 2, 09/12/2026): o veredito único da tela, com
   a frase do motivo e a segunda opção, calculados em src/lib/ajudar-escolher
   (decisaoDaTela). O selo de momento vem de src/lib/veredito-preco: a tela
   de comparação não carrega série de histórico, então a série é vazia e o
   selo diz explicitamente que não há dados, em vez de sumir. */
import {
  decisaoDaTela,
  opcoesDaAnalise,
  totalDaOpcao,
  type Opcao,
} from "@/lib/ajudar-escolher";
import { vereditoDoPreco } from "@/lib/veredito-preco";
/* Ritmo da consulta: rapido no comeco, calmo depois.

   Com a ponte avisando a extensao na hora do pedido, a resposta costuma chegar
   nos primeiros segundos. Perguntar de 3 em 3 segundos o tempo todo faria o
   resultado ficar pronto no banco e a tela so mostrar dois ou tres segundos
   depois - espera inventada, do pior tipo. Entao: 1,2s nas primeiras voltas,
   3s dai em diante, para nao martelar o banco numa espera longa. */
const RITMO_RAPIDO_MS = 1200;
const VOLTAS_RAPIDAS = 15;
const RITMO_CALMO_MS = 3000;
/* A busca em outras lojas e os links de cada uma levam mais tempo. */
const LIMITE_MS = 240000;
/* Depois disso a espera deixou de ser normal. Nao desiste: troca o texto por um
   aviso honesto e da uma saida util para a pessoa nao abandonar a pagina. */
const AVISO_MS = 45000;
/* Pedido ainda na fila depois disto (a extensão pega em segundos quando está
   ligada): a comparação sai pela lista oficial, pelo servidor (19/10). */
const NINGUEM_PEGOU_MS = 90000;
/* Segunda volta da extensão (regra do Weslei: enquanto não achar opção mais
   barata ou não tiver a análise completa, não desapontar o cliente). O
   resultado aparece em até 1 minuto e a tela continua se atualizando até a
   comparação terminar. A extensão fecha a análise em até 2 novas tentativas;
   isto é só a rede de segurança. */
const COMPLETAR_MS = 180000;

type Cupom = {
  /* id do cupom no banco. Com ele o site pede o código na hora, mesmo quando o
     cupom não estava na lista já conferida da home. */
  id?: number | null;
  titulo: string | null;
  vence: string | null;
  teto: number | null;
  minimo: number | null;
  economia: number | null;
  bloqueado: boolean | null;
};

function mensagemProduto({
  titulo,
  vendedor,
  cupom,
  codigo,
  link,
}: {
  titulo: string | null | undefined;
  vendedor: string | null | undefined;
  cupom: Cupom | null | undefined;
  codigo: string;
  link: string;
}) {
  /* Mesmo tom amigável da Melhor opção (Weslei, 02/10): emojis padrão e o
     dado só quando existe — nunca inventar desconto, limite ou validade. */
  const linhas = ["🎟️ *Achei um cupom pra essa compra!*"];
  linhas.push("");
  if (titulo) linhas.push(`✨ *${titulo}*`);
  if (vendedor) linhas.push(`🏪 Vendido por ${vendedor}`);
  if (cupom?.titulo) linhas.push(`🏷️ Cupom: *${cupom.titulo}*`);
  if (cupom?.teto != null) linhas.push(`💸 Economia de até *${brl(cupom.teto)}*`);
  else if (cupom) linhas.push("💸 Desconto sem limite de valor");
  if (cupom?.minimo != null) linhas.push(`🧾 Vale em compras a partir de ${brl(cupom.minimo)}`);
  if (cupom?.vence) linhas.push(`⏰ Válido até ${dataBR(cupom.vence)}`);
  linhas.push("");
  linhas.push("🛒 *Como usar:* copie o código e cole no carrinho");
  linhas.push(`📋 *${codigo}*`);
  linhas.push("");
  linhas.push("👉 *Compra segura por aqui:*");
  linhas.push(link);
  return linhas.join("\n");
}

/* Mensagem de WhatsApp da MELHOR opção, sempre com o link de afiliado.
   Curta, com o que faz a pessoa clicar: produto, preço, quanto economiza e o
   link. Sem código técnico, sem texto de site. */
/* Mensagem do WhatsApp: a ECONOMIA na primeira linha (é o que faz a pessoa
   abrir), sem nome de loja e sem promessa de cupom. Termina convidando quem
   recebe a comparar também. */
function mensagemMelhorOpcao({
  titulo,
  preco,
  precoOriginal,
  economia,
  comparadas,
  freteGratis,
  link,
}: {
  titulo: string | null | undefined;
  preco: number | null | undefined;
  precoOriginal: number | null | undefined;
  economia: number | null | undefined;
  comparadas: number;
  freteGratis?: boolean | null | undefined;
  link: string;
}) {
  const nome = semEntidades(titulo);
  const linhas: string[] = [];

  /* Tom de amigo indicando uma oportunidade real (Weslei, 02/10), com
     emojis padrão e espaçamento limpo; o link é sempre o de afiliado. */
  if (economia != null && economia >= 0.5) {
    linhas.push("🔥 *Olha só o desconto que achei pro mesmo produto!*");
    linhas.push("");
    if (nome) linhas.push(`✨ *${nome}*`);
    linhas.push("");
    linhas.push(
      freteGratis === false
        ? `💸 Economia de *${brl(economia)} a menos no produto* (frete à parte)`
        : `💸 Economia de *${brl(economia)} a menos*!`,
    );
    if (preco != null) {
      const dePor = precoOriginal != null ? `De ~${brl(precoOriginal)}~ por ` : "";
      linhas.push(`💰 ${dePor}*${brl(preco)}*`);
    }
    if (freteGratis === true) linhas.push("🚚 Frete grátis incluso");
  } else {
    linhas.push("👀 *Dá uma olhada nessa oferta que conferi!*");
    linhas.push("");
    if (nome) linhas.push(`✨ *${nome}*`);
    linhas.push("");
    if (preco != null) {
      const lojasTexto =
        comparadas > 0 ? ` · Melhor opção entre ${comparadas + 1} lojas pesquisadas` : "";
      linhas.push(`🏷️ *${brl(preco)}*${lojasTexto}`);
    }
    if (freteGratis === true) linhas.push("🚚 Frete grátis incluso");
  }

  linhas.push("");
  linhas.push("🛒 *Garanta o seu com compra segura por aqui:*");
  linhas.push(`👉 ${link}`);
  linhas.push("");
  linhas.push("💡 *Dica:* Compare qualquer produto antes de comprar em melhorescolha.io");

  return linhas.join("\n");
}

/* Motivos técnicos vêm da extensão e do servidor e citam o marketplace pelo
   nome. Na tela do cliente o site não exibe marca de terceiro. */
/* Título lido da página pode vir com entidade HTML (D&#x27;água). */
function semEntidades(t: string | null | undefined): string | null {
  if (!t) return t ?? null;
  return t
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function semMarca(t: string | null | undefined) {
  return String(t ?? "")
    .replace(/\bdo Mercado Livre\b/gi, "da loja")
    .replace(/\bno Mercado Livre\b/gi, "na loja")
    .replace(/\bo Mercado Livre\b/gi, "a loja")
    .replace(/Mercado ?Livre/gi, "loja");
}

function compartilharWhatsApp(texto: string) {
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener,noreferrer");
}

/* Telegram (05/10): o link de afiliado vai no campo url; o texto é o mesmo
   da mensagem do WhatsApp, sem repetir o link. */
function compartilharTelegram(texto: string, url: string) {
  const semLink = texto
    .split(url)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  window.open(
    `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(semLink)}`,
    "_blank",
    "noopener,noreferrer",
  );
}

/* Compartilhar a indicação: WhatsApp e Telegram, sempre com o link de
   afiliado (meli.la). */
function BotoesCompartilhar({ texto, link }: { texto: string; link: string }) {
  /* "Copiar" (23/10): leva o mesmo texto da indicação, com o link de
     afiliado, para colar onde a pessoa quiser; confirma na hora. */
  const [copiou, setCopiou] = useState(false);
  const copiar = () => {
    const pronto = () => {
      setCopiou(true);
      window.setTimeout(() => setCopiou(false), 2200);
    };
    if (copiarAgora(texto)) pronto();
  };
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-secondary-ink">
        Compartilhar esta indicação
      </p>
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <button
          type="button"
          onClick={() => compartilharWhatsApp(texto)}
          className="flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-[#25D366] text-sm font-semibold text-[#128C7E] transition-colors hover:bg-[#25D366]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]"
        >
          <Share2 className="size-4" aria-hidden="true" />
          WhatsApp
        </button>
        <button
          type="button"
          onClick={() => compartilharTelegram(texto, link)}
          className="flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-[#229ED9] text-sm font-semibold text-[#1c7fb0] transition-colors hover:bg-[#229ED9]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]"
        >
          <Send className="size-4" aria-hidden="true" />
          Telegram
        </button>
        <button
          type="button"
          onClick={copiar}
          aria-label={copiou ? "Indicação copiada" : "Copiar a indicação com o link"}
          title="Copiar a indicação com o link"
          className={
            "flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3] " +
            (copiou
              ? "border-success bg-success/10 text-success"
              : "border-border text-foreground hover:bg-muted")
          }
        >
          {copiou ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{copiou ? "Copiado" : "Copiar"}</span>
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        {copiou ? "Indicação copiada." : ""}
      </p>
    </div>
  );
}

/* A mesma coisa que a pessoa quer comprar, vendida por OUTRA loja que tem
   cupom. Só chega aqui quando é o mesmo produto de catálogo do Mercado Livre,
   nunca um parecido, e só quando sai mais barato que o anúncio colado. */
/* Características, destaques e descrição lidos na página de um anúncio. */
type Detalhes = {
  caracteristicas?: Array<{ nome: string; valor: string }> | null;
  destaques?: string[] | null;
  descricao?: string | null;
};

/* Preço cheio, no Pix e parcelado, lidos no evento do próprio anúncio
   (Weslei, 28/09: "cuidado com o valor à vista e parcelado"). */
type Precos = {
  cheio: number | null;
  pix: number | null;
  parcelas?: {
    vezes: number;
    valor: number | null;
    total: number | null;
    semJuros: boolean;
  } | null;
};

type OutraLoja = {
  /* Envio internacional (01/11): lista oficial da ficha ou página do anúncio. */
  internacional?: boolean | null;
  paisOrigem?: string | null;
  /* Imposto de importação + ICMS lidos na página (Remessa Conforme). */
  tributosEstimados?: number | null;
  /* Detalhes lidos na página do anúncio desta loja (28/09). */
  detalhes?: Detalhes | null;
  precos?: Precos | null;
  freteGratis?: boolean | null;
  /* Custo do frete para o CEP do cliente (02/10), quando simulado. */
  custoFrete?: number | null;
  /* Loja oficial da marca (Weslei, 27/09: a mais barata do agasalho era a
     loja oficial da adidas). Selo na tabela e na recomendação. */
  lojaOficial?: boolean | null;
  mercadoLider?: "platinum" | "gold" | "silver" | null;
  /* Avaliação das pessoas lida no anúncio (10/10). */
  avaliacoes?: DadosAvaliacoes | null;
  /* Outro anúncio da mesma loja do link colado, mais barato. */
  mesmaLoja?: boolean | null;
  cupomId?: number | null;
  /* Quanto a troca economiza de fato, ja comparando preco final com preco
     final. Vem da extensao, que e quem conhece os dois lados. */
  ganho?: number | null;
  finalAtual?: number | null;
  /* Veio da busca por título em vez da página de catálogo. */
  achadoNaBusca?: boolean | null;
  /* O link de afiliado abre a MESMA página de catálogo do anúncio colado (o
     gerador do Mercado Livre devolve um link só por ficha). A pessoa escolhe
     a loja em "Outras opções de compra". */
  mesmaPagina?: boolean | null;
  /* O programa de afiliados recusou este anúncio (erro 111): o link é o da
     ficha do produto. Fica na tabela, mas não vira recomendação. */
  semAfiliado?: boolean | null;
  /* Foto do anúncio desta loja e se a IA conferiu foto e descrição. */
  imagem?: string | null;
  verificadoIA?: boolean | null;
  vendedor: string | null;
  preco: number | null;
  economia: number | null;
  minimo: number | null;
  teto: number | null;
  final: number | null;
  cupomTitulo: string | null;
  vence: string | null;
  link: string | null;
  /* Endereço do anúncio: sem link pronto, o botão gera o link no clique. */
  url?: string | null;
  /* Código do anúncio desta loja (MLB...): abre o detalhamento das avaliações. */
  item?: string | null;
  codigo: string | null;
  /* 'mais_barata': o preço final lá é menor. 'tem_cupom': a loja do anúncio
     não tem cupom e esta tem, sem sair mais cara. */
  motivo?: "mais_barata" | "tem_cupom" | null;
};

type Analise = {
  titulo: string | null;
  /* Envio internacional (01/11): lista oficial da ficha ou página do anúncio. */
  internacional?: boolean | null;
  paisOrigem?: string | null;
  /* Imposto de importação + ICMS lidos na página (Remessa Conforme). */
  tributosEstimados?: number | null;
  /* Avaliação das pessoas do anúncio colado (10/10). */
  avaliacoes?: DadosAvaliacoes | null;
  preco: number | null;
  vendedor: string | null;
  temCupom: boolean;
  cupom: Cupom | null;
  outraLoja: OutraLoja | null;
  /* Até duas lojas com o mesmo produto, a de menor preço final primeiro.
     outraLoja é a primeira desta lista (fica para pedidos antigos). */
  outrasLojas?: OutraLoja[] | null;
  /* true quando a busca por outra loja com cupom chegou a acontecer. Serve
     para separar "não procurei" de "procurei e não achou". */
  procurouOutra?: boolean | null;
  /* Em uma frase, por que a troca de loja não rolou. Só aparece quando a busca
     aconteceu e não achou nada. */
  motivoOutra?: string | null;
  /* Por que a busca por outra loja NÃO aconteceu. Fila cheia, busca do Mercado
     Livre fora do ar. Sem isto o site calava e o cliente achava que tinha sido
     comparado. */
  motivoNaoProcurou?: string | null;
  /* false quando a extensão não conseguiu sequer LER o anúncio. Sem isto o
     site tratava falha de leitura como "esta loja não tem cupom", que é dizer
     ao cliente uma coisa que não foi verificada. */
  lojaLida?: boolean | null;
  diagnostico?: string | null;
  /* Gravado quando existia oferta melhor mas o link de afiliado não saiu. */
  outraFalhou?: string | null;
  /* Preenchido quando o produto foi lido mas o link de afiliado não saiu. */
  linkFalhou?: string | null;
  /* Todas as outras lojas vistas com o mesmo produto, inclusive as mais
     caras. Só exibição: a pessoa vê que comparei e quanto pagaria a mais. */
  referencias?: Referencia[] | null;
  /* NAO e o mesmo produto: alternativas que a IA viu servir (mesmo tipo e
     compatibilidade), com o que muda. Sempre separadas e com aviso. */
  parecidos?: Array<{
    titulo: string | null;
    /* Envio internacional (01/11): lista oficial da ficha ou página do anúncio. */
    internacional?: boolean | null;
    paisOrigem?: string | null;
    /* Imposto de importação + ICMS lidos na página (Remessa Conforme). */
    tributosEstimados?: number | null;
    imagem?: string | null;
    preco: number;
    diferenca?: number | null;
    muda?: string | null;
    /* Mesma foto do anúncio colado (mesma sessão de fotos): o mais parecido. */
    mesmaFoto?: boolean | null;
    /* 0-100: quanto se parece com o anúncio colado (conferência pela foto). */
    semelhanca?: number | null;
    lojaOficial?: boolean | null;
    /* Achado na busca com o filtro "Lojas oficiais" (_Loja_all): é loja oficial. */
    daBuscaOficial?: boolean | null;
    /* Sugerido na própria página do anúncio colado (03/10). */
    sugerido?: boolean | null;
    /* O que tem A MAIS que o anúncio colado (conjunto completo, kit maior). */
    vantagem?: string | null;
    /* Qualidade x o colado, pela conferência (05/10): superior | equivalente
       | inferior | incerta, com o dado que sustenta. */
    qualidade?: string | null;
    qualidadeMotivo?: string | null;
    desvantagens?: string[] | null;
    /* Loja que vende (sempre que lida) e selo MercadoLíder dela. */
    vendedor?: string | null;
    mercadoLider?: "platinum" | "gold" | "silver" | null;
    /* Avaliação das pessoas lida no anúncio (10/10). */
    avaliacoes?: DadosAvaliacoes | null;
    link?: string | null;
    url?: string | null;
    semAfiliado?: boolean | null;
    freteGratis?: boolean | null;
    custoFrete?: number | null;
    detalhes?: Detalhes | null;
    precos?: Precos | null;
    /* Código do anúncio (MLB...): chave da avaliação do cliente. */
    item?: string | null;
  }> | null;
  /* Aviso que a página do anúncio mostra (ex.: "indisponível"). */
  aviso?: string | null;
  /* completa: achou loja mais barata, ou a busca e a conferência pela foto
     terminaram. final: false = a extensão ainda está refazendo a comparação
     (segunda volta); a tela continua se atualizando. */
  completa?: boolean | null;
  final?: boolean | null;
  /* parcial: a volta 1 da extensão gravou o resultado antes de completar
     detalhes, conferir por foto e gerar os links das outras lojas; o resto
     chega na segunda escrita e a tela atualiza sozinha. */
  parcial?: boolean | null;
  voltas?: number | null;
  /* true = os links de afiliado das outras linhas ainda estão sendo gerados
     (a tela continua se atualizando). */
  linksPendentes?: boolean | null;
  /* Frete do anúncio colado: true grátis, false pago, null não sei. */
  freteGratis?: boolean | null;
  /* Categoria do anúncio colado (breadcrumb), lida na página. */
  categoria?: string | null;
  /* CEP do cliente (02/10): com ele, o frete de cada loja foi simulado para
     esse CEP pela API oficial; custoFrete = do anúncio colado. */
  cepDestino?: string | null;
  custoFrete?: number | null;
  lojaOficial?: boolean | null;
  precos?: Precos | null;
  /* Características, destaques e descrição lidos no anúncio (27/09). */
  detalhes?: {
    caracteristicas?: Array<{ nome: string; valor: string }> | null;
    destaques?: string[] | null;
    descricao?: string | null;
  } | null;
  /* Foto do anúncio colado e o que a busca em outras lojas leu. */
  imagem?: string | null;
  /* Comparação feita pelo servidor, pela lista oficial de ofertas da ficha,
     com a extensão parada (19/10): sem parecidos nem outros marketplaces. */
  modoServidor?: boolean | null;
  /* Modo servidor: o anúncio de referência dentro da ficha (link sem anúncio). */
  urlDaOferta?: string | null;
  buscaFora?: {
    vistos?: number | null;
    leitura?: {
      comPreco?: number | null;
      parecidos?: number | null;
      ia?: {
        conferidos?: number | null;
        iguais?: number | null;
        indisponivel?: boolean | null;
        /* O proprio anuncio colado se contradiz (foto x texto), 28/09. */
        alertaOriginal?: string | null;
      } | null;
    } | null;
  } | null;
};

type Referencia = {
  vendedor: string | null;
  /* Envio internacional (01/11): lista oficial da ficha ou página do anúncio. */
  internacional?: boolean | null;
  paisOrigem?: string | null;
  /* Imposto de importação + ICMS lidos na página (Remessa Conforme). */
  tributosEstimados?: number | null;
  preco: number | null;
  final: number | null;
  /* final lá menos final aqui: positivo = lá sai mais caro. */
  diferenca: number | null;
  cupom: string | null;
  /* Endereço do anúncio desta loja. O link de afiliado só é gerado se o
     cliente pedir ("Ver na loja"). */
  url?: string | null;
  imagem?: string | null;
  /* Link de afiliado desta loja, gerado em lote pela extensão. */
  link?: string | null;
  /* Recusado pelo programa de afiliados (erro 111): link da ficha. */
  semAfiliado?: boolean | null;
  freteGratis?: boolean | null;
  custoFrete?: number | null;
  mesmaLoja?: boolean | null;
  lojaOficial?: boolean | null;
  mercadoLider?: "platinum" | "gold" | "silver" | null;
  /* Avaliação das pessoas lida no anúncio (10/10). */
  avaliacoes?: DadosAvaliacoes | null;
  detalhes?: Detalhes | null;
  precos?: Precos | null;
};

type Pedido = {
  status: "pendente" | "processando" | "pronto" | "falhou";
  link: string | null;
  codigo: string | null;
  erro: string | null;
  analise: Analise | null;
  /* Quando a comparação foi feita. Toda pesquisa fica registrada, sem prazo
     (Weslei, 27/09); a tela diz há quanto tempo foi. */
  comparado_em?: string | null;
};

type Fase = "parado" | "enviando" | "na-fila" | "outras-lojas" | "lendo" | "pronto" | "offline";

const brl = (n: number | null | undefined) =>
  n == null ? null : Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/* O cupom chega com o titulo que o proprio Mercado Livre escreve: "15% OFF"
   ou "R$ 30 OFF". Lendo esse titulo eu consigo dizer quanto o desconto vale
   exatamente na compra minima. Se o titulo nao disser nem percentual nem
   valor, o site mostra so o quanto falta e nao inventa numero nenhum. */
const numeroBR = (bruto: string) => {
  const n = Number(bruto.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

function descontoNaCompraMinima(
  titulo: string | null | undefined,
  minimo: number,
  teto: number | null,
) {
  if (!titulo) return null;
  let desconto: number | null = null;

  const emPorcento = /(\d{1,3}(?:[.,]\d{1,2})?)\s*%/.exec(titulo);
  if (emPorcento?.[1]) {
    const pct = numeroBR(emPorcento[1]);
    if (pct == null || pct <= 0 || pct > 100) return null;
    desconto = (minimo * pct) / 100;
  } else {
    const emReais = /R\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/.exec(titulo);
    if (!emReais?.[1]) return null;
    const valor = numeroBR(emReais[1]);
    if (valor == null || valor <= 0) return null;
    desconto = valor;
  }

  if (teto != null) desconto = Math.min(desconto, teto);
  // Um desconto maior que a propria compra minima seria leitura errada do titulo.
  if (desconto <= 0 || desconto > minimo) return null;
  return desconto;
}

/* HERÓI DA MELHOR OPÇÃO (Fase 2, 09/12/2026): funções puras, com teste em
   tests/layout-resultados.test.ts. Nada aqui inventa número: tudo vem de
   decisaoDaTela (motivo, segunda opção, motivo da derrota, dias a mais) e
   do total confirmado da opção. */

/** Dias entre hoje (YYYY-MM-DD, Brasília) e a data-limite da entrega; null
    sem as duas datas válidas. Negativo = a data já passou. */
export function diasAtePrazo(prazoAte: string | null | undefined, hoje: string | null | undefined): number | null {
  if (!prazoAte || !hoje) return null;
  const t = new Date(`${prazoAte.slice(0, 10)}T00:00:00Z`).getTime();
  const h = new Date(`${hoje.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(t) || !Number.isFinite(h)) return null;
  return Math.round((t - h) / 86400000);
}

/** "Comparado há X": mesmo texto do IdadeDaComparacao, para o rodapé do
    herói. `agora` é Date.now(); sem a data, "agora". */
export function idadeTexto(em: string | null | undefined, agora: number = Date.now()): string {
  const quando = em ? new Date(em).getTime() : Number.NaN;
  const min = Number.isFinite(quando) ? Math.max(0, Math.round((agora - quando) / 60000)) : 0;
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 60 * 24) return `há ${Math.round(min / 60)} h`;
  const d = Math.round(min / 1440);
  return `há ${d} ${d === 1 ? "dia" : "dias"}`;
}

/* ECONOMIA DO HERÓI (09/12, Weslei: tela de resultados): o ganho que abre a
   tela e o preço de referência riscado (ancoragem). A economia só vale com
   total dos dois lados e diferença de pelo menos R$ 0,50 (mesma régua do N4);
   o total de referência aparece mesmo com diferença menor, para o olho medir
   o ganho sem rolar a tela. */
export function economiaDoHeroi(
  vencedora: Opcao,
  segunda: Opcao | null,
): { economia: number | null; totalSegunda: number } | null {
  if (!segunda) return null;
  const tv = totalDaOpcao(vencedora);
  const ts = totalDaOpcao(segunda);
  if (tv == null || ts == null) return null;
  const dif = Math.round((ts - tv) * 100) / 100;
  return { economia: dif >= 0.5 ? dif : null, totalSegunda: ts };
}

/** Linha "por que não a segunda opção", com os mesmos números da decisão:
    total da segunda opção, diferença no total e o prazo. segundaChegaDiasAntes
    é quantos dias ANTES a segunda chega (a vencedora é mais barata, mas mais
    lenta); quando a segunda chega depois, o atraso sai dos dois prazos.
    Sem total dos dois lados, usa o motivo da derrota (motivoSegunda). */
export function linhaSegundaOpcao(
  vencedora: Opcao,
  segunda: Opcao | null,
  segundaChegaDiasAntes: number | null,
  motivoSegunda: string | null,
): string | null {
  if (!segunda) return null;
  const tv = totalDaOpcao(vencedora);
  const ts = totalDaOpcao(segunda);
  if (tv == null || ts == null) return motivoSegunda;
  const dif = Math.round((ts - tv) * 100) / 100;
  const partes = [`A segunda opção custa ${brl(ts)} no total`];
  if (dif >= 0.5) partes.push(`${brl(dif)} a mais`);
  else if (dif <= -0.5) partes.push(`${brl(-dif)} a menos`);
  if (segundaChegaDiasAntes != null && segundaChegaDiasAntes > 0) {
    /* A segunda chega antes: a vencedora ganha no total, mas perde no prazo. */
    partes.push(
      segundaChegaDiasAntes === 1 ? "chega 1 dia antes" : `chega ${segundaChegaDiasAntes} dias antes`,
    );
  } else {
    const atraso = diasAtePrazo(segunda.prazoAte ?? null, vencedora.prazoAte ?? null);
    if (atraso != null && atraso > 0)
      partes.push(atraso === 1 ? "chega 1 dia depois" : `chega ${atraso} dias depois`);
  }
  if (partes.length === 1 && motivoSegunda) return motivoSegunda;
  return `${partes.join(", ")}.`;
}

const dataBR = (iso: string | null | undefined) => {
  if (!iso) return null;
  const p = String(iso).slice(0, 10).split("-");
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : null;
};

const ehLinkML = (u: string) =>
  /^https?:\/\/([a-z0-9-]+\.)*(mercadolivre\.com\.br|mercadolibre\.com|meli\.la)(\/|$)/i.test(
    u.trim(),
  );

/* URL que aponta direto para um anúncio ou produto de catálogo. */
const ehProdutoML = (u: string) => /\/p\/MLB\d+/i.test(u) || /\/MLB-?\d+/i.test(u);

/* Encurtado do próprio Mercado Livre: precisa de um salto a mais para virar
   endereço de produto, e costuma carregar a etiqueta de quem compartilhou. */
const ehCurtoML = (u: string) =>
  /^https?:\/\/(meli\.la|(www\.)?mercadolivre\.com\.br\/sec)\//i.test(u);

/* Parâmetros que dizem QUAL oferta a pessoa estava vendo. Valem manter: é o
   anúncio daquele vendedor específico dentro da página de catálogo.
   Todo o resto é rastreamento de quem compartilhou (matt_tool, matt_word, ua,
   sid, action, tracking_id) e vai fora. Manter matt_word seria pior que
   inútil: seria entregar a venda com a etiqueta de outro afiliado. */
const PARAMS_UTEIS = new Set(["pdp_filters", "wid", "variation", "quantity"]);

function limparLinkML(bruto: string): string {
  try {
    const u = new URL(bruto);
    /* Em link /up/MLBU... o anúncio escolhido vem na âncora (wid=MLB...).
       Ele vira pdp_filters=item_id:MLB..., a forma do próprio Mercado Livre,
       para a comparação saber qual loja o cliente estava vendo. */
    /* Link de afiliado que abre o PERFIL (/social/<apelido>?...&ref=...): o
       produto está no "ref". Sem ele o link cai na lista do perfil (26/09:
       "a conferência está pausada" com o link do próprio Weslei). */
    if (/\/social\//i.test(u.pathname)) {
      u.hash = "";
      return u.toString();
    }
    const wid = /[#&]wid=(MLB\d{6,})/i.exec(u.hash)?.[1];
    u.hash = "";
    if (wid && !/item_id/i.test(u.search))
      u.searchParams.set("pdp_filters", `item_id:${wid.toUpperCase()}`);
    for (const chave of [...u.searchParams.keys()]) {
      if (!PARAMS_UTEIS.has(chave)) u.searchParams.delete(chave);
    }
    return u.toString();
  } catch {
    // Sem parse possível: pelo menos tira a âncora de rastreio.
    return bruto.split("#")[0] ?? bruto;
  }
}

type RespostaAgora =
  | { ok: true; link: string | null; comparadoEm: string; analise: Analise }
  | { ok: false; termo: string | null; perfil: boolean };

/* Comparação pelo servidor (19/10): a lista oficial de ofertas do mesmo
   produto, sem a extensão. null = o servidor não respondeu. */
async function compararPeloServidor(url: string): Promise<RespostaAgora | null> {
  try {
    const r = await fetch("/api/public/comparar-agora", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url.slice(0, 2000) }),
    });
    const j = (await r.json()) as RespostaAgora & { erro?: string };
    if (!r.ok || j.erro || typeof j.ok !== "boolean") return null;
    return j;
  } catch {
    return null;
  }
}

/* Escolhe O link certo de um texto colado.

   O texto que o aplicativo do Mercado Livre gera ao compartilhar traz DOIS
   endereços do mesmo produto: o encurtado (meli.la) e o completo. Pegar o
   primeiro, como eu fazia, pegava o encurtado — que exige um salto a mais e
   carrega a etiqueta de quem compartilhou.

   Então a escolha é por qualidade, não por ordem:
     1. endereço de produto ou de catálogo, que é direto e sem ambiguidade;
     2. encurtado do Mercado Livre, se não houver nada melhor;
     3. qualquer endereço do Mercado Livre.

   Também resolve a sujeira antiga: mesma URL emendada duas vezes sem espaço,
   texto em volta, quebra de linha no meio. */
function melhorLinkML(texto: string): string | null {
  const limpo = String(texto || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpo) return null;

  const candidatos: string[] = [];
  for (const bruto of limpo.match(/https?:\/\/[^\s"'<>]+/gi) || []) {
    // Duas URLs coladas sem espaco: corta na segunda ocorrencia de "http".
    const corte = bruto.slice(8).search(/https?:\/\//i);
    const candidato = corte >= 0 ? bruto.slice(0, corte + 8) : bruto;
    if (ehLinkML(candidato)) candidatos.push(candidato);
  }
  if (!candidatos.length) return null;

  const escolhido = candidatos.find(ehProdutoML) ?? candidatos.find(ehCurtoML) ?? candidatos[0];

  return escolhido ? limparLinkML(escolhido) : null;
}

/* As tres etapas sao de verdade:
     enviando  - o site esta registrando o pedido
     na-fila   - registrado, esperando a extensao pegar
     lendo     - a extensao pegou (status 'processando' no banco) e esta
                 lendo o anuncio, procurando o cupom e gerando o link
   Nada aqui e temporizador fingindo progresso. */
const ETAPAS: Array<{ id: Fase; rotulo: string }> = [
  { id: "enviando", rotulo: "Enviando o link" },
  { id: "na-fila", rotulo: "Lendo o anúncio" },
  /* Etapa real: a extensão avisa (analise.etapa) quando começa a procurar o
     mesmo produto em outras lojas. É a parte mais demorada, e o cliente
     espera melhor sabendo que ela existe. */
  { id: "outras-lojas", rotulo: "Procurando o mesmo produto em lojas mais baratas" },
  { id: "lendo", rotulo: "Gerando seus links de compra" },
];

/* ---------------------------------------------- celular, app ou computador

   O botão de compra fala com a pessoa de acordo com onde ela está:
     celular     - o link do Mercado Livre abre o APP direto no produto;
     app-interno - navegador de dentro do Instagram/Facebook/TikTok, que não
                   abre outros apps: a pessoa precisa sair para o navegador;
     computador  - abre o anúncio no site, numa aba nova.
   Decidido só no navegador (depois de montar), nunca no servidor. */
export type Dispositivo = "celular" | "app-interno" | "computador";

function useDispositivo(): Dispositivo {
  const [d, setD] = useState<Dispositivo>("computador");
  useEffect(() => {
    const ua = navigator.userAgent || "";
    if (/Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|Line\//i.test(ua)) setD("app-interno");
    else if (
      /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ||
      (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua))
    )
      setD("celular");
    else setD("computador");
  }, []);
  return d;
}

/* Botão de compra (10/12, Weslei: no celular, "Abrir no app"): no celular o
   link abre o app da loja, então o texto diz isso; no computador abre o site
   e o texto continua "Comprar com segurança". "app-interno" (navegador de
   dentro de outro app) fica com o texto do computador: lá o link não abre o
   app da loja direto. */
function textoDoBotao(d: Dispositivo, base: string) {
  if (d !== "celular") return base;
  if (base.startsWith("Comprar com segurança")) return base.replace("Comprar com segurança", "Abrir no app");
  if (base.startsWith("Comprar por ")) return base.replace("Comprar por ", "Abrir no app por ");
  return base;
}

function AvisoDoBotao({ d }: { d: Dispositivo }) {
  const texto =
    d === "celular"
      ? "Abre no app oficial, com pagamento protegido."
      : d === "app-interno"
        ? 'Se abrir aqui dentro, toque nos três pontinhos e em "Abrir no navegador".'
        : "Abre no site oficial, com pagamento protegido.";
  return <p className="mt-1 text-center text-[11px] text-secondary-ink">{texto}</p>;
}

/* HISTÓRICO NO APARELHO: as últimas comparações ficam só no navegador de quem
   usa (nada vai para o servidor). Serve para voltar e comprar depois. */
type ItemHistorico = {
  url: string;
  titulo: string;
  imagem: string | null;
  melhor: number | null;
  economia: number | null;
  quando: number;
};
const CHAVE_HISTORICO = "me_historico_v1";
function lerHistorico(): ItemHistorico[] {
  try {
    const bruto = window.localStorage.getItem(CHAVE_HISTORICO);
    const lista = bruto ? (JSON.parse(bruto) as ItemHistorico[]) : [];
    /* Comparação antiga com o título da página de verificação: fora. */
    return Array.isArray(lista)
      ? lista.filter((h) => !ehTituloDeDesafio(h?.titulo)).slice(0, 5)
      : [];
  } catch {
    return [];
  }
}
function gravarHistorico(lista: ItemHistorico[]) {
  try {
    window.localStorage.setItem(CHAVE_HISTORICO, JSON.stringify(lista.slice(0, 5)));
  } catch {
    /* navegador sem armazenamento: segue sem histórico */
  }
}
function itemDoHistorico(urlColada: string, a: Analise): ItemHistorico | null {
  if (!a.titulo) return null;
  const candidatos = [
    a.preco,
    ...(a.outrasLojas ?? []).filter((o) => o.freteGratis !== false).map((o) => o.final),
  ].filter((n): n is number => typeof n === "number");
  const melhor = candidatos.length ? Math.min(...candidatos) : null;
  return {
    url: urlColada,
    titulo: semEntidades(a.titulo) ?? a.titulo,
    imagem: a.imagem ?? null,
    melhor,
    economia:
      a.preco != null && melhor != null && a.preco - melhor >= 0.5 ? a.preco - melhor : null,
    quando: Date.now(),
  };
}

function Historico({
  lista,
  comparar,
  limpar,
}: {
  lista: ItemHistorico[];
  comparar: (url: string) => void;
  limpar: () => void;
}) {
  if (!lista.length) return null;
  return (
    <div className="mt-4 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <History className="size-4 text-ml-blue" aria-hidden="true" />
        <p className="text-sm font-bold">Suas últimas comparações</p>
        <button
          type="button"
          onClick={limpar}
          className="ml-auto text-[11px] font-semibold text-secondary-ink hover:underline"
        >
          limpar
        </button>
      </div>
      <p className="text-[11px] text-secondary-ink">Ficam só neste aparelho.</p>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {lista.map((h) => (
          <li key={h.url} className="flex items-center gap-2 rounded-md border border-border p-1.5">
            <Foto
              src={h.imagem}
              className="size-10 shrink-0 rounded"
              ver={{ titulo: h.titulo, url: h.url }}
            />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-1 text-xs font-medium">{h.titulo}</p>
              <p className="text-[11px] tabular-nums text-secondary-ink">
                {h.melhor != null && (
                  <span className="font-bold text-foreground">{brl(h.melhor)}</span>
                )}
                {h.economia != null && (
                  <span className="font-bold text-success"> · {brl(h.economia)} a menos</span>
                )}
                <span>
                  {" · "}
                  {new Date(h.quando).toLocaleDateString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                  })}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => comparar(h.url)}
              className="shrink-0 rounded border border-ml-blue px-2 py-1 text-[11px] font-bold text-ml-blue hover:bg-ml-blue/5"
            >
              <span className="sm:hidden">Ver se caiu</span>
              <span className="hidden sm:inline">Verificar se o preço caiu</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* BLACK FRIDAY SHORTCUTS (Weslei, 26/11): one tap runs the same universal
   text search as typing the term (no change to the search itself). Only
   during the Black Friday season, with the box idle and empty. */
const ATALHOS_BLACK_FRIDAY = [
  { rotulo: "🎮 PS5 Slim", termo: "playstation 5 slim" },
  { rotulo: "📱 iPhone 16 / 15", termo: "iphone" },
  { rotulo: "📱 Galaxy S24 / A55", termo: "smartphone samsung galaxy" },
  { rotulo: '📺 Smart TV 50" 4K', termo: "smart tv 50 4k" },
  { rotulo: "🍳 Air fryer 5L+", termo: "air fryer 5 litros" },
  { rotulo: "🤖 Robô aspirador", termo: "robo aspirador" },
  { rotulo: "💻 Notebook", termo: "notebook" },
  { rotulo: "🔊 JBL Bluetooth", termo: "jbl flip" },
  { rotulo: "👟 Tênis esportivo", termo: "tenis esportivo" },
] as const;

function AtalhosBlackFriday({ buscar }: { buscar: (termo: string) => void }) {
  if (!temporadasAtivas().some((t) => t.id === "black_friday")) return null;
  return (
    <nav
      aria-label="Atalhos da Black Friday"
      className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {ATALHOS_BLACK_FRIDAY.map((a) => (
        <button
          key={a.termo}
          type="button"
          onClick={() => buscar(a.termo)}
          className="inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-sm transition-colors hover:border-[#7547E8] hover:bg-[#EEE9FD] hover:text-[#21134A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3] dark:hover:bg-white/10 dark:hover:text-foreground"
        >
          {a.rotulo}
        </button>
      ))}
    </nav>
  );
}

/* CONTINUAR DE ONDE PAROU (05/10): as últimas comparações do aparelho em
   atalhos logo abaixo do campo, com a caixa parada. Um toque compara de novo. */
function ContinuarDeOndeParou({
  lista,
  comparar,
  limpar,
}: {
  lista: ItemHistorico[];
  comparar: (url: string) => void;
  limpar: () => void;
}) {
  if (!lista.length) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3 text-xs text-secondary-ink">
      <span className="inline-flex items-center gap-1 font-medium">
        <History className="size-3.5" aria-hidden="true" />
        Buscas recentes:
      </span>
      {lista.slice(0, 4).map((h) => (
        <button
          key={h.url}
          type="button"
          onClick={() => comparar(h.url)}
          title="Comparar de novo com o preço de agora"
          className="group inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#EEE9FD] px-3.5 py-1.5 font-medium text-[#21134A] transition-colors hover:bg-[#7547E8] hover:text-white dark:bg-white/10 dark:text-foreground"
        >
          <span className="max-w-[140px] truncate">{h.titulo}</span>
          {h.economia != null && (
            /* Contraste AA (27/10): verde escuro no lilás, branco no roxo do hover. */
            <span className="shrink-0 font-semibold tabular-nums text-[#166534] group-hover:text-white dark:text-success dark:group-hover:text-white">
              {brl(h.economia)} a menos
            </span>
          )}
        </button>
      ))}
      <button
        type="button"
        onClick={limpar}
        className="text-[11px] font-semibold text-secondary-ink hover:underline"
      >
        limpar
      </button>
    </div>
  );
}

/* O que a comparação apontou como melhor saiu com frete grátis? (perfil de
   interesse: só conta o que foi confirmado, nunca "não sei"). */
function melhorComFreteGratis(a: Analise): boolean {
  const gratis = (a.outrasLojas ?? []).filter(
    (o) => o.freteGratis === true && typeof o.final === "number" && !o.semAfiliado,
  );
  const melhor = gratis.length ? Math.min(...gratis.map((o) => o.final as number)) : null;
  if (melhor != null && (a.preco == null || melhor <= a.preco - 0.5)) return true;
  return a.freteGratis === true;
}

export default function BuscaPorLink({
  aoMudarEstado,
}: {
  /* Avisa a página se a caixa está parada (sem comparação na tela): a home
     só mostra o convite do Telegram de baixo nesse caso. */
  aoMudarEstado?: (parada: boolean) => void;
} = {}) {
  const [url, setUrl] = useState("");
  const [fase, setFase] = useState<Fase>("parado");
  const [erro, setErro] = useState<string | null>(null);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [demorando, setDemorando] = useState(false);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [inicio, setInicio] = useState(() => Date.now());
  const [estimativa, setEstimativa] = useState<Estimativa>(null);
  /* RESPOSTA RÁPIDA 2 (09/12, Weslei: menos de 10 s): a previsão de ~42 s é
     o percentil 75 do caminho da extensão. Enquanto a comparação pelo
     servidor (cerca de 4 s) ainda pode responder, a tela mostra só o tempo
     decorrido; a previsão longa só aparece quando o servidor já ficou fora. */
  const [servidorFora, setServidorFora] = useState(false);
  const [completando, setCompletando] = useState(false);
  const [historico, setHistorico] = useState<ItemHistorico[]>([]);
  useEffect(() => setHistorico(lerHistorico()), []);
  /* CEP do cliente (02/10): região pelo IP, trocável; vai no pedido. */
  const { regiao, trocar: trocarCep, pedirLocalizacao } = useCepDestino(true);
  const cepRef = useRef<string | null>(null);
  useEffect(() => {
    cepRef.current = regiao?.cep ?? null;
  }, [regiao]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prazo = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aviso = useRef<ReturnType<typeof setTimeout> | null>(null);
  /* Pedido que a tela está acompanhando. A espera pela segunda volta dura
     minutos: uma consulta velha nunca pode sobrescrever um link novo colado. */
  const atual = useRef<number | null>(null);
  /* Chave do pedido em tela: o botão da Amazon/Shopee pede a busca com ela. */
  const chaveAtual = useRef<string | null>(null);
  /* Link de outra loja (10/10): produto identificado e busca no Mercado
     Livre, nunca "link inválido". */
  const [outraLoja, setOutraLoja] = useState<{
    analise: LinkIdentificadoTela;
    identificando: boolean;
  } | null>(null);
  const identificacao = useRef(0);
  /* Sem a comparação pelo servidor (link sem ficha de catálogo): a tela busca
     o produto pelo nome, nunca só um aviso de pausa (Weslei, 19/10). */
  const [semFicha, setSemFicha] = useState<{ termo: string | null; perfil: boolean } | null>(null);
  /* Link (limpo) do pedido acompanhado, para o histórico. */
  const urlDoPedido = useRef<string | null>(null);
  const perfilRegistrado = useRef<string | null>(null);

  /* Cada comparação fica no endereço (?link=, 24/10): o "voltar" volta ao
     produto anterior ou à tela limpa, e recarregar ou compartilhar mantém o
     produto na tela. */
  const router = useRouter();
  const alvoNoEndereco = useRef<string | null>(null);
  const substituirEndereco = useRef(false);
  const gravarNoEndereco = useCallback(
    (alvo: string) => {
      alvoNoEndereco.current = alvo;
      const q = new URLSearchParams(window.location.search);
      if (window.location.pathname !== "/" || q.get("link") === alvo) return;
      /* Encurtado resolvido ou chegada pelo app (?text=): troca o endereço
         em vez de empilhar, senão o "voltar" cai num laço. */
      const replace =
        substituirEndereco.current || (window.location.search !== "" && !q.has("link"));
      substituirEndereco.current = false;
      void router.navigate({
        href: `/?link=${encodeURIComponent(alvo)}`,
        replace,
        resetScroll: false,
      });
    },
    [router],
  );

  const limparTimers = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (prazo.current) clearTimeout(prazo.current);
    if (aviso.current) clearTimeout(aviso.current);
    timer.current = null;
    prazo.current = null;
    aviso.current = null;
  }, []);

  useEffect(() => limparTimers, [limparTimers]);

  const buscar = useCallback(
    /* nova: "Atualizar comparação" — compara de novo mesmo com resultado
       recente (Weslei, 27/09: o botão fica sempre). */
    async (bruta: string, nova = false) => {
      let alvo = bruta.trim();
      if (!alvo) return;
      /* Search/listing page of Mercado Livre (06/11): never compared as a
         product nor turned into an affiliate link (it became a /social/
         search showcase). With a term it becomes the text search, which
         lists the real catalog products; without one, ask for the product. */
      const escolhido = melhorLinkML(alvo);
      if (escolhido && buscaDoMercadoLivre(escolhido)) {
        // The raw URL keeps ?as_word= (the cleaned one drops it).
        const termo =
          (alvo.match(/https?:\/\/[^\s"'<>]+/gi) ?? [])
            .map((u) => buscaDoMercadoLivre(u)?.termo)
            .find(Boolean) ??
          textoEmVolta(alvo) ??
          null;
        if (!termo) {
          ++identificacao.current;
          limparTimers();
          atual.current = null;
          setPedido(null);
          setOutraLoja(null);
          setSemFicha(null);
          setFase("parado");
          setErro(
            "Esse link é de uma lista do Mercado Livre, não de um produto. Abra o produto e copie o link dele, ou digite o nome aqui.",
          );
          return;
        }
        alvo = termo;
        setUrl(termo);
      }
      /* Busca por texto entra no perfil local na hora (+3); a por link,
         quando o produto é lido. */
      if (!/^https?:\/\/|\.(com|br|la|ee)\b/i.test(alvo))
        registrarAcaoVisitante({ tipo: "busca", termo: alvo });

      gravarNoEndereco(alvo);
      limparTimers();
      atual.current = null;
      setErro(null);
      setPedido(null);
      setCopiado(null);
      setDemorando(false);
      setMotivo(null);
      setCompletando(false);
      setServidorFora(false);
      setOutraLoja(null);
      setSemFicha(null);
      const vez = ++identificacao.current;

      const limpo = melhorLinkML(alvo);
      urlDoPedido.current = limpo;
      if (!limpo) {
        setFase("parado");
        /* Reconhecimento universal (10/10): qualquer link vira o produto
           identificado e a busca no Mercado Livre (LinkDeOutraLoja). Encurtado
           ou link sem nome: o servidor resolve e lê o título. */
        const analise = analisarLink(alvo);
        /* Loja sem afiliação: o servidor também lê o preço anunciado, a foto
           e a categoria, e diz o campeão do segmento (11/10). */
        const precisa =
          analise.origem !== "invalido" &&
          (analise.encurtado || !analise.termoIdentificado || analise.origem === "outro_player");
        setOutraLoja({ analise, identificando: Boolean(precisa) });
        if (!precisa) return;
        try {
          const r = await fetch("/api/public/identificar-link", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ texto: alvo.slice(0, 2000) }),
          });
          const j = (await r.json()) as LinkIdentificadoTela & { erro?: string };
          if (identificacao.current !== vez) return;
          if (!r.ok || j.erro || !j.origem) {
            setOutraLoja({ analise, identificando: false });
            return;
          }
          /* Encurtado que era do Mercado Livre: compara como sempre. */
          if (j.origem === "mercadolivre" && melhorLinkML(j.urlLimpa)) {
            setOutraLoja(null);
            substituirEndereco.current = true;
            window.dispatchEvent(new CustomEvent("comparar-link", { detail: j.urlLimpa }));
            return;
          }
          /* O código do produto lido do endereço fica (a extensão gera o
             link de afiliado da origem por ele). */
          setOutraLoja({
            analise: {
              ...j,
              ...(!j.identificador && analise.identificador
                ? { identificador: analise.identificador }
                : {}),
              urlLimpa: j.urlLimpa || analise.urlLimpa,
            },
            identificando: false,
          });
        } catch {
          if (identificacao.current === vez) setOutraLoja({ analise, identificando: false });
        }
        return;
      }

      setFase("enviando");
      setInicio(Date.now());
      void (async () => {
        try {
          const { data } = await supabase.rpc("tempo_estimado" as never);
          const l = (Array.isArray(data) ? data[0] : data) as {
            segundos?: number | null;
            amostras?: number;
          } | null;
          setEstimativa(l?.segundos ? { segundos: l.segundos, amostras: l.amostras ?? 0 } : null);
        } catch {
          setEstimativa(null);
        }
      })();

      /* SEMPRE FUNCIONA (Weslei, 19/10): com a extensão parada, sem resposta
         dela ou sem pedido, o servidor compara pela lista oficial de ofertas
         do mesmo produto; sem ficha de catálogo, a tela busca pelo nome. */
      const pelaListaOficial = async () => {
        const r = await compararPeloServidor(limpo);
        if (identificacao.current !== vez) return;
        limparTimers();
        atual.current = null;
        chaveAtual.current = null;
        if (r?.ok) {
          setMotivo(null);
          setErro(null);
          setCompletando(false);
          setPedido({
            status: "pronto",
            link: soAfiliado(r.link, alvo),
            codigo: null,
            erro: null,
            analise: analiseSoComAfiliado(r.analise, alvo),
            comparado_em: r.comparadoEm,
          });
          setFase("pronto");
          return;
        }
        setSemFicha({
          termo: (r && !r.ok ? r.termo : null) ?? analisarLink(limpo).termoIdentificado ?? null,
          perfil: Boolean(r && !r.ok && r.perfil) || /\/social\//i.test(limpo),
        });
        setFase("offline");
      };

      /* Extensão desligada: o pedido ficaria na fila sem ninguém atender e o
         cliente esperaria à toa. Compara pelo servidor na hora. */
      if (!(await roboAtivo())) {
        setMotivo(null);
        setErro(null);
        await pelaListaOficial();
        return;
      }

      /* Número + chave aleatória do pedido (27/09): o resultado só é lido
         com a chave, não com o número sequencial. */
      const cepAtual = cepRef.current;
      const { data: pedidoNovo, error } = await supabase.rpc(
        "pedir_comparacao" as never,
        (cepAtual
          ? { p_url: limpo, p_nova: nova, p_cep: cepAtual }
          : { p_url: limpo, p_nova: nova }) as never,
      );
      const id = (pedidoNovo as { id?: number } | null)?.id ?? null;
      const chave = (pedidoNovo as { chave?: string } | null)?.chave ?? null;

      if (error || id == null || !chave) {
        limparTimers();
        if (/link invalido/i.test(error?.message ?? "")) {
          setFase("offline");
          setErro("Esse link não é de um anúncio válido. Cole o endereço do produto.");
          return;
        }
        await pelaListaOficial();
        return;
      }

      atual.current = id;
      chaveAtual.current = chave;
      setFase("na-fila");
      /* Cutuca a extensao na hora. Sem isso o pedido espera o alarme do Chrome,
         que nao roda em menos de 1 minuto: era esse o tempo morto da espera. */
      try {
        window.postMessage(
          { de: "cupons-afiliado-ml", tipo: "pedido-novo", id },
          window.location.origin,
        );
      } catch {
        /* sem extensao: o alarme cobre */
      }

      const pedidoFeitoEm = Date.now();
      let voltas = 0;
      let parou = false;
      let prontoEm: number | null = null;
      let ultimoVisto = "";

      const consultar = async () => {
        if (atual.current !== id) return;
        const { data } = await supabase.rpc(
          "ver_pedido" as never,
          { p_id: id, p_chave: chave } as never,
        );
        if (atual.current !== id) return;
        // O tipo gerado do RPC devolve status como string solta; aqui a gente
        // sabe o formato porque a funcao no banco e nossa.
        const bruto = Array.isArray(data) ? data[0] : data;
        const cru = bruto ? (bruto as unknown as Pedido) : null;
        /* Só link de afiliado (meli.la) chega à tela; o resto vira o botão que
           gera o link no clique. */
        const linha = cru
          ? { ...cru, link: soAfiliado(cru.link, alvo), analise: analiseSoComAfiliado(cru.analise, alvo) }
          : null;

        if (linha?.status === "processando") {
          const etapa = (linha.analise as { etapa?: string } | null)?.etapa;
          if (etapa === "outras_lojas") setFase("outras-lojas");
          else if (etapa === "links") setFase("lendo");
          else setFase("na-fila");
        }

        /* Pronto com análise mas sem link: a comparação aparece e o botão gera
           o link de afiliado no clique (regra: sempre devolver o link). */
        if (linha?.status === "pronto" && (linha.link || linha.analise)) {
          limparTimers();
          /* Só troca a tela quando a análise mudou (a segunda volta grava de
             novo o pedido). */
          const visto = JSON.stringify([linha.link, linha.analise]);
          if (visto !== ultimoVisto) {
            ultimoVisto = visto;
            setPedido(linha);
          }
          setFase("pronto");
          prontoEm ??= Date.now();
          /* Comparação ainda em andamento: o cliente já vê produto, preço e o
             link, e a tela continua se atualizando até a análise completar. */
          const dentroDoPrazo = Date.now() - prontoEm < COMPLETAR_MS;
          const aindaComparando = linha.analise?.final === false && dentroDoPrazo;
          /* Links da tabela chegando logo depois do resultado: continua
             consultando, sem mostrar "ainda procurando". */
          const esperandoLinks = linha.analise?.linksPendentes === true && dentroDoPrazo;
          setCompletando(aindaComparando);
          if (!aindaComparando && !esperandoLinks) {
            parou = true;
            return;
          }
          timer.current = setTimeout(consultar, RITMO_CALMO_MS);
          return;
        }
        if (linha?.status === "falhou") {
          parou = true;
          limparTimers();
          /* Guarda o motivo real. Sem isso a pessoa (e o Weslei) so via "fora
             do ar" e nao dava para saber se era sessao caida, link errado ou
             erro nosso. */
          const real =
            linha.erro ??
            (linha.analise as { diagnostico?: string | null } | null)?.diagnostico ??
            null;
          setMotivo(real);
          /* Link de perfil (lista de produtos) tem aviso próprio; o resto
             ganha a comparação pela lista oficial. */
          if (real && /perfil|nao abre um anuncio/i.test(real)) setFase("offline");
          else void pelaListaOficial();
          return;
        }

        /* Ninguém pegou o pedido (a extensão dormiu depois do último sinal de
           vida): sem esperar os 4 minutos, compara pela lista oficial. */
        if (
          !parou &&
          linha?.status === "pendente" &&
          Date.now() - pedidoFeitoEm > NINGUEM_PEGOU_MS
        ) {
          parou = true;
          void pelaListaOficial();
          return;
        }

        if (!parou) {
          voltas += 1;
          timer.current = setTimeout(
            consultar,
            voltas < VOLTAS_RAPIDAS ? RITMO_RAPIDO_MS : RITMO_CALMO_MS,
          );
        }
      };

      aviso.current = setTimeout(() => setDemorando(true), AVISO_MS);
      prazo.current = setTimeout(() => {
        parou = true;
        limparTimers();
        if (prontoEm == null) void pelaListaOficial();
      }, LIMITE_MS);
      consultar();

      /* RESPOSTA RÁPIDA 2 (09/12, Weslei: menos de 10 s): o servidor compara
         em cerca de 4 s e a extensão leva cerca de 42 s. Dispara a comparação
         pelo servidor EM PARALELO com o pedido: se ela responder antes da
         extensão, a tela mostra o resultado na hora e a extensão só enriquece
         depois (cupom, frete por CEP, lojas da reserva, conferência por
         foto). A consulta ao pedido continua: quando a análise da extensão
         chegar e mudar o resultado, a tela atualiza sozinha. Sem tocar nos
         timers: o prazo de 4 minutos e a queda para o servidor continuam
         valendo para o caso de a extensão não entregar nada. */
      void (async () => {
        const r = await compararPeloServidor(limpo);
        if (identificacao.current !== vez || atual.current !== id) return;
        if (!r?.ok) {
          setServidorFora(true);
          return;
        }
        if (prontoEm != null) return; // a extensão já entregou
        setMotivo(null);
        setErro(null);
        setCompletando(true);
        setPedido({
          status: "pronto",
          link: soAfiliado(r.link, alvo),
          codigo: null,
          erro: null,
          analise: analiseSoComAfiliado(r.analise, alvo),
          comparado_em: r.comparadoEm,
        });
        setFase("pronto");
        prontoEm = Date.now();
      })();
    },
    [limparTimers, gravarNoEndereco],
  );

  /* A vitrine pede "comparar de novo" um produto: coloca o link na caixa,
     rola até ela e compara. */
  useEffect(() => {
    const ouvir = (e: Event) => {
      const alvo = (e as CustomEvent<string>).detail;
      if (typeof alvo !== "string" || !alvo) return;
      setUrl(alvo);
      document.getElementById("colar-link")?.scrollIntoView({ behavior: "smooth", block: "start" });
      void buscar(alvo);
    };
    window.addEventListener("comparar-link", ouvir);
    return () => window.removeEventListener("comparar-link", ouvir);
  }, [buscar]);

  /* Ctrl+V / Cmd+V em qualquer lugar da página (PC, 25/10): link colado fora
     de um campo vai direto para a comparação, sem clicar na caixa antes. */
  useEffect(() => {
    const colar = (e: ClipboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo?.closest("input, textarea, select, [contenteditable='true']")) return;
      const colado = e.clipboardData?.getData("text")?.trim() ?? "";
      if (colado.length <= 20 || !/https?:\/\//i.test(colado)) return;
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("comparar-link", { detail: colado }));
    };
    document.addEventListener("paste", colar);
    return () => document.removeEventListener("paste", colar);
  }, []);

  /* Link no endereço (?link=..., 02/10): o bot do Telegram manda o cliente
     para cá e a comparação abre sozinha (a mesma de menos de 1 h volta na
     hora, sem novo pedido). */
  useEffect(() => {
    let alvo: string | null = null;
    try {
      /* Compartilhado pelo app instalado (share_target, 05/10): o app do
         Mercado Livre manda o endereço solto no texto ("Olha isto:
         https://meli.la/..."); vale o primeiro endereço do Mercado Livre em
         link, texto ou título. */
      const q = new URLSearchParams(window.location.search);
      const re =
        /https?:\/\/(?:[a-z0-9-]+\.)*(?:mercadolivre\.com\.br|mercadolibre\.com|meli\.la)\/[^\s<>"']+/i;
      for (const v of [q.get("link"), q.get("text"), q.get("title")]) {
        const m = v ? re.exec(v) : null;
        if (m) {
          alvo = m[0];
          break;
        }
      }
      /* Link de outra loja (10/10): vai o texto todo (o título que o app
         manda ajuda a identificar o produto). */
      if (!alvo) {
        const todos = [q.get("title"), q.get("text"), q.get("link")]
          .filter((v): v is string => Boolean(v))
          .join(" ")
          .trim();
        if (/https?:\/\//i.test(todos)) alvo = todos.slice(0, 2000);
      }
      /* Texto puro (04/11: chips "Suas últimas buscas" do /perfil mandam
         ?link=Lava e seca Midea): vira a busca por texto, como se digitado. */
      if (!alvo) {
        const termo = ["link", "q", "busca", "termo"].map((k) => q.get(k)?.trim()).find(Boolean);
        if (termo) alvo = termo.slice(0, 200);
      }
    } catch {
      alvo = null;
    }
    if (!alvo) return;
    setUrl(alvo);
    substituirEndereco.current = true;
    document.getElementById("colar-link")?.scrollIntoView({ behavior: "smooth", block: "start" });
    void buscar(alvo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* "Voltar", "avançar" ou o logo mudaram o ?link= do endereço: mostra o
     produto dele ou a tela limpa. A chegada é tratada no efeito acima. */
  const linkNoEndereco = useRouterState({
    select: (s) => new URLSearchParams(s.location.searchStr).get("link"),
  });
  const enderecoLido = useRef(false);
  useEffect(() => {
    if (!enderecoLido.current) {
      enderecoLido.current = true;
      return;
    }
    if (linkNoEndereco === alvoNoEndereco.current) return;
    if (linkNoEndereco) {
      setUrl(linkNoEndereco);
      void buscar(linkNoEndereco);
      return;
    }
    alvoNoEndereco.current = null;
    identificacao.current++;
    limparTimers();
    atual.current = null;
    chaveAtual.current = null;
    urlDoPedido.current = null;
    setUrl("");
    setFase("parado");
    setPedido(null);
    setErro(null);
    setDemorando(false);
    setMotivo(null);
    setCompletando(false);
    setOutraLoja(null);
    setSemFicha(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkNoEndereco]);

  const copiar = (texto: string, marca: string) => {
    navigator.clipboard
      .writeText(texto)
      .then(() => {
        setCopiado(marca);
        setTimeout(() => setCopiado(null), 1600);
      })
      .catch(() => undefined);
  };

  /* Guarda o resultado no histórico do aparelho (atualiza quando a segunda
     volta muda a análise). */
  /* Anúncio colado sem leitura (muro de verificação do Mercado Livre, 27/10):
     nome, foto e preço do anúncio na ficha oficial, pelo servidor (a mesma
     leitura da comparação sem a extensão). Nunca inventa: sem ficha, fica o
     "Não consegui ler este anúncio agora". */
  const [fichaColado, setFichaColado] = useState<{ url: string; a: Analise } | null>(null);
  const fichaPedida = useRef<string | null>(null);
  useEffect(() => {
    const alvo = urlDoPedido.current;
    if (fase !== "pronto" || !alvo || !pedido?.analise || pedido.analise.titulo) return;
    if (fichaPedida.current === alvo) return;
    fichaPedida.current = alvo;
    void compararPeloServidor(alvo).then((r) => {
      if (!r || urlDoPedido.current !== alvo) return;
      /* Anúncio fora da lista da ficha: só o nome do produto (sem preço). */
      const a = r.ok ? r.analise : r.termo ? ({ titulo: r.termo } as Analise) : null;
      if (a?.titulo) setFichaColado({ url: alvo, a });
    });
  }, [fase, pedido]);
  const pedidoTela = useMemo(() => {
    const a = pedido?.analise;
    const f = fichaColado?.url === urlDoPedido.current ? fichaColado?.a : null;
    if (!pedido || !a || a.titulo || !f) return pedido;
    return {
      ...pedido,
      analise: {
        ...a,
        titulo: f.titulo,
        imagem: a.imagem ?? f.imagem ?? null,
        preco: a.preco ?? f.preco ?? null,
        vendedor: a.vendedor ?? f.vendedor ?? null,
      },
    };
  }, [pedido, fichaColado]);

  useEffect(() => {
    const alvo = urlDoPedido.current;
    if (fase !== "pronto" || !pedido?.analise || !alvo) return;
    const item = itemDoHistorico(alvo, pedido.analise);
    if (!item) return;
    /* Perfil local do visitante (busca por link, +3): uma vez por pedido,
       mesmo que a segunda volta atualize a análise. */
    const marca = `${atual.current ?? ""}|${alvo}`;
    if (perfilRegistrado.current !== marca) {
      perfilRegistrado.current = marca;
      registrarAcaoVisitante({
        tipo: "busca",
        termo: item.titulo,
        categoria: pedido.analise.categoria ?? null,
        preco: item.melhor ?? pedido.analise.preco,
        freteGratis: melhorComFreteGratis(pedido.analise),
        produto: { chave: alvo, titulo: item.titulo, foto: item.imagem, url: alvo },
      });
    }
    setHistorico((h) => {
      const nova = [item, ...h.filter((x) => x.url !== alvo)].slice(0, 5);
      gravarHistorico(nova);
      return nova;
    });
  }, [fase, pedido]);

  /* Busca por foto: o produto escolhido (ou a certeza) entra na comparação
     como se o link tivesse sido colado. */
  const compararDaFoto = useCallback(
    (alvo: string) => {
      setUrl(alvo);
      void buscar(alvo);
    },
    [buscar],
  );
  const foto = useBuscaPorFoto(compararDaFoto);
  /* Busca universal (27/10): sugestões enquanto digita; a escolhida compara
     (link) ou busca (texto) na hora. */
  const sugestoes = useSugestoesBusca(url, compararDaFoto);
  /* Loja do link reconhecida na hora, só pelo endereço (selo no campo). */
  const lojaDoLink = useMemo(() => {
    const a = analisarLink(url);
    if (a.origem === "invalido") return null;
    return a.origem === "amazon" ? "Amazon Brasil" : (a.nomeLoja ?? null);
  }, [url]);
  /* Placeholder com as duas utilidades; mais curto no celular. */
  const [placeholder, setPlaceholder] = useState("Link ou nome do produto");
  useEffect(() => {
    if (window.matchMedia?.("(min-width: 640px)").matches)
      setPlaceholder("Cole o link ou digite o produto que procura...");
  }, []);

  const carregando =
    fase === "enviando" || fase === "na-fila" || fase === "outras-lojas" || fase === "lendo";

  /* Só mostra "Colar" onde o navegador deixa ler a área de transferência. */
  const [podeColar, setPodeColar] = useState(false);
  useEffect(() => setPodeColar(typeof navigator.clipboard?.readText === "function"), []);
  const colarDaAreaDeTransferencia = async () => {
    try {
      const texto = (await navigator.clipboard.readText()).trim();
      if (texto) {
        setUrl(texto);
        void buscar(texto);
        return;
      }
    } catch {
      /* permissão negada: o campo recebe o foco para colar à mão */
    }
    document.getElementById("campo-link-produto")?.focus();
  };
  /* Link de outra loja com produto identificado é resultado (11/10): o topo
     encolhe e a tela usa a largura toda, como na comparação de sempre. */
  const resultadoOutraLoja = Boolean(
    outraLoja && (outraLoja.analise.origem !== "invalido" || outraLoja.analise.termoIdentificado),
  );
  const parada = fase === "parado" && !pedido && !resultadoOutraLoja;
  useEffect(() => {
    aoMudarEstado?.(parada);
  }, [parada, aoMudarEstado]);
  useAvisarOcupado(
    fase === "enviando" || fase === "na-fila" || fase === "outras-lojas" || fase === "lendo",
  );

  return (
    <section
      id="colar-link"
      data-origem="resultado"
      data-pedido={fase === "pronto" && atual.current != null ? String(atual.current) : undefined}
      {...(fase === "pronto" && pedido?.analise?.titulo
        ? atributoProduto({
            chave: urlDoPedido.current,
            titulo: pedido.analise.titulo,
            preco: pedido.analise.preco,
            foto: pedido.analise.imagem ?? null,
            url: urlDoPedido.current,
          })
        : {})}
      className={
        "mx-auto rounded-3xl bg-card p-4 shadow-[var(--shadow-card)] transition-[max-width] sm:p-5 " +
        /* Caixa parada no topo da home: borda em degradê e brilho (08/11). */
        (parada ? "cartao-hero scroll-mt-20 " : "") +
        /* Com resultado, usa a largura da tela (Weslei, 28/09: "aproveite
           melhor o espaço"); sem resultado, a caixa do link fica enxuta. */
        ((fase === "pronto" && pedido) || resultadoOutraLoja
          ? "max-w-3xl lg:max-w-6xl"
          : "max-w-3xl")
      }
    >
      <div className="mb-3 flex items-start gap-2">
        <span className="icone-passo mt-px grid size-7 shrink-0 place-items-center rounded-lg">
          <Link2 aria-hidden="true" className="size-4 text-white" />
        </span>
        <h2 className="text-base font-bold tracking-tight sm:text-lg">
          Cole o link ou busque o produto
        </h2>
      </div>
      {/* 08/11: a explicação saiu do cartão (o campo e o botão já dizem o
          que fazer); o foco fica no campo. */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div ref={sugestoes.caixa} className="relative flex min-w-0 flex-1">
          <textarea
            id="campo-link-produto"
            rows={1}
            /* Link longo fica numa linha só (rola dentro do campo): antes
               quebrava e a 2ª linha saía cortada pela metade. */
            wrap="off"
            value={url}
            {...sugestoes.propsCampo}
            onChange={(e) => {
              setUrl(e.target.value);
              sugestoes.abrir();
            }}
            onFocus={() => {
              pedirLocalizacao();
              /* Campo vazio: últimas buscas e recomendados do perfil local. */
              sugestoes.abrir();
            }}
            onKeyDown={(e) => {
              if (sugestoes.teclar(e)) return;
              /* Enter busca (texto) ou compara (link); Shift+Enter quebra a linha. */
              if (e.key === "Enter" && !e.shiftKey && url.trim() && !carregando) {
                e.preventDefault();
                sugestoes.fechar();
                void buscar(url);
              }
            }}
            onPaste={(e) => {
              const colado = e.clipboardData.getData("text");
              if (colado && colado.trim().length > 20) {
                setUrl(colado);
                sugestoes.fechar();
                setTimeout(() => buscar(colado), 0);
              }
            }}
            /* Letra de 16 px no celular (sem ela o iPhone aumenta o zoom ao
               tocar, 18/10). */
            placeholder={placeholder}
            enterKeyHint="search"
            aria-label="Link do anúncio ou nome do produto"
            className={
              "h-11 min-w-0 flex-1 resize-none overflow-x-auto overflow-y-hidden whitespace-pre rounded-xl border border-border bg-[#f5f5f7] px-3.5 py-[9px] text-sm leading-6 outline-none [scrollbar-width:none] focus:border-[#7547E8] focus:bg-background focus:ring-2 focus:ring-[#7547E8]/30 dark:bg-white/5 [&::-webkit-scrollbar]:hidden" +
              (lojaDoLink ? " pr-32" : podeColar && !url ? " pr-24" : "")
            }
          />
          {/* Selo da loja no lugar do "Colar": aparece na hora em que o link
              é colado, sem empurrar nada na tela. */}
          {lojaDoLink && (
            /* Faixa sólida na ponta do campo: o link que rola por baixo some
               em degradê, sem aparecer pedaço de texto ao lado do selo. */
            <span className="pointer-events-none absolute inset-y-px right-px flex w-32 items-center justify-end rounded-r-xl bg-gradient-to-r from-transparent via-[#f5f5f7] via-25% to-[#f5f5f7] pr-2 dark:via-[#1c1c1e] dark:to-[#1c1c1e]">
              <span className="inline-flex h-7 max-w-[110px] items-center truncate rounded-full bg-[#0071e3]/10 px-2.5 text-[11px] font-semibold text-[#0071e3] dark:text-[#4da3ff]">
                {lojaDoLink}
              </span>
            </span>
          )}
          <SugestoesBusca estado={sugestoes} />
          {/* "Colar" (24/10): no celular, colar no campo pede segurar o dedo e
            escolher Colar; aqui é um toque e a comparação já começa. */}
          {podeColar && !url && (
            <button
              type="button"
              onClick={() => void colarDaAreaDeTransferencia()}
              disabled={carregando}
              title="No computador, Ctrl+V em qualquer lugar da página também compara"
              className="absolute right-1.5 top-1/2 inline-flex h-8 -translate-y-1/2 items-center gap-1.5 rounded-full bg-[#0071e3] px-3 text-xs font-bold text-white shadow-sm transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3] disabled:opacity-60"
            >
              <ClipboardPaste className="size-3.5" aria-hidden="true" />
              Colar
            </button>
          )}
        </div>
        <div className="flex gap-2 sm:self-start">
          {/* Busca por foto (09/10): câmera ou galeria, sempre com o
              consentimento antes de enviar. */}
          <BotaoFoto
            aoTocar={foto.estado.fase === "origem" ? foto.fechar : foto.abrir}
            aberto={foto.estado.fase === "origem" || foto.estado.fase === "confirmar"}
            ocupado={carregando || foto.estado.fase === "lendo"}
          />
          <button
            type="button"
            onClick={() => {
              /* Campo vazio: o botão segue vivo e leva ao campo (08/11: apagado
                 parecia quebrado). */
              if (!url.trim()) {
                document.getElementById("campo-link-produto")?.focus();
                return;
              }
              sugestoes.fechar();
              void buscar(url);
            }}
            disabled={carregando}
            className="botao-cta min-h-11 flex-1 shrink-0 rounded-xl px-5 py-2.5 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-80 sm:flex-none sm:text-base"
          >
            {carregando
              ? "Comparando..."
              : url.trim() && !lojaDoLink
                ? "Buscar"
                : "Comparar preços"}
          </button>
        </div>
      </div>
      <PainelFoto
        estado={foto.estado}
        comparar={compararDaFoto}
        fechar={foto.fechar}
        abrir={foto.abrir}
        escolher={foto.escolher}
        consentir={foto.consentir}
      />
      {parada && !url.trim() && <AtalhosBlackFriday buscar={compararDaFoto} />}
      {/* Com resultado, o CEP vai para a barra de seções. */}
      {!(fase === "pronto" && pedido) && <SeloCep regiao={regiao} trocar={trocarCep} />}
      {fase === "parado" && !pedido && (
        <ContinuarDeOndeParou
          lista={historico}
          comparar={(alvo) => {
            setUrl(alvo);
            void buscar(alvo);
          }}
          limpar={() => {
            gravarHistorico([]);
            setHistorico([]);
          }}
        />
      )}

      {erro && <p className="mt-3 text-sm font-medium text-danger">{erro}</p>}

      {outraLoja && fase === "parado" && !pedido && (
        <LinkDeOutraLoja
          /* Texto novo é busca nova (a anterior em andamento não segura). */
          key={
            outraLoja.analise.origem === "invalido"
              ? `texto|${outraLoja.analise.termoIdentificado ?? ""}`
              : "link"
          }
          analise={outraLoja.analise}
          identificando={outraLoja.identificando}
          comparar={(alvo) => {
            setUrl(alvo);
            document
              .getElementById("colar-link")
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
            void buscar(alvo);
          }}
        />
      )}

      {/* Como funciona (vídeo de 28 s): só com a caixa parada, antes de comparar. */}
      {parada && <ComoFunciona />}

      {carregando && (
        <Espera
          fase={fase}
          demorando={demorando}
          inicio={inicio}
          estimativa={servidorFora ? estimativa : null}
          link={urlDoPedido.current ?? url}
          cep={regiao && !regiao.padrao ? regiao.cep : null}
        />
      )}

      {fase === "pronto" && pedido && (
        <IdadeDaComparacao
          em={pedido.comparado_em ?? null}
          atualizar={() => void buscar(url, true)}
        />
      )}
      {fase === "pronto" && pedido && (
        <Resultado
          pedido={pedidoTela ?? pedido}
          copiar={copiar}
          copiado={copiado}
          urlColada={
            (pedido.analise?.modoServidor ? pedido.analise.urlDaOferta : null) ??
            melhorLinkML(url) ??
            null
          }
          completando={completando}
          pedidoId={atual.current}
          chavePedido={chaveAtual.current}
          cepTela={regiao && !regiao.padrao ? regiao.cep : null}
          seloCep={<SeloCep regiao={regiao} trocar={trocarCep} className="" />}
          tentar={() => void buscar(url, true)}
        />
      )}

      {/* Convite do Telegram só depois do resultado pronto (nunca carregando). */}
      {fase === "pronto" && pedido && !completando && (
        <ConviteTelegram formato="cartao" origem="resultado" className="mt-6" />
      )}

      {fase === "offline" && !erro && (
        <Offline
          tentar={() => buscar(url)}
          motivo={motivo}
          semFicha={semFicha}
          regiao={regiao}
          trocarCep={trocarCep}
          comparar={(alvo) => {
            setUrl(alvo);
            document
              .getElementById("colar-link")
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
            void buscar(alvo);
          }}
        />
      )}

      {/* Com a caixa parada as últimas comparações já aparecem em atalhos acima. */}
      {!carregando && !(fase === "parado" && !pedido) && (
        <Historico
          lista={historico.filter((h) => !(fase === "pronto" && h.url === urlDoPedido.current))}
          comparar={(alvo) => {
            setUrl(alvo);
            void buscar(alvo);
          }}
          limpar={() => {
            gravarHistorico([]);
            setHistorico([]);
          }}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------- espera

   Redesenho de 02/11 (Weslei: "a espera tem que provar o esforço do site").
   Quatro peças, de cima para baixo:

   1. Cartão do link reconhecido: na hora, sem rede (analisarLink), mostra a
      loja e o nome do produto lido do endereço. A pessoa sabe que o link
      chegou e que o site entendeu o produto.
   2. Etapas REAIS do pedido no banco. Dentro da etapa acesa, frases curtas do
      que ela faz de fato trocam a cada 4 s (src/lib/espera.ts). Nunca uma
      barra que anda sozinha: a barra é o tempo real contra o percentil 75
      medido (tempo_estimado); passou dele, vira pulso sem número.
   3. Esqueleto com a silhueta do veredito: foto, título, preço e a faixa
      verde onde o botão de compra vai pousar.
   4. Dicas que descrevem regras que o código aplica, trocando a cada 6 s,
      com pausa. Com "reduzir movimento", nada anda ou gira; o texto só troca.
*/

/* Tempo REAL das últimas consultas (percentil 75, calculado no banco pela
   função tempo_estimado). Sem medição suficiente, não há previsão: mostra só
   quanto tempo já passou. Nunca um número inventado. */
type Estimativa = { segundos: number; amostras: number } | null;

function Relogio({ inicio, estimativa }: { inicio: number; estimativa: Estimativa }) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const passou = Math.max(0, Math.round((agora - inicio) / 1000));
  const r = relogioDaEspera(passou, estimativa);
  return (
    <div>
      <p className="text-sm font-semibold tabular-nums text-foreground">{r.titulo}</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#0071e3]/10">
        {r.pct != null ? (
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#0071e3] to-[#4f9cf9] transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
            style={{ width: `${Math.min(100, r.pct)}%` }}
          />
        ) : (
          <div className="animate-barra-busca h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-[#0071e3] to-transparent" />
        )}
      </div>
      {r.nota && <p className="mt-1.5 text-[11px] text-secondary-ink">{r.nota}</p>}
    </div>
  );
}

/* Índice que avança a cada `ms` enquanto `ativo`; volta a 0 quando `chave`
   muda (nova etapa). Um único intervalo, limpo ao sair. */
function useRodizio(total: number, ms: number, ativo: boolean, chave: string) {
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [chave]);
  useEffect(() => {
    if (!ativo || total < 2) return;
    const t = window.setInterval(() => setI((v) => (v + 1) % total), ms);
    return () => window.clearInterval(t);
  }, [total, ms, ativo, chave]);
  return i % Math.max(1, total);
}

const ICONE_DICA = {
  preco: Lightbulb,
  nota: ShieldCheck,
  frete: Truck,
  aviso: TriangleAlert,
  pix: CreditCard,
} as const;

function Espera({
  fase,
  demorando,
  inicio,
  estimativa,
  link,
  cep,
}: {
  fase: Fase;
  demorando: boolean;
  inicio: number;
  estimativa: Estimativa;
  link: string;
  cep: string | null;
}) {
  const atual = ETAPAS.findIndex((e) => e.id === fase);
  const micros = useMemo(() => microEstadosDoLink(fase, cep), [fase, cep]);
  const micro = useRodizio(micros.length, TROCA_MICRO_MS, true, fase);
  const dicas = useMemo(() => dicasDaEspera(cep), [cep]);
  const [pausada, setPausada] = useState(false);
  const dica = useRodizio(dicas.length, TROCA_DICA_MS, !pausada, "dicas");
  const IconeDica = ICONE_DICA[dicas[dica]!.tipo];
  const nome = useMemo(() => {
    const termo = analisarLink(link).termoIdentificado;
    return termo ? nomeParaTela(termo) : null;
  }, [link]);

  return (
    <div className="mt-4 space-y-3 rounded-3xl bg-[#f5f5f7] p-3 sm:p-4" aria-busy="true">
      {/* Só a etapa real é anunciada; as frases que giram não tagarelam. */}
      <p className="sr-only" aria-live="polite">
        {atual >= 0 ? ETAPAS[atual]?.rotulo : "Conferindo"}
      </p>

      {/* 1. Link reconhecido */}
      <div className="flex items-center gap-3 rounded-2xl bg-card p-3 shadow-[0_1px_3px_rgb(0_0_0/0.06)]">
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]"
          aria-hidden="true"
        >
          <Link2 className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-[11px] font-semibold text-success">
            <Check className="size-3.5 shrink-0" aria-hidden="true" />
            Link do Mercado Livre reconhecido
          </p>
          <p className="mt-0.5 line-clamp-2 text-sm font-medium text-foreground">
            {nome ?? "Link do produto recebido com sucesso"}
          </p>
        </div>
      </div>

      {/* 2. Relógio e etapas reais */}
      <div className="rounded-2xl bg-card p-4 shadow-[0_1px_3px_rgb(0_0_0/0.06)]">
        <Relogio inicio={inicio} estimativa={estimativa} />
        <ol className="mt-3 space-y-2">
          {ETAPAS.map((etapa, i) => {
            const feita = atual > i;
            const andando = atual === i;
            return (
              <li key={etapa.id} className="flex items-start gap-2.5 text-sm">
                <span
                  className={
                    "mt-px flex size-5 shrink-0 items-center justify-center rounded-full border-2 " +
                    (feita
                      ? "etapa-feita border-success bg-success text-white"
                      : andando
                        ? "border-[#0071e3]"
                        : "border-border")
                  }
                >
                  {feita ? (
                    <Check className="size-3" strokeWidth={3} aria-hidden="true" />
                  ) : (
                    <span
                      className={
                        "size-1.5 rounded-full " +
                        (andando ? "etapa-andando bg-[#0071e3]" : "bg-border")
                      }
                    />
                  )}
                </span>
                <div className="min-w-0">
                  <span
                    className={
                      feita
                        ? "text-secondary-ink"
                        : andando
                          ? "font-semibold text-foreground"
                          : "text-secondary-ink/60"
                    }
                  >
                    {etapa.rotulo}
                  </span>
                  {andando && micros[micro] !== etapa.rotulo && (
                    <p
                      key={`${fase}-${micro}`}
                      className="animate-sugestao mt-0.5 text-xs text-[#0071e3]"
                      aria-hidden="true"
                    >
                      {micros[micro]}…
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* 3. Silhueta do veredito: foto, título, preço, faixa verde do botão
          e duas linhas da tabela de lojas. */}
      <div
        className="rounded-2xl bg-card p-4 shadow-[0_1px_3px_rgb(0_0_0/0.06)]"
        aria-hidden="true"
      >
        <div className="rounded-2xl bg-success/5 p-3 ring-1 ring-success/15">
          <div className="esqueleto h-4 w-24 rounded-full bg-success/15" />
          <div className="mt-3 flex gap-3">
            <div className="esqueleto size-16 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <div className="esqueleto h-6 w-3/5 rounded-full" />
              <div className="esqueleto mt-2 h-3 w-4/5 rounded-full" />
              <div className="esqueleto mt-2 h-3 w-2/5 rounded-full" />
            </div>
          </div>
          <div className="esqueleto mt-4 h-12 w-full rounded-2xl bg-success/20" />
        </div>
        {[0, 1].map((k) => (
          <div key={k} className="mt-3 flex items-center justify-between gap-3 px-1">
            <div className="min-w-0 flex-1">
              <div className="esqueleto h-3.5 w-1/2 rounded-full" />
              <div className="esqueleto mt-1.5 h-3 w-1/3 rounded-full" />
            </div>
            <div className="esqueleto h-5 w-20 shrink-0 rounded-full" />
          </div>
        ))}
      </div>

      {/* 4. Dica que gira, com pausa (WCAG 2.2.2) */}
      <div className="flex items-start gap-2.5 rounded-2xl bg-card px-3 py-2.5 shadow-[0_1px_3px_rgb(0_0_0/0.06)]">
        <IconeDica className="mt-0.5 size-4 shrink-0 text-[#0071e3]" aria-hidden="true" />
        <p
          key={dica}
          className="animate-sugestao min-h-10 min-w-0 flex-1 text-xs leading-relaxed text-secondary-ink"
        >
          {dicas[dica]!.texto}
        </p>
        <button
          type="button"
          onClick={() => setPausada((p) => !p)}
          className="-m-1 flex size-8 shrink-0 items-center justify-center rounded-full text-secondary-ink hover:bg-muted"
          aria-label={pausada ? "Continuar as dicas" : "Pausar as dicas"}
        >
          {pausada ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
        </button>
      </div>

      <p className="text-center text-xs leading-relaxed text-secondary-ink">
        {demorando && !estimativa
          ? "Conferindo cada detalhe para você comprar pelo menor preço com segurança. Pode deixar a página aberta: o resultado aparece aqui sozinho."
          : "Pode deixar esta página aberta. O resultado aparece aqui mesmo."}
      </p>
    </div>
  );
}

/* ------------------------------------------------- codigo do cupom na hora

   O cupom pode existir entre os milhares da conta do Weslei sem nunca ter
   passado pela lista conferida da home. Quando o anúncio colado cai numa loja
   assim, o site pede o código aqui mesmo: a extensão cria em segundos e o
   botão então copia o código e abre o produto pelo link de afiliado.

   A cópia acontece dentro do clique sempre que dá; quando o código chega
   depois da espera, o site copia assim mesmo e avisa o que foi copiado, para
   ninguém chegar na loja de mãos vazias. */

function copiarAgora(texto: string): boolean {
  try {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    /* plano B */
  }
  try {
    const campo = document.createElement("textarea");
    campo.value = texto;
    campo.style.position = "fixed";
    campo.style.opacity = "0";
    document.body.appendChild(campo);
    campo.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(campo);
    return ok;
  } catch {
    return false;
  }
}

function CodigoNaHora({
  cupomId,
  destino,
  titulo,
  vendedor,
  cupom,
}: {
  cupomId: number;
  destino: string;
  titulo: string | null | undefined;
  vendedor: string | null | undefined;
  cupom: Cupom | null | undefined;
}) {
  const [codigo, setCodigo] = useState<string | null>(null);
  const [fase, setFase] = useState<"parado" | "gerando" | "falhou">("parado");
  const [copiou, setCopiou] = useState(false);
  const [redirecionando, setRedirecionando] = useState(false);
  const relogios = useRef<number[]>([]);
  const redirecionamento = useRef<number | null>(null);
  const acao = useRef<"abrir" | "compartilhar">("abrir");

  useEffect(
    () => () => {
      relogios.current.forEach((t) => window.clearTimeout(t));
      if (redirecionamento.current) window.clearTimeout(redirecionamento.current);
    },
    [],
  );

  /* Voltou do Mercado Livre pelo "voltar" (página restaurada da memória do
     navegador): o botão não pode ficar travado em "Abrindo o produto...". */
  useEffect(() => {
    const aoVoltar = (e: PageTransitionEvent) => {
      if (e.persisted) setRedirecionando(false);
    };
    window.addEventListener("pageshow", aoVoltar);
    return () => window.removeEventListener("pageshow", aoVoltar);
  }, []);

  /* Loja com código JÁ gerado: aparece pronto para copiar, sem clique e sem
     pedir geração nova (só leitura). Pode ser o código de outro cupom válido
     da mesma loja; nesse caso o desconto dele aparece junto. */
  const [outroCupom, setOutroCupom] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const { data } = await supabase.rpc(
          "etiqueta_da_loja" as never,
          { p_cupom_id: cupomId } as never,
        );
        const e = data as {
          codigo?: string;
          desconto?: string | null;
          mesmo_cupom?: boolean;
        } | null;
        if (vivo && e?.codigo && e.codigo.startsWith("#")) {
          setCodigo(e.codigo);
          if (!e.mesmo_cupom && e.desconto) setOutroCupom(e.desconto);
        }
      } catch {
        /* sem código pronto: fica o botão de sempre */
      }
    })();
    return () => {
      vivo = false;
    };
  }, [cupomId]);

  const abrir = useCallback(() => {
    setRedirecionando(true);
    redirecionamento.current = window.setTimeout(() => window.location.assign(destino), 700);
  }, [destino]);

  async function pedir(proximaAcao: "abrir" | "compartilhar" = "abrir") {
    acao.current = proximaAcao;
    setFase("gerando");
    try {
      const { data } = await supabase.rpc("pedir_etiqueta", { p_cupom_id: cupomId });
      const resposta = String(data ?? "");
      if (resposta.startsWith("#")) {
        pronto(resposta);
        return;
      }
      if (resposta !== "pedido") {
        setFase("falhou");
        return;
      }
      try {
        window.postMessage(
          { de: "cupons-afiliado-ml", tipo: "pedido-novo", id: cupomId },
          window.location.origin,
        );
      } catch {
        /* sem extensao: o alarme de 1 minuto cobre */
      }
    } catch {
      setFase("falhou");
      return;
    }

    const limite = Date.now() + 88_000;
    const olhar = async () => {
      try {
        const { data } = await supabase.rpc("consultar_etiqueta", { p_cupom_id: cupomId });
        if (typeof data === "string" && data.startsWith("#")) {
          pronto(data);
          return;
        }
      } catch {
        /* tenta de novo */
      }
      if (Date.now() < limite) relogios.current.push(window.setTimeout(olhar, 3000));
      else {
        setFase("falhou");
      }
    };
    relogios.current.push(window.setTimeout(olhar, 3000));
  }

  /* O código chega segundos depois do clique, e aí o navegador já não deixa
     copiar nem abrir aba sozinho. Então ele aparece com o botão "Copiar e
     abrir o produto", que é um clique novo da pessoa e funciona sempre. */
  function pronto(valor: string) {
    setCodigo(valor);
    setFase("parado");
  }

  if (codigo) {
    return (
      <div className="mt-3 animate-scale-in rounded-md border-2 border-success/50 bg-success/10 p-3">
        <p className="text-sm font-bold text-success">
          {redirecionando
            ? `Código ${codigo} copiado. Abrindo o produto...`
            : copiou
              ? `Código ${codigo} copiado.`
              : `Código da loja: ${codigo}`}
        </p>
        {outroCupom && (
          <p className="mt-0.5 text-xs text-secondary-ink">
            Este código é do cupom de {outroCupom} da mesma loja.
          </p>
        )}
        <div className="mt-2 flex items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded bg-card px-2 py-1.5 text-base font-bold tracking-wide">
            {codigo}
          </code>
          <button
            type="button"
            onClick={() => setCopiou(copiarAgora(codigo))}
            className="shrink-0 rounded border border-success px-3 py-1.5 text-xs font-bold text-success"
          >
            {copiou ? "copiado" : "copiar"}
          </button>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-secondary-ink">
          Cole no carrinho da loja para o desconto entrar.
        </p>
        <button
          type="button"
          onClick={() => {
            setCopiou(copiarAgora(codigo));
            abrir();
          }}
          disabled={redirecionando}
          className="mt-2 w-full rounded-md bg-[#0071e3] py-2.5 text-sm font-bold text-white transition-colors hover:brightness-95"
        >
          {redirecionando ? "Copiado! Abrindo o produto..." : "Copiar e abrir o produto"}
        </button>
        <button
          type="button"
          onClick={() =>
            compartilharWhatsApp(
              mensagemProduto({ titulo, vendedor, cupom, codigo, link: destino }),
            )
          }
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-[#0071e3]/60 px-3 py-2 text-sm font-bold text-[#0058b0] transition-colors hover:bg-[#0071e3]/10"
        >
          <Share2 className="size-4" aria-hidden="true" />
          Compartilhar cupom no WhatsApp
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => void pedir("abrir")}
        disabled={fase === "gerando"}
        className="w-full rounded-md bg-[#0071e3] py-2.5 text-sm font-bold text-white transition-colors hover:brightness-95 disabled:opacity-70"
      >
        {fase === "gerando" ? (
          <span className="flex items-center justify-center gap-2">
            <LoaderCircle className="animate-giro-calmo size-4 shrink-0" aria-hidden="true" />
            Criando seu código…
          </span>
        ) : (
          "Usar este cupom"
        )}
      </button>
      <button
        type="button"
        onClick={() => void pedir("compartilhar")}
        disabled={fase === "gerando"}
        className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-[#0071e3]/60 px-3 py-2 text-sm font-bold text-[#0058b0] transition-colors hover:bg-[#0071e3]/10 disabled:opacity-60"
      >
        {fase === "gerando" && acao.current === "compartilhar" ? (
          <LoaderCircle className="animate-giro-calmo size-4" aria-hidden="true" />
        ) : (
          <Share2 className="size-4" aria-hidden="true" />
        )}
        {fase === "gerando" && acao.current === "compartilhar"
          ? "Preparando para compartilhar…"
          : "Compartilhar cupom no WhatsApp"}
      </button>
      {fase === "gerando" && (
        <div
          className="mt-2.5 overflow-hidden rounded-md border border-success/25 bg-success/10 p-3"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-success">
            <span
              className="etapa-andando size-2 shrink-0 rounded-full bg-success"
              aria-hidden="true"
            />
            Gerando e validando sua etiqueta
          </div>
          <div className="esqueleto mt-2.5 h-1.5 rounded-full" aria-hidden="true" />
          <p className="mt-2 text-[11px] leading-4 text-secondary-ink">
            Assim que estiver pronta, aparece o botão para copiar o código e abrir o produto.
          </p>
        </div>
      )}
      <p className="mt-1.5 text-xs leading-relaxed text-secondary-ink" aria-live="polite">
        {fase === "gerando"
          ? "Assim que ficar pronto, aparece o botão para copiar e abrir o produto."
          : fase === "falhou"
            ? "O código do cupom não está disponível agora. O botão de compra continua valendo, pelo preço da loja."
            : "Cria o código do cupom da loja, copia para você e abre o produto."}
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- resultado */

/* Foto do produto: sempre aparece alguma coisa. Endereço do Mercado Livre é
   normalizado para a versão padrão (sem o nome do produto no fim, que às vezes
   falha); se mesmo assim não carregar, fica um ícone no lugar. */
function fotoML(u: string | null | undefined): string | null {
  if (!u) return null;
  const m = /(\d{5,}-M[A-Z]{2}\d+_\d+)-[A-Z]{1,2}\b/.exec(u);
  return m ? `https://http2.mlstatic.com/D_NQ_NP_${m[1]}-O.webp` : u;
}

function Foto({
  src,
  className,
  nitida = false,
  ver,
}: {
  src: string | null | undefined;
  className: string;
  /* Foto grande na tela: a versão de 640 px primeiro (src/lib/foto.ts). */
  nitida?: boolean;
  /* Toda foto de produto abre a galeria com mais fotos (Weslei, 27/10:
     "sempre deve permitir ver mais fotos!"). Sem anúncio conhecido, só a foto. */
  ver?: {
    titulo?: string | null | undefined;
    item?: string | null | undefined;
    url?: string | null | undefined;
    preco?: number | null | undefined;
    link?: string | null | undefined;
    detalhes?: Detalhes | null | undefined;
    vendedores?: VendedorNaTabela[] | null | undefined;
    vendedorAtual?: string | null | undefined;
  };
}) {
  const [tentativa, setTentativa] = useState(0);
  const id = ver ? (ver.item ?? itemDoEndereco(ver.url)) : null;
  /* Sem anúncio conhecido, o carrossel abre com a foto que temos (27/10). */
  if (ver && (id || src)) {
    return (
      <VerDetalhesVitrine
        modal
        chave={id ? id.replace(/^MLBP/, "MLB") : (src ?? "")}
        titulo={semEntidades(ver.titulo) ?? "Produto"}
        imagem={src ?? null}
        preco={ver.preco ?? null}
        link={ver.link ?? null}
        urlProduto={id?.startsWith("MLBP") ? `/p/${id.replace(/^MLBP/, "MLB")}` : (ver.url ?? null)}
        detalhes={ver.detalhes ?? null}
        vendedores={ver.vendedores ?? null}
        vendedorAtual={ver.vendedorAtual ?? null}
        gatilho={<Foto src={src} className="size-full rounded-[inherit]" nitida={nitida} />}
        className={className}
      />
    );
  }
  const lista = [nitida ? fotoNitida(src, "cartao") : null, fotoML(src), src].filter(
    (x, i, a): x is string => !!x && a.indexOf(x) === i,
  );
  const atual = lista[tentativa];
  if (!atual) {
    return (
      <span
        className={`${className} flex items-center justify-center bg-muted text-secondary-ink`}
        aria-hidden="true"
      >
        <Package className="size-1/2" />
      </span>
    );
  }
  return (
    <img
      src={atual}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setTentativa((t) => t + 1)}
      className={`${className} bg-white object-contain`}
    />
  );
}

/* Há quanto tempo foi comparado, SEMPRE com o botão que compara de novo
   (Weslei, 27/09). Passada 1 hora, o texto pede para atualizar antes de
   comprar (preço e estoque mudam); passado 1 dia, em destaque. */
function IdadeDaComparacao({ em, atualizar }: { em: string | null; atualizar: () => void }) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const quando = em ? new Date(em).getTime() : Number.NaN;
  /* Sem a data (resposta antiga): mostra "agora" e o botão do mesmo jeito. */
  const min = Number.isFinite(quando) ? Math.max(0, Math.round((agora - quando) / 60_000)) : 0;
  const texto =
    min < 1
      ? "agora"
      : min < 60
        ? `há ${min} min`
        : min < 60 * 24
          ? `há ${Math.round(min / 60)} h`
          : `há ${Math.round(min / 1440)} ${Math.round(min / 1440) === 1 ? "dia" : "dias"}`;
  const velho = min >= 60 * 24;
  /* Navegação soft (10/10): trilha "Início › Comparação" à esquerda e o
     estado da comparação à direita, com o botão sempre à mão. */
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {/* No celular a trilha sai (cabeçalho e barra de seções já situam):
            o estado e o botão cabem numa linha só. */}
        <nav
          aria-label="Você está em"
          className="hidden items-center gap-2 text-[13px] text-[#6b6b70] sm:flex"
        >
          <a
            href="/"
            className="rounded-md hover:text-[#0f1729] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3] dark:hover:text-white"
          >
            Início
          </a>
          <span aria-hidden="true">›</span>
          <span aria-current="page" className="font-semibold text-foreground">
            Comparação
          </span>
        </nav>
        <div className="flex w-full items-center justify-between gap-2.5 text-[13px] text-[#6b6b70] sm:w-auto sm:justify-end">
          <span className="mr-auto inline-flex items-center gap-2 whitespace-nowrap sm:mr-0">
            <span
              aria-hidden="true"
              className={
                "size-2 rounded-full " +
                (velho ? "bg-amber-500" : min >= 60 ? "bg-amber-400" : "bg-[#15803d]")
              }
            />
            Comparado {texto}
          </span>
          <button
            type="button"
            onClick={atualizar}
            className="inline-flex h-11 items-center gap-1.5 vidro-botao rounded-full border border-[#e4e4e7] px-3 text-xs font-semibold text-[#0f1729] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3] motion-reduce:transition-none dark:border-white/15 dark:bg-white/5 dark:text-white sm:h-8"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Atualizar<span className="hidden min-[390px]:inline"> comparação</span>
          </button>
        </div>
      </div>
      {(velho || min >= 60) && (
        <p
          className={
            "mt-2 rounded-xl px-3 py-2 text-[13px] " +
            (velho
              ? "border border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
              : "bg-muted/60 text-secondary-ink")
          }
        >
          {velho
            ? "Preço e estoque provavelmente mudaram: atualize antes de comprar."
            : "Os preços podem ter mudado desde então."}
        </p>
      )}
    </div>
  );
}

function Resultado({
  pedido,
  copiar,
  copiado,
  urlColada,
  completando = false,
  pedidoId = null,
  chavePedido = null,
  cepTela = null,
  seloCep = null,
  tentar,
}: {
  /* Refaz a leitura (anúncio que não foi lido). */
  tentar?: () => void;
  pedidoId?: number | null;
  chavePedido?: string | null;
  /* CEP do frete, levado para a barra de seções (24/10). */
  seloCep?: ReactNode;
  pedido: Pedido;
  copiar: (t: string, m: string) => void;
  copiado: string | null;
  urlColada: string | null;
  completando?: boolean;
  cepTela?: string | null;
}) {
  /* "Receber até" (06/10): com data escolhida, a tela inteira (Melhor opção,
     tabela, Melhor alternativa e Parecidos) usa só o que chega a tempo. */
  const [limitePrazo, setLimitePrazo] = useState<string | null>(null);
  const cepPrazo = cepTela ?? pedido.analise?.cepDestino ?? null;
  const { prazos, carregando: carregandoPrazo } = usePrazos(
    pedidoId,
    cepPrazo,
    limitePrazo != null,
  );
  const filtroPrazo = useMemo(
    () =>
      limitePrazo && prazos && pedido.analise
        ? aplicarPrazo(pedido.analise, prazos, limitePrazo)
        : null,
    [limitePrazo, prazos, pedido.analise],
  );
  /* Anúncio que o programa de afiliados recusa (reputação vermelha, 18/10)
     vira semAfiliado: sai da tabela e da recomendação. */
  const recusados = useAnunciosRecusados(pedido.analise);
  const analiseBase = filtroPrazo?.algumAtende ? filtroPrazo.analise : pedido.analise;
  /* ENVIO INTERNACIONAL (01/11, Switch 2): quais ofertas vêm do exterior,
     pela lista oficial da ficha. A versão muda quando chegam lojas novas. */
  const versaoEnvio = pedido.analise
    ? [
        pedido.analise.outrasLojas?.length ?? 0,
        pedido.analise.referencias?.length ?? 0,
        pedido.analise.parecidos?.length ?? 0,
      ].join("-")
    : null;
  const envio = useEnvioInternacional(pedidoId, versaoEnvio);
  const a = useMemo(() => {
    if (!analiseBase) return analiseBase;
    const comEnvio = aplicarEnvio(analiseBase, envio);
    return semOfertasImpossiveis(semRecusados(comEnvio, recusados));
  }, [analiseBase, recusados, envio]);
  const link = pedido.link ?? "";
  const dispositivo = useDispositivo();

  /* A loja do anúncio não tem cupom que preste, mas outra loja vende o MESMO
     produto de catálogo com cupom valendo para este preço. Nesse caso a troca
     vira a recomendação principal: é ela que põe dinheiro no bolso da pessoa.
     O anúncio original continua disponível, só que como segunda opção. */
  /* Loja sem nome e sem foto não aparece: não dá para o cliente conferir
     (26/09, Tomate W12: "Outra loja" R$ 124,99 sem conferência pela foto). */
  const alternativas: OutraLoja[] = (
    a?.outrasLojas && a.outrasLojas.length ? a.outrasLojas : a?.outraLoja ? [a.outraLoja] : []
  ).filter((o) => Boolean(o.vendedor) || Boolean(o.imagem));
  /* A troca vira a recomendação principal quando a melhor alternativa sai mais
     barata, ou quando a loja do anúncio não tem cupom e a outra tem. */
  /* UMA recomendação só, e ela é a mesma linha que leva o selo "Mais barato"
     na tabela (Weslei, 26/09: a tabela marcava uma loja e a recomendação
     outra). Candidatas: todas as lojas do mesmo produto, da busca e da tabela,
     com frete grátis (ou sem informação), com link ou endereço para gerar o
     link, e pelo menos R$ 0,50 abaixo do anúncio colado. */
  const precoColado = a?.preco ?? null;
  const nomesAlt = new Set(alternativas.map((o) => (o.vendedor ?? "").toLowerCase()));
  const refsBase = (a?.referencias ?? []).filter(
    (r) => r.final != null && !nomesAlt.has((r.vendedor ?? "").toLowerCase()),
  );
  /* Anúncio que o programa de afiliados recusa ("URL not allowed", erro 111)
     só tem o link da ficha do produto, igual ao do anúncio colado, e ele abre
     na oferta principal (Advocate, 26/09). A loja fica na tabela com esse
     link e o aviso de escolher a loja em "Outras opções de compra", mas NÃO
     vira recomendação: todo botão leva o link de afiliado do Weslei e a
     recomendação é a mais barata com link próprio (Weslei, 26/09). */
  /* Economia sempre contra o preço do anúncio colado que a tela mostra (até
     a 1.106.0 a da API podia vir de outro preço: Advocate, R$ 25 em vez de
     R$ 2,91). */
  const ganhoReal = (final: number | null | undefined, ganho?: number | null) =>
    precoColado != null && final != null
      ? Math.round((precoColado - final) * 100) / 100
      : (ganho ?? null);
  const destinoDaLoja = (lk: string | null | undefined, semAfiliado?: boolean | null) => {
    const l = lk || (semAfiliado ? link || null : null);
    return { link: l, mesmaPagina: Boolean(semAfiliado || (l && l === link)) };
  };
  /* Total que o cliente paga: produto + frete para o CEP (quando simulado).
     Frete pago sem valor: null (não dá para afirmar o total). */
  /* Internacional sem os tributos lidos: custo desconhecido (null), nunca
     "mais barata" (01/11, Switch 2: R$ 2.906 + R$ 2.498 de impostos). */
  const totalDaLoja = (o: {
    final?: number | null;
    freteGratis?: boolean | null;
    custoFrete?: number | null;
    internacional?: boolean | null;
    tributosEstimados?: number | null;
  }) => custoTotalDaOferta(o);
  /* Colado internacional sem tributos lidos: o custo final dele não é
     conhecido, então não há economia a afirmar contra ele; a recomendação
     é a melhor loja NACIONAL de custo confirmado. */
  const coladoIncompleto = custoIncompleto({
    internacional: a?.internacional ?? null,
    tributosEstimados: a?.tributosEstimados ?? null,
  });
  const totalColado =
    precoColado == null || coladoIncompleto
      ? null
      : a?.freteGratis === false && (a?.custoFrete == null || a.custoFrete <= 0)
        ? null
        : a?.freteGratis === false && a?.custoFrete != null && a.custoFrete > 0
          ? Math.round(
              (precoColado + a.custoFrete + (tributosValidos(a?.tributosEstimados) ?? 0)) * 100,
            ) / 100
          : Math.round((precoColado + (tributosValidos(a?.tributosEstimados) ?? 0)) * 100) / 100;
  /* Custo de cada linha da tabela (as mesmas de linhasLojas) para o cliente:
     produto + frete conhecido. Base do aviso "preço muito abaixo" e da régua
     de recomendação segura (18/10). */
  const precosDaTabela = [
    totalColado,
    ...alternativas
      .filter((o) => !destinoDaLoja(o.link, o.semAfiliado || o.mesmaPagina).mesmaPagina)
      .map((o) => totalDaLoja(o)),
    ...refsBase
      .filter((r) => !destinoDaLoja(r.link, r.semAfiliado).mesmaPagina)
      .map((r) => totalDaLoja(r)),
  ].filter((p): p is number => p != null);
  const candidatas = [
    ...alternativas.map((o, i) => ({
      o: {
        ...o,
        ganho: ganhoReal(o.final, o.ganho),
        finalAtual: precoColado ?? o.finalAtual ?? null,
        ...destinoDaLoja(o.link, o.semAfiliado || o.mesmaPagina),
      },
      chave: `alt-${i}`,
    })),
    ...refsBase.map((r, i) => ({
      chave: `ref-${i}`,
      o: {
        vendedor: r.vendedor,
        preco: r.preco,
        final: r.final,
        ganho:
          precoColado != null && r.final != null
            ? Math.round((precoColado - r.final) * 100) / 100
            : null,
        finalAtual: precoColado,
        ...destinoDaLoja(r.link, r.semAfiliado),
        url: r.url ?? null,
        imagem: r.imagem ?? null,
        freteGratis: r.freteGratis ?? null,
        custoFrete: r.custoFrete ?? null,
        mesmaLoja: r.mesmaLoja ?? null,
        lojaOficial: r.lojaOficial ?? null,
        mercadoLider: r.mercadoLider ?? null,
        avaliacoes: r.avaliacoes ?? null,
        internacional: r.internacional ?? null,
        paisOrigem: r.paisOrigem ?? null,
        tributosEstimados: r.tributosEstimados ?? null,
        /* Pela lista oficial da ficha (modo servidor, 19/10) é o mesmo produto
           da mesma página de catálogo, sem conferência pela foto. */
        verificadoIA: !a?.modoServidor,
        achadoNaBusca: !a?.modoServidor,
        motivo: "mais_barata",
      } as OutraLoja,
    })),
  ]
    /* MELHOR ESCOLHA PELO TOTAL (Weslei, 02/10: "use a melhor escolha para o
       cliente"): com o frete para o CEP conhecido, compara produto + frete
       (geladeira: R$ 4.699,99 + R$ 33 = R$ 4.732,99 contra R$ 5.051,58 com
       frete grátis). Frete pago SEM valor conhecido continua fora. */
    .map((c) => {
      const t = totalDaLoja(c.o);
      if (coladoIncompleto) return { ...c, o: { ...c.o, ganho: null } };
      return t != null && totalColado != null
        ? { ...c, o: { ...c.o, ganho: Math.round((totalColado - t) * 100) / 100 } }
        : c;
    })
    .filter(
      (c) =>
        c.o.final != null &&
        totalDaLoja(c.o) != null &&
        !c.o.mesmaPagina &&
        Boolean(c.o.link || c.o.url) &&
        (coladoIncompleto
          ? c.o.internacional !== true
          : totalColado == null
            ? (c.o.ganho ?? 0) > 0
            : (totalDaLoja(c.o) as number) <= totalColado - 0.5) &&
        /* SEGURANÇA DE QUEM COMPRA (Weslei, 18/10): nota baixa nunca; preço
           muito abaixo das outras lojas só com o link de afiliado já gerado
           e boa avaliação. Continua na tabela, com o aviso. */
        seguraParaRecomendar(
          {
            preco: totalDaLoja(c.o),
            link: c.o.link,
            avaliacoes: c.o.avaliacoes,
            lojaOficial: c.o.lojaOficial,
          },
          precosDaTabela,
        ),
    )
    /* Mesmo total (diferença menor que R$ 0,50): a loja oficial vem primeiro. */
    .sort((x, y) => {
      const d = (totalDaLoja(x.o) ?? 0) - (totalDaLoja(y.o) ?? 0);
      if (Math.abs(d) >= 0.5) return d;
      return (y.o.lojaOficial === true ? 1 : 0) - (x.o.lojaOficial === true ? 1 : 0) || d;
    });
  const recomendada = candidatas[0] ?? null;
  const trocar = recomendada != null;
  /* Loja com preço menor que ficou fora da recomendação (preço muito abaixo
     sem avaliação, frete pago de valor desconhecido): a "Melhor opção" não
     diz "a mais barata" (19/10, ar-condicionado: R$ 1.199 na tabela). */
  const haMaisBarataNaoIndicada =
    precoColado != null &&
    [...alternativas, ...refsBase].some(
      (o) =>
        o.final != null &&
        o.final <= precoColado - 0.5 &&
        !destinoDaLoja(o.link, o.semAfiliado).mesmaPagina,
    );

  /* MELHOR ALTERNATIVA (Weslei, 28/09: conjunto Woven da loja oficial adidas,
     R$ 83 abaixo do anúncio colado, "a opção de melhor benefício para o
     cliente"). Não é o mesmo produto, então nunca vai para a tabela nem é
     chamado de igual: aparece em destaque, com o que muda, quando é MAIS
     BARATO que o melhor preço do mesmo produto, muito parecido (semelhança
     >= 85 ou a mesma foto) e sem frete pago. */
  const precoDoMesmo = (recomendada ? totalDaLoja(recomendada.o) : null) ?? totalColado ?? null;
  /* Mais barato porque vem MENOS (28/09: "Kit 10 cabides" x 30, "1un" x 3
     pipetas) ou serve para outra coisa não é alternativa: fica em Parecidos.
     Mesma lista da função muda_nao_e_alternativa do banco (vitrine). */
  /* Quantidade diferente vale pelo custo por unidade (Weslei, 28/09: "pode
     haver variação em quantidade, mas precisa analisar a semelhança e
     custo-benefício"); com 5 pontos a menos, para a mesma quantidade vir
     na frente quando o resto empata. */
  /* Parecido que o programa de afiliados recusou (semAfiliado) não aparece
     (pedido 525, 30/09: o de R$ 749 mostrava "R$ 205,00 a menos", mas o botão
     abria o anúncio colado de R$ 954). Sem link próprio, o preço dele não
     é alcançável pelo botão; nunca endereço sem afiliado. */
  /* O que muda vem também das FICHAS (02/10, pedido 550: "pode indicar outra
     capacidade" era Modelo BRE68AK, 477 L): a lista, a Melhor alternativa e o
     "Me ajude a escolher" usam o mesmo texto (mudaCompleta). */
  const parecidosComLink = (a?.parecidos ?? [])
    .filter((p) => p.semAfiliado !== true)
    .map((p) => ({ ...p, muda: mudaCompleta(p.muda, a?.detalhes, p.detalhes) }));
  const baseAlt = { preco: precoDoMesmo, titulo: a?.titulo };
  const notaAlt = (p: NonNullable<Analise["parecidos"]>[number]) =>
    notaDeAlternativa(p, a?.titulo) - (podeSerAlternativa(p, baseAlt).cb ? 5 : 0);
  const alternativa =
    precoDoMesmo == null
      ? null
      : ([...parecidosComLink]
          .filter(
            (p) =>
              p.freteGratis !== false &&
              /* Importado sem os tributos lidos não tem custo conhecido. */
              !custoIncompleto(p) &&
              /* Recomendação só com link de afiliado pronto ou gerado no clique. */
              (ehLinkDeAfiliado(p.link) || Boolean(p.url)) &&
              ((p.semelhanca ?? 0) >= 85 || p.mesmaFoto === true) &&
              podeSerAlternativa(p, baseAlt).ok &&
              /* Premissa (Weslei, 05/10): qualidade equivalente ou superior. */
              qualidadeAceita(qualidadeDoParecido(p, { titulo: a?.titulo, detalhes: a?.detalhes })),
          )
          .sort((x, y) => notaAlt(y) - notaAlt(x) || x.preco - y.preco)[0] ?? null);
  /* Parecido com a MESMA foto do anúncio colado: sinal de que a foto do
     anúncio mostra outro produto. */
  /* Variantes da mesma linha (armazenamento, cor, tamanho, voltagem) usam a
     MESMA foto oficial: não é sinal de foto trocada (28/09, iPhone 256 GB x
     1 TB). O aviso fica para diferença de produto (modelo, tecido...). */
  const soVariante = (m: string | null | undefined) =>
    /armazenamento|capacidade|mem[oó]ria|\b\d+\s?(gb|tb)\b|\bcor\b|tamanho|voltagem/i.test(m ?? "");
  const fotoDeOutro =
    (a?.parecidos ?? []).find(
      (p) => p.mesmaFoto === true && (p.semelhanca ?? 0) >= 90 && !soVariante(p.muda),
    ) ?? null;
  /* MENOR DIFERENÇA PRIMEIRO (Weslei, 28/09: "menor diferença sempre acima
     do mais gritante"; iPhone: a mesma versão em outra cor, +R$ 31, ficava
     abaixo das de 1 TB e 2 TB, +R$ 3-4 mil, por terem a mesma foto). Muito
     parecidos (semelhança >= 85) na frente; dentro de cada grupo, a menor
     diferença de preço para o anúncio colado. */
  /* Weslei, 28/09: "o foco está no mais semelhante com custo reduzido".
     1) muito parecidos (semelhança >= 85) na frente; 2) dentro deles, os MAIS
     BARATOS que o colado primeiro, do mais semelhante (nota: semelhança +
     título) para o menos; 3) depois os mais caros, da menor diferença de
     preço para a maior. */
  const ordenarParecidos = (lista: NonNullable<Analise["parecidos"]>) => {
    const base = a?.preco ?? 0;
    return [...lista].sort((x, y) => {
      const gx = (x.semelhanca ?? (x.mesmaFoto ? 90 : 0)) >= 85 ? 0 : 1;
      const gy = (y.semelhanca ?? (y.mesmaFoto ? 90 : 0)) >= 85 ? 0 : 1;
      if (gx !== gy) return gx - gy;
      const bx = x.preco < base ? 0 : 1;
      const by = y.preco < base ? 0 : 1;
      if (bx !== by) return bx - by;
      if (bx === 0) {
        const d = notaDeAlternativa(y, a?.titulo) - notaDeAlternativa(x, a?.titulo);
        if (Math.abs(d) >= 0.5) return d;
      }
      return Math.abs(x.preco - base) - Math.abs(y.preco - base);
    });
  };
  const parecidosSemAlternativa = ordenarParecidos(
    alternativa ? parecidosComLink.filter((p) => p !== alternativa) : parecidosComLink,
  );

  /* Quando a leitura falha, o "link" devolvido e o proprio endereco colado, e
     nao um link de afiliado gerado. Prometer comissao ali seria falso, e se a
     pessoa tiver colado o link de afiliado de outra pessoa a venda vai para
     ela. Nesse caso o botao nao aparece. */
  /* Leu o produto (título) ou tem link de afiliado: mostra o resultado. Só
     esconde quando nada foi lido (link de outra pessoa não vira botão). */
  const leituraFalhou = !(a?.lojaLida === true || !!a?.vendedor || !!a?.titulo || !!pedido.link);

  /* Sem link de afiliado nao existe botao de compra, mesmo que a leitura do
     produto tenha dado certo. Comprar por um endereco sem etiqueta entrega a
     venda de graca, e a frase sobre comissao viraria mentira. */
  const semLink = !link || !!a?.linkFalhou;

  /* HERÓI (Fase 2, decisão 1A): o veredito único da tela, da mesma regra do
     bot e do garimpo (decisaoDaTela, sobre as opções com link de afiliado).
     A vencedora é alternativa ?? melhorMesmo ?? primeira opção, a mesma do
     motivo. O herói só aparece com o total confirmado: sem total, a tela
     segue como antes (o total estimado nunca é coroado). */
  const decisaoHeroi = useMemo(() => {
    if (!a || leituraFalhou) return null;
    const opcoes = opcoesDaAnalise(
      a as unknown as Record<string, unknown>,
      semLink ? null : link,
    );
    if (!opcoes.length) return null;
    /* Mesma base da régua do bot (custosDoMesmoProduto da análise). */
    const decisao = decisaoDaTela(
      opcoes,
      null,
      custosDoMesmoProduto(a as unknown as Record<string, unknown>),
    );
    const vencedor = decisao.alternativa ?? decisao.melhorMesmo ?? opcoes[0] ?? null;
    return { decisao, vencedor };
  }, [a, leituraFalhou, link, semLink]);
  const vencedorHeroi = decisaoHeroi?.vencedor ?? null;
  const temHeroi = vencedorHeroi != null && totalDaOpcao(vencedorHeroi) != null;
  const linhaSegunda =
    temHeroi && decisaoHeroi
      ? linhaSegundaOpcao(
          vencedorHeroi as Opcao,
          decisaoHeroi.decisao.segundaOpcao,
          decisaoHeroi.decisao.segundaChegaDiasAntes,
          decisaoHeroi.decisao.motivoSegunda,
        )
      : null;

  /* Comparei e a loja do anúncio já é a melhor: ela vira o cartão principal
     ("Melhor opção"), com o botão do link, e as outras lojas aparecem abaixo
     em vermelho, com quanto sairia a mais em cada uma. */
  const nomesAlternativas = new Set(alternativas.map((o) => (o.vendedor ?? "").toLowerCase()));
  const referencias = (a?.referencias ?? []).filter(
    (r) => r.final != null && !nomesAlternativas.has((r.vendedor ?? "").toLowerCase()),
  );
  /* Regra do Weslei: SEMPRE existe uma "Melhor opção". Sem loja mais barata,
     é o próprio anúncio colado, com o link de afiliado dele. */
  const estaEAMelhor = !leituraFalhou && !trocar;

  /* Tabela de todas as lojas. Fica AO LADO do resultado (tela larga) ou logo
     abaixo do produto (celular): o cliente vê tudo sem rolar (Weslei, 25/09). */
  const linhasTodas: LinhaLoja[] = [
    ...(a?.preco != null
      ? [
          {
            chave: "colado",
            nome: a?.vendedor ?? "Anúncio colado",
            imagem: a?.imagem,
            final: a.preco,
            diferenca: 0,
            link: semLink ? null : link,
            url: semLink ? urlColada : null,
            colado: true,
            freteGratis: a?.freteGratis ?? null,
            custoFrete: a?.custoFrete ?? null,
            lojaOficial: a?.lojaOficial ?? null,
            avaliacoes: a?.avaliacoes ?? null,
            item: itemDoEndereco(urlColada),
            detalhes: a?.detalhes ?? null,
            precos: a?.precos ?? null,
            internacional: a?.internacional ?? null,
            paisOrigem: a?.paisOrigem ?? null,
            tributosEstimados: a?.tributosEstimados ?? null,
          },
        ]
      : []),
    ...alternativas.map((o, i) => ({
      chave: `alt-${i}`,
      nome: o.vendedor ?? "Outra loja",
      imagem: o.imagem,
      final: o.final,
      diferenca: (() => {
        const g = ganhoReal(o.final, o.ganho);
        return g != null ? -g : null;
      })(),
      freteGratis: o.freteGratis ?? null,
      custoFrete: o.custoFrete ?? null,
      mesmaLoja: o.mesmaLoja ?? null,
      lojaOficial: o.lojaOficial ?? null,
      mercadoLider: o.mercadoLider ?? null,
      avaliacoes: o.avaliacoes ?? null,
      item: itemDaOferta(o),
      detalhes: o.detalhes ?? a?.detalhes ?? null,
      detalhesDoColado: !o.detalhes,
      precos: o.precos ?? null,
      internacional: o.internacional ?? null,
      paisOrigem: o.paisOrigem ?? null,
      tributosEstimados: o.tributosEstimados ?? null,
      ...destinoDaLoja(o.link, o.semAfiliado || o.mesmaPagina),
      url: null,
    })),
    ...referencias.map((r, i) => ({
      chave: `ref-${i}`,
      nome: r.vendedor ?? "Outra loja",
      imagem: r.imagem,
      final: r.final,
      diferenca: r.diferenca,
      freteGratis: r.freteGratis ?? null,
      custoFrete: r.custoFrete ?? null,
      mesmaLoja: r.mesmaLoja ?? null,
      lojaOficial: r.lojaOficial ?? null,
      mercadoLider: r.mercadoLider ?? null,
      avaliacoes: r.avaliacoes ?? null,
      item: itemDaOferta(r),
      detalhes: r.detalhes ?? a?.detalhes ?? null,
      detalhesDoColado: !r.detalhes,
      precos: r.precos ?? null,
      internacional: r.internacional ?? null,
      paisOrigem: r.paisOrigem ?? null,
      tributosEstimados: r.tributosEstimados ?? null,
      ...destinoDaLoja(r.link, r.semAfiliado),
      url: r.url ?? null,
    })),
  ].map((l) => ({ ...l, titulo: a?.titulo ?? null }));
  /* Loja recusada pelo programa (semAfiliado/mesmaPagina) sai da tabela
     (02/10, geladeira: "CGDCHEABF36260 R$ 2.345" com o aviso "escolha em
     Outras opções", mas o link da ficha abre o perfil com só a Magalu de
     R$ 5.051). Preço que o botão não entrega não aparece. */
  const linhasLojas = linhasTodas.filter((l) => l.colado || !l.mesmaPagina);
  /* Tudo o que a comparação achou, para comparar lado a lado ou pedir ajuda
     para escolher (28/09). Só entra o que tem link de compra. */
  const opcoesEscolha: OpcaoEscolha[] = [
    ...linhasLojas.map((l) => ({
      chave: l.chave,
      tipo: (l.colado ? "colado" : "mesmo") as OpcaoEscolha["tipo"],
      titulo: a?.titulo ?? null,
      loja: l.colado ? (a?.vendedor ?? null) : l.nome,
      preco: l.final as number,
      imagem: l.imagem,
      freteGratis: l.freteGratis ?? null,
      custoFrete: l.custoFrete ?? null,
      lojaOficial: l.lojaOficial === true,
      link: l.link,
      url: l.url,
      detalhes: l.detalhes ?? null,
      detalhesDoColado: l.detalhesDoColado === true,
      muda: null,
      vantagem: null,
    })),
    ...parecidosComLink.slice(0, 8).map((p, i) => ({
      chave: `par-${i}`,
      tipo: "parecido" as const,
      titulo: p.titulo,
      loja: p.vendedor ?? null,
      preco: p.preco,
      imagem: p.imagem,
      freteGratis: p.freteGratis ?? null,
      custoFrete: p.custoFrete ?? null,
      lojaOficial: p.lojaOficial === true || p.daBuscaOficial === true,
      link: p.link ?? null,
      url: p.url ?? null,
      detalhes: p.detalhes ?? null,
      muda: p.muda ?? null,
      vantagem: p.vantagem ?? null,
    })),
  ].filter((o) => o.preco != null && Boolean(o.link || o.url));
  const mostraTabela =
    (a?.procurouOutra === true || alternativas.length > 0) &&
    !leituraFalhou &&
    linhasLojas.length >= 2;
  /* Com data limite e o anúncio colado fora do prazo: a loja do MESMO
     produto mais barata (pelo total) que chega a tempo, mesmo sendo mais
     cara que o colado (o cliente pediu a data). Só com link de afiliado. */
  const paraReceber =
    limitePrazo && filtroPrazo?.algumAtende && !filtroPrazo.coladoAtende && !recomendada
      ? (linhasLojas
          .filter((l) => !l.colado && ehLinkDeAfiliado(l.link))
          .map((l) => ({
            nome: l.nome,
            preco: l.final as number,
            freteGratis: l.freteGratis ?? null,
            custoFrete: l.custoFrete ?? null,
            total: totalDaLoja(l),
            link: l.link as string,
          }))
          .filter((x) => x.total != null)
          .sort((x, y) => (x.total as number) - (y.total as number))[0] ?? null)
      : null;
  /* Coluna da direita: lojas comparadas e/ou parecidos. */
  const temColuna = mostraTabela || (!leituraFalhou && parecidosComLink.length > 0);

  const coladoResumo: ColadoResumo = {
    titulo: a?.titulo ?? null,
    imagem: a?.imagem ?? null,
    preco: a?.preco ?? null,
    vendedor: a?.vendedor ?? null,
    freteGratis: a?.freteGratis ?? null,
    custoFrete: a?.custoFrete ?? null,
    detalhes: a?.detalhes ?? null,
  };
  /* COMPARAÇÃO DOS 3 MARKETPLACES (09/10): o Mercado Livre entra com a
     recomendação da tela (mesma conta da tabela) e o colado é a base da
     diferença (custo final só com o frete dos dois lados conhecido). */
  const coladoParaComparar: ColadoParaComparar = {
    titulo: a?.titulo ?? null,
    preco: precoColado,
    totalConfirmado:
      precoColado == null
        ? null
        : a?.freteGratis === true
          ? precoColado
          : a?.custoFrete != null && a.custoFrete > 0
            ? Math.round((precoColado + a.custoFrete) * 100) / 100
            : null,
  };
  const melhorMl: OfertaDoJogador | null = recomendada
    ? recomendada.o.final != null
      ? {
          jogador: "mercadolivre",
          titulo: a?.titulo ?? null,
          loja: recomendada.o.vendedor ?? null,
          preco: recomendada.o.final,
          freteGratis: recomendada.o.freteGratis ?? null,
          custoFrete: recomendada.o.custoFrete ?? null,
          notaFrete: null,
          prime: false,
          oficial: recomendada.o.lojaOficial === true,
          link:
            recomendada.o.link && !recomendada.o.semAfiliado && !recomendada.o.mesmaPagina
              ? recomendada.o.link
              : null,
          urlLoja: recomendada.o.url ?? null,
        }
      : null
    : precoColado != null
      ? {
          jogador: "mercadolivre",
          titulo: a?.titulo ?? null,
          loja: a?.vendedor ?? null,
          preco: precoColado,
          freteGratis: a?.freteGratis ?? null,
          custoFrete: a?.custoFrete ?? null,
          notaFrete: null,
          prime: false,
          oficial: a?.lojaOficial === true,
          link: semLink ? null : link,
          urlLoja: urlColada,
          ehColado: true,
        }
      : null;
  /* Sem link pronto no Mercado Livre: o botão gera o link de afiliado no
     clique (nunca endereço sem afiliado). */
  const gerarLinkMl = (url: string) => <VerNaLoja url={url} grande />;
  const precosMl = linhasLojas
    .map((l) => l.final)
    .filter((p): p is number => typeof p === "number" && p > 0);
  /* Barra fixa do celular: a mesma recomendação da tela, só com link de
     afiliado (sem link pronto, o botão gera o link no clique: regra nº 1). */
  const barra = recomendada
    ? {
        link: recomendada.o.link && !recomendada.o.semAfiliado ? recomendada.o.link : null,
        urlGerar:
          recomendada.o.link && !recomendada.o.semAfiliado ? null : (recomendada.o.url ?? null),
        preco: recomendada.o.final,
        freteGratis: recomendada.o.freteGratis ?? null,
        custoFrete: recomendada.o.custoFrete ?? null,
      }
    : estaEAMelhor
      ? {
          link: semLink ? null : link,
          urlGerar: semLink ? (urlColada ?? null) : null,
          preco: a?.preco ?? null,
          freteGratis: a?.freteGratis ?? null,
          custoFrete: a?.custoFrete ?? null,
        }
      : null;

  /* Avaliações lidas na página de cada anúncio (10/10): completam a nota
     que a comparação leu e abrem o detalhamento. */
  const avaliacoesPorItem = useAvaliacoesPorItens([
    ...linhasTodas.map((l) => l.item ?? null),
    ...(a?.parecidos ?? []).map((p) => itemDaOferta(p)),
  ]);

  const filtro =
    !leituraFalhou && pedidoId != null ? (
      <FiltroPrazo
        limite={limitePrazo}
        mudar={setLimitePrazo}
        cep={cepPrazo}
        carregando={carregandoPrazo}
      />
    ) : null;
  /* Veredito da economia no topo (24/10): só com economia medida da
     recomendação contra o colado (nunca estimada). */
  const veredito =
    !leituraFalhou && recomendada && coladoIncompleto
      ? { o: recomendada.o, economia: null, comFrete: false }
      : !leituraFalhou && recomendada && recomendada.o.ganho != null && recomendada.o.ganho >= 0.5
        ? {
            o: recomendada.o,
            economia: recomendada.o.ganho,
            comFrete:
              precoColado != null &&
              recomendada.o.final != null &&
              Math.abs(recomendada.o.ganho - (precoColado - recomendada.o.final)) >= 0.01,
          }
        : null;

  /* UM CARTÃO DE DECISÃO (Weslei, 02/11): com o veredito do topo já
     trazendo o botão de compra, o cartão "Minha recomendação" de baixo não
     se repete. Sem nada mais na coluna da decisão, as lojas usam a largura. */
  const vereditoDireto =
    veredito != null &&
    ehLinkDeAfiliado(veredito.o.link) &&
    veredito.o.cupomId == null &&
    !veredito.o.cupomTitulo &&
    !veredito.o.mesmaPagina;
  const colunas = temColuna && !(vereditoDireto && !(alternativa && !leituraFalhou));

  /* Navegação soft (design de 10/10): seções deste resultado, na ordem da
     página. */
  const temAlternativas =
    parecidosSemAlternativa.length > 0 || (alternativa != null && !leituraFalhou);
  const secoes: Secao[] = [
    { id: "secao-resumo", nome: "Seu produto" },
    ...(mostraTabela && linhasLojas.length >= 2
      ? [{ id: "secao-lojas", nome: "Lojas", conta: linhasLojas.length }]
      : []),
    ...(temAlternativas
      ? [
          {
            id: "secao-alternativas",
            nome: "Alternativas",
            conta: parecidosSemAlternativa.length + (alternativa != null && !leituraFalhou ? 1 : 0),
          },
        ]
      : []),
    ...(!leituraFalhou && opcoesEscolha.length >= 2
      ? [{ id: "secao-duvidas", nome: "Dúvidas" }]
      : []),
    ...(a?.modoServidor ? [] : [{ id: "secao-marketplaces", nome: "3 marketplaces" }]),
  ];

  /* Same-product sellers (pasted listing included, chave "colado"): the
     marketplaces table and the details drawer of each card (08/11). */
  /* A tabela marca a vencedora do herói, quando ela está na tabela: o selo
     "Mais barato"/"Melhor opção" não pode coroar outra loja que o herói. */
  const chaveDoHeroi =
    temHeroi && vencedorHeroi
      ? (linhasLojas.find((l) => l.link != null && l.link === vencedorHeroi.link)?.chave ?? null)
      : null;
  const vendedoresMl: VendedorNaTabela[] = ordenarPorCustoTotal(linhasLojas)
    .filter((l) => l.final != null)
    .map((l) => ({
      chave: l.chave,
      loja: l.colado ? "Anúncio que você colou" : l.nome,
      preco: l.final as number,
      freteGratis: l.freteGratis ?? null,
      custoFrete: l.custoFrete ?? null,
      internacional: l.internacional ?? null,
      tributos: tributosValidos(l.tributosEstimados) ?? null,
      total: custoTotalDaOferta(l),
      link: l.link && ehLinkDeAfiliado(l.link) ? l.link : null,
      urlLoja: l.url,
      melhor: l.chave === (recomendada?.chave ?? "colado"),
    }));

  return (
    <ContextosDoResultado avaliacoes={avaliacoesPorItem} linkDoColado={semLink ? null : link}>
      {/* CEP: no PC na barra de seções; no celular logo acima dela (e sempre
          aqui quando não há barra). */}
      {seloCep && (
        <div className={"mt-2" + (secoes.length >= 2 ? " lg:hidden" : "")}>{seloCep}</div>
      )}
      <BarraDeSecoes secoes={secoes} inicio={seloCep} />
      {a?.modoServidor && (
        <p className="mt-3 rounded-2xl bg-[#f5f5f7] px-3.5 py-2.5 text-xs leading-relaxed text-secondary-ink dark:bg-white/5">
          Comparei as lojas que vendem este mesmo produto na lista oficial do catálogo, com o preço
          de agora. Parecidos e outros marketplaces ficam de fora desta vez.
        </p>
      )}
      {/* REENQUADRAMENTO (Weslei, 23/10: "visualização mais organizada"). No
          PC: o colado e o título em largura inteira; abaixo, a DECISÃO à
          esquerda (recomendação, fixa ao rolar quando cabe na tela) e as
          provas à direita (alternativa, lojas e parecidos); depois as ações
          (acompanhar, tirar a dúvida, compartilhar) e, no fim, os 3
          marketplaces. No celular, uma coluna na ordem de sempre. */}
      <div
        className={
          "relative mt-3 rounded-3xl bg-card p-4 shadow-[var(--shadow-card)] sm:p-5" +
          (temColuna
            ? " lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-x-6 xl:grid-cols-[minmax(0,7fr)_minmax(0,13fr)] xl:gap-x-8"
            : "")
        }
      >
        {barra && (
          <BarraFixa
            imagem={a?.imagem ?? null}
            titulo={semEntidades(a?.titulo) ?? null}
            link={barra.link}
            urlGerar={barra.urlGerar}
            preco={barra.preco}
            freteGratis={barra.freteGratis}
            custoFrete={barra.custoFrete}
          />
        )}
        {/* O PRODUTO QUE O CLIENTE COLOU x SUGESTÕES (Weslei, 23/10: "tem que
            ficar muito claro o que é o produto que o cliente colou e quais
            são as sugestões"): o colado num quadro cinza com o rótulo; tudo
            o que vem depois fica sob "Minhas sugestões". */}
        {/* HERÓI (Fase 2, 1A): a resposta primeiro — a melhor opção, com o
            total, o frete, o prazo, o motivo e um só botão de compra. Depois
            dele, a linha da segunda opção; a prova (tabela) vem abaixo. */}
        {temHeroi && vencedorHeroi && decisaoHeroi && (
          <CartaoHeroiMelhorOpcao
            vencedor={vencedorHeroi}
            segunda={decisaoHeroi.decisao.segundaOpcao}
            totalLojas={linhasLojas.length}
            motivo={decisaoHeroi.decisao.motivo}
            dispositivo={dispositivo}
            comparadoEm={pedido.comparado_em ?? null}
            tentar={tentar}
            vendedores={vendedoresMl}
          />
        )}
        {linhaSegunda && (
          <p className="mt-2 px-1.5 text-[13px] leading-relaxed text-secondary-ink lg:col-span-2">
            {linhaSegunda}
          </p>
        )}
        {/* PAINEL DE ENTRADA (24/10, "fim do espaço morto"): no PC, o colado
            à esquerda (40%) e o veredito da economia à direita (60%); no
            celular, um embaixo do outro. Sem economia medida, o colado ocupa
            a largura toda. Com o herói, o veredito da economia não aparece:
            ele é o segundo cartão candidato, que o herói substitui. */}
        <div
          className={
            "lg:col-span-2 lg:row-start-2" +
            (veredito && !temHeroi
              ? " lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-stretch lg:gap-4"
              : "")
          }
        >
          <section
            id="secao-resumo"
            aria-label="O produto que você colou"
            className="animate-cartao scroll-mt-36 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-[0_2px_8px_rgba(0,0,0,0.04)] dark:border-white/10 dark:bg-white/5 sm:p-4"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-secondary-ink">
                <Link2 className="size-3.5" aria-hidden="true" />O produto que você colou
              </p>
              {a?.titulo && (
                <CoracaoDesejo
                  compacto
                  produto={{
                    chave: urlColada ?? "",
                    titulo: semEntidades(a.titulo) ?? a.titulo,
                    preco: a.preco,
                    foto: a.imagem,
                    url: urlColada,
                    link: semLink ? null : link,
                  }}
                />
              )}
            </div>
            <div className="flex items-start gap-3 sm:gap-4">
              <Foto
                src={a?.imagem}
                nitida
                className="size-20 shrink-0 min-[390px]:size-28 rounded-2xl border border-border/70 bg-white p-1 transition-transform duration-300 hover:scale-105 motion-reduce:transition-none sm:size-32"
                ver={{
                  titulo: a?.titulo,
                  url: urlColada,
                  preco: a?.preco,
                  link: semLink ? null : link,
                  detalhes: a?.detalhes,
                  vendedores: vendedoresMl,
                  vendedorAtual: "colado",
                }}
              />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 break-words text-base font-semibold leading-snug">
                  {semEntidades(a?.titulo) ?? "Não consegui ler este anúncio agora"}
                </p>
                {/* Sem nome lido (ex.: o Mercado Livre pediu verificação):
                    diz a verdade e oferece refazer, sem inventar o produto. */}
                {!semEntidades(a?.titulo) && tentar && (
                  <button
                    type="button"
                    onClick={tentar}
                    className="mt-1 text-xs font-semibold text-[#0066cc] underline-offset-2 hover:underline"
                  >
                    Tentar de novo
                  </button>
                )}
                {a?.aviso && (
                  <p className="mt-0.5 text-xs font-semibold text-red-700 dark:text-red-400">
                    O anúncio informa: {a.aviso}
                  </p>
                )}
                {a?.preco != null && (
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
                    <span className="text-xl font-bold leading-none tracking-tight text-foreground min-[390px]:text-2xl">
                      {brl(a.preco)}
                    </span>
                    {a?.temCupom && <span className="text-xs text-secondary-ink">sem o cupom</span>}
                  </p>
                )}
                {textoDoPagamento(a?.preco, a?.precos) && (
                  <p className="mt-0.5 text-[11px] leading-snug text-secondary-ink">
                    {textoDoPagamento(a?.preco, a?.precos)}
                  </p>
                )}
                <SeloInternacional o={{ ...(a ?? {}), final: a?.preco ?? null }} className="mt-1" />
                {(a?.vendedor || a?.lojaOficial === true || a?.avaliacoes) && (
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-secondary-ink">
                    {a?.vendedor && (
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        Vendido por{" "}
                        <strong className="font-semibold text-foreground">{a.vendedor}</strong>
                      </span>
                    )}
                    {a?.lojaOficial === true && <SeloLojaOficial className="inline-flex" />}
                    <Avaliacoes
                      a={a?.avaliacoes}
                      de={{ url: urlColada }}
                      titulo={a?.titulo}
                      link={semLink ? null : link}
                      className="inline-flex"
                    />
                  </p>
                )}
              </div>
            </div>
            <LinkPronto link={semLink ? null : link} />
            {a?.internacional === true && (
              <Alerta titulo="Atenção ao custo final: este anúncio tem envio internacional.">
                {coladoIncompleto
                  ? "O preço mostrado não inclui o imposto de importação e o ICMS, cobrados no pagamento. Por isso a recomendação é uma loja que envia do Brasil, com o custo final confirmado."
                  : "Os tributos estimados já entram na conta do custo final desta comparação."}{" "}
                A entrega costuma demorar mais e o padrão de tomada pode ser do exterior.
              </Alerta>
            )}
            {a?.buscaFora?.leitura?.ia?.alertaOriginal ? (
              <Alerta titulo="Neste anúncio a foto e o texto não batem.">
                {a.buscaFora.leitura.ia.alertaOriginal} Confirme com o vendedor qual produto ele
                envia antes de comprar.
              </Alerta>
            ) : fotoDeOutro ? (
              /* A foto do anúncio colado é a mesma de OUTRO produto (conferida
               foto com foto): o cliente precisa saber antes de comprar (28/09,
               agasalho da SHOPMASP com a foto do conjunto Woven). */
              <div role="note" className="mt-2.5">
                <p className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200/80 dark:bg-amber-950/30 dark:text-amber-200 dark:ring-amber-500/30">
                  <TriangleAlert className="size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                  Foto igual à de outro produto
                </p>
                <p className="mt-1 text-[11px] leading-snug text-secondary-ink [overflow-wrap:anywhere]">
                  Outro produto: {semEntidades(fotoDeOutro.titulo)}
                  {fotoDeOutro.muda ? ` (muda: ${fotoDeOutro.muda})` : ""}. Confirme com o vendedor
                  qual produto ele envia antes de comprar.
                </p>
              </div>
            ) : null}
            <FichaEmGaveta detalhes={a?.detalhes} titulo={semEntidades(a?.titulo) ?? null} />
          </section>
          {/* Mobile shortcut to the recommendation (13/11 redesign). Only a
              measured saving; with the verdict card it already sits right below. */}
          {!veredito &&
            recomendada &&
            !vereditoDireto &&
            recomendada.o.ganho != null &&
            recomendada.o.ganho >= 0.5 && (
              <button
                type="button"
                onClick={() =>
                  document.getElementById("secao-recomendacao")?.scrollIntoView({
                    behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
                      ? "auto"
                      : "smooth",
                    block: "start",
                  })
                }
                className="mt-3 flex min-h-11 w-full items-center justify-center gap-1 rounded-full bg-success/10 px-4 text-center text-[13px] font-semibold text-success ring-1 ring-success/25 lg:hidden"
              >
                <span>
                  Economize <span className="tabular-nums">{brl(recomendada.o.ganho)}</span>{" "}
                  escolhendo a melhor loja abaixo ↓
                </span>
              </button>
            )}
          {veredito && !temHeroi && (
            <VereditoEconomia
              oferta={veredito.o}
              economia={veredito.economia}
              comFrete={veredito.comFrete}
              total={totalDaLoja(veredito.o)}
              dispositivo={dispositivo}
              precoBemAbaixo={precoMuitoAbaixo(totalDaLoja(veredito.o), precosDaTabela)}
              contraImportado={coladoIncompleto}
              titulo={a?.titulo ?? null}
              colado={coladoResumo}
              vendedores={vendedoresMl}
              vendedorAtual={recomendada?.chave ?? null}
            />
          )}
        </div>

        {!leituraFalhou && (
          <TituloSugestoes
            className="lg:col-span-2 lg:row-start-3"
            lojas={linhasLojas.filter((l) => !l.colado).length}
            parecidos={parecidosSemAlternativa.length + (alternativa != null ? 1 : 0)}
            economia={
              !veredito && recomendada && recomendada.o.ganho != null && recomendada.o.ganho >= 0.5
                ? {
                    valor: recomendada.o.ganho,
                    comFrete:
                      precoColado != null &&
                      recomendada.o.final != null &&
                      Math.abs(recomendada.o.ganho - (precoColado - recomendada.o.final)) >= 0.01,
                  }
                : null
            }
            comparou={a?.procurouOutra === true}
          />
        )}

        {/* Decisão e lojas num bloco próprio (24/10): a coluna fixa ao rolar
            para no fim das lojas, sem passar por cima das ações e dos 3
            marketplaces abaixo. */}
        <div
          className={
            colunas
              ? "lg:col-span-2 lg:row-start-4 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-x-6 xl:grid-cols-[minmax(0,7fr)_minmax(0,13fr)] xl:gap-x-8"
              : temColuna
                ? "lg:col-span-2 lg:row-start-4"
                : ""
          }
        >
          {/* DECISÃO: filtro de prazo, a recomendação e o botão. */}
          <div
            className={
              colunas
                ? "lg:col-start-1 lg:row-start-1 lg:self-start painel-fixo:sticky painel-fixo:top-[8.25rem] painel-fixo:-mx-2 painel-fixo:max-h-[calc(100dvh-9rem)] painel-fixo:overflow-y-auto painel-fixo:overscroll-contain painel-fixo:px-2 painel-fixo:pb-3 painel-fixo:[scrollbar-width:thin]"
                : ""
            }
          >
            {/* Só a melhor em destaque; todas as outras lojas estão na tabela.
              A recomendação vem primeiro na coluna (24/10). */}
            <div id="secao-recomendacao" className="scroll-mt-36">
              {(!temHeroi && recomendada && !vereditoDireto ? [recomendada.o] : []).map((oferta, i) => (
                <OutraLojaComCupom
                  key={`${oferta.vendedor ?? "loja"}-${i}`}
                  oferta={oferta}
                  dispositivo={dispositivo}
                  vendedorAqui={a?.vendedor ?? null}
                  cupomAqui={a?.temCupom ? (a?.cupom?.titulo ?? null) : null}
                  precoAqui={a?.preco ?? null}
                  titulo={a?.titulo ?? null}
                  principal={trocar && i === 0}
                  /* CTA PRINCIPAL ÚNICO (Weslei, 02/11): só a recomendação do
                     mesmo produto respira; a Melhor alternativa é secundária. */
                  semAnimacao={false}
                  compacto={i > 0}
                  lojaAquiTemCupom={a?.temCupom === true}
                  contraImportado={coladoIncompleto}
                  precoBemAbaixo={precoMuitoAbaixo(totalDaLoja(oferta), precosDaTabela)}
                  colado={coladoResumo}
                />
              ))}
            </div>
            {limitePrazo && filtroPrazo && (
              <AvisosDoPrazo
                limite={limitePrazo}
                r={filtroPrazo}
                melhorNoPrazo={
                  recomendada
                    ? {
                        nome: recomendada.o.vendedor ?? "outra loja",
                        total: totalDaLoja(recomendada.o),
                      }
                    : filtroPrazo.coladoAtende
                      ? { nome: "o anúncio que você colou", total: totalColado }
                      : paraReceber
                        ? { nome: paraReceber.nome, total: paraReceber.total }
                        : null
                }
                paraReceber={paraReceber}
              />
            )}
            {/* O anúncio colado, com o link de afiliado, está sempre na tabela de lojas. */}
            {!temHeroi && estaEAMelhor && !(filtroPrazo?.algumAtende && !filtroPrazo.coladoAtende) && (
              <MelhorOpcao
                vendedor={a?.vendedor ?? null}
                preco={a?.preco ?? null}
                link={semLink ? null : link}
                urlColada={urlColada}
                comparou={a?.procurouOutra === true}
                completando={completando}
                dispositivo={dispositivo}
                temCupom={a?.temCupom === true}
                /* -1: pedido de versão antiga, sem a lista de lojas. */
                comparadas={a?.referencias ? referencias.length : -1}
                olhados={a?.buscaFora?.leitura?.comPreco ?? null}
                conferidosIA={a?.buscaFora?.leitura?.ia?.conferidos ?? null}
                iaIndisponivel={a?.buscaFora?.leitura?.ia?.indisponivel === true}
                semAnimacao={false}
                precos={a?.precos ?? null}
                avaliacoes={a?.avaliacoes ?? null}
                ressalva={haMaisBarataNaoIndicada}
              />
            )}

            {!leituraFalhou && !semLink && !estaEAMelhor && !trocar && (
              <>
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-ml-blue py-3 text-center text-sm font-bold text-white transition hover:brightness-95"
                >
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  {textoDoBotao(dispositivo, "Comprar com segurança")}
                </a>
                <AvisoDoBotao d={dispositivo} />
              </>
            )}

            {/* Melhor alternativa logo abaixo da recomendação (24/10; antes no
              topo da coluna das lojas). */}
            {alternativa && !leituraFalhou && temColuna && !(temHeroi && vencedorHeroi?.link === alternativa.link) && (
              <div
                id={parecidosSemAlternativa.length ? undefined : "secao-alternativas"}
                className="mt-4 scroll-mt-36 empty:hidden"
              >
                <MelhorAlternativa
                  p={alternativa}
                  precoBase={precoDoMesmo}
                  cb={podeSerAlternativa(alternativa, baseAlt).cb}
                  dispositivo={dispositivo}
                  tituloColado={a?.titulo ?? null}
                  detalhesColado={a?.detalhes ?? null}
                  colado={coladoResumo}
                  pedidoId={pedidoId}
                />
              </div>
            )}

            {/* Data de entrega: refinador recolhido abaixo das recomendações. No
              celular ele vem depois das lojas (cópia abaixo da coluna). */}
            {filtro && <div className={colunas ? "hidden lg:block" : ""}>{filtro}</div>}
          </div>

          {temColuna && (
            <div
              className={
                colunas
                  ? "lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-5"
                  : "mt-4 lg:flex lg:flex-col lg:gap-5"
              }
            >
              {mostraTabela && (
                <div id="secao-lojas" className="scroll-mt-36 empty:hidden">
                  <TodasAsLojas
                    linhas={linhasLojas}
                    melhorChave={chaveDoHeroi ?? recomendada?.chave ?? (a?.preco != null ? "colado" : null)}
                    cep={a?.cepDestino ?? null}
                    colado={coladoResumo}
                  />
                </div>
              )}
              <div
                id={parecidosSemAlternativa.length ? "secao-alternativas" : undefined}
                className="scroll-mt-36 empty:hidden"
              >
                <Parecidos
                  lista={parecidosSemAlternativa}
                  tituloColado={a?.titulo}
                  precoColado={a?.preco}
                  precoMelhorMesmo={precoDoMesmo}
                  detalhesColado={a?.detalhes ?? null}
                  colado={coladoResumo}
                  pedidoId={pedidoId}
                />
              </div>
            </div>
          )}
          {colunas && filtro && <div className="lg:hidden">{filtro}</div>}
        </div>

        {/* FICOU EM DÚVIDA? (Fase 2: resposta, prova, alternativas, contexto,
            dúvida): o consultor e o lado a lado vêm antes dos marketplaces e
            das ações — a dúvida se resolve antes de rolar até o fim. */}
        {!leituraFalhou && (
          <div id="secao-duvidas" className="scroll-mt-36 lg:col-span-2 lg:row-start-5">
            <CompareEEscolha
              key={pedidoId ?? "sem-pedido"}
              opcoes={opcoesEscolha}
              padrao={
                recomendada?.chave ??
                (alternativa ? `par-${parecidosComLink.indexOf(alternativa)}` : null)
              }
              pedidoId={pedidoId}
              dispositivo={dispositivo}
            />
          </div>
        )}

        {/* Por fim, os 3 marketplaces lado a lado (Weslei, 09/10 e 10/10): em
          largura inteira no PC (abaixo de tudo); no celular, logo depois da
          análise do Mercado Livre. */}
        {!a?.modoServidor && (
          <div
            id="secao-marketplaces"
            className={"scroll-mt-36" + (temColuna ? " lg:col-span-2 lg:row-start-6" : "")}
          >
            <ComparacaoMarketplaces
              pedidoId={pedidoId}
              colado={coladoParaComparar}
              melhorMl={melhorMl}
              precosMl={precosMl}
              cep={a?.cepDestino ?? null}
              gerarLink={gerarLinkMl}
              chavePedido={chavePedido}
              vendedoresMl={vendedoresMl}
              dispositivo={dispositivo}
            />
          </div>
        )}

        {/* AÇÕES (Fase 2: por último, recolhidas): acompanhar o preço e
            compartilhar ficam depois da dúvida e dos marketplaces. */}
        <div
          className={
            temColuna
              ? "lg:col-span-2 lg:row-start-7 lg:mt-5 lg:border-t lg:border-border/60 lg:pt-2"
              : ""
          }
        >
          <div>
            {!leituraFalhou && pedidoId != null && !semLink && (
              <AcompanharPreco
                pedidoId={pedidoId}
                preco={a?.preco ?? null}
                urlProduto={urlColada}
              />
            )}

            {a?.temCupom === true && <CondicoesDoCupom analise={a} />}

            {/* Cenário 1A sem alternativa: a loja do anúncio tem cupom e eu comparei.
            Dizer isso é o que dá confiança para comprar aqui. */}
            {a?.temCupom === true && alternativas.length === 0 && (
              <p className="mt-2 text-xs leading-relaxed text-secondary-ink">
                {a.procurouOutra === true && !completando
                  ? "Comparei com as outras lojas que vendem este produto: esta, com o cupom, é a opção mais barata hoje."
                  : null}
              </p>
            )}

            {a?.temCupom && a.cupom?.id != null && !trocar && (
              <CodigoNaHora
                cupomId={a.cupom.id}
                destino={link}
                titulo={a.titulo}
                vendedor={a.vendedor}
                cupom={a.cupom}
              />
            )}

            {/* Achei loja mais barata, mas a pessoa pode preferir a loja que ela
            colou. Se essa loja tem cupom, o meu cupom continua disponível para
            ela, com o valor que fica com o desconto. */}
            {a?.temCupom && a.cupom?.id != null && trocar && !leituraFalhou && !semLink && (
              <div className="mt-4 rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-sm font-bold">
                  Prefere comprar {a.vendedor ? `na ${a.vendedor}` : "na loja do anúncio"}? A loja
                  tem cupom
                  {a.cupom.titulo ? ` de ${a.cupom.titulo}` : ""}.
                </p>
                {alternativas[0]?.finalAtual != null && a.preco != null && (
                  <p className="mt-1 text-xs tabular-nums text-secondary-ink">
                    Com o cupom, lá sai por {brl(alternativas[0].finalAtual)} (de {brl(a.preco)}).
                  </p>
                )}
                <CodigoNaHora
                  cupomId={a.cupom.id}
                  destino={link}
                  titulo={a.titulo}
                  vendedor={a.vendedor}
                  cupom={a.cupom}
                />
              </div>
            )}

            {!leituraFalhou &&
              !semLink &&
              (() => {
                const melhor = recomendada ? recomendada.o : null;
                const destino = melhor?.link ?? link;
                const texto = mensagemMelhorOpcao({
                  titulo: a?.titulo,
                  preco: melhor ? melhor.final : a?.preco,
                  precoOriginal: melhor ? a?.preco : null,
                  economia: melhor ? melhor.ganho : null,
                  comparadas: a?.referencias ? referencias.length : 0,
                  freteGratis: melhor ? melhor.freteGratis : a?.freteGratis,
                  link: destino,
                });
                return <BotoesCompartilhar texto={texto} link={destino} />;
              })()}

            {pedido.codigo && (
              <details className="abertura-nativa mt-2 text-xs text-secondary-ink">
                <summary className="inline-flex min-h-8 select-none items-center gap-1 rounded-md hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]">
                  O link não abriu no aplicativo?
                  <ChevronDown className="seta-abertura size-3.5" aria-hidden="true" />
                </summary>
                <p className="mt-1 leading-relaxed">
                  Busque este código no aplicativo. Não é cupom.
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded bg-card px-2 py-1.5 text-sm font-bold tracking-wide">
                    {pedido.codigo}
                  </code>
                  <button
                    type="button"
                    onClick={() => copiar(pedido.codigo as string, "codigo")}
                    className="shrink-0 rounded border border-ml-blue px-3 py-1.5 text-xs font-bold text-ml-blue"
                  >
                    {copiado === "codigo" ? "copiado" : "copiar"}
                  </button>
                </div>
              </details>
            )}

            {/* Sem leitura nao existe botao, e sem botao esta promessa nao pode ser
            feita: seria prometer comissao sobre um link que nao foi gerado. */}
            {/* Uma linha só: quase ninguém lê parágrafo (observado pelo Weslei, 24/09). */}
            {!leituraFalhou && !semLink && (
              <p className="mt-2 text-center text-[11px] text-secondary-ink lg:text-left">
                Comprando pelos botões daqui o preço é o mesmo, e eu recebo uma pequena comissão do
                programa de afiliados. Obrigado!
              </p>
            )}
          </div>
        </div>
      </div>
    </ContextosDoResultado>
  );
}

/* Aviso que o cliente precisa ler antes de comprar (foto de outro produto,
   foto e texto que não batem): ícone, frase curta em negrito e o detalhe. */
function Alerta({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div
      role="note"
      className="mt-3 flex gap-2.5 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="font-semibold">{titulo}</p>
        <p className="mt-0.5">{children}</p>
      </div>
    </div>
  );
}

/* Separa o produto colado do que eu sugiro (23/10): tudo abaixo deste título
   é sugestão, e cada cartão diz se é o mesmo produto ou um parecido. */
/* VEREDITO DA ECONOMIA (24/10): a manchete do resultado ao lado do colado.
   Compra direta só quando o botão da recomendação também é direto (link de
   afiliado pronto, sem cupom para copiar e sem "outras opções de compra");
   senão leva até a recomendação, que explica o passo. */
function VereditoEconomia({
  oferta,
  economia,
  comFrete,
  total,
  dispositivo,
  precoBemAbaixo = false,
  contraImportado = false,
  titulo = null,
  colado,
  vendedores = null,
  vendedorAtual = null,
}: {
  colado: ColadoResumo;
  vendedores?: VendedorNaTabela[] | null;
  vendedorAtual?: string | null;
  oferta: OutraLoja;
  /* Economia medida contra o colado; null quando não dá para afirmar
     (colado internacional sem os tributos lidos, 01/11). */
  economia: number | null;
  comFrete: boolean;
  total: number | null;
  dispositivo: Dispositivo;
  /* O mesmo aviso da recomendação (24/10): o topo nunca manda comprar sem ele. */
  precoBemAbaixo?: boolean;
  contraImportado?: boolean;
  titulo?: string | null;
}) {
  const direto =
    ehLinkDeAfiliado(oferta.link) &&
    oferta.cupomId == null &&
    !oferta.cupomTitulo &&
    !oferta.mesmaPagina;
  const preco = total ?? oferta.final;
  const [gaveta, setGaveta] = useState(false);
  const naGaveta: OfertaNaGaveta = {
    vendedor: oferta.vendedor ?? null,
    preco: oferta.final ?? null,
    freteGratis: oferta.freteGratis,
    custoFrete: oferta.custoFrete,
    detalhes: oferta.detalhes,
    lojaOficial: oferta.lojaOficial,
    mercadoLider: oferta.mercadoLider ?? null,
    avaliacoes: oferta.avaliacoes,
    internacional: oferta.internacional,
    link: oferta.link,
  };
  const irParaRecomendacao = () => {
    const reduzir = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById("secao-recomendacao")
      ?.scrollIntoView({ behavior: reduzir ? "auto" : "smooth", block: "start" });
  };
  /* VEREDITO EXECUTIVO (Weslei, 02/11): ao lado do "seu", a recomendação
     com quem vende, o preço, o frete em linha própria e o único botão de
     compra em destaque. Altura natural (nunca estica junto com os detalhes
     do colado: 02/11, quadro verde vazio na tela inteira). */
  return (
    <section
      aria-label="Minha recomendação"
      className="animate-cartao mt-3 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-[0_8px_30px_-12px_color-mix(in_oklab,var(--success)_45%,transparent)] dark:border-emerald-900/50 dark:from-emerald-950/30 dark:to-transparent sm:p-5 lg:mt-0"
    >
      <p className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-success">
        <span className="animate-fogo" aria-hidden="true">
          🔥
        </span>
        <BadgeCheck className="size-3.5" aria-hidden="true" /> Minha recomendação
      </p>
      {economia != null ? (
        <p className="mt-2 text-xl font-bold leading-snug tracking-tight text-foreground sm:text-2xl">
          <span className="animate-economia inline-block whitespace-nowrap text-success tabular-nums">
            {brl(economia)}
          </span>{" "}
          a menos {comFrete ? "no custo final, já com o frete" : "no mesmo produto"}
        </p>
      ) : (
        <p className="mt-1 text-lg font-bold leading-snug tracking-tight text-foreground sm:text-xl">
          {contraImportado ? "O mesmo produto, enviado do Brasil" : "O mesmo produto em outra loja"}
        </p>
      )}
      <div className="group mt-3 grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 rounded-xl bg-card p-2.5 shadow-[0_1px_3px_rgba(15,23,41,0.06)] transition duration-300 hover:-translate-y-0.5 hover:shadow-md motion-reduce:transition-none sm:grid-cols-[6rem_minmax(0,1fr)_auto]">
        <Foto
          src={oferta.imagem}
          nitida
          className="size-20 shrink-0 rounded-xl border border-border/60 bg-white object-contain p-1 transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none sm:size-24"
          ver={{
            titulo,
            item: itemDaOferta(oferta),
            url: oferta.url,
            preco: oferta.final,
            link: oferta.link,
            detalhes: oferta.detalhes,
            vendedores,
            vendedorAtual,
          }}
        />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-snug text-secondary-ink break-words">
            Vendido por{" "}
            <strong className="font-semibold text-foreground">
              {oferta.vendedor ?? "outra loja"}
            </strong>
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {oferta.lojaOficial === true && <SeloLojaOficial className="inline-flex" />}
            <Avaliacoes
              a={oferta.avaliacoes}
              de={oferta}
              link={oferta.link}
              compacto
              className="inline-flex"
            />
          </div>
        </div>
        <div className="col-span-2 flex items-baseline justify-between gap-2 tabular-nums sm:col-span-1 sm:block sm:text-right">
          <p className="text-base font-bold leading-tight text-foreground sm:text-lg">
            {brl(preco)}
          </p>
          <p className="text-[11px] text-secondary-ink">
            {oferta.freteGratis === true
              ? "frete grátis"
              : comFrete
                ? "já com o frete"
                : oferta.freteGratis === false
                  ? "frete à parte"
                  : ""}
          </p>
        </div>
      </div>
      {contraImportado && (
        <p className="mt-2 text-xs leading-snug text-secondary-ink">
          Sem imposto de importação no pagamento: o anúncio que você colou vem do exterior.
        </p>
      )}
      <SeloInternacional o={oferta} className="mt-2" />
      {precoBemAbaixo && (
        <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          Preço bem abaixo das outras lojas: confira o vendedor antes de comprar.
        </p>
      )}
      <div className="mt-3">
        {direto ? (
          <>
            <a
              href={oferta.link as string}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-1.5 rounded-full bg-[#0071e3] py-3.5 animate-botao-destaque text-center text-base font-bold text-white shadow-sm transition duration-200 hover:brightness-95 active:scale-[0.99] motion-reduce:transition-none"
            >
              <ShieldCheck className="size-4" aria-hidden="true" />
              {textoDoBotao(dispositivo, "Comprar com segurança")}
            </a>
            <AvisoDoBotao d={dispositivo} />
          </>
        ) : (
          <button
            type="button"
            onClick={irParaRecomendacao}
            className="w-full rounded-full border border-[#0071e3]/60 bg-white py-3 text-sm font-bold text-[#0058b0] transition-colors hover:bg-[#0071e3]/5 dark:bg-transparent"
          >
            Ver minha recomendação
          </button>
        )}
      </div>
      {oferta.url && (
        <div className="mt-2.5">
          <SinoAcompanhar url={oferta.url}>
            <span className="text-xs font-medium text-secondary-ink">
              Avise quando o preço cair
            </span>
          </SinoAcompanhar>
        </div>
      )}
      <AcoesDaOferta abrir={() => setGaveta(true)} className="mt-3 justify-center" />
      <GavetaDaOferta
        aberta={gaveta}
        aoMudar={setGaveta}
        oferta={naGaveta}
        colado={colado}
        vantagens={vantagensDaOferta(
          naGaveta,
          { preco: colado.preco, internacional: contraImportado || undefined },
          economia,
        )}
      />
    </section>
  );
}

function TituloSugestoes({
  className = "",
  lojas = 0,
  parecidos = 0,
  economia = null,
  comparou = false,
}: {
  className?: string;
  /* Outras lojas com o MESMO produto (sem o anúncio colado). */
  lojas?: number;
  /* Parecidos que aparecem (com a Melhor alternativa). */
  parecidos?: number;
  /* Economia da recomendação, contra o colado (com o frete quando ele entrou
     na conta). */
  economia?: { valor: number; comFrete: boolean } | null;
  comparou?: boolean;
}) {
  /* Resumo de uma linha com os números desta comparação (23/10): o cliente
     sabe o que vem antes de rolar. Só números medidos; sem eles, a frase
     de sempre. */
  const partes: string[] = [];
  if (lojas > 0)
    partes.push(`o mesmo produto em ${lojas} ${lojas === 1 ? "outra loja" : "outras lojas"}`);
  if (parecidos > 0) partes.push(`${parecidos} ${parecidos === 1 ? "parecido" : "parecidos"}`);
  return (
    <div className={"mt-6 " + className}>
      <h2 className="text-lg font-semibold tracking-tight sm:text-xl">Minhas sugestões</h2>
      {partes.length > 0 ? (
        <p className="mt-0.5 text-[13px] leading-snug text-secondary-ink">
          Achei {partes.join(" e ")}.
          {economia && (
            <>
              {" "}
              A melhor economia é de{" "}
              <strong className="font-semibold text-success tabular-nums">
                {brl(economia.valor)}
              </strong>{" "}
              {economia.comFrete ? "no custo final, já com o frete." : "no mesmo produto."}
            </>
          )}{" "}
          Cada sugestão diz se é o mesmo produto ou um parecido.
        </p>
      ) : (
        <p className="mt-0.5 text-[13px] leading-snug text-secondary-ink">
          {comparou
            ? "Comparei com outras lojas. Cada sugestão diz se é o mesmo produto ou um parecido."
            : "Cada sugestão diz se é o mesmo produto ou um parecido."}
        </p>
      )}
    </div>
  );
}

/* ---------------------------------------- a loja do anúncio é a melhor */

function MelhorOpcao({
  vendedor,
  preco,
  link,
  dispositivo,
  temCupom,
  comparadas,
  olhados,
  conferidosIA,
  iaIndisponivel,
  urlColada,
  comparou = true,
  completando = false,
  semAnimacao = false,
  precos = null,
  avaliacoes = null,
  ressalva = false,
}: {
  /* Há loja mais barata na tabela que não foi indicada (com o motivo nela). */
  ressalva?: boolean;
  semAnimacao?: boolean;
  /* Avaliação das pessoas do anúncio (10/10). */
  avaliacoes?: DadosAvaliacoes | null;
  vendedor: string | null;
  preco: number | null;
  /* Pix x parcelado do anúncio (02/10): "no Pix · ou R$ X em Nx". */
  precos?: Precos | null;
  link: string | null;
  urlColada?: string | null;
  comparou?: boolean;
  completando?: boolean;
  dispositivo: Dispositivo;
  temCupom: boolean;
  comparadas: number;
  olhados?: number | null;
  conferidosIA?: number | null;
  iaIndisponivel?: boolean;
}) {
  /* Nenhuma loja igual: diz quanto foi olhado, para ninguém achar que não
     procurei. Só números medidos no pedido; sem número, frase genérica. */
  const semIguais = iaIndisponivel
    ? `Olhei${olhados ? ` ${olhados}` : ""} anúncios parecidos: nenhum confirmado pela foto como este mesmo produto.`
    : olhados != null && olhados > 0
      ? `Olhei ${olhados} anúncios parecidos${conferidosIA ? ` e conferi ${conferidosIA} pela foto` : ""}: nenhum era este mesmo produto mais barato.`
      : "Não encontrei este mesmo produto mais barato em outra loja.";
  return (
    <div className="mt-3 rounded-2xl border border-success/40 bg-success/10 p-3.5">
      <span className="inline-flex items-center gap-1 rounded-full bg-success px-2.5 py-0.5 text-[11px] font-bold text-white">
        <Fogo /> Melhor opção
      </span>
      {/* Quem vende e as estrelas à esquerda; o preço grande à direita; a
          forma de pagamento em linha própria (23/10). */}
      <div className="mt-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-sm font-semibold [overflow-wrap:anywhere]">
            {vendedor ?? "Loja do anúncio"}
          </p>
          <Avaliacoes a={avaliacoes} de={{ url: urlColada }} link={link} className="flex" />
        </div>
        <p className="text-xl font-bold leading-tight tabular-nums">
          {preco != null ? (
            brl(preco)
          ) : (
            <span className="text-xs font-normal">preço no anúncio</span>
          )}
        </p>
      </div>
      <FormaDePagamento preco={preco} precos={precos} className="mt-0.5 text-[11px]" />
      <p className="mt-1 text-xs font-semibold">É o próprio anúncio que você colou.</p>
      {completando ? (
        <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-ml-blue">
          <LoaderCircle className="animate-giro-calmo size-3.5 shrink-0" aria-hidden="true" />
          Ainda procurando preço menor em outras lojas. A tela atualiza sozinha.
        </p>
      ) : (
        <p className="mt-1 text-xs text-success">
          {!comparou
            ? "Produto conferido, com compra segura pelo botão abaixo."
            : comparadas > 0 && ressalva
              ? `Comparei com ${comparadas} ${comparadas === 1 ? "outra loja" : "outras lojas"}: esta é a melhor opção com compra segura. Na tabela, o motivo de cada loja mais barata não ser indicada.`
              : comparadas > 0
                ? `Comparei com ${comparadas} ${comparadas === 1 ? "outra loja" : "outras lojas"}: esta é a mais barata${temCupom ? ", com o cupom" : ""}.`
                : comparadas === 0
                  ? semIguais
                  : `Comparei com as outras lojas: esta é a mais barata${temCupom ? ", com o cupom" : ""}.`}
        </p>
      )}
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className={
            (semAnimacao ? "" : "animate-botao-destaque ") +
            "mt-2 block w-full rounded-md bg-[#0071e3] py-2.5 text-center text-sm font-bold text-white transition-colors hover:brightness-95"
          }
        >
          <ShieldCheck className="mr-1.5 inline size-4 align-[-3px]" aria-hidden="true" />
          {textoDoBotao(dispositivo, "Comprar com segurança")}
        </a>
      ) : urlColada ? (
        <div className="mt-2">
          <VerNaLoja url={urlColada} grande />
        </div>
      ) : null}
      <AvisoDoBotao d={dispositivo} />
    </div>
  );
}

/* CARTÃO HERÓI DA MELHOR OPÇÃO (Fase 2, decisão 1A, 09/12/2026): a resposta
   da tela, no topo. Total grande, frete, prazo, motivo, selo de momento e UM
   SÓ botão primário de compra ("Comprar com segurança", sem nome de loja).
   A decisão vem de decisaoDaTela: vencedora = alternativa ?? melhorMesmo.
   O total só é chamado de "total" quando confirmado (totalDaOpcao); com o
   frete por confirmar, o cartão diz "total estimado". Sem total confirmado,
   o herói nem é exibido (a tela segue como antes). Identidade mantida: fundo
   #f5f5f7 da página, cartão branco rounded-3xl, azul #0071e3 nos links, verde
   de sucesso no selo e no botão, sem "IA" nos textos. */
function CartaoHeroiMelhorOpcao({
  vencedor,
  segunda = null,
  totalLojas = 0,
  motivo,
  dispositivo,
  comparadoEm = null,
  tentar = null,
  vendedores = null,
}: {
  vencedor: Opcao;
  segunda?: Opcao | null;
  totalLojas?: number;
  motivo: string | null;
  dispositivo: Dispositivo;
  comparadoEm?: string | null;
  tentar?: (() => void) | null | undefined;
  vendedores?: VendedorNaTabela[] | null;
}) {
  const total = totalDaOpcao(vencedor);
  /* ANCORAGEM (09/12, Weslei: tela de resultados): o total da segunda opção
     é o preço de referência visível — o total vencedor ganha sentido ao lado
     dele, e a diferença vira a economia que abre a tela. */
  const economiaHeroi = economiaDoHeroi(vencedor, segunda);
  const totalSegunda = economiaHeroi?.totalSegunda ?? null;
  const economia = economiaHeroi?.economia ?? null;
  const precoBotao = total ?? vencedor.preco;
  const hoje = obterHojeBrasilia();
  const dias = diasAtePrazo(vencedor.prazoAte ?? null, hoje);
  /* Frete por confirmar = total estimado (nunca "total" sem o frete). */
  const totalEstimado =
    vencedor.freteGratis !== true && vencedor.custoFrete == null;
  /* Selo de momento: sem série de histórico nesta tela, vereditoDoPreco
     devolve o estado "sem-dados" e o selo diz isso, em vez de sumir. */
  const momento = total != null ? vereditoDoPreco([], total) : null;
  return (
    <section
      aria-label="Melhor opção"
      className="animate-cartao scroll-mt-36 rounded-3xl bg-card p-4 shadow-[var(--shadow-card)] sm:p-5 lg:col-span-2 lg:row-start-1"
    >
      <span className="inline-flex items-center gap-1 rounded-full bg-success px-2.5 py-1 text-[11px] font-bold text-white">
        <Fogo /> Melhor escolha
      </span>
      {/* ECONOMIA EM PRIMEIRO (09/12, Weslei: tela de resultados): o ganho do
          usuário abre a tela, antes do preço e do produto. O mesmo número
          volta em dois enquadramentos — ganho ("você economiza") e perda
          ("lá, você paga a mais") — porque a aversão à perda pesa mais que o
          ganho na decisão. Sem segunda opção com total, não há economia a
          afirmar e o bloco some, sem inventar número. */}
      {economia != null && totalSegunda != null && (
        <div className="mt-3 rounded-2xl bg-success/10 px-3 py-2.5">
          <p className="text-[15px] font-extrabold leading-snug text-success">
            Você economiza {brl(economia)}
          </p>
          <p className="mt-0.5 text-[13px] leading-snug text-secondary-ink">
            Na segunda opção, o mesmo produto custa {brl(totalSegunda)} no
            total — {brl(economia)} a mais.
          </p>
        </div>
      )}
      <div className="mt-3 flex items-start gap-3 sm:gap-4">
        <Foto
          src={vencedor.imagem}
          nitida
          className="size-20 shrink-0 min-[390px]:size-24 rounded-2xl border border-border/70 bg-white p-1 sm:size-28"
          ver={{
            titulo: vencedor.titulo,
            preco: vencedor.preco,
            link: vencedor.link,
            detalhes: vencedor.detalhes,
            vendedores,
          }}
        />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 break-words text-base font-semibold leading-snug">
            {semEntidades(vencedor.titulo) ?? "Produto da comparação"}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-secondary-ink">
            {vencedor.loja && (
              <span className="min-w-0 [overflow-wrap:anywhere]">
                Vendido por{" "}
                <strong className="font-semibold text-foreground">{vencedor.loja}</strong>
              </span>
            )}
            {vencedor.lojaOficial && <SeloLojaOficial className="inline-flex" />}
            {vencedor.avaliacoes && (
              <span title={rotuloDasAvaliacoes(vencedor.avaliacoes)}>
                ★ {notaEscrita(vencedor.avaliacoes)} ({totalEscrito(vencedor.avaliacoes)})
              </span>
            )}
          </p>
          {vencedor.tipo === "parecido" && (
            <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[11px] leading-snug text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <strong>Não é idêntico ao anúncio que você colou.</strong>
              {vencedor.muda ? ` Muda: ${vencedor.muda}.` : ""}
            </p>
          )}
        </div>
      </div>
      <div className="mt-3">
        <p className="text-xs text-secondary-ink">
          {totalEstimado ? "Total estimado com frete" : "Total com frete"}
        </p>
        <p className="text-3xl font-extrabold leading-none tracking-tight tabular-nums">
          {total != null ? brl(total) : brl(vencedor.preco)}
          {/* ANCORAGEM: o preço de referência riscado ao lado do total, para
              o olho medir o ganho sem rolar a tela. */}
          {totalSegunda != null && (
            <span className="ml-2 align-middle text-lg font-semibold text-secondary-ink line-through">
              {brl(totalSegunda)}
            </span>
          )}
        </p>
        <p className="mt-1.5 text-[13px] leading-snug">
          {vencedor.freteGratis === true ? (
            <span className="font-semibold text-success">Frete grátis</span>
          ) : vencedor.freteGratis === false && vencedor.custoFrete != null ? (
            <>Frete {brl(vencedor.custoFrete)}</>
          ) : (
            "Frete a confirmar no anúncio"
          )}
          {dias != null && dias >= 0 && (
            <>
              {" · "}
              {dias === 0
                ? "Chega hoje"
                : dias === 1
                  ? "Chega em 1 dia"
                  : `Chega em ${dias} dias`}
              {vencedor.prazoAte ? ` (até ${dataBR(vencedor.prazoAte)})` : ""}
            </>
          )}
        </p>
      </div>
      {motivo && (
        <p className="mt-3 rounded-xl bg-[#f5f5f7] px-3 py-2.5 text-[13px] leading-relaxed text-[#424245] dark:bg-white/5 dark:text-white/80">
          {motivo}
        </p>
      )}
      {momento && (
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-snug text-secondary-ink">
          <span aria-hidden="true">{momento.tipo === "menor" ? "📉" : "🕐"}</span>
          <span
            className={
              momento.tipo === "menor"
                ? "font-semibold text-success"
                : momento.tipo === "alto" || momento.tipo === "inflado"
                  ? "font-semibold text-amber-700 dark:text-amber-300"
                  : undefined
            }
          >
            {momento.texto}
          </span>
        </p>
      )}
      {/* CTA (09/12, Weslei: "pense no CTA"): o botão carrega o benefício
          concreto — o preço que o usuário vai pagar e a economia — em vez do
          genérico "Comprar com segurança". A cor é o azul da identidade
          (#0071e3), não o verde de marketplace: o botão é do site, o link é
          do Weslei (Regra nº 1). Abaixo dele, as provas que tiram o medo de
          clicar (o que acontece depois do clique e para onde o link leva) e o
          caminho de quem ainda não está pronto para comprar (ver as outras
          lojas antes de decidir). */}
      <a
        href={vencedor.link}
        target="_blank"
        rel="noopener noreferrer"
        className="animate-botao-destaque mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-[#0071e3] py-3.5 text-center text-base font-bold text-white shadow-sm transition duration-200 hover:bg-[#0063c8] active:scale-[0.99] motion-reduce:transition-none"
      >
        <ShieldCheck className="size-4" aria-hidden="true" />
        {textoDoBotao(dispositivo, `Comprar por ${brl(precoBotao)}`)}
      </a>
      {economia != null && (
        <p className="mt-1.5 text-center text-xs font-semibold text-success">
          Você economiza {brl(economia)} em relação à segunda opção
        </p>
      )}
      <AvisoDoBotao d={dispositivo} />
      {/* CTA SECUNDÁRIO: quem ainda não está pronto para comprar compara
          antes de decidir — rola para a tabela de lojas, sem sair da tela.
          Só aparece quando há outra loja para ver. */}
      {totalLojas > 1 && (
        <a
          href="#secao-lojas"
          className="mt-2 flex w-full items-center justify-center rounded-full border border-border py-2.5 text-sm font-semibold text-[#0071e3] transition duration-200 hover:bg-white active:scale-[0.99]"
        >
          Ver as outras {totalLojas - 1} {totalLojas - 1 === 1 ? "loja" : "lojas"}
        </a>
      )}
      <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-xs text-secondary-ink">
        <span>Comparado {idadeTexto(comparadoEm)}</span>
        {tentar && (
          <>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={tentar}
              className="font-semibold text-[#0071e3] underline-offset-2 hover:underline"
            >
              Comparar de novo
            </button>
          </>
        )}
      </p>
    </section>
  );
}
/* "Ver na loja": o link de afiliado da loja só é criado quando o cliente pede,
   para ele conferir o preço lá com os próprios olhos. Nada é gerado sem clique. */
/* REGRA Nº 1 (Weslei, 10/10: "SEMPRE DEVE DEVOLVER O MEU LINK"): o botão
   sempre termina num link de afiliado. 1) link já conhecido deste anúncio:
   na hora, sem esperar a extensão; 2) o link gerado no clique; 3) sem ele em
   poucos segundos (extensão parada, pausada, no freio ou fila cheia), o link
   de afiliado da PÁGINA DO PRODUTO (link_de_reserva), que abre a oferta em
   destaque: o botão diz que o preço pode ser outro. Se o link desta loja sair
   depois, ele toma o lugar da reserva. */
/* Zero dead end (Weslei, 27/11): inside a comparison, when another store's
   link can't be produced and there is no product-page reserve, the button
   falls back to the affiliate link of the product the visitor pasted,
   clearly labeled as that product (never as this store's offer). */
const ContextoLinkDoColado = createContext<string | null>(null);

function ContextosDoResultado({
  avaliacoes,
  linkDoColado,
  children,
}: {
  avaliacoes: Parameters<typeof ContextoAvaliacoesPorItem.Provider>[0]["value"];
  linkDoColado: string | null;
  children: ReactNode;
}) {
  return (
    <ContextoLinkDoColado.Provider value={linkDoColado}>
      <ContextoAvaliacoesPorItem.Provider value={avaliacoes}>
        {children}
      </ContextoAvaliacoesPorItem.Provider>
    </ContextoLinkDoColado.Provider>
  );
}

export function VerNaLoja({
  url,
  grande = false,
  cartao = false,
  pilula = false,
  tabIndex,
  rotulo = "Comprar",
}: {
  url: string;
  /* Texto do botão pequeno (os grandes dizem "Comprar com segurança"). */
  rotulo?: string;
  grande?: boolean;
  /** Mesmo tamanho do botão dos cartões da vitrine. */
  cartao?: boolean;
  /** Pílula da barra fixa do celular. */
  pilula?: boolean;
  tabIndex?: number;
}) {
  const classeCartao =
    "inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#0071e3] py-1.5 text-xs font-bold text-white transition hover:brightness-95 active:scale-[0.98] disabled:opacity-60";
  const classePilula =
    "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#0071e3] px-4 text-center text-[13px] font-bold leading-tight text-white active:scale-[0.98] disabled:opacity-60";
  /* Botão pequeno (lista de lojas, parecidos, lado a lado): a mesma pílula
     "Comprar" das linhas com link pronto (23/10; antes "Abrir"). */
  const classePequena =
    "inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-full border px-3.5 text-xs font-bold transition";
  const [estado, setEstado] = useState<"parado" | "gerando" | "falhou">("parado");
  const [link, setLink] = useState<string | null>(null);
  const [reserva, setReserva] = useState<string | null>(null);
  const linkDoColado = useContext(ContextoLinkDoColado);
  const comTexto = grande || cartao || pilula;

  async function buscarReserva() {
    try {
      const { data } = await supabase.rpc("link_de_reserva" as never, { p_url: url } as never);
      const r = data as { link?: string | null; tipo?: string | null } | null;
      if (!r || !ehLinkDeAfiliado(r.link)) return;
      if (r.tipo === "anuncio") setLink(r.link.trim());
      else setReserva(r.link.trim());
    } catch {
      /* sem reserva: fica o "Tentar de novo" */
    }
  }

  async function gerar() {
    setEstado("gerando");
    let pediuReserva = false;
    const reservar = () => {
      if (pediuReserva) return;
      pediuReserva = true;
      void buscarReserva();
    };
    try {
      /* Endereço do ANÚNCIO da loja, não da ficha de catálogo: assim cada loja
         ganha o seu próprio link de afiliado (medido em 25/09). */
      const item =
        /item_id(?:%3A|:)(MLB)-?(\d{6,})/i.exec(url) ??
        /(?<!\/p)\/(MLB)-?(\d{9,})(?:[-_/?#]|$)/i.exec(url);
      const alvo = item ? `https://produto.mercadolivre.com.br/MLB-${item[2]}` : url;
      const { data: pedidoNovo, error } = await supabase.rpc(
        "pedir_link_da_loja" as never,
        { p_url: alvo } as never,
      );
      const resposta = pedidoNovo as {
        id?: number | null;
        chave?: string | null;
        link?: string | null;
      } | null;
      /* Link já gerado antes para este anúncio: na hora. */
      if (ehLinkDeAfiliado(resposta?.link)) {
        setLink(resposta.link.trim());
        return;
      }
      const id = resposta?.id ?? null;
      const chave = resposta?.chave ?? null;
      if (error || id == null || !chave) throw new Error("falhou");
      try {
        window.postMessage(
          { de: "cupons-afiliado-ml", tipo: "pedido-novo", id },
          window.location.origin,
        );
      } catch {
        /* sem extensão: o alarme cobre */
      }
      const inicio = Date.now();
      for (let volta = 0; volta < 45; volta++) {
        await new Promise((ok) => setTimeout(ok, volta < 10 ? 1200 : 2500));
        const { data } = await supabase.rpc(
          "ver_pedido" as never,
          { p_id: Number(id), p_chave: chave } as never,
        );
        const linha = (Array.isArray(data) ? data[0] : data) as {
          status?: string;
          link?: string | null;
        } | null;
        if (linha?.status === "pronto" && ehLinkDeAfiliado(linha.link)) {
          setLink(linha.link);
          return;
        }
        if (linha?.status === "falhou" || linha?.status === "pronto") break;
        /* Ninguém pegou o pedido em 6 s (extensão parada) ou já são 12 s: a
           reserva aparece enquanto o link desta loja não sai. */
        const passou = Date.now() - inicio;
        if ((linha?.status === "pendente" && passou > 6000) || passou > 12000) reservar();
      }
      reservar();
      setEstado("falhou");
    } catch {
      reservar();
      setEstado("falhou");
    }
  }

  if (link) {
    return (
      <a
        href={link}
        target="_blank"
        rel="noopener noreferrer sponsored"
        tabIndex={tabIndex}
        className={
          pilula
            ? classePilula
            : cartao
              ? classeCartao
              : grande
                ? "botao-seguro inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#0071e3] py-2.5 text-center text-sm font-bold text-white hover:brightness-95"
                : classePequena + " border-ml-blue/60 bg-card text-ml-blue hover:bg-ml-blue/5"
        }
      >
        {(pilula || grande || !comTexto) && (
          <ShieldCheck
            className={(pilula || grande ? "size-4" : "size-3.5") + " shrink-0"}
            aria-hidden="true"
          />
        )}
        {comTexto ? "Comprar com segurança ↗" : `${rotulo} ↗`}
      </a>
    );
  }
  if (reserva) {
    return (
      <span className={pilula ? "flex shrink-0 flex-col items-end" : "block"}>
        <a
          href={reserva}
          target="_blank"
          rel="noopener noreferrer sponsored"
          tabIndex={tabIndex}
          className={
            pilula
              ? classePilula
              : cartao
                ? classeCartao
                : grande
                  ? "botao-seguro inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#0071e3] py-2.5 text-center text-sm font-bold text-white hover:brightness-95"
                  : classePequena + " border-ml-blue bg-ml-blue text-white hover:brightness-110"
          }
        >
          {comTexto ? "Ver o produto com segurança ↗" : "Ver produto ↗"}
        </a>
        <span
          className={
            "mt-0.5 block text-[10px] leading-snug text-secondary-ink " +
            (pilula ? "text-right" : "")
          }
        >
          Abre a página do produto com a oferta em destaque: o preço pode ser diferente.
        </span>
      </span>
    );
  }
  if (estado === "falhou" && ehLinkDeAfiliado(linkDoColado))
    return (
      <span className={pilula ? "flex shrink-0 flex-col items-end" : "block"}>
        <a
          href={linkDoColado.trim()}
          target="_blank"
          rel="noopener noreferrer sponsored"
          tabIndex={tabIndex}
          className={
            pilula
              ? classePilula
              : cartao
                ? classeCartao
                : grande
                  ? "botao-seguro inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#0071e3] py-2.5 text-center text-sm font-bold text-white hover:brightness-95"
                  : classePequena + " border-ml-blue bg-ml-blue text-white hover:brightness-110"
          }
        >
          {comTexto ? "Ver o produto que você colou ↗" : "Ver o que você colou ↗"}
        </a>
        <span
          className={
            "mt-0.5 block text-[10px] leading-snug text-secondary-ink " +
            (pilula ? "text-right" : "")
          }
        >
          O link desta loja não saiu agora: abre o anúncio que você colou, com o preço dele.
        </span>
      </span>
    );
  return (
    <button
      type="button"
      onClick={() => void gerar()}
      disabled={estado === "gerando"}
      tabIndex={tabIndex}
      className={
        pilula
          ? classePilula
          : cartao
            ? classeCartao
            : grande
              ? "botao-seguro inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#0071e3] py-2.5 text-center text-sm font-bold text-white hover:brightness-95 disabled:opacity-60"
              : classePequena +
                " border-ml-blue/60 bg-card text-ml-blue hover:bg-ml-blue/5 disabled:opacity-60"
      }
    >
      {(pilula || grande || !comTexto) && (
        <ShieldCheck
          className={(pilula || grande ? "size-4" : "size-3.5") + " shrink-0"}
          aria-hidden="true"
        />
      )}
      {estado === "gerando"
        ? comTexto
          ? "Gerando seu link…"
          : "Gerando…"
        : estado === "falhou"
          ? "Tentar de novo"
          : comTexto
            ? "Comprar com segurança"
            : rotulo}
    </button>
  );
}

/* Outras lojas com o mesmo produto que NÃO compensam: em vermelho, com quanto
   sairia a mais. Mostrar isto é o que prova ao cliente que comparei. */
/* TODAS as lojas comparadas numa tabela zebrada (regra do Weslei): o
   anúncio colado, as mais baratas e as mais caras, cada uma com foto, preço,
   diferença e um botão que abre o anúncio com o link de afiliado dele. As
   lojas que já têm link pronto abrem direto; as outras geram o link no clique. */
type LinhaLoja = {
  chave: string;
  /* Envio internacional (01/11): lista oficial da ficha ou página do anúncio. */
  internacional?: boolean | null;
  paisOrigem?: string | null;
  /* Imposto de importação + ICMS lidos na página (Remessa Conforme). */
  tributosEstimados?: number | null;
  nome: string;
  /* Título do produto (é o mesmo em toda linha): nome da galeria de fotos. */
  titulo?: string | null;
  imagem: string | null | undefined;
  final: number | null;
  diferenca: number | null;
  link: string | null;
  url: string | null;
  colado?: boolean;
  /* true frete grátis, false frete pago, null/undefined não sei. */
  freteGratis?: boolean | null;
  /* Quanto custa o frete para o CEP do cliente (02/10), quando simulado. */
  custoFrete?: number | null;
  mesmaLoja?: boolean | null;
  lojaOficial?: boolean | null;
  mercadoLider?: "platinum" | "gold" | "silver" | null;
  /* Avaliação das pessoas lida no anúncio (10/10). */
  avaliacoes?: DadosAvaliacoes | null;
  /* Anúncio desta linha: abre o detalhamento das avaliações. */
  item?: string | null;
  /* Link abre a página geral do produto: escolher a loja em "Outras opções". */
  mesmaPagina?: boolean | null;
  /* Detalhes da página desta loja; sem eles, a ficha do anúncio colado
     (é o mesmo produto) com o aviso de onde veio. */
  detalhes?: Detalhes | null;
  detalhesDoColado?: boolean;
  precos?: Precos | null;
};

/* DETALHES DO PRODUTO (Weslei, 27/09): características, destaques e
   descrição do anúncio, fechados num botão para não poluir a tela. */
/* Como o preço mostrado se paga: "no Pix" e o parcelado, quando o anúncio
   informa. Sem a informação, nada é afirmado. */
function FormaDePagamento({
  preco,
  precos,
  className = "",
}: {
  preco: number | null | undefined;
  precos: Precos | null | undefined;
  className?: string;
}) {
  const t = textoDoPagamento(preco, precos);
  if (!t) return null;
  return (
    <span className={"block text-[10px] font-medium text-secondary-ink " + className}>{t}</span>
  );
}

function temDetalhes(d: Detalhes | null | undefined): d is Detalhes {
  return Boolean(
    d &&
    ((d.caracteristicas?.length ?? 0) > 0 || (d.destaques?.length ?? 0) > 0 || d.descricao?.trim()),
  );
}

function DetalhesDoProduto({
  detalhes,
  nota = "Informações copiadas do anúncio colado.",
  rotulo = "detalhes do produto",
  destacar = [],
}: {
  detalhes: Detalhes | null | undefined;
  nota?: string;
  rotulo?: string;
  destacar?: string[];
}) {
  if (!temDetalhes(detalhes)) return null;
  return (
    <Abertura
      className="mt-1.5"
      rotulo={`Ver ${rotulo}`}
      rotuloAberto={`Fechar ${rotulo}`}
      classeConteudo="pb-1 pt-0.5"
    >
      <PainelDetalhes detalhes={detalhes} nota={nota} destacar={destacar} />
    </Abertura>
  );
}

/* FICHA EM GAVETA (Weslei, 02/11): a ficha do anúncio colado abre numa
   gaveta lateral, sem esticar o cartão e sem quebrar a grade do topo. */
function FichaEmGaveta({
  detalhes,
  titulo,
}: {
  detalhes: Detalhes | null | undefined;
  titulo: string | null;
}) {
  const [aberta, setAberta] = useState(false);
  if (!temDetalhes(detalhes)) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-full text-xs font-semibold text-[#0066cc] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]"
      >
        Ver ficha técnica e descrição ↗
      </button>
      <Sheet open={aberta} onOpenChange={setAberta}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto overscroll-contain bg-[#f5f5f7] p-4 dark:bg-background sm:max-w-lg sm:p-6"
        >
          <SheetHeader className="pr-8 text-left">
            <SheetTitle className="text-base leading-snug">Ficha técnica</SheetTitle>
            <SheetDescription className="line-clamp-2 text-xs">
              {titulo ?? "Anúncio colado"}
            </SheetDescription>
          </SheetHeader>
          <PainelDetalhes detalhes={detalhes} nota="Informações copiadas do anúncio colado." />
        </SheetContent>
      </Sheet>
    </>
  );
}

/* GAVETA DA OFERTA (Weslei, 02/11: "a recomendação não abre detalhes...
   sem mostrar as vantagens, possibilidade de ver a ficha"; "é obrigatório
   ter a opção de comparar, não só de comprar"). Vantagens só com o que foi
   lido, o lado a lado com o seu e a ficha, sem esticar a página. */
type OfertaNaGaveta = OfertaComVantagens & {
  vendedor: string | null;
  custoFrete?: number | null | undefined;
  detalhes?: Detalhes | null | undefined;
  link?: string | null | undefined;
};

function GavetaDaOferta({
  aberta,
  aoMudar,
  oferta,
  colado,
  vantagens,
}: {
  aberta: boolean;
  aoMudar: (v: boolean) => void;
  oferta: OfertaNaGaveta;
  colado: ColadoResumo;
  vantagens: string[];
}) {
  const ficha = temDetalhes(oferta.detalhes) ? oferta.detalhes : colado.detalhes;
  return (
    <Sheet open={aberta} onOpenChange={aoMudar}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto overscroll-contain bg-[#f5f5f7] p-4 dark:bg-background sm:max-w-lg sm:p-6"
      >
        <SheetHeader className="pr-8 text-left">
          <SheetTitle className="text-base leading-snug">
            Vendido por {oferta.vendedor ?? "outra loja"}
          </SheetTitle>
          <SheetDescription className="text-xs tabular-nums">
            {brl(oferta.preco) ?? ""} · {textoFrete(oferta.freteGratis, oferta.custoFrete)}
          </SheetDescription>
        </SheetHeader>
        {vantagens.length > 0 && (
          <div className="mt-4 rounded-2xl bg-card p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-secondary-ink">
              Vantagens
            </p>
            <ul className="mt-2 space-y-1.5 text-sm">
              {vantagens.map((t) => (
                <li key={t} className="flex gap-2 leading-snug">
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{t}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-3 rounded-2xl bg-card p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-secondary-ink">
            Comparar com o seu
          </p>
          <CompararComOSeu
            colado={colado}
            outro={
              {
                preco: oferta.preco ?? 0,
                vendedor: oferta.vendedor,
                freteGratis: oferta.freteGratis ?? null,
                custoFrete: oferta.custoFrete ?? null,
                detalhes: ficha,
                muda: null,
              } as NonNullable<Analise["parecidos"]>[number]
            }
            abertoInicial
          />
        </div>
        {temDetalhes(ficha) && (
          <PainelDetalhes
            detalhes={ficha}
            nota={
              ficha === oferta.detalhes
                ? "Informações copiadas do anúncio desta loja."
                : "Mesmo produto: ficha copiada do anúncio que você colou."
            }
          />
        )}
        {oferta.link && ehLinkDeAfiliado(oferta.link) && (
          <a
            href={oferta.link}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-[#0071e3]/70 bg-card text-sm font-bold text-[#0058b0] hover:bg-[#0071e3]/5"
          >
            <ShieldCheck className="size-4" aria-hidden="true" /> Comprar com segurança
          </a>
        )}
      </SheetContent>
    </Sheet>
  );
}

/* Dois botões secundários (Ver detalhes / Comparar) que abrem a gaveta. */
function AcoesDaOferta({ abrir, className = "" }: { abrir: () => void; className?: string }) {
  const pilula =
    "inline-flex min-h-9 items-center justify-center gap-1 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]";
  return (
    <div className={"flex flex-wrap gap-2 " + className}>
      <button type="button" onClick={abrir} className={pilula}>
        Ver detalhes e vantagens
      </button>
      <button type="button" onClick={abrir} className={pilula}>
        Comparar com o seu
      </button>
    </div>
  );
}

/* Ficha do anúncio (23/10, "detalhes... profissional e bem completo"):
   destaques com ✓, características em lista de duas colunas quando há
   espaço (as que diferem do seu em amarelo, com a legenda), as 8 primeiras
   à vista e "Ver todas"; descrição com "Ler descrição completa". */
function PainelDetalhes({
  detalhes,
  nota,
  destacar = [],
}: {
  detalhes: Detalhes;
  nota: string;
  /* Características diferentes do anúncio colado (ficha x ficha), em amarelo. */
  destacar?: string[];
}) {
  const [todas, setTodas] = useState(false);
  const [descricaoToda, setDescricaoToda] = useState(false);
  const carac = detalhes.caracteristicas ?? [];
  const dest = detalhes.destaques ?? [];
  const descricao = detalhes.descricao?.trim() || "";
  const longa = descricao.length > 320;
  const LIMITE = 8;
  /* Só recolhe quando sobram pelo menos 3 (recolher 1 ou 2 não ajuda). */
  const recolhe = carac.length > LIMITE + 2;
  const visiveis =
    recolhe && !todas ? carac.filter((c, i) => i < LIMITE || destacar.includes(c.nome)) : carac;
  const titulo = "mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-secondary-ink";
  return (
    <div className="@container mt-1.5 space-y-3.5 rounded-2xl border border-border/70 bg-card p-3 text-left text-xs font-normal sm:p-3.5">
      {dest.length > 0 && (
        <div>
          <p className={titulo}>Destaques</p>
          <ul className="grid gap-1.5 @lg:grid-cols-2 @lg:gap-x-4">
            {dest.map((d, i) => (
              <li key={i} className="flex gap-1.5 leading-snug">
                <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{d}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {carac.length > 0 && (
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className={titulo}>
              Características <span className="tabular-nums">({carac.length})</span>
            </p>
            {destacar.length > 0 && (
              <p className="mb-1.5 inline-flex items-center gap-1.5 text-[11px] text-secondary-ink">
                <span
                  aria-hidden="true"
                  className="inline-block size-2.5 rounded-sm bg-amber-200 dark:bg-amber-700"
                />
                Diferente do seu
              </p>
            )}
          </div>
          <dl className="grid overflow-hidden rounded-xl border border-border/60 @lg:grid-cols-2">
            {visiveis.map((c, i) => (
              <div
                key={i}
                className={
                  "-mb-px flex gap-2 border-b border-border/60 px-2.5 py-1.5 @lg:odd:border-r " +
                  (destacar.includes(c.nome) ? "bg-amber-100 dark:bg-amber-900/40" : "")
                }
              >
                <dt className="w-2/5 shrink-0 font-medium text-secondary-ink [overflow-wrap:anywhere]">
                  {c.nome}
                </dt>
                <dd className="min-w-0 flex-1 [overflow-wrap:anywhere]">{c.valor}</dd>
              </div>
            ))}
          </dl>
          {recolhe && (
            <button
              type="button"
              onClick={() => setTodas((x) => !x)}
              aria-expanded={todas}
              className="mt-1.5 inline-flex min-h-8 items-center gap-1 rounded-md font-semibold text-ml-blue hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]"
            >
              {todas ? "Mostrar menos" : `Ver todas as ${carac.length} características`}
              <ChevronDown
                aria-hidden="true"
                className={
                  "size-3.5 transition-transform duration-300 motion-reduce:transition-none " +
                  (todas ? "rotate-180" : "")
                }
              />
            </button>
          )}
        </div>
      )}
      {descricao && (
        <div>
          <p className={titulo}>Descrição do anúncio</p>
          <p className="whitespace-pre-line leading-relaxed text-secondary-ink [overflow-wrap:anywhere]">
            {longa && !descricaoToda ? descricao.slice(0, 320).trimEnd() + "…" : descricao}
          </p>
          {longa && (
            <button
              type="button"
              onClick={() => setDescricaoToda((x) => !x)}
              aria-expanded={descricaoToda}
              className="mt-1 inline-flex min-h-8 items-center gap-1 rounded-md font-semibold text-ml-blue hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]"
            >
              {descricaoToda ? "Mostrar menos" : "Ler descrição completa"}
              <ChevronDown
                aria-hidden="true"
                className={
                  "size-3.5 transition-transform duration-300 motion-reduce:transition-none " +
                  (descricaoToda ? "rotate-180" : "")
                }
              />
            </button>
          )}
        </div>
      )}
      <p className="border-t border-border/60 pt-2 text-[10px] text-secondary-ink">{nota}</p>
    </div>
  );
}

/* Cartão da MELHOR ALTERNATIVA: não é o mesmo produto (diz o que muda), mas é
   mais barato, muito parecido e sem frete pago. Leva o foguinho e o botão
   animado: é a opção de maior benefício para o cliente (Weslei, 28/09). */
function MelhorAlternativa({
  p,
  precoBase,
  cb = null,
  dispositivo,
  tituloColado = null,
  detalhesColado = null,
  colado = null,
  pedidoId = null,
}: {
  tituloColado?: string | null;
  detalhesColado?: Detalhes | null;
  colado?: ColadoResumo | null;
  pedidoId?: number | null;
  cb?: CustoBeneficio | null;
  p: NonNullable<Analise["parecidos"]>[number];
  precoBase: number | null;
  dispositivo: Dispositivo;
}) {
  /* Economia contra o ANÚNCIO COLADO, só no produto (Weslei, 03/10: "a
     diferença é comparada com o original", ajuste global; antes era contra
     o total da melhor loja e misturava o frete: R$ 19,44 em vez de
     R$ 687,58). precoBase fica só como reserva. */
  /* CUSTO REAL (Weslei, 03/10: "o preço do frete deve ser descontado, para
     o cliente ter o custo real"): com o frete conhecido, compara produto +
     frete dos dois lados (mesma conta de totalDaLoja/totalDaOpcao). */
  const tColado = colado ? custoFinal(colado.preco, colado.freteGratis, colado.custoFrete) : null;
  const tAlt = custoFinal(p.preco, p.freteGratis ?? null, p.custoFrete ?? null);
  const comFrete =
    tColado != null &&
    tAlt != null &&
    ((colado?.freteGratis === false && (colado?.custoFrete ?? 0) > 0) ||
      (p.freteGratis === false && (p.custoFrete ?? 0) > 0));
  const base = comFrete ? tColado : (colado?.preco ?? precoBase);
  /* Different quantity (13/11): the saving is for the same quantity pasted. */
  const eq = diferencaNaMesmaQuantidade(
    { preco: colado?.preco ?? precoBase, titulo: tituloColado },
    p,
  );
  const menos = eq
    ? -eq.valor
    : base != null
      ? Math.round((base - (comFrete ? (tAlt as number) : p.preco)) * 100) / 100
      : null;
  const textoDoColado = [
    tituloColado ?? "",
    ...(detalhesColado?.caracteristicas ?? []).map((c) => c.valor),
  ].join(" ");
  /* Por que vale a pena (Weslei, 28/09): só o que foi conferido aparece. */
  const motivos: string[] = [];
  if (p.vantagem) motivos.push(`Mais completo: ${p.vantagem}`);
  else if (/\b(adicional|inclus[oa]|acompanha|brinde|a mais)\b/i.test(p.muda ?? ""))
    motivos.push("Mais completo");
  if (cb)
    motivos.push(
      `Custo-benefício: ${brl(cb.unitOutro)} ${rotuloDaUnidade(cb.tipo)} (você colou ${brl(cb.unitColado)})`,
    );
  if (p.freteGratis === true) motivos.push("Frete grátis");
  if (p.mesmaFoto) motivos.push("Mesma foto do anúncio que você colou");
  else if ((p.semelhanca ?? 0) >= 95) motivos.push(`${p.semelhanca}% parecido`);
  const oficial = p.lojaOficial === true || p.daBuscaOficial === true;
  if (oficial) motivos.push("Loja oficial da marca");
  /* MAIS INTUITIVO (Weslei, 03/10): o cartão se lê de cima para baixo: o que
     é, quanto economiza, o produto, por que vale, o que muda e o botão. */
  return (
    <div className="mt-3 rounded-3xl border border-success/30 bg-card p-4 shadow-[var(--shadow-card)] first:lg:mt-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex items-center gap-1 rounded-full bg-success px-2.5 py-0.5 text-xs font-bold text-white">
          <Fogo /> Melhor alternativa
        </span>
        <span className="text-xs text-secondary-ink">Parecido com o seu, por menos</span>
      </div>

      {menos != null && menos >= 0.5 && (
        <p className="mt-3 leading-tight">
          <span className="text-2xl font-bold tracking-tight text-success tabular-nums">
            {brl(menos)} a menos
          </span>
          <span className="block text-xs text-secondary-ink">
            {eq
              ? `na mesma quantidade (${rotuloDaQuantidade(eq.quantidade)}), comparado ao anúncio que você colou`
              : comFrete
                ? "no custo final, já com o frete dos dois, comparado ao anúncio que você colou"
                : "no produto, comparado ao anúncio que você colou"}
          </span>
        </p>
      )}

      <div className="mt-3 flex items-center gap-3 rounded-2xl bg-muted/50 p-3">
        <Foto
          src={p.imagem}
          className="size-16 shrink-0 rounded-xl bg-card object-contain"
          ver={{
            titulo: p.titulo,
            item: p.item,
            url: p.url,
            preco: p.preco,
            link: p.link,
            detalhes: p.detalhes,
          }}
        />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-snug">
            {semEntidades(p.titulo)}
          </p>
          <SeloInternacional o={{ ...p, final: p.preco }} className="mt-1" />
          {p.vendedor && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-secondary-ink">
              <span>
                Vendido por <strong className="text-foreground">{p.vendedor}</strong>
              </span>
              {oficial && <SeloLojaOficial className="inline-flex" />}
              {/* Um selo de confiança por loja (02/11: menos poluição). */}
              {!oficial && <SeloLider nivel={p.mercadoLider} className="inline-flex" />}
              <Avaliacoes
                a={p.avaliacoes}
                de={p}
                titulo={p.titulo}
                link={p.link}
                className="inline-flex"
              />
            </p>
          )}
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
            <span className="text-lg font-bold text-foreground">{brl(p.preco)}</span>
          </p>
          <FormaDePagamento preco={p.preco} precos={p.precos} className="text-[11px]" />
        </div>
      </div>

      {motivos.length > 0 && (
        <ul className="mt-3 grid gap-1 text-[13px]">
          {motivos.map((m) => (
            <li key={m} className="flex items-start gap-1.5">
              <span
                aria-hidden="true"
                className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-success/15 text-[10px] font-bold text-success"
              >
                ✓
              </span>
              <span>{m}</span>
            </li>
          ))}
        </ul>
      )}

      {/* À vista o aviso e as principais diferenças; o significado de cada
          uma, o lado a lado e as características em "Ver análise completa"
          (Weslei, 18/10: "mais detalhes sejam consultados"). */}
      {(() => {
        const doColado = { titulo: textoDoColado, detalhes: detalhesColado };
        const qualidade = qualidadeDoParecido(p, doColado);
        const desvantagens = [
          ...desvantagensDoParecido(p, doColado),
          ...(p.internacional === true
            ? [
                `Procedência: ${rotuloInternacional(p.paisOrigem).toLowerCase()}, com prazo maior e imposto de importação no pagamento`,
              ]
            : []),
        ];
        return (
          <>
            <div className="mt-3 rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
              <p className="font-bold">Não é idêntico ao anúncio que você colou.</p>
              <PrincipaisDiferencas
                linhas={diferencasParaCliente(p.muda, textoDoColado, detalhesColado)}
                qualidade={p.muda || p.qualidade ? qualidade : null}
                desvantagens={desvantagens}
              />
            </div>

            {p.link ? (
              <a
                href={p.link}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 block w-full rounded-full border-2 border-[#0071e3] bg-card py-2.5 text-center text-sm font-bold text-[#0058b0] transition-colors hover:bg-[#0071e3]/5"
              >
                <ShieldCheck className="mr-1.5 inline size-4 align-[-3px]" aria-hidden="true" />
                {textoDoBotao(dispositivo, `Comprar com segurança por ${brl(p.preco)}`)}
              </a>
            ) : p.url ? (
              <div className="mt-3">
                <VerNaLoja url={p.url} grande />
              </div>
            ) : null}
            {p.url && (
              <div className="mt-2">
                <SinoAcompanhar url={p.url} titulo={p.titulo ?? undefined}>
                  <span className="text-xs font-medium text-secondary-ink">
                    Avise quando o preço cair
                  </span>
                </SinoAcompanhar>
              </div>
            )}

            <AnaliseCompleta>
              {(p.muda || p.qualidade) && (
                <OQueMuda
                  muda={p.muda}
                  tituloColado={textoDoColado}
                  detalhesColado={detalhesColado}
                  detalhesOutro={p.detalhes}
                  qualidade={qualidade}
                  desvantagens={desvantagens}
                />
              )}
              {colado && <CompararComOSeu colado={colado} outro={p} abertoInicial />}
              <div className="mt-2">
                <DetalhesDoProduto
                  detalhes={p.detalhes}
                  rotulo="características"
                  destacar={compararFichas(detalhesColado, p.detalhes).diferentes}
                  nota={notaDaLoja(p.vendedor, detalhesColado, p.detalhes)}
                />
              </div>
              {pedidoId != null && p.item && <AvaliarIndicacao pedidoId={pedidoId} item={p.item} />}
            </AnaliseCompleta>
          </>
        );
      })()}
    </div>
  );
}

/* BARRA FIXA NO CELULAR (Weslei, 03/10: estilo Apple Store; embaixo desde a
   navegação soft de 10/10): ao rolar pelo resultado, uma barra de vidro com a
   foto, "Melhor opção", o melhor preço (frete em linha própria) e o botão com
   o link de afiliado. Some quando o resultado sai da tela. */
function BarraFixa({
  imagem,
  titulo,
  link,
  urlGerar,
  preco,
  freteGratis,
  custoFrete,
}: {
  imagem: string | null;
  titulo: string | null;
  link: string | null;
  /* Sem link pronto: o botão gera o link de afiliado no clique (regra nº 1). */
  urlGerar: string | null;
  preco: number | null;
  freteGratis: boolean | null;
  custoFrete: number | null;
}) {
  const marco = useRef<HTMLSpanElement | null>(null);
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    let quadro = 0;
    const medir = () => {
      quadro = 0;
      const caixa = marco.current?.parentElement?.getBoundingClientRect();
      setVisivel(Boolean(caixa && caixa.top < -120 && caixa.bottom > 160));
    };
    const aoRolar = () => {
      if (!quadro) quadro = requestAnimationFrame(medir);
    };
    window.addEventListener("scroll", aoRolar, { passive: true });
    window.addEventListener("resize", aoRolar);
    medir();
    return () => {
      window.removeEventListener("scroll", aoRolar);
      window.removeEventListener("resize", aoRolar);
      if (quadro) cancelAnimationFrame(quadro);
    };
  }, []);
  /* Com a barra embaixo, a navegação rápida (Início / topo) sobe junto
     (só no celular: a barra não existe a partir de sm). */
  useEffect(() => {
    const raiz = document.documentElement;
    const celular = window.matchMedia?.("(max-width: 639px)").matches;
    raiz.style.setProperty("--folga-compra", visivel && celular ? "140px" : "0px");
    /* As abas do celular descem enquanto a compra está na tela. */
    raiz.toggleAttribute("data-compra", Boolean(visivel && celular));
    return () => {
      raiz.style.setProperty("--folga-compra", "0px");
      raiz.removeAttribute("data-compra");
    };
  }, [visivel]);
  const frete =
    freteGratis === true
      ? "Frete grátis"
      : custoFrete != null && custoFrete > 0
        ? `Frete ${brl(custoFrete)}`
        : freteGratis === false
          ? "Sem frete grátis"
          : null;
  return (
    <>
      <span ref={marco} aria-hidden="true" className="absolute left-0 top-0 h-px w-px" />
      {/* NAVEGAÇÃO SOFT (design de 10/10): no celular, a compra fica numa
          barra de vidro EMBAIXO (o topo é do cabeçalho e da barra de seções). */}
      <div
        className={
          "fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2 transition-[transform,opacity] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none sm:hidden " +
          (visivel ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0")
        }
        aria-hidden={!visivel}
      >
        {/* Duas linhas (Weslei, 02/11 15h: "Comparar" encavalava no preço em
            360-440 px): em cima produto, preço e frete com a largura toda;
            embaixo Comparar e Comprar lado a lado, nunca por cima do preço. */}
        <div className="flex flex-col gap-2.5 rounded-[18px] border border-[#ececf0] vidro-barra px-3.5 py-3 shadow-[0_6px_24px_rgba(15,23,41,0.10)] dark:border-white/10">
          <div className="flex min-w-0 items-center gap-3">
            <Foto
              src={imagem}
              className="size-10 shrink-0 rounded-xl bg-muted object-contain"
              ver={{ titulo, url: urlGerar, preco, link }}
            />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[11px] font-semibold text-[#15803d]">Melhor opção</p>
              {preco != null ? (
                <p className="whitespace-nowrap text-base font-bold tabular-nums text-foreground">
                  {brl(preco)}
                </p>
              ) : (
                <p className="truncate text-[13px] font-semibold">{titulo ?? "Produto"}</p>
              )}
            </div>
            {frete && (
              <p className="shrink-0 text-right text-[11px] font-medium text-secondary-ink">
                {frete}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            {/* Leva à tabela "Compare com clareza" (sites e vendedores). */}
            <button
              type="button"
              tabIndex={visivel ? 0 : -1}
              onClick={() =>
                (
                  document.getElementById("secao-marketplaces") ??
                  document.getElementById("secao-lojas")
                )?.scrollIntoView({ block: "start" })
              }
              className="vidro-botao inline-flex h-11 shrink-0 items-center justify-center rounded-full border border-[#0071e3]/40 px-5 text-[13px] font-semibold text-[#0058b0] active:scale-[0.98]"
            >
              Comparar
            </button>
            {link ? (
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                tabIndex={visivel ? 0 : -1}
                className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#15803d] px-3.5 text-[13px] font-bold text-white active:scale-[0.98]"
              >
                <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
                {/* Abaixo de 380 px o texto longo quebraria em duas linhas. */}
                <span className="min-[380px]:hidden">Comprar</span>
                <span className="hidden min-[380px]:inline">Comprar com segurança</span>
              </a>
            ) : urlGerar ? (
              <span className="flex min-w-0 flex-1 [&_a]:w-full [&_a]:justify-center">
                <VerNaLoja url={urlGerar} pilula tabIndex={visivel ? 0 : -1} />
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}

/* Foguinho em movimento da melhor escolha (Weslei, 27/09). */
function Fogo() {
  return (
    <span className="animate-fogo" aria-hidden="true">
      🔥
    </span>
  );
}

/* Selo MercadoLíder da loja (lido na página do próprio anúncio). */
function SeloLider({
  nivel,
  className = "",
}: {
  nivel: string | null | undefined;
  className?: string;
}) {
  if (!nivel) return null;
  const nome =
    nivel === "platinum"
      ? "MercadoLíder Platinum"
      : nivel === "gold"
        ? "MercadoLíder Gold"
        : "MercadoLíder";
  return (
    <span
      className={
        "items-center gap-0.5 text-[10px] font-bold leading-tight text-success " + className
      }
    >
      <BadgeCheck className="inline size-3 align-[-2px]" aria-hidden="true" /> {nome}
    </span>
  );
}

/* Selo de loja oficial da marca, lido na página do anúncio ou na lista
   oficial de ofertas (official_store_id). */
function SeloLojaOficial({ className = "" }: { className?: string }) {
  return (
    <span
      className={
        "items-center gap-0.5 text-[10px] font-bold leading-tight text-ml-blue " + className
      }
    >
      <BadgeCheck className="inline size-3 align-[-2px]" aria-hidden="true" /> Loja oficial
    </span>
  );
}

function notaDaLoja(
  vendedor: string | null | undefined,
  colado: Detalhes | null | undefined,
  outro: Detalhes | null | undefined,
) {
  const base = `Informações copiadas do anúncio${vendedor ? ` de ${vendedor}` : " desta loja"}.`;
  return compararFichas(colado, outro).diferentes.length
    ? `${base} Em amarelo, o que é diferente do seu.`
    : base;
}

/* COMPARAR COM O SEU (Weslei, 03/10: "dê opção de comparar cada produto
   encontrado com o original, com a inteligência de resumir para o uso do
   cliente"): lado a lado o seu x este (preço, frete em linha própria, loja e
   as características que os dois informam, em amarelo o que muda) e um
   resumo em linguagem de quem compra. */
type ColadoResumo = {
  titulo: string | null;
  imagem: string | null;
  preco: number | null;
  vendedor: string | null;
  freteGratis: boolean | null;
  custoFrete: number | null;
  detalhes: Detalhes | null;
};

/** Produto + frete conhecido (mesma conta de totalDaOpcao): frete grátis
 *  ou não informado = só o produto; pago sem valor = não dá para saber. */
function custoFinal(
  preco: number | null | undefined,
  gratis: boolean | null | undefined,
  custo: number | null | undefined,
): number | null {
  if (preco == null) return null;
  if (gratis !== false) return preco;
  return custo != null && custo > 0 ? Math.round((preco + custo) * 100) / 100 : null;
}

function textoFrete(gratis: boolean | null | undefined, custo: number | null | undefined) {
  if (gratis === true) return "Frete grátis";
  if (custo != null && custo > 0) return `Frete ${brl(custo) ?? ""}`;
  if (gratis === false) return "Sem frete grátis";
  return "Não informado";
}

function CompararComOSeu({
  colado,
  outro,
  abertoInicial = false,
}: {
  colado: ColadoResumo;
  outro: NonNullable<Analise["parecidos"]>[number];
  abertoInicial?: boolean;
}) {
  const ab = useAbertura(abertoInicial);
  const textoDoColado = [
    colado.titulo ?? "",
    ...(colado.detalhes?.caracteristicas ?? []).map((c) => c.valor),
  ].join(" ");
  const linhas = diferencasParaCliente(outro.muda, textoDoColado, colado.detalhes);
  const diferenca =
    outro.diferenca ??
    (colado.preco != null ? Math.round((outro.preco - colado.preco) * 100) / 100 : null);
  const resumo = resumoParaCliente({
    diferenca,
    freteGratis: outro.freteGratis ?? null,
    custoFrete: outro.custoFrete ?? null,
    linhas,
  });
  const ficha = linhasLadoALado(colado.detalhes, outro.detalhes);
  const linha = (rotulo: string, seu: string, este: string, muda: boolean) => (
    <tr key={rotulo} className={muda ? "bg-amber-50 dark:bg-amber-950/30" : ""}>
      <th className="w-1/4 px-2 py-1.5 text-left align-top font-medium text-secondary-ink">
        {rotulo}
      </th>
      <td className="px-2 py-1.5 align-top [overflow-wrap:anywhere]">{seu}</td>
      <td className="px-2 py-1.5 align-top font-semibold [overflow-wrap:anywhere]">{este}</td>
    </tr>
  );
  return (
    <div className="mt-2">
      <BotaoAbertura
        a={ab}
        estilo="pilula"
        rotulo="Comparar com o seu"
        rotuloAberto="Fechar comparação"
      />
      <RegiaoAbertura a={ab}>
        <div className="mt-2 overflow-hidden rounded-2xl border border-border/70 bg-card text-xs">
          <p className="bg-success/10 px-3 py-2 leading-snug text-foreground">
            <strong>Em resumo:</strong> {resumo}
          </p>
          <table className="w-full table-fixed border-collapse">
            <thead>
              <tr className="text-[11px] text-secondary-ink">
                <th className="w-1/4 px-2 py-1.5" />
                <th className="px-2 py-1.5 text-left font-semibold">O seu</th>
                <th className="px-2 py-1.5 text-left font-semibold">Este</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {linha(
                "Preço",
                (colado.preco != null ? brl(colado.preco) : null) ?? "—",
                brl(outro.preco) ?? "—",
                colado.preco != null && Math.abs(outro.preco - colado.preco) >= 0.5,
              )}
              {linha(
                "Frete",
                textoFrete(colado.freteGratis, colado.custoFrete),
                textoFrete(outro.freteGratis, outro.custoFrete),
                textoFrete(colado.freteGratis, colado.custoFrete) !==
                  textoFrete(outro.freteGratis, outro.custoFrete),
              )}
              {(() => {
                const a = custoFinal(colado.preco, colado.freteGratis, colado.custoFrete);
                const b = custoFinal(
                  outro.preco,
                  outro.freteGratis ?? null,
                  outro.custoFrete ?? null,
                );
                const temFrete =
                  (colado.freteGratis === false && (colado.custoFrete ?? 0) > 0) ||
                  (outro.freteGratis === false && (outro.custoFrete ?? 0) > 0);
                return temFrete
                  ? linha(
                      "Custo final",
                      a != null ? (brl(a) ?? "—") : "—",
                      b != null ? (brl(b) ?? "—") : "—",
                      a != null && b != null && Math.abs(a - b) >= 0.5,
                    )
                  : null;
              })()}
              {linha("Loja", colado.vendedor ?? "—", outro.vendedor ?? "—", false)}
              {ficha.map((l) => linha(l.nome, l.seu, l.este, !l.igual))}
            </tbody>
          </table>
          <p className="px-3 py-1.5 text-[10px] text-secondary-ink">
            Pelas informações dos dois anúncios. Em amarelo, o que é diferente.
          </p>
        </div>
      </RegiaoAbertura>
    </div>
  );
}

/* O QUE MUDA PARA VOCÊ (Weslei, 02/10: "indicar como muda para o cliente,
   não somente a diferença técnica"). Cada linha: o campo, o seu (anúncio
   colado) → este, e o que isso significa na compra. */
type LinhaMuda = {
  campo: string | null;
  seu: string | null;
  este: string | null;
  significa: string | null;
  texto?: string;
};

function OQueMuda({
  muda,
  tituloColado,
  detalhesColado = null,
  detalhesOutro = null,
  extras = [],
  titulo = "O que muda para você",
  qualidade = null,
  desvantagens = [],
}: {
  muda: string | null | undefined;
  tituloColado: string | null | undefined;
  detalhesColado?: Detalhes | null;
  detalhesOutro?: Detalhes | null | undefined;
  extras?: LinhaMuda[];
  titulo?: string;
  qualidade?: Qualidade | null;
  desvantagens?: string[];
}) {
  const linhas: LinhaMuda[] = [
    ...diferencasParaCliente(muda, tituloColado, detalhesColado),
    ...extras,
  ];
  /* O que as duas fichas confirmam igual (marca, capacidade, voltagem...),
     sem repetir campo que está na lista do que muda. */
  const mudam = new Set(linhas.map((l) => (l.campo ?? "").toLowerCase()));
  const iguais = compararFichas(detalhesColado, detalhesOutro).iguais.filter(
    (i) => !mudam.has(i.campo.toLowerCase()),
  );
  if (!linhas.length && !qualidade && !desvantagens.length) return null;
  return (
    <div className="mt-2 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
      <p className="font-bold">{titulo}</p>
      {qualidade && (
        /* Premissa (05/10): qualidade vem antes do preço na decisão. */
        <p
          className={
            "mt-1 font-semibold leading-snug " +
            (qualidade.nivel === "inferior"
              ? "text-danger"
              : qualidade.nivel === "incerta"
                ? "text-amber-800 dark:text-amber-200"
                : "text-success")
          }
        >
          <span aria-hidden="true">
            {qualidade.nivel === "inferior" ? "⚠ " : qualidade.nivel === "incerta" ? "? " : "✓ "}
          </span>
          {textoDaQualidade(qualidade)}
        </p>
      )}
      {desvantagens.length > 0 && (
        /* Desvantagens (Weslei, 05/10): o que este tem pior ou a menos que o seu. */
        <div className="mt-1.5 rounded bg-red-50 px-2 py-1.5 text-red-900 dark:bg-red-950/40 dark:text-red-100">
          <p className="font-semibold">Desvantagens em relação ao seu:</p>
          <ul className="mt-0.5 space-y-0.5">
            {desvantagens.map((d, k) => (
              <li key={k} className="leading-snug">
                <span aria-hidden="true">✗ </span>
                {d}
              </li>
            ))}
          </ul>
        </div>
      )}
      {linhas.length > 0 && (
        <ul className="mt-1 divide-y divide-amber-200/70 dark:divide-amber-800/50">
          {linhas.map((l, k) => (
            <li key={k} className="py-1 first:pt-0 last:pb-0">
              {l.campo && (l.seu || l.este) ? (
                <p className="flex flex-wrap items-baseline gap-x-1.5 leading-snug">
                  <span className="font-semibold">{l.campo}:</span>
                  {l.seu && (
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="text-amber-800/80 dark:text-amber-200/70">o seu</span>{" "}
                      <strong>{l.seu}</strong>
                    </span>
                  )}
                  {l.este && (
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {l.seu && <span aria-hidden="true">→ </span>}
                      <span className="text-amber-800/80 dark:text-amber-200/70">este</span>{" "}
                      <strong>{l.este}</strong>
                    </span>
                  )}
                </p>
              ) : (
                <p className="leading-snug">
                  <span className="font-semibold">{l.texto ?? l.campo}</span>
                </p>
              )}
              {l.significa && (
                <p className="mt-0.5 leading-snug text-amber-900/90 dark:text-amber-200/90">
                  <span aria-hidden="true">↳ </span>
                  {l.significa}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {iguais.length > 0 && (
        <p className="mt-1.5 border-t border-amber-200/70 pt-1.5 leading-snug text-success dark:border-amber-800/50">
          <span aria-hidden="true">✓ </span>
          <strong>Igual ao seu:</strong>{" "}
          {iguais.map((i) => `${i.campo.toLowerCase()} ${i.valor}`).join(" · ")}
        </p>
      )}
    </div>
  );
}

/* PRINCIPAIS DIFERENÇAS (Weslei, 18/10: "deixem o usuário menos confuso com
   tanta informação. A ideia é mostrar as principais diferenças, mas que mais
   detalhes sejam consultados"). À vista: a qualidade em uma linha e até três
   diferenças em etiquetas ("Capacidade: 9.000 BTUs"); em vermelho as que são
   desvantagem. O que significa cada uma, o lado a lado e as características
   ficam em "Ver análise completa". Nada novo é calculado aqui: são as mesmas
   linhas de OQueMuda. */
const ROTULO_QUALIDADE: Record<Qualidade["nivel"], string> = {
  superior: "✓ Qualidade superior à do seu",
  equivalente: "✓ Qualidade equivalente à do seu",
  inferior: "⚠ Qualidade inferior à do seu",
  incerta: "? Qualidade não confirmada",
};

function PrincipaisDiferencas({
  linhas,
  qualidade = null,
  desvantagens = [],
  maximo = 3,
}: {
  linhas: LinhaMuda[];
  qualidade?: Qualidade | null;
  desvantagens?: string[];
  maximo?: number;
}) {
  const campoDe = (t: string) =>
    (t.split(":")[0] ?? t)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim()
      .split(" ")[0];
  const ruins = new Set(desvantagens.map(campoDe));
  type Etiqueta = { texto: string; dica: string; ruim: boolean };
  const doMuda = linhas
    .map((l) => {
      const texto = l.campo && l.este ? `${l.campo}: ${l.este}` : (l.texto ?? l.campo ?? "").trim();
      const dica = [l.seu ? `O seu: ${l.seu}` : null, l.significa].filter(Boolean).join(" · ");
      return texto ? { texto, dica, ruim: ruins.has(campoDe(l.campo ?? texto)) } : null;
    })
    .filter((x): x is Etiqueta => x != null);
  /* Desvantagem que não está no "muda" (piora vista nas fichas) também vira
     etiqueta vermelha, com o valor deste ("Potência: 1,23 W"). */
  const jaTem = new Set(doMuda.map((e) => campoDe(e.texto)));
  const soDesvantagem: Etiqueta[] = desvantagens
    .filter((d) => !jaTem.has(campoDe(d)))
    .map((d) => {
      const i = d.indexOf(":");
      const campo = i > 0 ? d.slice(0, i).trim() : "";
      const valor = i > 0 ? d.slice(i + 1).trim() : "";
      const este = valor.includes("→") ? (valor.split("→").pop() ?? "").trim() : valor;
      return { texto: campo && este ? `${campo}: ${este}` : d, dica: d, ruim: true };
    });
  /* As desvantagens vêm primeiro: são o que mais pesa na escolha. */
  const etiquetas = [
    ...doMuda.filter((e) => e.ruim),
    ...soDesvantagem,
    ...doMuda.filter((e) => !e.ruim),
  ];
  const vistas = etiquetas.slice(0, maximo);
  const resto = etiquetas.length - vistas.length;
  if (!qualidade && !vistas.length) return null;
  return (
    <div className="mt-2 space-y-1.5">
      {qualidade && (
        <p
          className={
            "text-xs font-semibold leading-snug " +
            (qualidade.nivel === "inferior"
              ? "text-danger"
              : qualidade.nivel === "incerta"
                ? "text-amber-800 dark:text-amber-200"
                : "text-success")
          }
        >
          {ROTULO_QUALIDADE[qualidade.nivel]}
        </p>
      )}
      {vistas.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label="Principais diferenças">
          {vistas.map((e) => (
            <li
              key={e.texto}
              title={e.dica || undefined}
              className={
                "max-w-full rounded-full px-2 py-0.5 text-[11px] font-medium leading-snug [overflow-wrap:anywhere] " +
                (e.ruim
                  ? "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200"
                  : "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100")
              }
            >
              {e.ruim && <span aria-hidden="true">✗ </span>}
              {e.texto}
            </li>
          ))}
          {resto > 0 && (
            <li className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-secondary-ink">
              +{resto}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/* "Ver análise completa": o que muda com o significado, desvantagens, lado
   a lado, características e "faz sentido para você?", tudo recolhido. */
function AnaliseCompleta({ children, acao = null }: { children: ReactNode; acao?: ReactNode }) {
  return (
    <Abertura
      className="mt-2.5"
      estilo="pilula"
      rotulo="Ver análise completa"
      rotuloAberto="Fechar análise"
      acao={acao}
      classeConteudo="pt-1"
    >
      {children}
    </Abertura>
  );
}

/* Parecidos: NAO e o mesmo produto (regra: parecido nunca aparece como
   igual). Tabela separada, âmbar (atenção), com o que muda em cada um. */
/* PREÇO POR UNIDADE: com quantidade diferente (kit de 30 x kit de 20, 500 ml
   x 1 L) o preço do anúncio engana; o que compara é o preço por unidade, por
   litro ou por kg. Só aparece quando os dois títulos trazem a medida. */
function precoPorMedida(preco: number, m: Medida) {
  if (m.tipo === "ml") return `${brl((preco / m.qtd) * 1000)} por litro`;
  if (m.tipo === "g") return `${brl((preco / m.qtd) * 1000)} por kg`;
  return `${brl(preco / m.qtd)} por unidade`;
}

/* PARECIDOS QUE VALEM A PENA (Fase 2, decisão 11A, 09/12/2026): só fica à
   vista o parecido muito parecido (semelhança 85+ ou mesma foto) ou sugerido
   na página do anúncio, MAIS BARATO NO TOTAL que a melhor opção do mesmo
   produto e com qualidade equivalente ou superior (veto de confiança). O
   resto vai para "ver todos os parecidos", recolhido. Sem o melhor total do
   mesmo produto, vale a regra antiga (semelhança/sugestão). Com teste em
   tests/layout-resultados.test.ts. */
export function parecidoValeAPena(
  p: NonNullable<Analise["parecidos"]>[number],
  precoMelhorMesmo: number | null | undefined,
  tituloColado?: string | null | undefined,
  detalhesColado?: Detalhes | null,
  precoColado?: number | null | undefined,
): boolean {
  const muitoParecido =
    (p.semelhanca ?? (p.mesmaFoto ? 90 : 0)) >= 85 || p.mesmaFoto === true;
  /* Sugestão da página do anúncio mais barata que o colado (Weslei, 03/10). */
  const sugeridoBarato =
    p.sugerido === true && precoColado != null && p.preco < precoColado;
  if (!muitoParecido && !sugeridoBarato) return false;
  if (precoMelhorMesmo != null) {
    const total = custoTotalDaOferta({
      final: p.preco,
      freteGratis: p.freteGratis ?? null,
      custoFrete: p.custoFrete ?? null,
      internacional: p.internacional ?? null,
      tributosEstimados: p.tributosEstimados ?? null,
    });
    /* Sem total confirmado não dá para afirmar que vale a pena. */
    if (total == null || total >= precoMelhorMesmo) return false;
  }
  return qualidadeAceita(
    qualidadeDoParecido(p, { titulo: tituloColado, detalhes: detalhesColado }),
  );
}

function Parecidos({
  lista,
  tituloColado,
  precoColado,
  detalhesColado = null,
  colado = null,
  pedidoId = null,
  precoMelhorMesmo = null,
}: {
  lista: Analise["parecidos"];
  tituloColado?: string | null | undefined;
  precoColado?: number | null | undefined;
  detalhesColado?: Detalhes | null;
  colado?: ColadoResumo | null;
  pedidoId?: number | null;
  /* Melhor total do mesmo produto (Fase 2): base do "vale a pena". */
  precoMelhorMesmo?: number | null;
}) {
  const [verTodos, setVerTodos] = useState(false);
  /* CARROSSEL NO CELULAR (Weslei, 03/10: estilo Apple): cartão ativo, para
     o seletor de fotos e o indicador em pílula. */
  const trilho = useRef<HTMLUListElement | null>(null);
  const [ativo, setAtivo] = useState(0);
  if (!lista || !lista.length) return null;
  /* Título e ficha do colado: decidem qual lado de "A x B" é o seu e entram
     no veto de confiança do parecido (precisam vir antes do `perto`). */
  const textoDoColado = [
    tituloColado ?? "",
    ...(detalhesColado?.caracteristicas ?? []).map((c) => c.valor),
  ].join(" ");
  /* ASSERTIVO (Weslei, 28/09) + VALE A PENA (Fase 2, 11A): à vista só o
     parecido que vale a pena (parecidoValeAPena); o resto fica recolhido em
     "ver todos os parecidos", mesmo quando nenhum passa (a seção não some: o
     botão mostra quantos ficaram escondidos). */
  const perto = (p: NonNullable<Analise["parecidos"]>[number]) =>
    parecidoValeAPena(p, precoMelhorMesmo, tituloColado, detalhesColado, precoColado);
  const escondidos = lista.filter((p) => !perto(p)).length;
  const mColado = medidaDoTitulo(tituloColado);
  /* Só mostra por unidade quando algum parecido tem quantidade diferente. */
  const medidas = lista.map((p) => medidaDoTitulo(p.titulo));
  const comparaMedida =
    mColado != null &&
    precoColado != null &&
    medidas.some((m) => m && m.tipo === mColado.tipo && m.qtd !== mColado.qtd);
  const visiveis = lista
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => verTodos || escondidos === 0 || perto(p));
  const irPara = (k: number) => {
    const li = trilho.current?.children[k] as HTMLElement | undefined;
    li?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };
  const aoRolar = () => {
    const el = trilho.current;
    const primeiro = el?.children[0] as HTMLElement | undefined;
    if (!el || !primeiro) return;
    const passo = primeiro.offsetWidth + 12;
    setAtivo(Math.min(visiveis.length - 1, Math.max(0, Math.round(el.scrollLeft / passo))));
  };
  return (
    <div className="mt-3 rounded-3xl bg-card p-4 shadow-[var(--shadow-card)] first:lg:mt-0">
      <p className="text-lg font-semibold tracking-tight">
        Parecidos que valem a pena{" "}
        <span className="text-secondary-ink">
          ({escondidos && !verTodos ? lista.length - escondidos : lista.length})
        </span>
      </p>
      <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
        Não é o mesmo produto: veja o que muda antes de comprar.
      </p>
      {/* Seletor em círculos (celular): a foto de cada parecido leva ao cartão. */}
      {visiveis.length > 1 && (
        <div className="-mx-1 mt-2 flex gap-2.5 overflow-x-auto p-1.5 sm:hidden" role="tablist">
          {visiveis.map(({ p }, k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={ativo === k}
              aria-label={`Ver ${semEntidades(p.titulo) ?? "parecido"}`}
              onClick={() => irPara(k)}
              className={
                "size-11 shrink-0 overflow-hidden rounded-full bg-muted ring-offset-2 ring-offset-card transition " +
                (ativo === k ? "ring-2 ring-ml-blue" : "ring-1 ring-border")
              }
            >
              <Foto src={p.imagem} className="size-full object-contain" />
            </button>
          ))}
        </div>
      )}
      <ul
        ref={trilho}
        onScroll={aoRolar}
        className="-mx-4 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:items-start sm:gap-3 sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {visiveis.map(({ p, i }) => {
          const m = medidas[i];
          const porMedida =
            comparaMedida && m && mColado && m.tipo === mColado.tipo
              ? precoPorMedida(p.preco, m)
              : null;
          return (
            <li
              key={i}
              className={
                /* Um só parecido ocupa a largura toda (não sobra um vão ao lado). */
                (visiveis.length === 1
                  ? "w-full sm:col-span-2"
                  : "w-[82vw] max-w-[320px] sm:max-w-none") +
                " shrink-0 snap-center rounded-3xl border border-border/70 bg-card p-3.5 sm:w-auto"
              }
            >
              {/* Foto em destaque no celular: quadro branco do tamanho do
                  cartão, sem moldura cinza em volta (18/10: o fundo branco da
                  foto virava um quadro dentro do quadro). */}
              <div className="relative mb-3 aspect-[4/3] overflow-hidden rounded-2xl bg-white sm:aspect-auto sm:h-40">
                <Foto
                  src={p.imagem}
                  nitida
                  className="absolute inset-0 h-full w-full object-contain p-2"
                  ver={{
                    titulo: p.titulo,
                    item: p.item,
                    url: p.url,
                    preco: p.preco,
                    link: p.link,
                    detalhes: p.detalhes,
                  }}
                />
              </div>
              {/* Cabeçalho: foto, título e quem vende. */}
              <div className="flex items-start gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug">
                    {semEntidades(p.titulo)}
                  </p>
                  <SeloInternacional o={{ ...p, final: p.preco }} className="mt-1" />
                  {p.vendedor && (
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-secondary-ink">
                      <span>
                        Vendido por <strong className="text-foreground">{p.vendedor}</strong>
                      </span>
                      {(p.lojaOficial === true || p.daBuscaOficial === true) && (
                        <SeloLojaOficial className="inline-flex" />
                      )}
                      {!(p.lojaOficial === true || p.daBuscaOficial === true) && (
                        <SeloLider nivel={p.mercadoLider} className="inline-flex" />
                      )}
                      <Avaliacoes
                        a={p.avaliacoes}
                        de={p}
                        titulo={p.titulo}
                        link={p.link}
                        className="inline-flex"
                      />
                    </p>
                  )}
                  {(p.mesmaFoto || (p.semelhanca ?? 0) >= 85 || p.sugerido === true) && (
                    <p className="mt-1 flex flex-wrap gap-1 text-[10px] font-semibold">
                      {p.sugerido === true && (
                        <span className="rounded-full bg-ml-blue/10 px-1.5 py-0.5 text-ml-blue">
                          Sugerido na página do anúncio
                        </span>
                      )}
                      {(p.semelhanca ?? 0) >= 85 && (
                        <span className="rounded-full bg-muted px-1.5 py-0.5 text-secondary-ink">
                          {p.semelhanca}% parecido
                        </span>
                      )}
                      {p.mesmaFoto && (
                        <span className="rounded-full bg-muted px-1.5 py-0.5 text-secondary-ink">
                          Mesma foto do anúncio colado
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>

              {/* Preço: o valor, a forma de pagamento e a diferença. */}
              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-t border-border pt-2 tabular-nums">
                <span className="text-lg font-bold leading-none">{brl(p.preco)}</span>
                {(() => {
                  /* Different quantity (café 500 g x 250 g, 13/11): the
                     difference is for the same quantity you pasted. */
                  const eq = diferencaNaMesmaQuantidade(
                    { preco: precoColado, titulo: tituloColado },
                    p,
                  );
                  const dif = eq ? eq.valor : p.diferenca;
                  if (dif == null) return null;
                  const onde = eq
                    ? `na mesma quantidade (${rotuloDaQuantidade(eq.quantidade)})`
                    : "no produto";
                  return (
                    <span
                      className={
                        "rounded-full px-2 py-0.5 text-[11px] font-bold " +
                        (Math.abs(dif) < 0.5
                          ? "bg-muted text-secondary-ink"
                          : dif < 0
                            ? "bg-success/15 text-success"
                            : "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-400")
                      }
                    >
                      {Math.abs(dif) < 0.5
                        ? `Mesmo preço ${onde}`
                        : dif < 0
                          ? `${brl(-dif)} a menos ${onde}`
                          : `${brl(dif)} a mais ${onde}`}
                    </span>
                  );
                })()}
                <FormaDePagamento
                  preco={p.preco}
                  precos={p.precos}
                  className="basis-full text-[11px] text-secondary-ink"
                />
              </div>

              {(() => {
                const doColado = { titulo: textoDoColado, detalhes: detalhesColado };
                const qualidade = qualidadeDoParecido(p, doColado);
                const desvantagens = [
                  ...desvantagensDoParecido(p, doColado),
                  ...(p.internacional === true
                    ? [
                        `Procedência: ${rotuloInternacional(p.paisOrigem).toLowerCase()}, com prazo maior e imposto de importação no pagamento`,
                      ]
                    : []),
                ];
                const extras: LinhaMuda[] = [
                  ...(porMedida && m && mColado && m.qtd !== mColado.qtd && precoColado != null
                    ? [
                        {
                          campo: `Preço ${rotuloDaUnidade(mColado.tipo)}`,
                          seu: precoPorMedida(precoColado, mColado).replace(/ por .*/, ""),
                          este: porMedida.replace(/ por .*/, ""),
                          significa: `Cada ${
                            mColado.tipo === "ml"
                              ? "litro"
                              : mColado.tipo === "g"
                                ? "kg"
                                : "unidade"
                          } sai mais ${p.preco / m.qtd < precoColado / mColado.qtd ? "barat" : "car"}${
                            mColado.tipo === "un" ? "a" : "o"
                          }.`,
                        },
                      ]
                    : []),
                  ...(p.freteGratis === false
                    ? [
                        {
                          campo: "Frete",
                          seu: null,
                          este:
                            p.custoFrete != null && p.custoFrete > 0
                              ? brl(p.custoFrete)
                              : "sem frete grátis",
                          significa: "O frete é pago à parte.",
                        },
                      ]
                    : []),
                ];
                const linhas: LinhaMuda[] = [
                  ...diferencasParaCliente(p.muda, textoDoColado, detalhesColado),
                  ...extras,
                ];
                const comprar = p.link ? (
                  <a
                    href={p.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-full border border-ml-blue px-3 py-2 text-xs font-bold text-ml-blue hover:bg-ml-blue/5 sm:w-auto sm:py-1.5"
                  >
                    <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                    Comprar com segurança
                  </a>
                ) : p.url ? (
                  <VerNaLoja url={p.url} rotulo="Comprar com segurança" />
                ) : null;
                const sino = p.url ? (
                  <SinoAcompanhar url={p.url} titulo={p.titulo ?? undefined} />
                ) : null;
                return (
                  <>
                    <PrincipaisDiferencas
                      maximo={2}
                      linhas={linhas}
                      qualidade={qualidade}
                      desvantagens={desvantagens}
                    />
                    <AnaliseCompleta
                      acao={
                        sino ? (
                          <span className="inline-flex items-center gap-1.5">
                            {comprar}
                            {sino}
                          </span>
                        ) : (
                          comprar
                        )
                      }
                    >
                      <OQueMuda
                        muda={p.muda}
                        tituloColado={textoDoColado}
                        detalhesColado={detalhesColado}
                        detalhesOutro={p.detalhes}
                        qualidade={qualidade}
                        desvantagens={desvantagens}
                        extras={extras}
                      />
                      {colado && <CompararComOSeu colado={colado} outro={p} abertoInicial />}
                      <div className="mt-2">
                        <DetalhesDoProduto
                          detalhes={p.detalhes}
                          rotulo="características"
                          destacar={compararFichas(detalhesColado, p.detalhes).diferentes}
                          nota={notaDaLoja(p.vendedor, detalhesColado, p.detalhes)}
                        />
                      </div>
                      {pedidoId != null && p.item && (
                        <AvaliarIndicacao pedidoId={pedidoId} item={p.item} />
                      )}
                    </AnaliseCompleta>
                  </>
                );
              })()}
            </li>
          );
        })}
      </ul>
      {/* Nenhum parecido vale a pena (Fase 2, 11A): a seção não some nem
          mostra lista vazia — diz isso e oferece ver todos. */}
      {visiveis.length === 0 && (
        <p className="mt-3 text-xs leading-relaxed text-secondary-ink">
          Nenhum parecido vale a pena nesta comparação: os encontrados são mais caros no total
          ou não passaram na conferência. Veja todos abaixo, se quiser.
        </p>
      )}
      {/* Indicador em pílula (celular), estilo Apple Highlights. */}
      {visiveis.length > 1 && (
        <div className="mt-3 flex justify-center sm:hidden" aria-hidden="true">
          <div className="flex items-center gap-1.5 rounded-full bg-foreground/5 px-3 py-2 backdrop-blur-md">
            {visiveis.map((_, k) => (
              <span
                key={k}
                className={
                  "h-1.5 rounded-full transition-all duration-300 " +
                  (ativo === k ? "w-6 bg-foreground/70" : "w-1.5 bg-foreground/25")
                }
              />
            ))}
          </div>
        </div>
      )}
      {escondidos > 0 && (
        <button
          type="button"
          onClick={() => {
            setAtivo(0);
            trilho.current?.scrollTo({ left: 0 });
            setVerTodos((x) => !x);
          }}
          aria-expanded={verTodos}
          className="mt-2 inline-flex min-h-8 items-center gap-1 rounded-md text-xs font-semibold text-ml-blue hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]"
        >
          {verTodos
            ? "Mostrar só os que valem a pena"
            : visiveis.length === 0
              ? `Ver todos os ${escondidos} parecidos`
              : `Ver ${escondidos} menos ${escondidos === 1 ? "parecido" : "parecidos"}`}
          <ChevronDown
            aria-hidden="true"
            className={
              "size-3.5 transition-transform duration-300 motion-reduce:transition-none " +
              (verTodos ? "rotate-180" : "")
            }
          />
        </button>
      )}
    </div>
  );
}

function TodasAsLojas({
  linhas,
  melhorChave,
  cep,
  colado,
}: {
  colado: ColadoResumo;
  linhas: LinhaLoja[];
  melhorChave?: string | null;
  /* CEP para o qual o frete foi simulado (02/10). */
  cep?: string | null;
}) {
  /* Ordem da lista (23/10): menor preço (padrão) ou mais bem avaliadas. O
     selo e a recomendação não mudam com a ordem. */
  const [ordenar, setOrdenar] = useState<"preco" | "anunciado" | "avaliacao">("preco");
  /* 3 lojas à vista (Weslei, 02/11: menos informação de cara); as outras
     abrem em "Ver outras N lojas". A recomendada e o colado sempre à vista. */
  const [todas, setTodas] = useState(false);
  if (linhas.length < 2) return null;
  const ordem = ordenarPorCustoTotal(linhas);
  /* Psicologia das cores (Weslei, 25/09): verde = a mais barata (ganho,
     seguro); vermelho = quanto se paga A MAIS em cada outra loja (perda);
     o anúncio colado, quando não é o mais barato, fica em âmbar (atenção). */
  /* FRETE (Weslei, 25/09): loja com frete pago não leva o selo "Mais
     barato" — o frete pode deixá-la mais cara que as outras. O selo vai para
     a mais barata com frete grátis (ou sem informação de frete). */
  /* O selo vai na MESMA linha da recomendação (melhorChave). */
  const idxRecomendada = melhorChave ? ordem.findIndex((l) => l.chave === melhorChave) : -1;
  const melhorIdx =
    idxRecomendada >= 0
      ? idxRecomendada
      : Math.max(
          0,
          ordem.findIndex(
            (l) => l.freteGratis !== false && !custoIncompleto(l) && (l.colado || !l.mesmaPagina),
          ),
        );
  const menor = ordem[melhorIdx]?.final ?? null;
  const chaveDaMelhor = menor != null ? (ordem[melhorIdx]?.chave ?? null) : null;
  /* Loja mais barata que só abre pela página do produto (recusada pelo
     programa, erro 111) não leva o selo: a linha recomendada vira "Melhor
     opção" em vez de "Mais barato", para o selo não mentir. */
  const haMaisBarata = ordem
    .slice(0, melhorIdx)
    .some((l) => l.final != null && menor != null && l.final <= menor - 0.5);
  /* Preço muito abaixo do resto (02/10, geladeira de ~R$ 5.000 por R$ 2.345 e
     R$ 3.400, sem frete grátis): olhar de especialista avisa antes da compra. */
  /* Pelo custo para o cliente (18/10): produto + frete de valor conhecido. */
  const custo = (l: LinhaLoja) => custoTotalDaOferta(l);
  const finais = ordem.map(custo).filter((v): v is number => v != null);
  const nota = (l: LinhaLoja) => avaliacoesValidas(l.avaliacoes);
  const comNota = ordem.filter((l) => nota(l)).length;
  const exibidas =
    ordenar === "avaliacao" && comNota >= 2
      ? [...ordem].sort(
          (x, y) =>
            (nota(y)?.nota ?? -1) - (nota(x)?.nota ?? -1) ||
            (nota(y)?.total ?? 0) - (nota(x)?.total ?? 0) ||
            (x.final ?? 1e12) - (y.final ?? 1e12),
        )
      : ordenar === "anunciado"
        ? /* Preço anunciado (Weslei, 02/11): só o produto, sem frete nem tributos. */
          [...ordem].sort((x, y) => (x.final ?? 1e12) - (y.final ?? 1e12))
        : ordem;
  return (
    <div className="mt-4 first:lg:mt-0">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold tracking-tight">
            Todas as lojas comparadas{" "}
            <span className="font-normal tabular-nums text-secondary-ink">({ordem.length})</span>
          </h3>
          <p className="text-[11px] text-secondary-ink">
            O mesmo produto em cada loja
            {cep ? ` · frete para ${cep}` : ""}
          </p>
        </div>
        {
          <div
            role="group"
            aria-label="Ordenar as lojas"
            className="inline-flex shrink-0 rounded-full bg-[#ececf0] p-0.5 text-[11px] font-semibold dark:bg-white/10"
          >
            {(
              [
                ["preco", "Custo final"],
                ["anunciado", "Preço anunciado"],
                ...(comNota >= 2 ? ([["avaliacao", "Mais bem avaliadas"]] as const) : []),
              ] as const
            ).map(([v, r]) => (
              <button
                key={v}
                type="button"
                aria-pressed={ordenar === v}
                onClick={() => setOrdenar(v)}
                className={
                  "min-h-8 rounded-full px-3 transition-[background-color,color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0071e3] motion-reduce:transition-none " +
                  (ordenar === v
                    ? "bg-white text-foreground shadow-[0_1px_3px_rgba(15,23,41,0.14)] dark:bg-white/90 dark:text-black"
                    : "text-secondary-ink hover:text-foreground")
                }
              >
                {r}
              </button>
            ))}
          </div>
        }
      </div>
      <ul
        aria-label="Lojas com o mesmo produto"
        className="mt-2 divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-card"
      >
        {(todas || exibidas.length <= 4
          ? exibidas
          : exibidas.filter((l, i) => i < 3 || l.chave === chaveDaMelhor || l.colado === true)
        ).map((l) => (
          <LinhaDaLoja
            key={l.chave}
            l={l}
            melhor={l.chave === chaveDaMelhor}
            rotuloMelhor={haMaisBarata ? "Melhor opção" : "Mais barato"}
            menor={menor}
            muitoAbaixo={!l.colado && precoMuitoAbaixo(custo(l), finais)}
            colado={colado}
          />
        ))}
      </ul>
      {exibidas.length > 4 && (
        <button
          type="button"
          aria-expanded={todas}
          onClick={() => setTodas((v) => !v)}
          className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-ml-blue transition-colors hover:bg-ml-blue/5"
        >
          {todas
            ? "Mostrar menos lojas"
            : `Ver outras ${
                exibidas.length -
                exibidas.filter((l, i) => i < 3 || l.chave === chaveDaMelhor || l.colado === true)
                  .length
              } lojas`}
          <ChevronDown
            className={"size-4 transition-transform duration-200 " + (todas ? "rotate-180" : "")}
            aria-hidden="true"
          />
        </button>
      )}
      <p className="mt-1.5 text-[11px] text-secondary-ink">
        Preço de quando comparei. Todos os botões abrem com compra protegida.
      </p>
    </div>
  );
}

/* Envio internacional (01/11, Switch 2): selo com o país e, em linha
   própria, os tributos lidos com o total, ou o aviso de que podem ser
   cobrados no pagamento (nunca um valor inventado). */
function SeloInternacional({
  o,
  className = "",
}: {
  o: {
    internacional?: boolean | null;
    paisOrigem?: string | null;
    tributosEstimados?: number | null;
    final?: number | null;
    freteGratis?: boolean | null;
    custoFrete?: number | null;
  };
  className?: string;
}) {
  if (o.internacional !== true) return null;
  const t = tributosValidos(o.tributosEstimados);
  const total = custoTotalDaOferta(o);
  return (
    <div className={"text-amber-800 dark:text-amber-200 " + className}>
      <p className="inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold dark:bg-amber-900/40">
        <span aria-hidden="true">✈</span> {rotuloInternacional(o.paisOrigem)}
      </p>
      <p className="mt-0.5 text-[11px] leading-snug">
        {t != null
          ? `+ ${brl(t)} de tributos estimados (Remessa Conforme)${total != null ? ` · total estimado ${brl(total)}` : ""}`
          : "Pode ter imposto de importação e ICMS cobrados no pagamento."}
      </p>
    </div>
  );
}

/* Uma loja da lista (23/10): à esquerda quem vende, selos, avaliação e
   frete; à direita o preço e quanto muda; o botão no fim da linha (no
   celular, embaixo do preço). "Ver detalhes" abre a ficha logo abaixo. */
function LinhaDaLoja({
  l,
  melhor,
  rotuloMelhor,
  menor,
  muitoAbaixo,
  colado,
}: {
  colado: ColadoResumo;
  l: LinhaLoja;
  melhor: boolean;
  rotuloMelhor: string;
  menor: number | null;
  muitoAbaixo: boolean;
}) {
  const ab = useAbertura();
  const det = temDetalhes(l.detalhes);
  const [gaveta, setGaveta] = useState(false);
  const naGaveta: OfertaNaGaveta = {
    vendedor: l.nome,
    preco: l.final,
    freteGratis: l.freteGratis,
    custoFrete: l.custoFrete,
    detalhes: l.detalhesDoColado ? null : l.detalhes,
    lojaOficial: l.lojaOficial,
    mercadoLider: l.mercadoLider ?? null,
    avaliacoes: l.avaliacoes,
    internacional: l.internacional,
    link: l.link,
  };
  const botao = l.link ? (
    <a
      href={l.link}
      target="_blank"
      rel="noopener noreferrer"
      className={
        melhor
          ? /* Um só botão cheio na tela (02/11): o do veredito. Aqui,
               contorno azul, como os outros contornos (09/12). */
            "inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-full border border-[#0071e3]/70 bg-white px-3.5 text-xs font-bold text-[#0058b0] transition-colors hover:bg-[#0071e3]/5 dark:bg-transparent"
          : "inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-full border border-ml-blue/60 px-3.5 text-xs font-bold text-ml-blue transition-colors hover:bg-ml-blue/5"
      }
    >
      Ver oferta
      <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  ) : l.url ? (
    <VerNaLoja url={l.url} />
  ) : null;
  const sino = l.url ? <SinoAcompanhar url={l.url} titulo={l.titulo ?? undefined} /> : null;
  const extra = menor != null && l.final != null ? l.final - menor : null;
  /* FRETE SEMPRE EM LINHA PRÓPRIA (02/10, pedido 563: "R$ 2.706,58 a menos
     + frete" parecia frete de R$ 2 mil; o frete era R$ 1,00). Nunca juntar
     valor em reais com "frete" na mesma expressão. */
  const linhaFrete =
    l.freteGratis === false ? (
      <span className="block text-[10px] font-normal text-secondary-ink">
        {l.custoFrete != null && l.custoFrete > 0
          ? `(frete de ${brl(l.custoFrete)} à parte)`
          : "(frete à parte)"}
      </span>
    ) : null;
  const voceColou = l.colado ? (
    <span className="mt-0.5 inline-flex whitespace-nowrap rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
      Anúncio que você colou
    </span>
  ) : null;
  return (
    <li
      className={
        "relative " +
        (melhor
          ? "bg-success/[0.08] before:absolute before:inset-y-2.5 before:left-0 before:w-1 before:rounded-r-full before:bg-success"
          : l.colado
            ? "bg-amber-50/80 before:absolute before:inset-y-2.5 before:left-0 before:w-1 before:rounded-r-full before:bg-amber-500 dark:bg-amber-950/25"
            : "")
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-2.5 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto_auto] sm:items-center sm:pl-3.5">
        <Foto
          src={l.imagem}
          className="hidden size-10 rounded-lg border border-border/60 p-0.5 sm:block"
          ver={{
            titulo: l.titulo,
            item: l.item,
            url: l.url,
            preco: l.final,
            link: l.link,
            detalhes: l.detalhes,
          }}
        />
        <div className="min-w-0">
          <p className="text-[13px] font-semibold leading-snug [overflow-wrap:anywhere]">
            {l.colado ? "Anúncio colado" : l.nome}
          </p>
          {l.colado && l.nome !== "Anúncio colado" && (
            <p className="text-[11px] text-secondary-ink [overflow-wrap:anywhere]">
              Vendido por {l.nome}
            </p>
          )}
          {(l.lojaOficial === true || (!l.colado && l.mercadoLider) || l.avaliacoes) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {l.lojaOficial === true && <SeloLojaOficial className="inline-flex" />}
              {!l.colado && l.lojaOficial !== true && (
                <SeloLider nivel={l.mercadoLider} className="inline-flex" />
              )}
              <Avaliacoes
                a={l.avaliacoes}
                de={{ item: l.item }}
                link={l.link}
                compacto
                className="inline-flex"
              />
            </div>
          )}
          {l.freteGratis === true && (
            <p className="mt-0.5 text-[11px] font-semibold text-success">Frete grátis</p>
          )}
          {l.freteGratis === false && (
            <p className="mt-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              {l.custoFrete != null && l.custoFrete > 0
                ? `Frete ${brl(l.custoFrete)}`
                : "Sem frete grátis"}
            </p>
          )}
          <SeloInternacional o={l} className="mt-1" />
          {l.mesmaPagina && !l.colado && (
            <p className="mt-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
              Na página, escolha esta loja em "Outras opções de compra"
            </p>
          )}
          {l.mesmaLoja && (
            <p className="mt-0.5 text-[10px] font-semibold text-ml-blue">
              Mesma loja, outro anúncio
            </p>
          )}
          {muitoAbaixo && (
            <p className="mt-0.5 text-[10px] font-semibold text-red-700 dark:text-red-400">
              Preço muito abaixo das outras lojas: confira o vendedor antes de comprar
            </p>
          )}
          {det && (
            <BotaoAbertura
              a={ab}
              rotulo="Ver detalhes"
              rotuloAberto="Fechar detalhes"
              className="!min-h-7 whitespace-nowrap text-[11px]"
            />
          )}
          {!l.colado && (
            <>
              <button
                type="button"
                onClick={() => setGaveta(true)}
                className="mt-1 inline-flex min-h-8 items-center rounded-full border border-border bg-card px-3 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted"
              >
                Comparar com o seu
              </button>
              <GavetaDaOferta
                aberta={gaveta}
                aoMudar={setGaveta}
                oferta={naGaveta}
                colado={colado}
                vantagens={vantagensDaOferta(naGaveta, {
                  preco: colado.preco,
                })}
              />
            </>
          )}
        </div>
        <div className="max-w-[7.5rem] text-right tabular-nums sm:max-w-none">
          <span
            className={
              "block font-bold leading-tight " +
              (melhor ? "text-base text-success" : "text-sm text-foreground")
            }
          >
            {brl(l.final)}
          </span>
          <FormaDePagamento
            preco={l.final}
            precos={l.precos}
            className="ml-auto hidden max-w-[11rem] sm:block"
          />
          {melhor ? (
            <>
              <span className="mt-1 inline-flex items-center gap-0.5 rounded-full bg-success px-2 py-0.5 text-[10px] font-bold text-white">
                <Fogo /> {rotuloMelhor + (l.colado ? " · você colou" : "")}
              </span>
              {linhaFrete}
            </>
          ) : extra != null && extra <= -0.5 ? (
            <span className="block leading-tight">
              <span className="block text-[11px] font-bold text-amber-700 dark:text-amber-300">
                {brl(-extra)} a menos no produto
              </span>
              {linhaFrete}
              {voceColou}
            </span>
          ) : (
            <span className="block leading-tight">
              <span
                className={
                  "block text-[11px] font-bold " +
                  (extra != null && extra >= 0.5
                    ? "text-red-700 dark:text-red-400"
                    : "text-secondary-ink")
                }
              >
                {extra != null && extra >= 0.5
                  ? `+${brl(extra)} a mais no produto`
                  : "mesmo preço no produto"}
              </span>
              {linhaFrete}
              {voceColou}
            </span>
          )}
          <div className="mt-1.5 flex items-start gap-1.5 sm:hidden">
            {botao}
            {sino}
          </div>
        </div>
        <div className="hidden items-start justify-end gap-1.5 text-right sm:flex">
          {botao}
          {sino}
        </div>
        {/* Celular: Pix x parcelado numa linha inteira (na coluna do preço
            ele espremia o nome da loja). */}
        <FormaDePagamento
          preco={l.final}
          precos={l.precos}
          className="col-span-2 mt-1.5 text-left sm:hidden"
        />
      </div>
      {det && (
        <RegiaoAbertura a={ab} className="px-3 pb-3">
          <PainelDetalhes
            detalhes={l.detalhes as Detalhes}
            nota={
              l.colado
                ? "Informações copiadas do anúncio colado."
                : l.detalhesDoColado
                  ? "Mesmo produto: ficha lida no anúncio colado. Confira os detalhes da loja na página."
                  : `Informações copiadas do anúncio de ${l.nome}.`
            }
          />
        </RegiaoAbertura>
      )}
    </li>
  );
}

/* ------------------------------------------------ mesmo produto, outra loja

   Esta é a parte que faz o site valer o clique: o produto é o MESMO, o que
   muda é a loja e o cupom. O Mercado Livre trata isso como um só produto de
   catálogo, com vários vendedores, então não há risco de mandar a pessoa para
   um item parecido.

   Só aparece quando o preço final com cupom fica abaixo do anúncio colado.
   Se não economiza, não vale pedir para a pessoa trocar de loja.
*/

function OutraLojaComCupom({
  oferta,
  dispositivo,
  vendedorAqui,
  cupomAqui,
  precoAqui,
  titulo,
  principal,
  semAnimacao = false,
  compacto,
  lojaAquiTemCupom,
  precoBemAbaixo = false,
  contraImportado = false,
  colado,
}: {
  colado: ColadoResumo;
  /* O colado vem do exterior sem os tributos lidos (01/11): não há economia
     a afirmar; a recomendação é a loja nacional de custo confirmado. */
  contraImportado?: boolean;
  semAnimacao?: boolean;
  /* Passou na régua de segurança (link de afiliado + boa avaliação), mas o
     preço segue bem abaixo das outras lojas: o aviso aparece aqui também. */
  precoBemAbaixo?: boolean;
  oferta: OutraLoja;
  dispositivo: Dispositivo;
  vendedorAqui: string | null;
  cupomAqui?: string | null;
  precoAqui: number | null;
  titulo?: string | null;
  principal?: boolean;
  compacto?: boolean;
  lojaAquiTemCupom?: boolean;
}) {
  const [gaveta, setGaveta] = useState(false);
  const naGaveta: OfertaNaGaveta = {
    vendedor: oferta.vendedor ?? null,
    preco: oferta.final ?? null,
    freteGratis: oferta.freteGratis,
    custoFrete: oferta.custoFrete,
    detalhes: oferta.detalhes,
    lojaOficial: oferta.lojaOficial,
    mercadoLider: oferta.mercadoLider ?? null,
    avaliacoes: oferta.avaliacoes,
    internacional: oferta.internacional,
    link: oferta.link,
  };
  /* A extensao ja comparou preco final contra preco final e mandou o ganho.
     O calculo local fica so como reserva para pedidos antigos. */
  const diferenca =
    oferta.ganho != null
      ? oferta.ganho
      : precoAqui != null && oferta.final != null
        ? precoAqui - oferta.final
        : null;

  /* Alternativa pode ser mais barata SEM cupom nenhum. Foi o caso do Kit Wella:
     a loja do link tinha cupom de 15% e ainda assim saia mais cara. Dizer
     "com cupom" ali seria mentira. */
  const temCupomLa = Boolean(oferta.cupomTitulo);
  /* Frete pago com valor conhecido para o CEP (02/10): a economia já conta
     o frete, e o card mostra o frete e o total em linha própria. */
  const freteConhecido =
    oferta.freteGratis === false && oferta.custoFrete != null && oferta.custoFrete > 0;
  /* Preço final de cada lado (com o cupom de cada um, quando existe). */
  const atual = oferta.finalAtual ?? precoAqui;
  const descontoAqui =
    precoAqui != null && atual != null ? Math.round((precoAqui - atual) * 100) / 100 : 0;
  const pct =
    diferenca != null && diferenca > 0 && atual != null && atual > 0
      ? Math.round((diferenca / atual) * 100)
      : null;

  /* Segunda e terceira lojas mais baratas: uma linha só, com foto, preço,
     quanto economiza e o botão. A tabela completa fica para a melhor. */
  if (compacto) {
    return (
      <div className="mt-2 flex items-center gap-2 rounded-lg border border-success/40 bg-success/5 p-2">
        <Foto
          src={oferta.imagem}
          className="size-12 shrink-0 rounded"
          ver={{
            titulo,
            item: itemDaOferta(oferta),
            url: oferta.url,
            preco: oferta.final,
            link: oferta.link,
            detalhes: oferta.detalhes,
          }}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{oferta.vendedor ?? "Outra loja"}</p>
          <p className="text-xs tabular-nums text-secondary-ink">
            <span className="text-sm font-bold text-success">{brl(oferta.final)}</span>
            {diferenca != null && diferenca > 0 ? ` · ${brl(diferenca)} a menos` : ""}
            {oferta.verificadoIA ? " · ✓ mesmo produto conferido" : ""}
          </p>
        </div>
        {oferta.link ? (
          <a
            href={oferta.link}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 rounded-md bg-[#0071e3] px-3 py-1.5 text-xs font-bold text-white hover:brightness-95"
          >
            Comprar seguro
          </a>
        ) : oferta.url ? (
          <VerNaLoja url={oferta.url} />
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg border border-success/50 bg-success/10 p-3">
      {principal && (
        <p className="mb-1 inline-block rounded bg-success px-2 py-0.5 text-xs font-bold text-white">
          <Fogo /> Minha recomendação
        </p>
      )}
      {/* Foto ao lado do que importa (18/10: a foto ficava sozinha numa linha,
          com um vão ao lado): quem vende, quanto a menos e as estrelas. */}
      <div className="flex items-start gap-3">
        <Foto
          src={oferta.imagem}
          className="size-14 shrink-0 rounded-xl sm:size-16 bg-white object-contain p-1 ring-1 ring-success/20"
          ver={{
            titulo,
            item: itemDaOferta(oferta),
            url: oferta.url,
            preco: oferta.final,
            link: oferta.link,
            detalhes: oferta.detalhes,
          }}
        />
        <div className="min-w-0 flex-1">
          {/* A economia é a manchete (23/10): o número grande, depois de onde
              ela vem e quem vende (nome longo de loja quebra a linha). */}
          {!temCupomLa && !lojaAquiTemCupom && diferenca != null && diferenca > 0 ? (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-success">
                {oferta.mesmaLoja ? "Mesma loja, outro anúncio" : "Mesmo produto, outra loja"}
              </p>
              <p className="text-[22px] font-bold leading-tight tracking-tight text-success tabular-nums sm:text-2xl">
                <span className="whitespace-nowrap">{brl(diferenca)}</span> a menos
              </p>
              <p className="text-xs text-secondary-ink">
                {precoAqui != null &&
                oferta.final != null &&
                Math.abs(diferenca - (precoAqui - oferta.final)) >= 0.01
                  ? "no custo final, já com o frete, comparado ao anúncio que você colou"
                  : "no produto, comparado ao anúncio que você colou"}
              </p>
              {oferta.vendedor && oferta.lojaOficial !== true && (
                <p className="mt-1 text-xs text-secondary-ink [overflow-wrap:anywhere]">
                  Vendido por{" "}
                  <strong className="font-semibold text-foreground">{oferta.vendedor}</strong>
                </p>
              )}
            </>
          ) : contraImportado ? (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-success">
                Mesmo produto, envio do Brasil
              </p>
              <p className="text-[22px] font-bold leading-tight tracking-tight tabular-nums sm:text-2xl">
                {brl(oferta.final)}
              </p>
              <p className="text-xs text-secondary-ink">
                Sem imposto de importação no pagamento. O anúncio que você colou vem do exterior e o
                custo final dele só aparece no pagamento.
              </p>
              {oferta.vendedor && oferta.lojaOficial !== true && (
                <p className="mt-1 text-xs text-secondary-ink [overflow-wrap:anywhere]">
                  Vendido por{" "}
                  <strong className="font-semibold text-foreground">{oferta.vendedor}</strong>
                </p>
              )}
            </>
          ) : (
            <p className="text-sm font-bold text-success [overflow-wrap:anywhere]">
              {temCupomLa && !lojaAquiTemCupom
                ? `Achei o mesmo produto${oferta.vendedor ? ` na loja ${oferta.vendedor}` : " em outra loja"} com cupom!`
                : temCupomLa
                  ? "Achei o mesmo produto mais barato em outra loja, e lá também tem cupom"
                  : "Achei o mesmo produto mais barato em outra loja"}
            </p>
          )}
          {freteConhecido && oferta.final != null && (
            <p className="mt-0.5 text-xs text-secondary-ink">
              {`Produto ${brl(oferta.final)} · frete para seu CEP ${brl(oferta.custoFrete as number)} · total ${brl(oferta.final + (oferta.custoFrete as number))}`}
            </p>
          )}
          <SeloInternacional o={oferta} className="mt-1" />
          {oferta.lojaOficial === true && (
            <p className="mt-1 text-xs font-semibold text-ml-blue [overflow-wrap:anywhere]">
              <BadgeCheck className="inline size-3.5 align-[-3px]" aria-hidden="true" /> Vendido
              pela loja oficial{oferta.vendedor ? ` ${oferta.vendedor}` : ""}
            </p>
          )}
          <Avaliacoes
            a={oferta.avaliacoes}
            de={oferta}
            titulo={titulo}
            link={oferta.link}
            className="mt-0.5 flex"
          />
          {oferta.verificadoIA && (
            <p className="mt-1 text-xs font-semibold text-success">
              ✓ Mesmo produto: foto e anúncio conferidos
            </p>
          )}
          {precoBemAbaixo && (
            <p className="mt-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
              Preço bem abaixo das outras lojas: confira o vendedor antes de comprar.
            </p>
          )}
        </div>
      </div>

      {/* Tabela zebrada, uma coluna por loja, e a conta da economia escrita
          por extenso. Antes o topo mostrava o preço SEM cupom (R$ 428,90) e a
          comparação usava o preço COM cupom (R$ 364,57) sem dizer isso, e a
          conta não fechava para quem lia (24/09).
          No celular fica escondida: a tabela de lojas logo acima já mostra os
          mesmos preços, e o botão de compra precisa aparecer sem rolar.
          No PC fica recolhida (24/10): a manchete já diz quanto a menos. */}
      <Abertura
        rotulo="Ver a conta da economia"
        rotuloAberto="Esconder a conta"
        className="mt-2 hidden sm:block"
        classeConteudo="pt-2"
      >
        <div className="overflow-hidden rounded-md border border-success/30 bg-card text-sm">
          <table className="w-full table-fixed border-collapse">
            <thead>
              <tr className="bg-muted/60 text-xs">
                <th className="w-[34%] px-2 py-1.5 text-left font-semibold text-secondary-ink"></th>
                <th className="px-2 py-1.5 text-right font-semibold text-secondary-ink break-words">
                  Anúncio colado
                  {vendedorAqui ? <span className="block font-normal">{vendedorAqui}</span> : null}
                </th>
                <th className="px-2 py-1.5 text-right font-bold text-success break-words">
                  {oferta.vendedor ?? "Outra loja"}
                  <span className="block font-normal">mais barata</span>
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              <tr className="bg-card">
                <td className="px-2 py-1.5 text-secondary-ink">Preço</td>
                <td className="px-2 py-1.5 text-right">{brl(precoAqui)}</td>
                <td className="px-2 py-1.5 text-right">{brl(oferta.preco)}</td>
              </tr>
              {(descontoAqui > 0 || temCupomLa) && (
                <tr className="bg-muted/40">
                  <td className="px-2 py-1.5 text-secondary-ink">Cupom</td>
                  <td className="px-2 py-1.5 text-right">
                    {descontoAqui > 0 ? (
                      <>
                        −{brl(descontoAqui)}
                        {cupomAqui ? (
                          <span className="block text-xs text-secondary-ink">{cupomAqui}</span>
                        ) : null}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    {temCupomLa && oferta.economia ? (
                      <>
                        −{brl(oferta.economia)}
                        <span className="block text-xs text-secondary-ink">
                          {oferta.cupomTitulo}
                        </span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              )}
              <tr className="bg-card font-bold">
                <td className="px-2 py-1.5">Você paga</td>
                <td className="px-2 py-1.5 text-right text-secondary-ink">{brl(atual)}</td>
                <td className="px-2 py-1.5 text-right text-base text-success">
                  {brl(oferta.final)}
                </td>
              </tr>
            </tbody>
          </table>
          {diferenca != null && diferenca > 0 && (
            <div className="border-t border-success/30 bg-success/15 px-3 py-2">
              <p className="flex items-baseline justify-between gap-3">
                <span className="font-bold text-success">Você economiza</span>
                <span className="text-base font-extrabold tabular-nums text-success">
                  {brl(diferenca)}
                </span>
              </p>
              <p className="mt-0.5 text-xs tabular-nums text-secondary-ink">
                {brl(atual)} − {brl(oferta.final)} = {brl(diferenca)}
                {pct != null ? ` (${pct}% a menos)` : ""}
              </p>
            </div>
          )}
        </div>
      </Abertura>
      {(oferta.minimo != null || oferta.vence) && (
        <dl className="mt-2 divide-y divide-success/20 text-sm">
          {oferta.minimo != null && (
            <Linha rotulo="Compra mínima do cupom" valor={brl(oferta.minimo)} />
          )}
          {oferta.vence && <Linha rotulo="Cupom vale até" valor={dataBR(oferta.vence)} />}
        </dl>
      )}

      {oferta.motivo === "tem_cupom" && (diferenca == null || diferenca <= 0) && (
        <p className="mt-2 rounded-md bg-card px-3 py-2 text-sm font-bold">
          Mesmo preço final{oferta.finalAtual != null ? <> ({brl(oferta.final)})</> : null}, mas lá
          o desconto vem de cupom, então você vê o valor cair no carrinho.
        </p>
      )}

      {oferta.link ? (
        <a
          href={oferta.link}
          target="_blank"
          rel="noopener noreferrer"
          className={
            (principal && !semAnimacao ? "animate-botao-destaque " : "") +
            "mt-2 block w-full rounded-md bg-[#0071e3] py-2.5 text-center text-sm font-bold text-white transition-colors hover:brightness-95"
          }
        >
          {/* Regra do Weslei: nunca o nome da loja no botão; no celular, "Abrir no app". */}
          <ShieldCheck className="mr-1.5 inline size-4 align-[-3px]" aria-hidden="true" />
          {textoDoBotao(dispositivo, `Comprar com segurança por ${brl(oferta.final)}`)}
        </a>
      ) : oferta.url ? (
        <div className="mt-2">
          <VerNaLoja url={oferta.url} grande />
        </div>
      ) : null}
      {oferta.mesmaPagina ? (
        <p className="mt-1.5 rounded-md bg-card px-3 py-2 text-xs leading-relaxed">
          <span className="font-semibold">Importante:</span> o link abre a página deste produto. Se
          a loja em destaque não for a{" "}
          <span className="font-semibold">{oferta.vendedor ?? "mais barata"}</span>, toque em{" "}
          <span className="font-semibold">"Outras opções de compra"</span> e escolha{" "}
          {oferta.vendedor ?? "essa loja"} por {brl(oferta.preco)}.
        </p>
      ) : (
        principal && <AvisoDoBotao d={dispositivo} />
      )}

      {oferta.cupomId != null && oferta.link && (
        <CodigoNaHora
          cupomId={oferta.cupomId}
          destino={oferta.link}
          titulo={titulo}
          vendedor={oferta.vendedor}
          cupom={{
            id: oferta.cupomId,
            titulo: oferta.cupomTitulo,
            vence: oferta.vence,
            teto: oferta.teto,
            minimo: oferta.minimo,
            economia: oferta.economia,
            bloqueado: false,
          }}
        />
      )}

      {!oferta.verificadoIA && (
        <p className="mt-1.5 text-[11px] text-secondary-ink">
          {oferta.achadoNaBusca
            ? "Confira a descrição antes de comprar."
            : "Mesmo produto, vendido na mesma página do anúncio."}
        </p>
      )}
      <AcoesDaOferta abrir={() => setGaveta(true)} className="mt-3" />
      <GavetaDaOferta
        aberta={gaveta}
        aoMudar={setGaveta}
        oferta={naGaveta}
        colado={colado}
        vantagens={vantagensDaOferta(naGaveta, {
          preco: colado.preco,
          internacional: contraImportado || undefined,
        })}
      />
    </div>
  );
}

/* ------------------------------------------------------ condições do cupom

   As condições aparecem SEMPRE, com ou sem cupom. É o motivo do site existir.
   Cada linha só é renderizada quando o dado existe de verdade — nada de
   calcular teto quando não há teto, que é a contradição do modal antigo.
*/

function CondicoesDoCupom({ analise }: { analise: Analise | null | undefined }) {
  const c = analise?.cupom ?? null;

  if (!c) {
    const achouOutra = !!analise?.outraLoja || (analise?.outrasLojas?.length ?? 0) > 0;
    const procurou = analise?.procurouOutra === true;

    /* Leitura falhou: o site NAO SABE se tem cupom. Dizer "esta loja nao tem
       cupom" aqui seria afirmar o que ninguem conferiu, e foi exatamente o que
       aconteceu com um link curto meli.la que a extensao nao conseguiu abrir. */
    /* Regra honesta: so da para afirmar que ESTA loja nao tem cupom quando a
       loja foi identificada. Se nao sei de quem e o anuncio, nao sei nada
       sobre o cupom dela. `lojaLida` vem null em registros antigos e quando a
       analise nem chegou a acontecer, e null nao e permissao para afirmar. */
    const identificouLoja = analise?.lojaLida === true || !!analise?.vendedor;
    const naoConferiu = !identificouLoja;

    /* Link que abre perfil em vez de produto. Acontece com alguns links curtos
       de compartilhamento. Nao e erro do site nem da loja, e o link aponta para
       outro lugar, entao a instrucao tem que ser essa e nao "tente de novo". */
    const ehPerfil = /perfil/i.test(analise?.diagnostico ?? "");

    /* O Mercado Livre pediu verificacao de seguranca na sessao do servidor.
       Nao e culpa do cliente nem da loja, e insistir so piora. A pessoa nao
       precisa entender captcha: precisa saber que nao e com ela e que o
       caminho de comprar continua aberto pelo proprio Mercado Livre. */
    const ehCaptcha = /seguran|captcha/i.test(
      (analise?.diagnostico ?? "") + " " + (analise?.linkFalhou ?? ""),
    );

    if (naoConferiu) {
      return (
        <div className="mt-3 rounded-md border border-amber-400/60 bg-amber-50 p-3 dark:bg-amber-950/30">
          <p className="text-sm font-semibold">
            {ehCaptcha
              ? "Estou fazendo uma verificação de segurança."
              : ehPerfil
                ? "Esse link abre um perfil, não um produto."
                : "Não consegui abrir este anúncio agora."}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-secondary-ink">
            {ehCaptcha
              ? "Não é nada com você nem com a loja: o site da loja pediu uma confirmação de segurança do meu lado e eu prefiro esperar a insistir. Volte daqui a pouco. Se for comprar agora, pode ir direto pelo app da loja, sem problema nenhum."
              : ehPerfil
                ? "Ele leva a uma página com vários produtos, então não dá para saber qual você quer nem de que loja. Abra o anúncio do produto e cole o endereço dele aqui."
                : "Não vou dizer que a loja não tem cupom, porque eu não cheguei a conferir. Tente de novo em instantes, ou cole o endereço completo do anúncio em vez do link curto de compartilhamento."}
          </p>
          {analise?.diagnostico && (
            <p className="mt-1.5 text-xs text-secondary-ink/80">
              Detalhe técnico: {semMarca(analise.diagnostico)}.
            </p>
          )}
        </div>
      );
    }

    /* Achei loja melhor: a comparação acima já diz tudo. Caixa só ocupava
       espaço (pedido do Weslei: tela menor, texto curto). */
    if (achouOutra) return null;

    return (
      <div className="mt-3 rounded-md border border-border bg-muted/50 p-3">
        <p className="text-sm font-semibold">Hoje essa loja não tem cupom.</p>
        {achouOutra ? null : (
          <p className="mt-1 text-sm leading-relaxed text-secondary-ink">
            {procurou
              ? "Procurei este mesmo produto em outras lojas e nenhuma sai mais barato hoje. "
              : "Não cheguei a comparar com outras lojas desta vez. "}
          </p>
        )}
        {!achouOutra && procurou && analise?.motivoOutra && (
          <p className="mt-1.5 text-xs text-secondary-ink/80">
            Motivo: {semMarca(analise.motivoOutra)}.
          </p>
        )}
        {!procurou && analise?.motivoNaoProcurou && (
          <p className="mt-1.5 text-xs text-secondary-ink/80">
            Por que não comparei: {semMarca(analise.motivoNaoProcurou)}.
          </p>
        )}
      </div>
    );
  }

  if (c.bloqueado && c.minimo != null) {
    const preco = analise?.preco ?? null;
    const falta = preco != null && c.minimo > preco ? c.minimo - preco : null;

    // Desconto exato na compra minima, respeitando o teto do cupom.
    const descontoNoMinimo = descontoNaCompraMinima(c.titulo, c.minimo, c.teto);
    const pagariaNoMinimo = descontoNoMinimo != null ? c.minimo - descontoNoMinimo : null;

    return (
      <div className="mt-3 rounded-md border border-urgency-warning bg-urgency-soft p-3">
        <p className="text-sm font-bold text-urgency-warning">Falta pouco para o cupom valer</p>
        <p className="mt-1 text-sm leading-relaxed">
          O cupom de {c.titulo} desta loja só entra a partir de {brl(c.minimo)}
          {preco != null ? `, e este produto está ${brl(preco)}` : ""}.
        </p>

        {falta != null && (
          <p className="mt-2 rounded-md bg-card px-3 py-2 text-sm font-bold">
            Adicione mais {brl(falta)} para garantir o cupom e o desconto.
          </p>
        )}

        {descontoNoMinimo != null && pagariaNoMinimo != null && (
          <p className="mt-2 text-xs leading-relaxed text-secondary-ink">
            Chegando em {brl(c.minimo)}, o desconto é de {brl(descontoNoMinimo)} e você paga{" "}
            {brl(pagariaNoMinimo)} levando mais produto. Pode somar outros itens da mesma loja para
            fechar esse valor.
          </p>
        )}

        {descontoNoMinimo == null && (
          <p className="mt-2 text-xs leading-relaxed text-secondary-ink">
            Pode somar outros itens da mesma loja até chegar em {brl(c.minimo)} e o cupom entra.
          </p>
        )}
      </div>
    );
  }

  const valeAPena = analise?.temCupom === true;

  return (
    <div
      className={
        "mt-3 rounded-md p-3 " +
        (valeAPena ? "border border-success/40 bg-success/10" : "border border-border bg-muted/50")
      }
    >
      <p className={"text-sm font-bold " + (valeAPena ? "text-success" : "text-foreground")}>
        {valeAPena
          ? `Cupom de ${c.titulo}${c.economia != null ? ` — cerca de ${brl(c.economia)} de desconto` : ""}`
          : c.economia != null
            ? `Cupom de ${c.titulo}: neste produto dá ${brl(c.economia)} de desconto.`
            : `Cupom de ${c.titulo} nesta loja.`}
      </p>

      <dl className="mt-2 divide-y divide-border text-sm">
        <Linha rotulo="Desconto do cupom" valor={c.titulo} />
        <Linha
          rotulo="Limite de desconto"
          valor={c.teto == null ? "sem limite de valor" : brl(c.teto)}
          destaque={c.teto == null}
        />
        {c.economia != null && (
          <Linha rotulo="Desconto neste produto" valor={brl(c.economia)} destaque />
        )}
        {c.minimo != null && <Linha rotulo="Compra mínima" valor={brl(c.minimo)} />}
        {c.vence && <Linha rotulo="Válido até" valor={dataBR(c.vence)} />}
      </dl>
    </div>
  );
}

function Linha({
  rotulo,
  valor,
  destaque,
}: {
  rotulo: string;
  valor: string | null;
  destaque?: boolean;
}) {
  if (!valor) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="text-secondary-ink">{rotulo}</dt>
      <dd className={"text-right font-bold " + (destaque ? "text-ml-blue" : "")}>{valor}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ offline

   Nunca oferecer a URL original como botão de compra: a pessoa compraria e o
   Weslei não receberia nada. Sem WhatsApp: o caminho é tentar de novo.
*/

function Offline({
  tentar,
  motivo,
  semFicha,
  comparar,
  regiao = null,
  trocarCep = null,
}: {
  tentar: () => void;
  motivo?: string | null;
  semFicha?: { termo: string | null; perfil: boolean } | null;
  comparar: (url: string) => void;
  /* CEP guardado (Fase 2): o chip de entrega vai para o topo da busca por texto. */
  regiao?: Regiao | null;
  trocarCep?: ((r: Regiao) => void) | null;
}) {
  /* Link que abre um perfil (lista de produtos), não um produto: não é
     pausa, é o link. Diz o que fazer (26/09). */
  if ((motivo && /perfil|nao abre um anuncio/i.test(motivo)) || semFicha?.perfil) {
    return (
      <div className="mt-4 rounded-lg border border-border bg-muted/50 p-4">
        <p className="text-sm font-medium">Esse link abre uma lista de produtos, não um produto.</p>
        <p className="mt-1 text-sm leading-relaxed text-secondary-ink">
          Abra o produto que você quer, toque em compartilhar e cole aqui o link da página dele.
        </p>
      </div>
    );
  }
  /* SEMPRE FUNCIONA (Weslei, 19/10): sem a comparação das lojas deste
     anúncio, o produto é buscado no catálogo pelo nome, com "Comprar com
     segurança" (link de afiliado no clique) e "Comparar preço". */
  return (
    <BuscaPeloNome termoInicial={semFicha?.termo ?? null} comparar={comparar} tentar={tentar} regiao={regiao} trocarCep={trocarCep} />
  );
}

function BuscaPeloNome({
  termoInicial,
  comparar,
  tentar,
  regiao = null,
  trocarCep = null,
}: {
  termoInicial: string | null;
  comparar: (url: string) => void;
  tentar: () => void;
  /* CEP guardado (Fase 2): o chip de entrega no topo da busca por texto. */
  regiao?: Regiao | null;
  trocarCep?: ((r: Regiao) => void) | null;
}) {
  const [termo, setTermo] = useState(termoInicial ?? "");
  const [busca, setBusca] = useState<{
    carregando: boolean;
    erro: string | null;
    resposta: RespostaBusca | null;
  }>({ carregando: false, erro: null, resposta: null });
  const [buscado, setBuscado] = useState<string | null>(null);

  const procurar = useCallback(async (q: string) => {
    const t = q.trim();
    if (t.length < 2) return;
    setBuscado(t);
    setBusca({ carregando: true, erro: null, resposta: null });
    const r = await buscarProdutos(t, "home", "produto");
    setBusca({ carregando: false, erro: r.erro, resposta: r.resposta });
  }, []);

  useEffect(() => {
    if (termoInicial) void procurar(termoInicial);
  }, [termoInicial, procurar]);
  const sugestoes = useSugestoesBusca(
    termo,
    (t) => {
      setTermo(t);
      void procurar(t);
    },
    comparar,
  );

  return (
    <div className="mt-4 rounded-2xl border border-border bg-card p-4">
      <p className="text-sm font-semibold">
        {buscado && busca.carregando
          ? `Procurando “${buscado}”…`
          : buscado && busca.resposta
            ? `Encontrei estes produtos para “${buscado}”`
            : "Qual é o produto?"}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-secondary-ink">
        Não consegui abrir as lojas deste anúncio agora. Estes são os produtos do catálogo com esse
        nome: toque em “Comparar preço” para ver todas as lojas de cada um.
      </p>
      {/* CHIP DE CEP (Fase 2): no topo da busca por texto. Sem CEP, os totais
          são estimados — a faixa diz isso, em vez de fingir total exato. A
          faixa "Melhor opção desta busca" fica pendente: só ResultadosDaBusca
          (BuscaGuiada.tsx) conhece o primeiro cartão da ordem aplicada. */}
      {trocarCep && (
        <div className="mt-3">
          <SeloCep regiao={regiao} trocar={trocarCep} className="" />
          {!regiao?.cep && (
            <p className="mt-1.5 text-[11px] leading-snug text-secondary-ink">
              Sem CEP, os totais são estimados. Informe o CEP para o total exato com frete.
            </p>
          )}
        </div>
      )}
      <form
        ref={sugestoes.caixa}
        className="relative mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          sugestoes.fechar();
          void procurar(termo);
        }}
      >
        <input
          value={termo}
          {...sugestoes.propsCampo}
          onChange={(e) => {
            setTermo(e.target.value);
            sugestoes.abrir();
          }}
          onKeyDown={(e) => void sugestoes.teclar(e)}
          autoComplete="off"
          placeholder="Nome do produto"
          aria-label="Nome do produto"
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-border bg-[#f5f5f7] px-3 text-sm outline-none focus:border-[#7547E8] focus:bg-background dark:bg-white/5"
        />
        <button
          type="submit"
          disabled={busca.carregando || termo.trim().length < 2}
          className="min-h-11 shrink-0 rounded-xl bg-[#0071e3] px-4 text-sm font-bold text-white disabled:opacity-60"
        >
          Buscar
        </button>
        <SugestoesBusca estado={sugestoes} />
      </form>
      {buscado && (
        <ResultadosDaBusca
          carregando={busca.carregando}
          erro={busca.erro}
          resposta={busca.resposta}
          comparar={comparar}
          consulta={{ q: buscado, contexto: "home", modo: "produto" }}
          compacto
        />
      )}
      <button
        type="button"
        onClick={tentar}
        className="mt-3 text-xs font-semibold text-[#0066cc] underline-offset-2 hover:underline"
      >
        Tentar comparar este link de novo
      </button>
    </div>
  );
}

/* ------------------------------------------------ comparar e escolher
   Weslei, 28/09: detalhes de TODOS os produtos encontrados e a opção de
   comparar lado a lado ou pedir ajuda para decidir a melhor escolha (valor,
   características, vantagens e diferenças contra o anúncio colado). Todo
   botão de compra leva o link de afiliado; sem link pronto, o botão gera o
   link no clique (VerNaLoja). */

type OpcaoEscolha = {
  chave: string;
  tipo: "colado" | "mesmo" | "parecido";
  titulo: string | null;
  loja: string | null;
  preco: number;
  imagem: string | null | undefined;
  freteGratis: boolean | null;
  /* Frete para o CEP do cliente, quando simulado (02/10). */
  custoFrete?: number | null;
  lojaOficial: boolean;
  link: string | null;
  url: string | null;
  detalhes: Detalhes | null;
  detalhesDoColado?: boolean;
  muda: string | null;
  vantagem: string | null;
};

type RespostaAjuda = {
  escolha: {
    tipo: "colado" | "mesmo" | "parecido";
    titulo: string;
    loja: string | null;
    preco: number;
    freteGratis: boolean | null;
    lojaOficial: boolean;
    muda: string | null;
    link: string;
  };
  resumo: string;
  pontos: {
    n: number;
    titulo: string;
    loja: string | null;
    preco: number;
    aFavor: string;
    contra: string;
  }[];
};

function rotuloDaOpcao(o: OpcaoEscolha) {
  const quem = o.tipo === "colado" ? "Anúncio colado" : (o.loja ?? "Outra loja");
  return `${quem} · ${brl(o.preco)}${o.tipo === "parecido" ? " · parecido" : ""}`;
}

function textoDoFrete(f: boolean | null, custo?: number | null) {
  if (f === true) return "Frete grátis";
  if (f === false && custo != null && custo > 0) return `Frete ${brl(custo)}`;
  if (f === false) return "Frete pago";
  return "Não informado";
}

function CompareEEscolha({
  opcoes,
  pedidoId,
  dispositivo,
  padrao = null,
}: {
  padrao?: string | null;
  opcoes: OpcaoEscolha[];
  pedidoId: number | null;
  dispositivo: Dispositivo;
}) {
  const [modo, setModo] = useState<"nenhum" | "comparar">("nenhum");
  /* O conteúdo do último modo fica montado enquanto fecha (anima) e a
     análise pedida não é refeita ao alternar. */
  const [visto, setVisto] = useState(false);
  if (opcoes.length < 2) return null;
  const escolherComparar = () => {
    setVisto(true);
    setModo((atual) => (atual === "comparar" ? "nenhum" : "comparar"));
  };
  /* O consultor ("Me ajude a escolher") NÃO fica mais dentro do acordeão
     (Fase 2): ele é um bloco visível, com o resumo sempre presente. Só o
     lado a lado continua recolhido atrás do botão. */
  const area = (conteudo: ReactNode) => (
    <div
      id="duvida-comparar"
      inert={modo !== "comparar"}
      className={
        "grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none " +
        (modo === "comparar" ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")
      }
    >
      <div className={"min-h-0 " + (modo === "comparar" ? "" : "overflow-hidden")}>
        {visto && conteudo}
      </div>
    </div>
  );
  return (
    <section
      aria-label="Compare e escolha"
      className="mt-4 rounded-2xl border border-ml-blue/20 bg-ml-blue/[0.04] p-3.5 lg:mt-3"
    >
      <p className="text-sm font-bold">Ficou em dúvida?</p>
      <p className="text-xs leading-snug text-secondary-ink">
        Receba uma análise da melhor escolha pelo preço, frete, características, vantagens e
        diferenças — ou compare lado a lado.
      </p>
      <div className="mt-2.5">
        <button
          type="button"
          onClick={escolherComparar}
          aria-expanded={modo === "comparar"}
          aria-controls="duvida-comparar"
          className={
            "inline-flex min-h-10 items-center justify-center gap-1 rounded-full border px-2 text-xs font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3] " +
            (modo === "comparar"
              ? "border-ml-blue bg-ml-blue text-white"
              : "border-ml-blue/70 bg-card text-ml-blue hover:bg-ml-blue/5")
          }
        >
          Comparar lado a lado
          <ChevronDown
            aria-hidden="true"
            className={
              "size-3.5 shrink-0 transition-transform duration-300 motion-reduce:transition-none " +
              (modo === "comparar" ? "rotate-180" : "")
            }
          />
        </button>
      </div>
      {area(<LadoALado opcoes={opcoes} padrao={padrao} />)}
      {pedidoId != null && (
        <div className="mt-3 border-t border-ml-blue/15 pt-3">
          <p className="text-xs font-bold text-success">Me ajude a escolher</p>
          <AjudaParaEscolher pedidoId={pedidoId} dispositivo={dispositivo} />
        </div>
      )}
    </section>
  );
}

function SeletorOpcao({
  opcoes,
  valor,
  mudar,
  nome,
}: {
  opcoes: OpcaoEscolha[];
  valor: string;
  mudar: (v: string) => void;
  nome: string;
}) {
  return (
    <select
      aria-label={nome}
      value={valor}
      onChange={(e) => mudar(e.target.value)}
      className="w-full min-w-0 rounded border border-border bg-card px-1 py-1 text-[11px] font-semibold"
    >
      {opcoes.map((o) => (
        <option key={o.chave} value={o.chave}>
          {rotuloDaOpcao(o)}
        </option>
      ))}
    </select>
  );
}

function LinhaLadoALado({
  nome,
  a,
  b,
  difere = false,
}: {
  nome: string;
  a: React.ReactNode;
  b: React.ReactNode;
  difere?: boolean;
}) {
  return (
    <tr className="border-t border-border align-top">
      <th className="px-1.5 py-1 text-left text-[11px] font-semibold text-secondary-ink">{nome}</th>
      <td
        className={
          "px-1.5 py-1 text-[11px] [overflow-wrap:anywhere] " +
          (difere ? "bg-amber-50 dark:bg-amber-950/30" : "")
        }
      >
        {a}
      </td>
      <td
        className={
          "px-1.5 py-1 text-[11px] [overflow-wrap:anywhere] " +
          (difere ? "bg-amber-50 dark:bg-amber-950/30" : "")
        }
      >
        {b}
      </td>
    </tr>
  );
}

function ProdutoDaOpcao({ o }: { o: OpcaoEscolha }) {
  return o.tipo === "parecido" ? (
    <span className="text-amber-800 dark:text-amber-300">
      Parecido{o.muda ? `: muda ${o.muda}` : ""}
    </span>
  ) : o.tipo === "colado" ? (
    <span>O que você colou</span>
  ) : (
    <span className="text-success">Mesmo produto</span>
  );
}

function ComprarOpcao({ o }: { o: OpcaoEscolha }) {
  return o.link ? (
    <a
      href={o.link}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-0.5 rounded bg-[#0071e3] px-2 py-1 text-[11px] font-bold text-white hover:brightness-95"
    >
      <ShieldCheck className="size-3" aria-hidden="true" />
      Comprar
    </a>
  ) : o.url ? (
    <VerNaLoja url={o.url} />
  ) : null;
}

function LadoALado({ opcoes, padrao }: { opcoes: OpcaoEscolha[]; padrao?: string | null }) {
  const colado = opcoes.find((o) => o.tipo === "colado") ?? opcoes[0]!;
  const outras = opcoes.filter((o) => o !== colado);
  /* Abre comparando com a recomendação (ou a Melhor alternativa); sem ela,
     com a outra opção mais barata. */
  const maisBarata =
    outras.find((o) => o.chave === padrao) ??
    [...outras].sort((x, y) => x.preco - y.preco)[0] ??
    opcoes[1]!;
  const [chaveA, setChaveA] = useState(colado.chave);
  const [chaveB, setChaveB] = useState(maisBarata.chave);
  const A = opcoes.find((o) => o.chave === chaveA) ?? colado;
  const B = opcoes.find((o) => o.chave === chaveB) ?? maisBarata;

  /* Características dos dois, pelo nome; em amarelo o que difere. */
  const mapa = (d: Detalhes | null) =>
    new Map((d?.caracteristicas ?? []).map((c) => [c.nome.toLowerCase(), c] as const));
  const ca = mapa(A.detalhes);
  const cb = mapa(B.detalhes);
  const nomes = [...new Set([...ca.keys(), ...cb.keys()])].slice(0, 18);
  const norm = (v: string | undefined) => (v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const barato = A.preco === B.preco ? null : A.preco < B.preco ? "A" : "B";

  const fichaDoColado = (A.detalhesDoColado || B.detalhesDoColado) && nomes.length > 0;

  return (
    <div className="mt-2 overflow-hidden rounded-md border border-border bg-card">
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-[26%]" />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr className="bg-muted/60">
            <th className="px-1.5 py-1.5 text-left text-[11px] font-semibold">Comparar</th>
            <th className="px-1 py-1.5">
              <SeletorOpcao
                opcoes={opcoes}
                valor={A.chave}
                mudar={setChaveA}
                nome="Primeira opção"
              />
            </th>
            <th className="px-1 py-1.5">
              <SeletorOpcao
                opcoes={opcoes}
                valor={B.chave}
                mudar={setChaveB}
                nome="Segunda opção"
              />
            </th>
          </tr>
        </thead>
        <tbody>
          <LinhaLadoALado
            nome="Produto"
            a={
              <span className="flex items-start gap-1.5">
                <Foto
                  src={A.imagem}
                  className="size-9 shrink-0 rounded"
                  ver={{
                    titulo: A.titulo,
                    url: A.url,
                    preco: A.preco,
                    link: A.link,
                    detalhes: A.detalhes,
                  }}
                />
                <span className="line-clamp-3">{semEntidades(A.titulo)}</span>
              </span>
            }
            b={
              <span className="flex items-start gap-1.5">
                <Foto
                  src={B.imagem}
                  className="size-9 shrink-0 rounded"
                  ver={{
                    titulo: B.titulo,
                    url: B.url,
                    preco: B.preco,
                    link: B.link,
                    detalhes: B.detalhes,
                  }}
                />
                <span className="line-clamp-3">{semEntidades(B.titulo)}</span>
              </span>
            }
          />
          <LinhaLadoALado
            nome="Preço"
            a={
              <strong className={"text-sm " + (barato === "A" ? "text-success" : "")}>
                {brl(A.preco)}
              </strong>
            }
            b={
              <strong className={"text-sm " + (barato === "B" ? "text-success" : "")}>
                {brl(B.preco)}
              </strong>
            }
            difere={barato != null}
          />
          <LinhaLadoALado
            nome="Frete"
            a={textoDoFrete(A.freteGratis, A.custoFrete)}
            b={textoDoFrete(B.freteGratis, B.custoFrete)}
            difere={A.freteGratis !== B.freteGratis}
          />
          <LinhaLadoALado
            nome="Loja"
            a={
              <>
                {A.loja ?? "—"}
                {A.lojaOficial && <SeloLojaOficial className="flex" />}
              </>
            }
            b={
              <>
                {B.loja ?? "—"}
                {B.lojaOficial && <SeloLojaOficial className="flex" />}
              </>
            }
          />
          <LinhaLadoALado
            nome="É o mesmo?"
            a={<ProdutoDaOpcao o={A} />}
            b={<ProdutoDaOpcao o={B} />}
            difere={A.tipo === "parecido" || B.tipo === "parecido"}
          />
          {(A.vantagem || B.vantagem) && (
            <LinhaLadoALado nome="Tem a mais" a={A.vantagem ?? "—"} b={B.vantagem ?? "—"} difere />
          )}
          {nomes.map((n) => {
            const x = ca.get(n);
            const y = cb.get(n);
            return (
              <LinhaLadoALado
                key={n}
                nome={(x ?? y)!.nome}
                a={x?.valor ?? "—"}
                b={y?.valor ?? "—"}
                difere={Boolean(x && y && norm(x.valor) !== norm(y.valor))}
              />
            );
          })}
          <tr className="border-t border-border">
            <td className="px-1.5 py-1.5" />
            <td className="px-1.5 py-1.5">
              <ComprarOpcao o={A} />
            </td>
            <td className="px-1.5 py-1.5">
              <ComprarOpcao o={B} />
            </td>
          </tr>
        </tbody>
      </table>
      <p className="border-t border-border px-2 py-1 text-[10px] text-secondary-ink">
        {nomes.length
          ? "Em amarelo, o que muda entre os dois."
          : "Sem ficha técnica lida nestes anúncios: confira os detalhes na página antes de comprar."}
        {fichaDoColado ? " Lojas do mesmo produto usam a ficha lida no anúncio colado." : ""}
      </p>
    </div>
  );
}

function AjudaParaEscolher({
  pedidoId,
  dispositivo,
}: {
  pedidoId: number;
  dispositivo: Dispositivo;
}) {
  const [estado, setEstado] = useState<"carregando" | "erro" | RespostaAjuda>("carregando");
  useEffect(() => {
    let vivo = true;
    setEstado("carregando");
    void fetch("/api/public/ajudar-escolher", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pedido: pedidoId }),
    })
      .then(async (r) => {
        const j = (await r.json().catch(() => null)) as RespostaAjuda | null;
        if (!vivo) return;
        setEstado(r.ok && j?.escolha?.link ? j : "erro");
      })
      .catch(() => vivo && setEstado("erro"));
    return () => {
      vivo = false;
    };
  }, [pedidoId]);

  if (estado === "carregando")
    return (
      <p
        className="mt-2 flex items-center gap-2 rounded-md bg-card p-2 text-xs text-secondary-ink"
        role="status"
      >
        <LoaderCircle className="size-4 animate-spin text-success" aria-hidden="true" />
        Pesando preço, frete, características e diferenças…
      </p>
    );
  if (estado === "erro")
    return (
      <p className="mt-2 rounded-md bg-card p-2 text-xs text-secondary-ink" role="status">
        A análise não ficou pronta agora. A melhor opção desta comparação é a que está em destaque
        acima, com o link de compra.
      </p>
    );
  const e = estado.escolha;
  return (
    <div className="mt-2 rounded-md border-2 border-success/60 bg-card p-2.5" role="status">
      <p className="inline-block rounded bg-success px-2 py-0.5 text-[11px] font-bold text-white">
        <Fogo /> Melhor escolha para você
      </p>
      <p className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug">
        {semEntidades(e.titulo)}
      </p>
      <p className="text-xs text-secondary-ink">
        {e.loja && (
          <>
            Vendido por <strong className="text-foreground">{e.loja}</strong>
          </>
        )}
        {e.lojaOficial && <SeloLojaOficial className="ml-1.5 inline-flex" />}
        {e.freteGratis === true && (
          <span className="ml-1.5 font-semibold text-success">Frete grátis</span>
        )}
      </p>
      <p className="mt-0.5 text-base font-bold tabular-nums text-success">{brl(e.preco)}</p>
      <p className="mt-1 text-xs leading-snug">{estado.resumo}</p>
      {e.tipo === "parecido" && (
        <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[11px] leading-snug text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <strong>Não é idêntico ao anúncio que você colou.</strong>
          {e.muda ? ` Muda: ${e.muda}.` : ""}
        </p>
      )}
      {estado.pontos.length > 0 && (
        <ul className="mt-2 space-y-1">
          {estado.pontos.map((p) => (
            <li key={p.n} className="rounded bg-muted/40 px-2 py-1 text-[11px] leading-snug">
              <span className="font-semibold">
                {p.loja ?? "Loja"} · {brl(p.preco)}
              </span>
              {p.aFavor && <span className="block text-success">✓ {p.aFavor}</span>}
              {p.contra && (
                <span className="block text-red-700 dark:text-red-400">✗ {p.contra}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <a
        href={e.link}
        target="_blank"
        rel="noopener noreferrer"
        className="animate-botao-destaque mt-2 block w-full rounded-md bg-[#0071e3] py-2.5 text-center text-sm font-bold text-white transition-colors hover:brightness-95"
      >
        <ShieldCheck className="mr-1.5 inline size-4 align-[-3px]" aria-hidden="true" />
        {textoDoBotao(dispositivo, `Comprar com segurança por ${brl(e.preco)}`)}
      </a>
      <p className="mt-1 text-[10px] text-secondary-ink">
        Análise feita com os preços e as informações desta comparação.
      </p>
    </div>
  );
}

/* APRENDER COM O CLIENTE (Weslei, 05/10: "aprender e melhorar"): "Faz
   sentido?" em cada parecido. "Não é equivalente" tira a indicação das
   próximas recomendações (avaliar_indicacao no banco); "Sim" só conta no
   relatório. Sem identificação de quem respondeu. */
function AvaliarIndicacao({ pedidoId, item }: { pedidoId: number; item: string }) {
  const [estado, setEstado] = useState<"parado" | "enviando" | "feito">("parado");
  async function enviar(util: boolean) {
    setEstado("enviando");
    try {
      await supabase.rpc(
        "avaliar_indicacao" as never,
        { p_pedido: pedidoId, p_item: item, p_util: util } as never,
      );
    } catch {
      /* só aprendizado: a tela segue igual */
    }
    setEstado("feito");
  }
  if (estado === "feito")
    return (
      <p className="mt-2 text-[11px] text-secondary-ink">
        Obrigado! Sua resposta melhora as próximas comparações.
      </p>
    );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-secondary-ink">
      <span>Esta indicação faz sentido para você?</span>
      <button
        type="button"
        disabled={estado === "enviando"}
        onClick={() => void enviar(true)}
        className="rounded-full border border-border px-2 py-0.5 font-semibold hover:bg-muted disabled:opacity-60"
      >
        👍 Sim
      </button>
      <button
        type="button"
        disabled={estado === "enviando"}
        onClick={() => void enviar(false)}
        className="rounded-full border border-border px-2 py-0.5 font-semibold hover:bg-muted disabled:opacity-60"
      >
        👎 Não é equivalente
      </button>
    </div>
  );
}
