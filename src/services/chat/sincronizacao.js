const MensagemGlobal = require('../../models/MensagemGlobal');
const { analisarConteudo, configDaGuild, motivoFiltroGuild } = require('../filtros/moderacao');
const { log, errMsg } = require('../../util/logger');
const { ehStaffOuDono } = require('../permissoes');
const { carregarCredenciais } = require('../webhooks');
const { conteudoParaDestino } = require('../../util/emojisMensagem');
const { obterPlataforma, plataformaDaMensagem, apagarCopia } = require('../../plataformas');
const { infoMensagem, semInfoDoServidor } = require('./mensagem');
const { pontePorCodigo } = require('../pontes');
const Guild = require('../../models/Guild');
const { erroPermanente } = require('../entrega/transporte');
const { logMensagemEditada, logMensagemNaoEnviada } = require('../logsGlobal');

async function ehMensagemOriginal(id) {
  const r = await MensagemGlobal.findOne({ msgId: String(id) }).lean();
  return !!r && r.grupoId === String(id);
}

async function apagarCopiasDoGrupo(grupoId, { preservarOriginal = false } = {}) {
  const gId = String(grupoId);
  const copias = await MensagemGlobal.find({ grupoId: gId, msgId: { $ne: gId } }).lean();
  const credenciais = await carregarCredenciais(copias.filter((c) => c.webhookId));
  const resultados = await Promise.allSettled(copias.map(async c => {
    if (preservarOriginal && !obterPlataforma(c.plataforma)) throw new Error('Plataforma indisponível');
    return apagarCopia(c, credenciais);
  }));

  const resolvidas = [];
  let apagadas = 0;
  let pendentes = 0;
  resultados.forEach((r, i) => {
    const c = copias[i];
    if (r.status === 'fulfilled') {
      resolvidas.push(c.msgId);
      if (r.value === 'apagada') apagadas++;
    } else if (!preservarOriginal && erroPermanente(r.reason)) {
      resolvidas.push(c.msgId);
      log.warn('SYNC', `Não foi possível apagar a cópia ${c.msgId} no servidor ${c.guildId} (${errMsg(r.reason)}); vínculo removido.`);
    } else {
      pendentes++;
      log.warn('SYNC', `Falha ao apagar a cópia ${c.msgId} no servidor ${c.guildId} (${errMsg(r.reason)}); vínculo mantido.`);
    }
  });

  if (!preservarOriginal && pendentes === 0) {
    await MensagemGlobal.deleteMany({ grupoId: gId });
  } else if (resolvidas.length > 0) {
    await MensagemGlobal.deleteMany({ msgId: { $in: resolvidas } });
  }
  await require('../dashboard/aoVivo').remover(gId);
  return apagadas;
}

async function sincronizarEdicao(antiga, nova) {
  if (!nova || !nova.id) return;
  const id = String(nova.id);
  if (!(await ehMensagemOriginal(id))) return;
  if (antiga && antiga.content != null && antiga.content === nova.content) return;

  const origem = plataformaDaMensagem(nova);
  const adaptadorOrigem = obterPlataforma(origem);
  if (!adaptadorOrigem) return;

  const completa = await adaptadorOrigem.buscarMensagem(String(nova.channelId), id);
  if (!completa.author || completa.author.bot) return;

  const copias = await MensagemGlobal.find({ grupoId: id, msgId: { $ne: id } }).lean();
  const ponteId = (copias.find((c) => c.ponteId) || {}).ponteId || null;
  const ehPonte = Boolean(ponteId);
  const info = await infoMensagem(completa, ponteId);
  const analise = analisarConteudo(completa.content);

  if (ehPonte) {
    const ponte = await pontePorCodigo(ponteId);
    if (!ponte || ponte.gestao?.banidos?.includes(origem + ':' + completa.author.id) ||
      require('../filtros/regras').filtrarPonte(analise, ponte, info.guildId, info.nickname, 'saida')) {
      await apagarCopiasDoGrupo(id);
      return;
    }
  }
  if (!ehPonte && !(await ehStaffOuDono(completa.author.id))) {
    const motivo = motivoFiltroGuild(analise, await configDaGuild(info.guildId));
    if (motivo) {
      await apagarCopiasDoGrupo(id);
      await completa.delete().catch(() => {});
      log.warn('FILTRO', `Edição bloqueada (msg ${id}) | ${motivo}`);
      logMensagemNaoEnviada(completa, `Edição bloqueada: ${motivo}`);
      return;
    }
  }

  logMensagemEditada(completa, antiga && antiga.content != null ? antiga.content : null);

  await require('../dashboard/aoVivo').atualizar(id, completa.content, completa);
  return editarCopias(id, completa, origem, ponteId, info, analise, copias);
}

async function editarCopias(id, completa, origem, ponteId, info, analise, copias) {
  const ehPonte = Boolean(ponteId);
  const credenciais = await carregarCredenciais(copias.filter((c) => c.webhookId));
  const ponteAtual = ehPonte ? await pontePorCodigo(ponteId) : null;
  const destinos = ehPonte ? ponteAtual?.participantes || [] :
    await Guild.find({ guildId: { $in: copias.map(c => c.guildId) } }).select('guildId layout ocultarInfoRecebida').lean();
  const porId = new Map(destinos.map(d => [d.guildId, d]));

  const edicoes = new Map();
  const edicaoPara = (plataforma, destino, modo) => {
    const semInfo = modo === 'webhook' && (info.ocultarInfoWebhook || destino?.ocultarInfoRecebida);
    const layout = require('../dashboard/layout').layoutPorModo(ehPonte ? ponteAtual?.layout : destino?.layout, modo);
    const chaveEdicao = `${plataforma}:${semInfo ? 1 : 0}:${JSON.stringify(layout)}`;
    if (!edicoes.has(chaveEdicao)) {
      const dados = require('../dashboard/layout').formatar(layout, semInfo ? semInfoDoServidor(info) : info, conteudoParaDestino(completa, origem, plataforma), plataforma);
      edicoes.set(chaveEdicao, obterPlataforma(plataforma).montarEdicao(completa, dados.info, {
        conteudo: dados.conteudo,
        rotulo: origem === plataforma ? null : info.rotuloOrigem
      }));
    }
    return edicoes.get(chaveEdicao);
  };

  const resultados = await Promise.allSettled(copias.map(async (c) => {
    if (c.ponteId ? (!ponteAtual || require('../filtros/regras').filtrarPonte(analise, ponteAtual, c.guildId, info.nickname, 'entrada')) :
      motivoFiltroGuild(analise, await configDaGuild(c.guildId))) {
      await apagarCopia(c, credenciais);
      return 'removida';
    }
    const adaptador = obterPlataforma(c.plataforma);
    if (!adaptador) return 'sem-plataforma';
    return adaptador.editarCopia(c, edicaoPara(adaptador.nome, porId.get(c.guildId), c.webhookId ? 'webhook' : 'embed'), credenciais);
  }));

  const contar = (valor) => resultados.filter((x) => x.status === 'fulfilled' && x.value === valor).length;
  const semWebhook = contar('sem-webhook');
  log.info(
    'SYNC',
    `Edição da msg ${id}: ${contar('editada')} editada(s), ${contar('removida')} removida(s) por filtro, de ${copias.length} cópia(s).` +
    (semWebhook > 0 ? ` ${semWebhook} não editada(s) por falta do webhook.` : '')
  );
  return { editadas: contar('editada'), total: copias.length };
}

module.exports = { editarCopias, sincronizarEdicao, apagarCopiasDoGrupo, ehMensagemOriginal };
