import { createFileRoute } from "@tanstack/react-router";

import {
  CRITERIOS_PROATIVO,
  DIAS_SEM_REPETIR,
  MAX_PUBLICACOES_POR_CHAMADA,
  chaveProativa,
  inicioDoDiaEmSaoPaulo,
  jaPublicadoHoje,
  melhorOpcaoDoDia,
  motivoDeRecusa,
  produtoDaUrl,
  produtoPublicadoNaSemana,
  tipoDoCandidato,
  vereditoProativo,
  type CandidatoProativo,
  type EscolhaProativa,
  type NotaLida,
} from "@/lib/garimpo-proativo";
import { brl } from "@/lib/placar-garimpo";
import { chamadaAutorizada, operacaoPausada, registrarExecucao } from "@/lib/segredo-cron";
import { html, telegram } from "@/lib/telegram";
import { linkDoBot } from "@/lib/telegram-publico";
import { facebookConfigurado, publicarNoFacebook, textoSimples } from "@/lib/facebook";
import { fotoOriginalJpeg } from "@/lib/foto";
import { linhaDasAvaliacoes } from "@/lib/avaliacoes";
import { rotuloDa, temporadaDoProduto } from "@/lib/sazonal";

/* GARIMPO PROATIVO (Fase 6, decisão 3A, 09/12/2026): uma vez por dia, por
   categoria, o site re-compara os produtos mais procurados que JÁ TÊM
   comparação pronta (produtos_vistos, com a categoria e a procura de
   em_alta_catalogo e o preço fresco do acervo_ofertas) e publica a melhor
   opção do dia por categoria, com o MESMO portão do garimpo-v6
   (src/lib/garimpo-proativo.ts) e o MESMO veredito do placar
   (vereditoDoGarimpo, economia no CUSTO TOTAL). Não é varredura de
   catálogo: sem comparação pronta e fresca, sem candidato; sem candidato
   válido na categoria, o job termina sem publicar nada (nada inventado).
   1 publicação por categoria por dia e 1 vez em 7 dias por produto
   (canal_publicacoes, chave "proativo:..."). Até 4 publicações por
   chamada (?categoria= para rodar uma só categoria). ?simular=1 só lista.
   Chamada pelas tarefas do banco (pg_cron) com o cabeçalho x-cron-secret.
   A ativação do agendamento fica para depois do deploy (não há cron novo
   aqui, só a rota). */

const CURTO = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

function horaDeBrasilia(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleTimeString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/* Foto do Mercado Livre em JPEG e na maior versão (o Telegram não aceita
   webp por URL em sendPhoto): o mesmo formato de cron-garimpo.ts. */
function fotoGrande(u: string | null) {
  if (!u || !/^https?:\/\//.test(u)) return null;
  const original = fotoOriginalJpeg(u);
  if (original) return original;
  return u
    .replace(/^http:/, "https:")
    .replace(/-[A-Z](\.(?:webp|jpg|jpeg|png))$/i, "-O$1")
    .replace(/\.webp$/i, ".jpg");
}

/* Botões do post: compra (link de afiliado) e, na linha de baixo, a volta
   para o bot comparar o produto de quem está lendo o canal. Mesmo formato
   de cron-garimpo.ts. */
function teclado(link: string) {
  return {
    inline_keyboard: [
      [{ text: "🛒 Comprar com segurança", url: link }],
      [{ text: "🔎 Comparar o meu produto", url: linkDoBot("canal") }],
    ],
  };
}

/* POST DO CANAL: foto grande em cima e legenda curta em blocos, no mesmo
   formato do garimpo reativo, mas com o veredito do placar ("Economize
   R$ X no total") e o selo "Melhor opção do dia" da categoria. A economia
   é no custo total (Fase 1); o frete é grátis confirmado (portão). */
function mensagem(x: EscolhaProativa, comLink = false) {
  const c = x.candidato;
  const total = x.tipo === "mesmo" ? c.melhorPreco! : c.preco!;
  const link = x.tipo === "mesmo" ? c.melhorLink! : c.link!;
  const referencia = x.tipo === "mesmo" ? c.preco! : c.segundaPreco!;
  const pct = Math.round((x.economiaTotal / referencia) * 100);
  const v = vereditoProativo(c, x.tipo);
  const temporada = temporadaDoProduto(c.titulo);
  const hora = horaDeBrasilia(c.vistoEm);
  const blocos: Array<Array<string | null>> = [
    [
      temporada ? `${temporada.emoji} <b>${html(rotuloDa(temporada))}</b>` : null,
      `🏆 <b>Melhor opção do dia · ${html(CURTO(x.categoria, 40))}</b>`,
      `🔥 <b>${html(CURTO(c.titulo, 90))}</b>`,
    ],
    x.tipo === "menor"
      ? [
          `✅ Já é o menor preço: conferido contra ${c.lojasMaisCaras ?? 2} lojas que vendem o mesmo produto`,
        ]
      : ["✅ Mesmo produto, em outra loja"],
    [
      `💰 <b>${brl(total)}</b>`,
      x.tipo === "menor"
        ? `🏷️ Na 2ª loja mais barata: <s>${brl(referencia)}</s>`
        : `🏷️ Anúncio comparado: <s>${brl(referencia)}</s>`,
      v.tipo === "economia"
        ? `💸 <b>${html(v.titulo)}</b>${pct >= 1 ? ` (−${pct}%)` : ""}`
        : `💸 <b>${brl(x.economiaTotal)} a menos no total</b>${pct >= 1 ? ` (−${pct}%)` : ""}`,
      "🚚 Frete grátis",
    ],
    [
      c.melhorLoja || c.loja
        ? `🏪 ${html(CURTO((x.tipo === "mesmo" ? c.melhorLoja : c.loja) ?? "", 40))}${c.lojaOficial ? " · ✔️ Loja oficial" : ""}`
        : null,
      linhaDasAvaliacoes(c.nota),
      comLink ? `🛒 Comprar com segurança: ${link}` : null,
      `🕒 Preço conferido${hora ? ` às ${hora}` : ""}; pode mudar. Confira antes de comprar.`,
    ],
  ];
  return blocos
    .map((b) => b.filter((l): l is string => l != null && l !== "").join("\n"))
    .filter(Boolean)
    .join("\n\n");
}

async function garimparProativo(request: Request) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const negado = await chamadaAutorizada(request, db);
  if (negado) return negado;
  const params = new URL(request.url).searchParams;
  const simular = params.get("simular") === "1";
  const categoria = params.get("categoria")?.trim() || null;
  if (!simular && (await operacaoPausada(db))) return Response.json({ ok: true, pausada: true });
  const resumo = await registrarExecucao(
    db,
    simular ? "garimpo_proativo_simulado" : "garimpo_proativo",
    () => garimparProativoAgora(db, simular, categoria),
  );
  return Response.json(resumo, { status: resumo["ok"] === false && resumo["erro"] ? 502 : 200 });
}

type Db = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

type LinhaEmAlta = {
  produto: string;
  categoria_site: string | null;
  posicao: number | null;
  nome: string | null;
  imagem: string | null;
  preco: number | string | null;
  frete_gratis: boolean | null;
  loja_oficial: boolean | null;
  url: string | null;
  atualizado_em: string | null;
};

type LinhaVisto = {
  chave: string;
  categoria: string | null;
  titulo: string;
  imagem: string | null;
  preco: number | string | null;
  url_produto: string | null;
  link: string | null;
  loja: string | null;
  frete_gratis: boolean | null;
  melhor_preco: number | string | null;
  melhor_link: string | null;
  melhor_loja: string | null;
  melhor_frete_gratis: boolean | null;
  segunda_preco: number | string | null;
  segunda_loja: string | null;
  lojas_mais_caras: number | null;
  economia: number | string | null;
  vezes: number | null;
  visto_em: string | null;
};

const num = (v: number | string | null | undefined): number | null => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

async function garimparProativoAgora(
  db: Db,
  simular: boolean,
  categoriaFiltro: string | null,
): Promise<Record<string, unknown>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = db as any;
  const agora = Date.now();
  const desde24h = new Date(agora - 24 * 3600_000).toISOString();
  const [{ data: emAlta, error: erroAlta }, { data: vistos, error: erroVistos }] = await Promise.all([
    (() => {
      let q = t
        .from("em_alta_catalogo")
        .select("produto,categoria_site,posicao,nome,imagem,preco,frete_gratis,loja_oficial,url,atualizado_em")
        .gte("atualizado_em", new Date(agora - 3 * 24 * 3600_000).toISOString())
        .order("posicao", { ascending: true, nullsFirst: true })
        .limit(400);
      if (categoriaFiltro) q = q.eq("categoria_site", categoriaFiltro);
      return q;
    })(),
    t
      .from("produtos_vistos")
      .select(
        "chave,categoria,titulo,imagem,preco,url_produto,link,loja,frete_gratis,melhor_preco,melhor_link,melhor_loja,melhor_frete_gratis,segunda_preco,segunda_loja,lojas_mais_caras,economia,vezes,visto_em",
      )
      .gte("visto_em", desde24h)
      .order("visto_em", { ascending: false })
      .limit(500),
  ]);
  if (erroAlta || erroVistos) return { ok: false, erro: "leitura do acervo" };

  const altaPorProduto = new Map<string, LinhaEmAlta>();
  for (const l of (emAlta ?? []) as LinhaEmAlta[])
    if (l.produto && !altaPorProduto.has(l.produto)) altaPorProduto.set(l.produto, l);

  /* Acervo: importado e selo de loja oficial por produto (até 100, os
     mais procurados primeiro). Sem acervo, o importado é desconhecido e
     a linha segue (a comparação pronta já passou pelos portões do site);
     o portão de importado vale para o que o acervo conhece. */
  const produtos = [...altaPorProduto.keys()].slice(0, 100);
  const acervoPorProduto = new Map<string, { internacional: boolean; loja_oficial: boolean }>();
  if (produtos.length) {
    const { data } = await t
      .from("acervo_ofertas")
      .select("produto,internacional,loja_oficial")
      .in("produto", produtos);
    for (const l of (data ?? []) as Array<{
      produto: string;
      internacional: boolean | null;
      loja_oficial: boolean | null;
    }>)
      acervoPorProduto.set(l.produto, {
        internacional: l.internacional === true,
        loja_oficial: l.loja_oficial === true,
      });
  }

  /* Nota da oferta publicada (avaliacoes_ofertas, chave + link): a nota
     lida na página do próprio anúncio, nunca inventada. */
  const chaves = ((vistos ?? []) as LinhaVisto[]).map((v) => v.chave).filter(Boolean).slice(0, 200);
  const notaPorChaveLink = new Map<string, NotaLida>();
  if (chaves.length) {
    const { data } = await t
      .from("avaliacoes_ofertas")
      .select("chave,link,nota,total")
      .in("chave", chaves);
    for (const l of (data ?? []) as Array<{
      chave: string;
      link: string;
      nota: number | string | null;
      total: number | string | null;
    }>) {
      const nota = Number(l.nota);
      const total = Number(l.total);
      notaPorChaveLink.set(
        `${l.chave}|${l.link}`,
        Number.isFinite(nota) && nota > 0 && Number.isFinite(total) && total >= 1
          ? { nota, total }
          : null,
      );
    }
  }

  /* Junta as três fontes por produto (um candidato por produto, o mais
     fresco) e resolve a nota pelo link da oferta que seria publicada. */
  const vistosAqui = new Set<string>();
  const candidatos: CandidatoProativo[] = [];
  const barradosPorMotivo = new Map<string, number>();
  for (const v of (vistos ?? []) as LinhaVisto[]) {
    const produto = produtoDaUrl(v.url_produto);
    if (!produto || vistosAqui.has(produto)) continue;
    vistosAqui.add(produto);
    const alta = altaPorProduto.get(produto);
    const categoria = alta?.categoria_site ?? v.categoria;
    if (!categoria) continue;
    if (categoriaFiltro && categoria !== categoriaFiltro) continue;
    const acervo = acervoPorProduto.get(produto);
    const bruto = {
      preco: num(v.preco),
      freteGratis: v.frete_gratis,
      link: v.link,
      melhorPreco: num(v.melhor_preco),
      melhorLink: v.melhor_link,
      melhorFreteGratis: v.melhor_frete_gratis,
      segundaPreco: num(v.segunda_preco),
      lojasMaisCaras: v.lojas_mais_caras,
    };
    const tipo = tipoDoCandidato(bruto);
    const linkDaOferta = tipo === "mesmo" ? v.melhor_link : tipo === "menor" ? v.link : null;
    const c: CandidatoProativo = {
      produto,
      categoria,
      titulo: v.titulo ?? "",
      imagem: v.imagem ?? alta?.imagem ?? null,
      preco: bruto.preco,
      freteGratis: bruto.freteGratis,
      link: v.link,
      loja: v.loja,
      melhorPreco: bruto.melhorPreco,
      melhorLink: v.melhor_link,
      melhorLoja: v.melhor_loja,
      melhorFreteGratis: bruto.melhorFreteGratis,
      segundaPreco: bruto.segundaPreco,
      lojasMaisCaras: v.lojas_mais_caras,
      economia: num(v.economia),
      vistoEm: v.visto_em,
      vezes: v.vezes ?? 0,
      posicao: alta?.posicao ?? null,
      internacional: acervo?.internacional ?? false,
      lojaOficial: acervo?.loja_oficial ?? alta?.loja_oficial ?? false,
      nota:
        linkDaOferta != null
          ? (notaPorChaveLink.get(`${v.chave}|${linkDaOferta}`) ?? null)
          : null,
    };
    const motivo = motivoDeRecusa(c, agora);
    if (motivo) barradosPorMotivo.set(motivo, (barradosPorMotivo.get(motivo) ?? 0) + 1);
    candidatos.push(c);
  }

  const vencedores = melhorOpcaoDoDia(candidatos, agora);
  const porCategoria = [...new Set(candidatos.map((c) => c.categoria))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );

  /* Deduplicação: 1 vez por dia por categoria e 1 vez em 7 dias por
     produto (mesma tabela do garimpo reativo). */
  const limite7d = new Date(agora - DIAS_SEM_REPETIR * 24 * 3600_000).toISOString();
  const [{ data: publicadosSemana }, { data: publicadosHoje }] = await Promise.all([
    t.from("canal_publicacoes").select("chave").gte("publicado_em", limite7d).limit(500),
    t
      .from("canal_publicacoes")
      .select("chave")
      .gte("publicado_em", inicioDoDiaEmSaoPaulo(agora))
      .limit(200),
  ]);
  const chavesSemana = ((publicadosSemana ?? []) as Array<{ chave: string }>).map((p) => p.chave);
  const chavesHoje = ((publicadosHoje ?? []) as Array<{ chave: string }>).map((p) => p.chave);

  const canal = process.env["TELEGRAM_CANAL_ID"];
  const token = process.env["API_TELEGRAM"];
  const publicados: string[] = [];
  const facebook: string[] = [];
  const destaques: Array<Record<string, unknown>> = [];
  /* Maior economia primeiro: o teto por chamada publica os melhores. */
  const fila = [...vencedores].sort((a, b) => b.economiaTotal - a.economiaTotal);
  for (const x of fila) {
    const c = x.candidato;
    const link = x.tipo === "mesmo" ? c.melhorLink! : c.link!;
    const chave = chaveProativa(x.categoria, c.produto, link);
    const v = vereditoProativo(c, x.tipo);
    let situacao: string;
    if (jaPublicadoHoje(chavesHoje, x.categoria)) situacao = "ja_publicado_hoje";
    else if (produtoPublicadoNaSemana(chavesSemana, c.produto)) situacao = "ja_publicado_na_semana";
    else if (v.tipo !== "economia") situacao = "sem_veredito_de_economia";
    else if (publicados.length >= MAX_PUBLICACOES_POR_CHAMADA) situacao = "adiado_limite_chamada";
    else situacao = "pronto_para_publicar";
    if (!simular && situacao === "pronto_para_publicar" && canal && token) {
      const foto = fotoGrande(c.imagem);
      let r = foto
        ? await telegram(token, "sendPhoto", {
            chat_id: canal,
            photo: foto,
            caption: mensagem(x),
            parse_mode: "HTML",
            reply_markup: teclado(link),
          })
        : null;
      /* Só tenta o texto quando o Telegram RECUSOU a foto (ok=false); sem
         resposta é ambíguo e não manda de novo (evita post duplicado). */
      if (!foto || (r && r.ok === false))
        r = await telegram(token, "sendMessage", {
          chat_id: canal,
          text: mensagem(x, true),
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: teclado(link),
        });
      /* Recusado com resposta (ok=false): não publicou, pode tentar
         depois. Sem resposta: ambíguo, registra para não repetir às
         cegas (mesmo critério do garimpo reativo). */
      if (r && r.ok === false) {
        situacao = "telegram_recusou";
      } else {
        const messageId = (r?.result as { message_id?: number } | undefined)?.message_id ?? null;
        const { data: linha } = await t
          .from("canal_publicacoes")
          .insert({
            chave,
            pedido_id: null,
            tipo: x.tipo,
            titulo: c.titulo,
            preco: x.tipo === "mesmo" ? c.melhorPreco : c.preco,
            economia_produto: x.economiaTotal,
            link,
            message_id: messageId,
            criterios: `${CRITERIOS_PROATIVO} | economia no custo total`,
          })
          .select("id")
          .maybeSingle();
        chavesHoje.push(chave);
        chavesSemana.push(chave);
        publicados.push(chave);
        situacao = "publicado";
        /* PÁGINA DO FACEBOOK: a mesma oferta, depois do canal; falha aqui
           não desfaz nem atrasa o canal (prazo próprio, nunca lança). */
        if (facebookConfigurado()) {
          const fb = await publicarNoFacebook(
            foto,
            `${textoSimples(mensagem(x, true))}\n\n👉 Compare o seu produto: https://melhorescolha.io`,
          );
          if (fb.ok) facebook.push(chave);
          if (linha?.id)
            await t
              .from("canal_publicacoes")
              .update({
                facebook_post_id: fb.ok ? fb.postId : null,
                facebook_erro: fb.ok ? null : fb.erro,
                facebook_em: new Date().toISOString(),
              })
              .eq("id", linha.id);
        }
      }
    }
    destaques.push({
      categoria: x.categoria,
      produto: c.produto,
      tipo: x.tipo,
      titulo: c.titulo,
      loja: x.tipo === "mesmo" ? c.melhorLoja : c.loja,
      preco: c.preco,
      total: x.tipo === "mesmo" ? c.melhorPreco : c.preco,
      economiaNoTotal: x.economiaTotal,
      freteGratis: true,
      link,
      situacao,
      veredito: v.tipo === "economia" ? v.titulo : v.tipo,
      mensagem: simular ? mensagem(x) : undefined,
      foto: simular ? fotoGrande(c.imagem) : undefined,
    });
  }

  return {
    ok: true,
    simular,
    categoria: categoriaFiltro,
    canal: Boolean(canal),
    lidos: (vistos ?? []).length,
    emAlta: (emAlta ?? []).length,
    candidatos: candidatos.length,
    categorias: porCategoria,
    vencedores: vencedores.length,
    publicados: publicados.length,
    facebook: facebookConfigurado() ? facebook.length : "sem configuração",
    barradosPorMotivo: Object.fromEntries(barradosPorMotivo),
    destaques,
  };
}

export const Route = createFileRoute("/api/public/cron-garimpo-proativo")({
  server: {
    handlers: {
      GET: async ({ request }) => garimparProativo(request),
      POST: async ({ request }) => garimparProativo(request),
    },
  },
});
