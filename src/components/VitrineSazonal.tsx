/* SEÇÕES SAZONAIS E ESTRATÉGIAS DA VITRINE (Weslei, 05/10: "crie sessões
   prioritárias dessas categorias sazonais... precisa ENCANTAR... design
   profissional"; "alimentar minhas vitrines com múltiplas estratégias").
   Três fontes de oferta, todas JÁ COMPARADAS e com desconto real
   (src/lib/regra-economia.ts):
   1. mesmo produto mais barato em outra loja;
   2. alternativa de qualidade igual ou melhor (alternativa da vitrine);
   3. JÁ É O MENOR PREÇO: o próprio anúncio é o mais barato do mesmo
      produto contra pelo menos 2 lojas mais caras (vitrine_menor_preco).
   Uma seção por temporada com ofertas (Dia das Crianças; Natal
   antecipado), arte própria e contagem de dias; Black Friday antes da
   campanha só com a contagem. Depois, "Já é o menor preço" geral. Compra
   só com link de afiliado e comparação de menos de 24 h (senão "Ver o
   preço de agora"; preço velho não vira compra, regra de 02/10). */
import { VerDetalhesVitrine } from "@/components/DetalhesVitrine";
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, ChevronLeft, ChevronRight, Link2 } from "lucide-react";
import { ComprarComSeguranca, LinhaComparar } from "@/components/BotoesCartao";
import { VerNaLoja } from "@/components/BuscaPorLink";
import { itemDoEndereco } from "@/lib/avaliacoes-detalhe";

import { CenarioCampanha } from "@/components/CenarioCampanha";
import {
  identificarTema,
  TEMAS_VISUAIS,
  type PaletaCampanha,
  type TemaVisualId,
} from "@/lib/campanha-visual";
import { seloDoMenorPreco } from "@/lib/selos";
import { selosDoCartao, useSelosDaVitrine, type LinhaSelos } from "@/lib/selos-vitrine";
import { lerFretesDaVitrine, semEconomiaSemFrete } from "@/lib/frete-vitrine";
import { supabase } from "@/integrations/supabase/client";
import {
  ofertaDo,
  ofertaMenorPreco,
  type ItemMenorPreco,
  type ItemVitrine,
  type Oferta,
} from "@/lib/ofertas-vitrine";
import {
  ofertaDaCampanha,
  useCampanhasAtivas,
  useRevalidarAoVoltar,
  type CampanhaPublica,
} from "@/lib/campanhas-publicas";
import { origemDaCampanha, registrarImpressaoCampanha } from "@/lib/medicao";
import { descontoReal } from "@/lib/regra-economia";
import {
  antecipada,
  combinaComTemporada,
  diasAte,
  rotuloDa,
  SLUG_DA_TEMPORADA,
  temporadasEmDestaque,
  type Temporada,
} from "@/lib/sazonal";
import { LINK_CANAL } from "@/lib/telegram-publico";
import { propsFotoCartao } from "@/lib/foto";
import { LinhaAvaliacoes, SeloBemAvaliado } from "@/components/Avaliacoes";
import {
  avaliacaoDaOferta,
  ContextoAvaliacoes,
  lerAvaliacoesDaVitrine,
  useAvaliacoesDaVitrine,
  type MapaAvaliacoes,
} from "@/lib/avaliacoes-vitrine";
import { passaNaQualidade, reprovadaPelaAvaliacao } from "@/lib/qualidade-avaliacao";
import { atributoProduto } from "@/lib/perfil-visitante";
import {
  categoriaBlackFriday,
  ofertaExtraBlackFriday,
  ofertasBlackFriday,
  type LinhaBlackFriday,
} from "@/lib/black-friday";
import { vitrineSemImpossivel } from "@/lib/preco-suspeito";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Todas as ofertas válidas (as três estratégias), sem repetir produto.
    Mesmo produto e alternativa: desconto real (regra-economia). Menor
    preço: o mais barato contra pelo menos 2 lojas (menorPrecoVale). */
export function useOfertas() {
  const [itens, setItens] = useState<ItemVitrine[]>([]);
  const [menores, setMenores] = useState<ItemMenorPreco[]>([]);
  const [notas, setNotas] = useState<MapaAvaliacoes>(() => new Map());
  const [carregou, setCarregou] = useState(false);
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [v, m, fretes] = await Promise.all([
          supabase.rpc("vitrine" as never, { p_limite: 300 } as never),
          supabase.rpc("vitrine_menor_preco" as never, { p_limite: 300 } as never),
          lerFretesDaVitrine(),
        ]);
        if (!vivo) return;
        const chaves = [
          ...(Array.isArray(v.data) ? (v.data as ItemVitrine[]) : []),
          ...(Array.isArray(m.data) ? (m.data as ItemMenorPreco[]) : []),
        ].map((i) => i.chave);
        const mapa = await lerAvaliacoesDaVitrine(chaves);
        if (!vivo) return;
        setNotas(mapa);
        if (Array.isArray(v.data))
          setItens(
            semEconomiaSemFrete((v.data as ItemVitrine[]).map(vitrineSemImpossivel), fretes),
          );
        if (Array.isArray(m.data))
          setMenores(
            (m.data as ItemMenorPreco[]).filter((i) => fretes.get(i.chave)?.frete_gratis === true),
          );
      } catch {
        /* sem dados: as seções mostram o estado vazio */
      } finally {
        if (vivo) setCarregou(true);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);
  const ofertas = useMemo(() => {
    const vistas = new Set<string>();
    const lista: Oferta[] = [];
    /* QUALIDADE PRIMEIRO (Weslei, 18/10): só a oferta com nota 4,5 ou mais
       lida no anúncio (src/lib/qualidade-avaliacao.ts). */
    const exigir = notas.size > 0;
    for (const o of [...itens.map(ofertaDo), ...menores.map(ofertaMenorPreco)]) {
      if (!o || vistas.has(o.chave)) continue;
      if (o.tipo !== "menor" && !descontoReal(o.economia, o.antes)) continue;
      if (!passaNaQualidade(avaliacaoDaOferta(notas, o.chave, o.link), exigir)) continue;
      vistas.add(o.chave);
      /* Economy only survives with melhor_frete_gratis, "menor" only with
         frete_gratis, alternatives require alt_frete_gratis: all confirmed. */
      lista.push({ ...o, freteGratis: true });
    }
    /* Economia de verdade primeiro; "menor preço" com diferença pequena
       depois dos descontos maiores. */
    return lista.sort((a, b) => b.economia - a.economia);
  }, [itens, menores, notas]);
  return { ofertas, carregou };
}

export const daTemporada = (t: Temporada, ofertas: Oferta[]) =>
  ofertas.filter((o) => combinaComTemporada(t, o.titulo));

/** Extra Black Friday pool (26/11: "adicione o maximo de produtos"):
    compared in 7 days, or best rated catalog listings read in 72 h
    (ofertas_black_friday, 27/11: "produtos de qualidade excelente"). */
export function useOfertasBlackFriday(ativa = true) {
  const [lista, setLista] = useState<Oferta[]>([]);
  useEffect(() => {
    if (!ativa) return;
    let vivo = true;
    void (async () => {
      try {
        const { data } = await supabase.rpc(
          "ofertas_black_friday" as never,
          { p_limite: 200 } as never,
        );
        if (vivo && Array.isArray(data))
          setLista(
            (data as LinhaBlackFriday[])
              .map((l) => ofertaExtraBlackFriday(l))
              .filter((o): o is Oferta => o != null),
          );
      } catch {
        /* no reading: the curated list alone */
      }
    })();
    return () => {
      vivo = false;
    };
  }, [ativa]);
  return lista;
}

/* ------------------------------------------------------------------
   VITRINE DE CAMPANHAS (Weslei, 05/10: experiência visual encantadora,
   profissional e alinhada à marca; identificar o tema de cada campanha e
   adaptar arte, símbolos, cores e composição). O tema vem de
   identificarTema (configurado > conteúdo > neutro) e a paleta, a arte e os
   textos, de src/lib/campanha-visual.ts. Títulos, preços, datas e botões
   ficam no HTML, separados da arte. */

/* Campanha para a vitrine: as temporadas e qualquer campanha futura (outra
   data, categoria) com o mínimo para identificar o tema e contar os dias. */
export type CampanhaVitrine = {
  id: string;
  nome: string;
  emoji?: string;
  inicio: string;
  fim: string;
  dia: string;
  pagina?: string | undefined;
  temaVisual?: TemaVisualId;
  titulo?: string;
  tituloDestaque?: string;
  descricao?: string;
  descricaoConteudo?: string;
  categorias?: ReadonlyArray<{ nome: string }>;
  /* Campanha sem data de verdade (mais vendidos): rótulo fixo no lugar da
     contagem (nunca contador regressivo inventado). */
  rotulo?: string;
  /* Endereço na tabela campanhas (medição de impressões e cliques). */
  slug?: string;
};

/** Tema de UMA campanha (campanhas simultâneas não se misturam). */
export function temaDaCampanha(c: CampanhaVitrine, lista: Oferta[]) {
  return identificarTema({
    temaConfigurado: c.temaVisual ?? null,
    nome: c.nome,
    descricao: c.descricaoConteudo ?? c.descricao ?? null,
    categorias: (c.categorias ?? []).map((x) => x.nome),
    produtos: lista.map((o) => o.titulo),
  });
}

const comoTemporada = (c: CampanhaVitrine) => c as unknown as Temporada;

function contagem(c: CampanhaVitrine) {
  if (c.rotulo) return c.rotulo;
  const t = comoTemporada(c);
  const d = diasAte(t);
  const data = `${c.dia.slice(8, 10)}/${c.dia.slice(5, 7)}`;
  if (antecipada(t)) return `${c.nome} em ${d} ${d === 1 ? "dia" : "dias"} · ${data}`;
  return d === 0 ? `${c.nome} é hoje` : `Faltam ${d} ${d === 1 ? "dia" : "dias"} · ${data}`;
}

const dataCurta = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        timeZone: "America/Sao_Paulo",
      })
    : null;

/* Ícone do Telegram (avião de papel), desenhado aqui. */
export function IconeTelegram({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
      <path d="M21.6 3.2 2.9 10.4c-1.3.5-1.3 1.2-.2 1.6l4.8 1.5 1.8 5.6c.2.7.4.9.9.9.4 0 .6-.2.9-.5l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.4-1.5Zm-3.5 3.6-8.6 7.8-.4 3.4-1.5-4.7 10.2-6.4c.5-.3.9 0 .3 0Z" />
    </svg>
  );
}

export function BotaoTelegram({ p, texto }: { p: PaletaCampanha; texto: string }) {
  return (
    <a
      href={LINK_CANAL}
      target="_blank"
      rel="noopener noreferrer"
      data-origem="sazonal"
      className="campanha-botao inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
      style={{
        borderColor: p.borda,
        color: p.texto,
        background: p.superficie,
        outlineColor: p.destaque,
      }}
    >
      <span className="grid size-5 place-items-center rounded-full bg-[#2aabee] text-white">
        <IconeTelegram className="size-3" />
      </span>
      {texto}
    </a>
  );
}

/* Classificação do cartão: o que está sendo comparado, com o dado. */
function classificacao(o: Oferta) {
  /* Curadoria manual (ex.: Em alta no TikTok): sem 2ª loja medida, não afirma comparação. */
  if (!(o.antes > o.preco)) {
    return {
      chip: "Preço conferido",
      chipClasse: "bg-[#f0f0f3] text-[#3a3a3c]",
      linha: <>Preço do anúncio, sem comparação com outras lojas</>,
    };
  }
  if (o.tipo === "menor") {
    const selo = seloDoMenorPreco(o.lojas ?? null, o.preco, o.antes);
    return {
      chip: selo?.texto ?? "Melhor preço",
      chipClasse: "bg-[#e8f1fd] text-[#0058b0]",
      linha: (
        <>
          {selo?.nota ?? "entre as lojas consultadas"} · 2ª loja{" "}
          <span className="tabular-nums">{brl(o.antes)}</span>
        </>
      ),
    };
  }
  const aMenos = (
    <strong className="font-bold text-[#14692e] tabular-nums">{brl(o.economia)} a menos</strong>
  );
  return o.tipo === "parecido"
    ? {
        chip: "Parecido",
        chipClasse: "bg-[#fff4e0] text-[#8a5300]",
        linha: (
          <>
            {aMenos} que o anúncio comparado (
            <span className="line-through tabular-nums">{brl(o.antes)}</span>). Não é idêntico.
          </>
        ),
      }
    : {
        chip: "Mesmo produto",
        chipClasse: "bg-[#e8f5ec] text-[#14692e]",
        linha: (
          <>
            {aMenos} que em outra loja (
            <span className="line-through tabular-nums">{brl(o.antes)}</span>)
          </>
        ),
      };
}

export function CartaoOferta({
  o,
  className = "",
  atraso = 0,
  selos,
}: {
  o: Oferta;
  className?: string;
  atraso?: number;
  selos?: LinhaSelos | undefined;
}) {
  const c = classificacao(o);
  const s = selosDoCartao(o, selos);
  const avaliacoes = useContext(ContextoAvaliacoes);
  const avaliacao = avaliacaoDaOferta(avaliacoes, o.chave, o.link);
  const quando = o.recente ? "Conferido hoje" : `Preço de ${dataCurta(o.vistoEm) ?? "antes"}`;
  return (
    <li
      {...atributoProduto({
        chave: o.chave,
        titulo: o.titulo,
        preco: o.preco,
        foto: o.imagem,
        url: o.urlProduto,
      })}
      className={`campanha-entra campanha-cartao group relative flex flex-col overflow-hidden rounded-2xl bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.18)] ring-1 ring-black/5 ${className}`}
      style={{ animationDelay: `${Math.min(atraso, 8) * 50}ms` }}
    >
      {/* Foto sempre dentro da área (05/10: fotos grandes estouravam o
          cartão): quadro de proporção fixa e imagem absoluta com
          object-contain. Nada por cima da foto (Weslei, 18/10: "não
          competindo com a foto"); tocar nela abre fotos e detalhes. */}
      <VerDetalhesVitrine
        chave={o.chave}
        titulo={o.titulo}
        imagem={o.imagem}
        preco={o.preco}
        link={o.link}
        vistoEm={o.vistoEm ?? null}
        urlProduto={o.urlProduto}
        className="w-full"
        coracao
        gatilho={
          <span className="relative block aspect-[4/3] overflow-hidden bg-white">
            {o.imagem ? (
              <img
                {...propsFotoCartao(o.imagem)}
                alt={o.titulo}
                width={200}
                height={200}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-contain p-3 transition-transform duration-300 ease-out motion-safe:group-hover:scale-[1.03]"
              />
            ) : (
              <span className="absolute inset-0 grid place-items-center text-[11px] text-[#86868b]">
                Foto indisponível
              </span>
            )}
          </span>
        }
      />
      <div className="flex flex-1 flex-col border-t border-[#f0f0f2] p-3">
        {/* Abaixo da foto, a classificação (altura fixa: os títulos alinham). */}
        <p className="flex min-h-5 flex-wrap items-center gap-1">
          {o.selo && (
            <span className="whitespace-nowrap rounded-full bg-[#121218] px-2 py-0.5 text-[10px] font-bold text-white">
              🖤 {o.selo}
            </span>
          )}
          <span
            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${c.chipClasse}`}
          >
            {c.chip}
          </span>
        </p>
        <p className="mt-1.5 line-clamp-2 min-h-[2.5em] text-[12px] font-semibold leading-snug">
          {o.titulo}
        </p>
        <p className="mt-1.5 text-[17px] font-extrabold leading-none tracking-tight tabular-nums">
          {brl(o.preco)}
        </p>
        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#515154]">{c.linha}</p>
        {(s.menor30d || s.freteGratis || s.vendedor) && (
          <p className="mt-1 flex flex-wrap gap-1">
            {s.menor30d && (
              <span className="rounded-full bg-[#fde8e8] px-2 py-0.5 text-[10px] font-bold text-[#b3261e]">
                🔥 Menor preço dos últimos 30 dias
              </span>
            )}
            {s.freteGratis && (
              <span className="rounded-full bg-[#e8f5ec] px-2 py-0.5 text-[10px] font-bold text-[#14692e]">
                Frete grátis confirmado
              </span>
            )}
            {s.vendedor && (
              <span className="rounded-full bg-[#e8f1fd] px-2 py-0.5 text-[10px] font-bold text-[#0058b0]">
                {s.vendedor}
              </span>
            )}
          </p>
        )}
        <p className="mt-0.5 truncate text-[11px] text-[#6e6e73]">
          {o.loja ? `Vendido por ${o.loja}` : " "}
        </p>
        <LinhaAvaliacoes resumo={avaliacao} titulo={o.titulo} link={o.link} />
        <SeloBemAvaliado resumo={avaliacao} className="mt-0.5 self-start" />
        <p className="mt-0.5 text-[10px] text-[#86868b]">{quando}</p>
        <div className="mt-auto space-y-1.5 pt-3">
          {o.link ? (
            <ComprarComSeguranca link={o.link} origem="sazonal" />
          ) : (
            /* Sem link guardado: o do próprio anúncio sai no clique. */
            o.urlProduto &&
            /^MLB\d/.test(itemDoEndereco(o.urlProduto) ?? "") && (
              <VerNaLoja url={o.urlProduto} grande />
            )
          )}
          {(o.urlProduto || o.link) && (
            <LinhaComparar url={(o.urlProduto ?? o.link)!} titulo={o.titulo} />
          )}
          <VerDetalhesVitrine
            chave={o.chave}
            titulo={o.titulo}
            imagem={o.imagem}
            preco={o.preco}
            link={o.link}
            vistoEm={o.vistoEm ?? null}
            urlProduto={o.urlProduto}
            rotulo="Detalhes"
            className="mt-1 min-h-7 w-full"
          />
        </div>
      </div>
    </li>
  );
}

/* Convite "Tem um produto em mente?": do tamanho de um cartão, integrado à
   grade (data-convite-colar esconde o botão flutuante enquanto aparece). */
function CartaoColar({
  p,
  natal,
  naHome,
  className = "",
}: {
  p: PaletaCampanha;
  natal: boolean;
  naHome: boolean;
  className?: string;
}) {
  const conteudo = (
    <>
      <span
        className="grid size-10 place-items-center rounded-full"
        style={{ background: p.destaque, color: p.sobreDestaque }}
      >
        <Link2 className="size-5" aria-hidden="true" />
      </span>
      <span className="mt-2.5 text-[14px] font-bold leading-snug" style={{ color: p.texto }}>
        {natal ? "Já escolheu o presente?" : "Tem um produto em mente?"}
      </span>
      <span className="mt-1 text-[12px] leading-snug" style={{ color: p.textoSuave }}>
        Cole o link e eu comparo com as outras lojas em menos de 2 minutos.
      </span>
      <span
        className="mt-3 inline-flex min-h-9 items-center rounded-full px-4 text-[12px] font-bold"
        style={{ background: p.destaque, color: p.sobreDestaque }}
      >
        Colar o link
      </span>
    </>
  );
  const classe =
    "campanha-cartao flex h-full w-full flex-col items-center justify-center rounded-2xl border p-4 text-center focus-visible:outline-2 focus-visible:outline-offset-2";
  const estilo = { borderColor: p.borda, background: p.cartao, outlineColor: p.destaque };
  return (
    <li className={`flex ${className}`} data-convite-colar>
      {naHome ? (
        <a href="#colar-link" className={classe} style={estilo}>
          {conteudo}
        </a>
      ) : (
        <Link to="/" className={classe} style={estilo}>
          {conteudo}
        </Link>
      )}
    </li>
  );
}

/* Grade: celular em carrossel (produtos à mão logo abaixo do destaque); PC
   em 5 colunas, completada pelo convite quando há poucos. */
export function GradeOfertas({
  p,
  lista: todasDaLista,
  naHome = true,
  natal = false,
  fileira = true,
}: {
  p: PaletaCampanha;
  lista: Oferta[];
  naHome?: boolean;
  natal?: boolean;
  /* Uma fileira com rolagem lateral (Weslei, 05/10: "as vitrines estão
     muito grande"); a página da temporada mostra a grade completa. */
  fileira?: boolean;
}) {
  const trilho = useRef<HTMLUListElement>(null);
  const chavesDaLista = useMemo(() => todasDaLista.map((o) => o.chave), [todasDaLista]);
  const avaliacoes = useAvaliacoesDaVitrine(chavesDaLista);
  const selos = useSelosDaVitrine(chavesDaLista);
  /* Campanha curada no servidor duas vezes por dia: nota que caiu depois
     da curadoria também tira o cartão (só a nota baixa conhecida barra). */
  const lista = todasDaLista.filter(
    (o) => !reprovadaPelaAvaliacao(avaliacaoDaOferta(avaliacoes, o.chave, o.link)),
  );
  const rolar = (lado: 1 | -1) => {
    const el = trilho.current;
    if (el) el.scrollBy({ left: lado * el.clientWidth * 0.85, behavior: "smooth" });
  };
  if (!fileira) {
    const completar = lista.length < 5 || lista.length % 5 !== 0;
    const largura = "w-[56%] shrink-0 snap-start min-[480px]:w-[38%] sm:w-auto";
    return (
      <ContextoAvaliacoes.Provider value={avaliacoes}>
        <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-3 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5">
          {lista.map((o, i) => (
            <CartaoOferta
              key={o.chave}
              o={o}
              atraso={i}
              className={largura}
              {...(selos.has(o.chave) ? { selos: selos.get(o.chave) as LinhaSelos } : {})}
            />
          ))}
          {completar && <CartaoColar p={p} natal={natal} naHome={naHome} className={largura} />}
        </ul>
      </ContextoAvaliacoes.Provider>
    );
  }
  const largura = "w-[64%] shrink-0 snap-start min-[480px]:w-[40%] sm:w-[206px]";
  return (
    <ContextoAvaliacoes.Provider value={avaliacoes}>
      <div className="relative">
        <ul
          ref={trilho}
          className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] sm:mx-0 sm:scroll-px-0 sm:px-0"
        >
          {lista.map((o, i) => (
            <CartaoOferta
              key={o.chave}
              o={o}
              atraso={i}
              className={largura}
              {...(selos.has(o.chave) ? { selos: selos.get(o.chave) as LinhaSelos } : {})}
            />
          ))}
          <CartaoColar p={p} natal={natal} naHome={naHome} className={largura} />
        </ul>
        {lista.length > 4 && (
          <>
            <button
              type="button"
              onClick={() => rolar(-1)}
              aria-label="Ver anteriores"
              className="absolute -left-3 top-[52px] hidden size-10 place-items-center rounded-full bg-white text-[#1d1d1f] shadow-md ring-1 ring-black/5 hover:bg-[#f5f5f7] focus-visible:outline-2 focus-visible:outline-[#0071e3] sm:grid"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => rolar(1)}
              aria-label="Ver mais"
              className="absolute -right-3 top-[52px] hidden size-10 place-items-center rounded-full bg-white text-[#1d1d1f] shadow-md ring-1 ring-black/5 hover:bg-[#f5f5f7] focus-visible:outline-2 focus-visible:outline-[#0071e3] sm:grid"
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </ContextoAvaliacoes.Provider>
  );
}

/* Impressão da campanha: conta uma vez quando metade da seção aparece na
   tela (só com consentimento de análise; src/lib/medicao.ts). */
function useImpressaoCampanha(slug: string | null) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!slug || !el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) {
          registrarImpressaoCampanha(slug);
          obs.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [slug]);
  return ref;
}

/* Campanha do banco (sem calendário) no formato da vitrine: título em duas
   partes pelo nome ("Mais vendidos" + "com preço conferido"). */
export function campanhaDoBanco(c: CampanhaPublica, comPagina = true): CampanhaVitrine {
  const corte = c.nome.search(/ (com|em) /);
  const tema =
    c.tema_visual && c.tema_visual in TEMAS_VISUAIS ? (c.tema_visual as TemaVisualId) : null;
  return {
    id: c.slug,
    slug: c.slug,
    nome: c.nome,
    inicio: c.inicia_em.slice(0, 10),
    fim: c.termina_em.slice(0, 10),
    dia: c.termina_em.slice(0, 10),
    ...(comPagina ? { pagina: `/campanhas/${c.slug}` } : {}),
    ...(tema ? { temaVisual: tema } : {}),
    titulo: corte > 0 ? c.nome.slice(0, corte) : c.nome,
    tituloDestaque: corte > 0 ? c.nome.slice(corte + 1) : "",
    ...(c.beneficio_texto ? { descricao: c.beneficio_texto } : {}),
    rotulo:
      c.demanda_tipo === "mais_vendidos" ? "Mais vendidos · preço conferido" : "Preço conferido",
  };
}

/** Ofertas de uma campanha do banco (curadas), sem repetir produto. */
export function ofertasDaCampanha(c: CampanhaPublica, usados?: Set<string>) {
  const agora = Date.now();
  const lista: Oferta[] = [];
  for (const p of c.produtos ?? []) {
    const o = ofertaDaCampanha(p, agora);
    if (!o || !o.link || usados?.has(o.chave)) continue;
    /* Calendar campaigns are curated by the agent with confirmed free
       shipping; manual ones (TikTok picks) may not be. */
    lista.push(c.fonte === "calendario" ? { ...o, freteGratis: true } : o);
  }
  return lista;
}

/* Destaque de uma campanha com ofertas: título curto em duas partes,
   descrição de uma linha, ações e a arte do tema com as fotos reais. */
export function SecaoCampanha({
  c,
  lista,
  total,
  naHome = true,
  filtro,
  fileira = true,
}: {
  c: CampanhaVitrine;
  lista: Oferta[];
  total: number;
  naHome?: boolean;
  /* Campaign page (26/11): category selector above the grid, full grid. */
  filtro?: ReactNode;
  fileira?: boolean;
}) {
  const { tema } = temaDaCampanha(c, lista);
  const v = TEMAS_VISUAIS[tema];
  const p = v.paleta;
  const titulo = c.titulo ?? v.titulo;
  const destaque = c.tituloDestaque ?? v.tituloDestaque;
  const descricao = c.descricao ?? v.descricao;
  const fotos = lista.map((o) => o.imagem);
  const ref = useImpressaoCampanha(c.slug ?? null);
  return (
    <section
      ref={ref}
      aria-labelledby={`campanha-${c.id}`}
      data-tema={tema}
      data-origem={c.slug ? origemDaCampanha(c.slug) : undefined}
      className="campanha-entra relative overflow-hidden rounded-[28px] shadow-[0_10px_40px_-18px_rgba(0,0,0,0.25)]"
      style={{ background: p.fundo, color: p.texto }}
    >
      {/* Cenário de estúdio: no celular, faixa no topo que some no fundo; no
          PC, a lateral direita do destaque, fundida no fundo da seção. O texto
          começa DEPOIS da faixa (18/10: o selo e o título ficavam em cima da
          arte, "competindo com a foto"). */}
      <CenarioCampanha
        tema={tema}
        fundir="baixo"
        cartao={false}
        className="relative h-40 md:hidden"
      />
      <CenarioCampanha
        tema={tema}
        fotos={fotos}
        fundir="ambos"
        className="absolute right-0 top-0 hidden h-[260px] w-[50%] md:block"
      />
      <div className="relative mt-3 px-5 pt-0 sm:px-7 md:mt-0 md:flex md:min-h-[260px] md:items-center md:pt-5">
        <div className="min-w-0 md:max-w-[48%]">
          <p
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
            style={{
              background: p.superficie,
              color: p.rotulo,
              boxShadow: `inset 0 0 0 1px ${p.borda}`,
            }}
          >
            {c.emoji && <span aria-hidden="true">{c.emoji}</span>}
            {contagem(c)}
          </p>
          <h2
            id={`campanha-${c.id}`}
            className="mt-2.5 text-[22px] font-extrabold leading-[1.15] tracking-tight sm:text-[28px]"
          >
            {titulo} <span style={{ color: p.realce }}>{destaque}</span>
          </h2>
          <p
            className="mt-1.5 max-w-[60ch] text-[13px] leading-relaxed sm:text-[14px]"
            style={{ color: p.textoSuave }}
          >
            {descricao}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {c.pagina ? (
              <Link
                to={c.pagina as "/natal"}
                className="campanha-botao inline-flex min-h-10 items-center rounded-full px-5 py-2 text-[13px] font-bold shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ background: p.destaque, color: p.sobreDestaque, outlineColor: p.destaque }}
              >
                {total > lista.length ? `Ver todos os ${total}` : `Ver os ${total} achados`}
              </Link>
            ) : (
              <a
                href={`#ofertas-${c.id}`}
                className="campanha-botao inline-flex min-h-10 items-center rounded-full px-5 py-2 text-[13px] font-bold shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ background: p.destaque, color: p.sobreDestaque, outlineColor: p.destaque }}
              >
                Ver os {total} achados
              </a>
            )}
            <BotaoTelegram p={p} texto="Receber no Telegram" />
          </div>
        </div>
      </div>
      <div id={`ofertas-${c.id}`} className="px-4 pb-5 pt-4 sm:px-7 sm:pb-6">
        {filtro}
        <GradeOfertas
          p={p}
          lista={lista}
          naHome={naHome}
          natal={tema === "natal"}
          fileira={fileira}
        />
      </div>
    </section>
  );
}

/* Campanha sem oferta conferida ainda (ativa) ou futura que só mostra a
   contagem (Black Friday antes da campanha). */
export function CartaoCampanhaCompacta({ c, futura }: { c: CampanhaVitrine; futura: boolean }) {
  const { tema } = temaDaCampanha(c, []);
  const p = TEMAS_VISUAIS[tema].paleta;
  const d = diasAte(comoTemporada(c));
  return (
    <section
      aria-labelledby={`campanha-${c.id}`}
      data-tema={tema}
      className="campanha-entra relative overflow-hidden rounded-[28px] shadow-[0_10px_40px_-18px_rgba(0,0,0,0.25)]"
      style={{ background: p.fundo, color: p.texto }}
    >
      <CenarioCampanha
        tema={tema}
        fundir="esquerda"
        cartao={false}
        className="absolute inset-y-0 right-0 hidden w-[46%] md:block"
      />
      <div className="relative grid items-center gap-4 px-5 py-5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-7 md:min-h-[150px] md:grid-cols-[auto_minmax(0,1fr)_auto] md:pr-[30%]">
        <div
          className="grid size-[76px] place-items-center rounded-2xl text-center"
          style={{ background: p.superficie, boxShadow: `inset 0 0 0 1px ${p.borda}` }}
        >
          <span
            className="text-[30px] font-extrabold leading-none tabular-nums"
            style={{ color: p.rotulo }}
          >
            {d}
          </span>
          <span
            className="-mt-4 text-[10px] font-bold uppercase tracking-wider"
            style={{ color: p.textoSuave }}
          >
            {d === 1 ? "dia" : "dias"}
          </span>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: p.rotulo }}>
            {c.emoji && <span aria-hidden="true">{c.emoji} </span>}
            {c.nome} · {c.dia.slice(8, 10)}/{c.dia.slice(5, 7)}
          </p>
          <h2
            id={`campanha-${c.id}`}
            className="mt-1 text-lg font-extrabold tracking-tight sm:text-xl"
          >
            {d === 0
              ? `${c.nome} é hoje`
              : `Faltam ${d} ${d === 1 ? "dia" : "dias"} para a ${c.nome}`}
          </h2>
          <p className="mt-1 max-w-[60ch] text-sm" style={{ color: p.textoSuave }}>
            {futura
              ? "As ofertas aparecem aqui quando a campanha começar. Até lá, acompanhe o preço do que você quer: na data, você vê se o desconto é de verdade."
              : "Os achados aparecem aqui assim que forem conferidos. Cole o link do produto que você quer e eu comparo agora."}
          </p>
        </div>
        <BotaoTelegram p={p} texto="Avisar no Telegram" />
      </div>
    </section>
  );
}

/** Ofertas de uma temporada: a lista curada da campanha no banco (vendedor
    confiável, nota, peça, frescor...) ou, sem a leitura do banco, a conta
    local de sempre. Campanha pausada ou vencida no banco: lista vazia. */
export function useOfertasDaTemporada(t: Temporada) {
  const { ofertas, carregou } = useOfertas();
  const { campanhas, carregou: carregouCampanhas } = useCampanhasAtivas();
  const lista = useMemo(() => {
    if (!campanhas) return daTemporada(t, ofertas);
    const db = campanhas.find((c) => c.slug === SLUG_DA_TEMPORADA[t.id]);
    return db ? ofertasDaCampanha(db) : [];
  }, [campanhas, ofertas, t]);
  return { lista, carregou: campanhas ? carregouCampanhas : carregou };
}

export function VitrineSazonal({
  soAtiva = false,
}: {
  /* Home (27/10, 5º bloco): só campanha ativa com ofertas reais; sem a
     contagem de campanha futura nem o "Melhor preço entre as lojas". */
  soAtiva?: boolean;
} = {}) {
  const [temporadas, setTemporadas] = useState(() => temporadasEmDestaque());
  /* Aba esquecida aberta: ao voltar depois de 10 min, refaz o calendário
     (a campanha que acabou some). */
  useRevalidarAoVoltar(() => setTemporadas(temporadasEmDestaque()));
  const { ofertas, carregou: carregouOfertas } = useOfertas();
  const { campanhas, carregou: carregouCampanhas } = useCampanhasAtivas();
  const carregou = campanhas ? carregouCampanhas : carregouOfertas;
  const extrasBlackFriday = useOfertasBlackFriday(
    temporadas.some((t) => t.id === "black_friday" && !antecipada(t)),
  );

  const secoes = useMemo(() => {
    const usados = new Set<string>();
    const doCalendario = temporadas
      .filter((t) => !antecipada(t) || t.ofertasAntecipadas)
      .flatMap((t): Array<{ c: CampanhaVitrine; lista: Oferta[]; total: number }> => {
        if (campanhas) {
          const db = campanhas.find((c) => c.slug === SLUG_DA_TEMPORADA[t.id]);
          if (!db) return [];
          /* Até 24 por seção, só a lista curada da campanha. Black Friday
             (26/11): curated first, then every other valid offer. */
          const bf = t.id === "black_friday";
          const todas = bf
            ? ofertasBlackFriday([
                ofertasDaCampanha(db, usados),
                ofertas.filter(
                  (o) => combinaComTemporada(t, o.titulo) || categoriaBlackFriday(o.titulo),
                ),
                extrasBlackFriday,
              ]).filter((o) => !usados.has(o.chave))
            : ofertasDaCampanha(db, usados);
          const lista = todas.slice(0, 24);
          lista.forEach((o) => usados.add(o.chave));
          /* Black Friday has no calendar page: its campaign page (26/11). */
          const pagina = bf ? `/campanhas/${db.slug}` : t.pagina;
          return [
            {
              c: { ...t, slug: db.slug, ...(pagina ? { pagina } : {}) },
              lista,
              total: bf ? todas.length : db.produtos.length,
            },
          ];
        }
        const todas = daTemporada(t, ofertas).filter((o) => !usados.has(o.chave));
        const lista = todas.slice(0, 24);
        lista.forEach((o) => usados.add(o.chave));
        return [{ c: t, lista, total: todas.length }];
      });
    /* Campanhas do banco sem calendário (mais vendidos...): só com pelo
       menos 3 produtos que não estão nas seções acima. */
    const doBanco = (campanhas ?? [])
      .filter((c) => c.fonte !== "calendario")
      .map((c) => {
        const lista = ofertasDaCampanha(c, usados).slice(0, 24);
        if (lista.length >= 3) lista.forEach((o) => usados.add(o.chave));
        return { c: campanhaDoBanco(c), lista, total: c.produtos.length };
      })
      .filter((x) => x.lista.length >= 3);
    return [...doCalendario, ...doBanco];
  }, [ofertas, temporadas, campanhas, extrasBlackFriday]);

  /* "Já é o menor preço" fora das temporadas (estratégia geral). */
  const menores = useMemo(() => {
    const nasSecoes = new Set(secoes.flatMap((x) => x.lista.map((o) => o.chave)));
    return ofertas.filter((o) => o.tipo === "menor" && !nasSecoes.has(o.chave)).slice(0, 10);
  }, [ofertas, secoes]);

  /* Black Friday antes da campanha (Weslei, 05/10: "as lojas ainda não
     entraram na mesma campanha"): só a contagem de dias, sem ofertas. */
  const futuras = temporadas.filter((t) => antecipada(t) && !t.ofertasAntecipadas);

  if (soAtiva && !secoes.some((x) => x.lista.length > 0)) return null;
  if (!secoes.length && !futuras.length && menores.length < 2) return null;

  return (
    <div className="mt-8 space-y-6" data-origem="sazonal">
      {secoes.map(({ c, lista, total }) =>
        lista.length > 0 ? (
          <SecaoCampanha key={c.id} c={c} lista={lista} total={total} />
        ) : carregou && !c.rotulo && !soAtiva ? (
          <CartaoCampanhaCompacta key={c.id} c={c} futura={false} />
        ) : null,
      )}

      {!soAtiva && menores.length >= 2 && (
        <section
          aria-labelledby="campanha-menor-preco"
          className="campanha-entra overflow-hidden rounded-[28px] border border-border bg-card p-4 shadow-sm sm:p-7"
        >
          <p className="inline-flex items-center gap-1.5 rounded-full bg-[#e8f1fd] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#0058b0]">
            <BadgeCheck className="size-3.5" aria-hidden="true" />
            Conferido em várias lojas
          </p>
          <h2 id="campanha-menor-preco" className="mt-3 text-2xl font-extrabold tracking-tight">
            Melhor preço entre as lojas
          </h2>
          <p className="mt-1 max-w-[60ch] text-sm text-secondary-ink">
            O anúncio já é o mais barato entre as lojas consultadas que vendem o mesmo produto. A
            diferença para a 2ª loja aparece em cada cartão.
          </p>
          <div className="mt-4">
            <GradeOfertas p={TEMAS_VISUAIS.neutro.paleta} lista={menores} />
          </div>
        </section>
      )}

      {!soAtiva && futuras.map((t) => <CartaoCampanhaCompacta key={t.id} c={t} futura />)}
    </div>
  );
}
