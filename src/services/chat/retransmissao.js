const { MODO_ENVIO } = require('../../config');
const { layoutPorModo } = require('../dashboard/layout');
const { medir } = require('../desempenho');
const { emojis } = require('../../util/emojis');
const MensagemGlobal = require('../../models/MensagemGlobal');
const { registrarMensagem } = require('../totais');
const { contarMensagemParaAnuncio } = require('../anuncio');
const { tratarFalhaDestino, tratarFalhaDestinoPonte, registrarSucessoDestino, registrarSucessoPonte, listarDestinosAtivos } = require('../destinos');
const { destinosDoTopico } = require('./topicos');
const { destinosDaPonte } = require('../pontes');
const Bloqueio = require('../../models/Bloqueio');
const { apagarCopiasDoGrupo } = require('./sincronizacao');
const { checarMidia } = require('../filtros/nsfw');
const { origemAdulta } = require('../filtros/adulto');
const { analisarConteudo, configDaGuild, motivoFiltroGuild, bloquearPorFiltro } = require('../filtros/moderacao');
const { verificarSpam } = require('../filtros/spam');
const { log, errMsg, descreverContexto } = require('../../util/logger');
const { ehStaffOuDono, estaBloqueado } = require('../permissoes');
const { reagir } = require('../../util/reacoes');
const { conteudoParaDestino } = require('../../util/emojisMensagem');
const { obterPlataforma, plataformaDaMensagem, apagarCopia } = require('../../plataformas');
const { carregarCredenciais } = require('../webhooks');
const { ErroSemWebhook } = require('../entrega/semWebhook');
const { avisarSemWebhook } = require('../avisoWebhook');
const { infoMensagem, semInfoDoServidor } = require('./mensagem');
const { prepararAnexos } = require('./anexos');
const { lembrarMensagem, logMensagemNaoEnviada, logErroServidor } = require('../logsGlobal');


const LIMITE_PREVIA = 30;

function limparPrevia(texto) {
  const linhas = String(texto || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('-#') && !/^(<@!?(?:\d+|[0-9A-HJKMNP-TV-Z]{26})>\s*)+$/.test(l));
  return linhas.join(' ').replace(/<?https?:\/\/[^\s>]+>?/gi, '(link)').replace(/<a?:[\w~]+:\d+>/g, '').replace(/\s+/g, ' ').trim();
}

function encurtarPrevia(texto) {
  if (texto.length <= LIMITE_PREVIA) return texto;
  const corte = texto.slice(0, LIMITE_PREVIA);
  const ultimoEspaco = corte.lastIndexOf(' ');
  const base = ultimoEspaco >= LIMITE_PREVIA / 2 ? corte.slice(0, ultimoEspaco) : corte;
  return `${base.trimEnd()}...`;
}

async function buscarRespondida(message, refId, origemReply) {
  const tentativas = [];
  if (origemReply) tentativas.push([origemReply.plataforma, origemReply.canalId, origemReply.msgId]);
  tentativas.push([plataformaDaMensagem(message), String(message.channel.id), String(refId)]);

  for (const [plataforma, canalId, msgId] of tentativas) {
    try {
      const adaptador = obterPlataforma(plataforma);
      if (adaptador && adaptador.buscarMensagem) return await adaptador.buscarMensagem(canalId, msgId);
    } catch (_) {
      continue;
    }
  }
  return null;
}

function nomeDoAutor(original) {
  const autor = original && original.author;
  if (!autor) return null;
  const membro = original.member;
  const apelido = membro && (membro.displayName || membro.nickname);
  return apenasApelido(apelido || autor.globalName || autor.displayName || autor.username || null);
}

function apenasApelido(nome) {
  if (!nome) return null;
  const limpo = String(nome)
    .replace(/^\[[^\]]{1,20}\]\s+/, '')
    .replace(/\s*\(@[^)]*\)(\s*[—-].*)?$/, '')
    .trim();
  return limpo || null;
}

async function previaDaMensagem(message, refId, origemReply) {
  const original = await buscarRespondida(message, refId, origemReply);
  if (!original) return { texto: null, nome: null };

  let texto = limparPrevia(original.content);
  if (!texto && Array.isArray(original.embeds) && original.embeds[0]) {
    const embed = original.embeds[0];
    texto = limparPrevia(embed.description || (embed.data && embed.data.description));
  }
  return { texto: texto ? encurtarPrevia(texto) : null, nome: nomeDoAutor(original) };
}

async function destinosDaPonteAtivos(ponte, guildIdOrigem) {
  const bloqueados = new Set(await Bloqueio.find({ tipo: 'servidor' }).distinct('id'));
  return destinosDaPonte(ponte, guildIdOrigem).filter((d) => !bloqueados.has(d.guildId));
}

const GRACA_PLATAFORMA_MS = 5000;
const ATRASADO = Symbol('atrasado');

async function aguardarEntregas(entregas, plataformaDe) {
  const estados = entregas.map((entrega) => {
    const estado = { pronto: false };
    entrega.then(
      (value) => Object.assign(estado, { pronto: true, status: 'fulfilled', value }),
      (reason) => Object.assign(estado, { pronto: true, status: 'rejected', reason })
    );
    return estado;
  });

  const plataformas = [...new Set(entregas.map((_, i) => plataformaDe(i)))];
  const concluidas = new Map(plataformas.map((pl) => [
    pl,
    Promise.allSettled(entregas.filter((_, i) => plataformaDe(i) === pl))
  ]));

  await Promise.all(plataformas.map(async (pl) => {
    const demais = plataformas.filter((outra) => outra !== pl).map((outra) => concluidas.get(outra));
    if (demais.length === 0) {
      await concluidas.get(pl);
      return;
    }
    let timer;
    const limite = Promise.all(demais).then(() => new Promise((resolve) => {
      timer = setTimeout(resolve, GRACA_PLATAFORMA_MS);
    }));
    await Promise.race([concluidas.get(pl), limite]);
    clearTimeout(timer);
  }));

  return estados.map((e) => (e.pronto ? e : { status: 'fulfilled', value: ATRASADO }));
}

const retransmissoesEmAndamento = new Map();

function cancelarRetransmissao(grupoId) {
  const estado = retransmissoesEmAndamento.get(String(grupoId));
  if (!estado) return false;
  estado.cancelado = true;
  return true;
}

const registrosPendentes = new Map();

async function aguardarRegistro(id) {
  await registrosPendentes.get(String(id));
}

async function moderarMidia(message, estado) {
  const motivo = await checarMidia(message);
  if (!motivo) return;
  estado.cancelado = true;
  const removerCopias = async () => {
    await estado.envio;
    await apagarCopiasDoGrupo(message.id);
  };
  await Promise.all([
    bloquearPorFiltro(message, motivo, { retransmitida: true }),
    removerCopias()
  ]);
}

function retransmitirMensagemGlobal(message, ponte = null, opcoes = {}) {
  const atrasadas = [];
  const ids = new Set();
  function acompanhar(id) {
    ids.add(String(id));
    registrosPendentes.set(String(id), registro);
  }
  const estado = { cancelado: false, envio: null };
  const envio = transmitir(message, ponte, opcoes, acompanhar, atrasadas, estado);
  estado.envio = envio.catch(() => {});
  const registro = estado.envio.then(() => Promise.allSettled(atrasadas)).finally(() => {
    for (const id of ids) if (registrosPendentes.get(id) === registro) registrosPendentes.delete(id);
  });
  acompanhar(message.id);
  return envio;
}

async function transmitir(message, ponte, opcoes, acompanhar, atrasadas, estado) {
  const reenvio = Boolean(opcoes?.reenvio);
  const grupoTopico = opcoes?.grupoTopico;
  const autor = message.author;
  const origem = plataformaDaMensagem(message);
  const info = await infoMensagem(message, ponte ? ponte.codigo : null);
  const { guildId: guildIdOrigem, urlMidia } = info;
  lembrarMensagem(message);

  const bloqueado = (await estaBloqueado('usuario', autor.id)) || (await estaBloqueado('servidor', guildIdOrigem));
  if (bloqueado) {
    log.warn('BAN', `Mensagem bloqueada de ${descreverContexto(message)}`);
    logMensagemNaoEnviada(message, 'Usuário ou servidor bloqueado do Global');
    await reagir(message, [emojis.error]);
    return;
  }

  if (origemAdulta(message)) {
    log.warn('GLOBAL', `Mensagem de canal 18+ não retransmitida | ${descreverContexto(message)}`);
    logMensagemNaoEnviada(message, 'Canal ou servidor +18');
    await reagir(message, [emojis.error]);
    return;
  }

  if (ponte) {
    const remetente = ponte.participantes.find((p) => p.canalId === String(message.channel.id));
    if (remetente && remetente.pausado) return;
  }

  const analise = analisarConteudo(message.content);
  const staff = await ehStaffOuDono(autor.id);
  const origemFiltro = info.nickname + ' · ' + origem + ' · ' + info.nomeServidor;
  const { filtrarPonte } = require('../filtros/regras');
  if (ponte) {
    const conta = origem + ':' + autor.id;
    if (ponte.gestao?.banidos?.includes(conta)) {
      await reagir(message, [emojis.error]);
      return;
    }
    info.role = ponte.gestao?.cargos?.find(c => c.membros.includes(conta))?.nome || '';
    const motivo = filtrarPonte(analise, ponte, guildIdOrigem, origemFiltro, 'saida');
    if (motivo) {
      await bloquearPorFiltro(message, motivo);
      return;
    }
  }

  if (!staff && !ponte) {
    const cfgOrigem = await configDaGuild(guildIdOrigem);
    const motivoFiltro = motivoFiltroGuild(analise, cfgOrigem, { escopo: 'global/' + guildIdOrigem, origem: origemFiltro, sentido: 'saida' }) || (reenvio ? null : verificarSpam(autor.id, message.content));
    if (motivoFiltro) {
      await bloquearPorFiltro(message, motivoFiltro);
      return;
    }
  }

  if (!staff && ponte) {
    const motivoSpam = reenvio ? null : verificarSpam(autor.id, message.content);
    if (motivoSpam) {
      await bloquearPorFiltro(message, motivoSpam);
      return;
    }
  }

  const inicio = Date.now();

  let anexosPromise = null;
  const obterAnexos = () => {
    if (!anexosPromise) anexosPromise = prepararAnexos(message);
    return anexosPromise;
  };

  const preparos = new Map();
  const preparoDe = (plataforma, semInfo = false, layout = null) => {
    const chavePreparo = `${plataforma}:${semInfo ? 1 : 0}:${JSON.stringify(layout)}`;
    if (!preparos.has(chavePreparo)) {
      const dados = require('../dashboard/layout').formatar(layout, semInfo ? semInfoDoServidor(info) : info, conteudoParaDestino(message, origem, plataforma), plataforma);
      const preparo = obterPlataforma(plataforma).criarPreparo({
        message,
        obterAnexos,
        ...dados,
        rotulo: origem === plataforma ? null : info.rotuloOrigem
      });
      preparos.set(chavePreparo, { info: dados.info, preparo });
    }
    return preparos.get(chavePreparo);
  };

  const refId = message.messageReference ? message.messageReference.messageId : null;
  let grupoRespondido = null;
  let origemReply = null;
  const copiasDoRespondido = new Map();
  if (refId) {
    const r = await MensagemGlobal.findOne({ $or: [{ msgId: String(refId) }, { anexosExtras: String(refId) }] }).select('grupoId').lean();
    if (r) {
      grupoRespondido = r.grupoId;
      const linhasDoGrupo = await MensagemGlobal.find({ grupoId: grupoRespondido }).lean();
      for (const l of linhasDoGrupo) {
        copiasDoRespondido.set(l.guildId, l);
        if (l.msgId === grupoRespondido) origemReply = l;
      }
    }
  }

  const dadosReply = refId ? await previaDaMensagem(message, refId, origemReply) : { texto: null, nome: null };
  const previaReply = dadosReply.texto;
  const nomeReply = dadosReply.nome;


  const candidatos = (ponte ? await destinosDaPonteAtivos(ponte, guildIdOrigem) : await listarDestinosAtivos())
    .filter((c) => c.guildId !== guildIdOrigem && obterPlataforma(c.plataforma));
  const permitidos = candidatos.filter(c => ponte
    ? !filtrarPonte(analise, ponte, c.guildId, origemFiltro, 'entrada')
    : !motivoFiltroGuild(analise, c, { escopo: 'global/' + c.guildId, origem: origemFiltro, sentido: 'entrada' }));
  const filtrados = candidatos.length - permitidos.length;
  const ponteId = ponte ? ponte.codigo : null;
  const destinos = grupoTopico
    ? await destinosDoTopico(grupoTopico, ponteId, permitidos)
    : permitidos;
  const grupoId = String(message.id);
  retransmissoesEmAndamento.set(grupoId, estado);
  if (!staff && !ponte) {
    moderarMidia(message, estado).catch(e => log.error('NSFW', `Erro ao moderar mensagem ${grupoId}`, e));
  }

  const inicioEntrega = performance.now();
  const entregas = destinos.map((destino) => {
    const adaptador = obterPlataforma(destino.plataforma);

    const mencao = (origemReply
      && destino.guildId === origemReply.guildId
      && origemReply.autorId !== String(autor.id))
      ? `<@${origemReply.autorId}>`
      : null;

    const referencia = grupoRespondido && copiasDoRespondido.get(destino.guildId);
    const alvoReply = referencia?.canalId === destino.canalId ? referencia : null;

    return adaptador.enfileirar(destino.canalId, async () => {
      if (estado.cancelado) return null;

      const enviada = await adaptador.entregar(destino, {
        message,
        ...preparoDe(adaptador.nome, (destino.modoEnvio || MODO_ENVIO) === 'webhook' && (info.ocultarInfoWebhook || Boolean(destino.ocultarInfoRecebida)), layoutPorModo(destino.layout, destino.modoEnvio || MODO_ENVIO)),
        mencao,
        origemReply,
        alvoReply,
        previaReply,
        nomeReply
      });
      if (enviada?.msgId) acompanhar(enviada.msgId);
      for (const id of enviada?.anexosExtras || []) acompanhar(id);
      return enviada;
    });
  });

  const resultados = await aguardarEntregas(entregas, (i) => destinos[i].plataforma || 'fluxer');
  Promise.allSettled(entregas).finally(() => {
    medir(ponte ? 'entregaPonte' : 'entregaGlobal', inicioEntrega);
    retransmissoesEmAndamento.delete(grupoId);
  });

  const criadoEm = Date.now();
  const linhas = [];

  const acompanharAtrasada = (entrega, destino) => {
    return entrega.then(async (valor) => {
      if (!valor || !valor.msgId) return;
      const linha = {
        grupoId,
        guildId: valor.guildId,
        plataforma: destino.plataforma || 'fluxer',
        canalId: valor.canalId,
        canalPaiId: destino.canalPaiId || null,
        msgId: String(valor.msgId),
        autorId: String(autor.id),
        webhookId: valor.webhookId || null,
        anexosExtras: valor.anexosExtras,
        ponteId,
        criadoEm
      };
      if (!estado.cancelado) {
        await MensagemGlobal.updateOne({ msgId: linha.msgId }, { $setOnInsert: linha }, { upsert: true });
      }
      if (estado.cancelado) {
        const credenciais = await carregarCredenciais([linha]);
        await apagarCopia(linha, credenciais);
        await MensagemGlobal.deleteMany({ grupoId, msgId: linha.msgId });
        return;
      }
      if (!ponte) registrarSucessoDestino(destino.guildId);
      else registrarSucessoPonte(ponteId, destino.guildId);
    }).catch(async (e) => {
      log.warn('GLOBAL', `Envio atrasado falhou no servidor ${destino.guildId} (msg ${message.id}): ${errMsg(e)}`);
      if (!grupoTopico && !(e instanceof ErroSemWebhook)) {
        const tratar = ponte ? tratarFalhaDestinoPonte(ponteId, destino.guildId, e) : tratarFalhaDestino(destino.guildId, e);
        await tratar.catch(() => {});
      }
    });
  };

  if (message.id && message.channel) {
    linhas.push({ grupoId, guildId: guildIdOrigem, plataforma: origem, canalId: String(message.channel.id), msgId: String(message.id), autorId: String(autor.id), ponteId, criadoEm });
  }

  let ok = 0;
  let replies = 0;
  const falhas = [];
  const tratamentos = [];
  let cancelados = 0;
  let atrasados = 0;
  resultados.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value === ATRASADO) {
      atrasados++;
      atrasadas.push(acompanharAtrasada(entregas[i], destinos[i]));
    } else if (r.status === 'fulfilled' && r.value === null) {
      cancelados++;
    } else if (r.status === 'fulfilled' && r.value.msgId) {
      ok++;
      if (!ponte) registrarSucessoDestino(r.value.guildId);
      else registrarSucessoPonte(ponteId, r.value.guildId);
      if (r.value.comReply) replies++;
      linhas.push({
        grupoId,
        guildId: r.value.guildId,
        plataforma: destinos[i].plataforma || 'fluxer',
        canalId: r.value.canalId,
        canalPaiId: destinos[i].canalPaiId || null,
        msgId: String(r.value.msgId),
        autorId: String(autor.id),
        webhookId: r.value.webhookId || null,
        anexosExtras: r.value.anexosExtras,
        ponteId,
        criadoEm
      });
    } else {
      const motivo = r.status === 'rejected' ? errMsg(r.reason) : 'sem id de mensagem';
      falhas.push(`${destinos[i].guildId}: ${motivo}`);
      if (r.status === 'rejected' && !(r.reason instanceof ErroSemWebhook)) {
        logErroServidor(destinos[i].guildId, destinos[i].plataforma, 'Falha na Entrega', motivo);
      }
      if (r.status === 'rejected' && r.reason instanceof ErroSemWebhook) {
        tratamentos.push(avisarSemWebhook(obterPlataforma(destinos[i].plataforma), destinos[i]));
      } else if (!grupoTopico && r.status === 'rejected') {
        tratamentos.push(ponte
          ? tratarFalhaDestinoPonte(ponteId, destinos[i].guildId, r.reason)
          : tratarFalhaDestino(destinos[i].guildId, r.reason));
      }
    }
  });

  if (estado.cancelado) {
    const jaEnviadas = linhas.filter((l) => l.msgId !== grupoId);
    const credenciais = await carregarCredenciais(jaEnviadas);
    const exclusoes = await Promise.allSettled(jaEnviadas.map(l => apagarCopia(l, credenciais)));
    const falharam = jaEnviadas.filter((_, i) => exclusoes[i].status === 'rejected');
    for (const linha of falharam) {
      log.warn('SYNC', `Falha ao apagar cópia ${linha.msgId} durante cancelamento da mensagem ${grupoId}`);
      await MensagemGlobal.updateOne({ msgId: linha.msgId }, { $setOnInsert: linha }, { upsert: true });
    }
    await Promise.allSettled(tratamentos);
    log.info('GLOBAL', `msg ${message.id} apagada durante a retransmissão | ${cancelados} envio(s) cancelado(s), ${jaEnviadas.length - falharam.length} cópia(s) removida(s)`);
    return;
  }

  if (linhas.length > 0) {
    try {
      await MensagemGlobal.bulkWrite(
        linhas.map((l) => ({
          updateOne: { filter: { msgId: l.msgId }, update: { $setOnInsert: l }, upsert: true }
        })),
        { ordered: false }
      );
    } catch (e) {
      log.error('DB', 'Erro ao registrar vínculos de mensagens', e);
    }

    const origemLinha = linhas.find((l) => l.msgId === grupoId);
    if (origemLinha) await registrarMensagem(origemLinha);
    if (origemLinha) {
      await require('../dashboard/aoVivo').registrar(message, { ...info, ponteId })
        .catch(e => log.error('DB', 'Erro ao salvar mensagem do painel', e));
    }
  }

  await Promise.allSettled(tratamentos);

  const ms = Date.now() - inicio;
  log.info(
    ponte ? 'PONTE' : 'GLOBAL',
    `msg ${message.id} | ${descreverContexto(message)} | ` +
    `${ok}/${destinos.length} servidor(es) em ${ms}ms` +
    (atrasados > 0 ? ` (${atrasados} ainda enviando)` : '') +
    (filtrados > 0 ? ` (${filtrados} com filtro ativo não receberam)` : '') +
    (refId ? ` | reply a ${refId} (${grupoRespondido ? `${replies} reply(s) aplicado(s)` : 'mensagem não rastreada, enviado sem reply'})` : '') +
    (urlMidia ? ' | com mídia' : '')
  );
  if (falhas.length > 0) {
    log.warn('GLOBAL', `${falhas.length} falha(s) na retransmissão da msg ${message.id}`, falhas.join('\n'));
  }

  if (!ponte) await contarMensagemParaAnuncio();
}

module.exports = { retransmitirMensagemGlobal, aguardarRegistro, cancelarRetransmissao, limparPrevia, encurtarPrevia, previaDaMensagem, aguardarEntregas, ATRASADO };
