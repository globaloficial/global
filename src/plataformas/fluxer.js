const { Routes } = require('@fluxerjs/core');
const { separarGif, enviarComplemento, apagarPartes } = require('../services/chat/anexos');
const { reagir: reagirEnquete } = require('../services/controlePainel');
const { client } = require('../lib/client');
const { MODO_ENVIO } = require('../config');
const { log, errMsg } = require('../util/logger');
const { ehRateLimit, marcarEnvio } = require('../util/ratelimit');
const { enfileirar, statusDe } = require('../services/entrega/fila');
const {
  enviarMensagem,
  enviarPorWebhook,
  editarMensagem,
  editarMensagemWebhook,
  apagarCopia: apagarCopiaNoTransporte
} = require('../services/entrega/transporte');
const { montarEmbedGlobal, montarPayloadWebhook, montarCorpoEdicaoWebhook, obterIconeServidor, montarRodape, rodapeSeparado } = require('../services/chat/mensagem');
const { ErroSemWebhook } = require('../services/entrega/semWebhook');

function payloadWebhookDoDestino(base, mencao, origemReply) {
  if (!mencao) return base;
  return {
    ...base,
    content: `${mencao}\n${base.content}`,
    allowedMentions: { parse: [], users: [origemReply.autorId], repliedUser: false }
  };
}

function criarPreparo({ message, info, obterAnexos, conteudo, rotulo }) {
  const opcoes = { conteudo, rotulo };

  let embed = null;
  try {
    embed = montarEmbedGlobal(message, info, opcoes);
  } catch (e) {
    log.warn('GLOBAL', `Falha ao montar embed, usando texto simples: ${errMsg(e)}`);
  }

  let payloadPronto = null;
  const payloadWebhook = () => {
    if (!payloadPronto) {
      payloadPronto = obterAnexos().then((anexos) => montarPayloadWebhook(message, info, anexos, opcoes));
    }
    return payloadPronto;
  };

  const emojisExtras = async () => {
    const anexos = await obterAnexos();
    const emojis = rotulo && anexos.emojis && !anexos.emojis.somente ? anexos.emojis : null;
    const partes = separarGif(message, conteudo, anexos, montarRodape(info));
    return {
      gifs: partes.gifs,
      principalGif: partes.principalGif,
      antes: emojis ? emojis.antes : [],
      depois: emojis ? emojis.depois : [],
      rodape: rodapeSeparado(anexos, opcoes) ? partes.rodape : ''
    };
  };

  return { embed, payloadWebhook, emojisExtras, conteudo, obterAnexos };
}

async function entregarPorEmbed(destino, entrega) {
  const { info, preparo, mencao, origemReply, alvoReply } = entrega;
  marcarEnvio(destino.canalId);

  const extraMencao = mencao
    ? { allowedMentions: { users: [origemReply.autorId], repliedUser: false } }
    : {};

  const payload = preparo.embed
    ? { embeds: [preparo.embed], ...(mencao ? { content: mencao } : {}) }
    : { content: `${mencao ? mencao + '\n' : ''}👤 **${info.authorText}**\n${preparo.conteudo || ''}\n${info.urlMidia || ''}` };

  let enviada;
  let comReply = false;
  if (alvoReply) {
    try {
      enviada = await client.channels.send(destino.canalId, {
        ...payload,
        ...extraMencao,
        replyTo: { channelId: alvoReply.canalId, messageId: alvoReply.msgId, guildId: destino.guildId },
        ping: false
      });
      comReply = true;
    } catch (e) {
      if (ehRateLimit(e)) throw e;
      log.warn('GLOBAL', `Reply falhou no servidor ${destino.guildId}, enviando sem reply: ${errMsg(e)}`);
    }
  }
  if (!enviada) enviada = await client.channels.send(destino.canalId, { ...payload, ...extraMencao });

  const complemento = await enviarComplemento(preparo.obterAnexos, (arquivos, texto) => {
    marcarEnvio(destino.canalId);
    return client.channels.send(destino.canalId, {
      ...(texto ? { content: texto } : {}), ...(arquivos.length ? { files: arquivos } : {}),
      allowedMentions: { parse: [] }
    });
  }, id => client.rest.delete(Routes.channelMessage(String(destino.canalId), id || enviada.id)));
  return { guildId: destino.guildId, canalId: destino.canalId, msgId: enviada.id, comReply, ...complemento };
}

async function enviarExtra(destino, base, arquivos, rodape = '') {
  if (arquivos.length === 0 && !rodape) return;
  try {
    const extra = await enviarPorWebhook(destino, {
      username: base.username,
      ...(base.avatarUrl ? { avatarUrl: base.avatarUrl } : {}),
      ...(arquivos.length > 0 ? { files: arquivos } : {}),
      ...(rodape ? { content: rodape } : {}),
      allowedMentions: { parse: [] }
    }, null);
    return extra?.mensagem?.id;
  } catch (e) {
    log.warn('GLOBAL', `Falha ao enviar complemento no servidor ${destino.guildId}: ${errMsg(e)}`);
  }
}

async function entregarPorWebhookFluxer(destino, entrega) {
  const { preparo, mencao, origemReply, alvoReply } = entrega;

  const base = await preparo.payloadWebhook();
  const extras = await preparo.emojisExtras();
  const antes = await enviarExtra(destino, base, extras.antes);
  const enviada = await enviarPorWebhook(destino, payloadWebhookDoDestino(base, extras.principalGif ? null : mencao, origemReply), alvoReply);
  if (!enviada) throw new ErroSemWebhook(destino);
  if (!enviada.mensagem || !enviada.mensagem.id) throw new Error('Webhook não retornou a mensagem criada');
  const depois = await enviarExtra(destino, base, extras.depois);
  const gifs = [];
  for (const gif of extras.gifs || []) gifs.push(await enviarExtra(destino, base, [], gif));
  const rodape = await enviarExtra(destino, base, [], extras.rodape);
  const anexosExtras = [antes, depois, ...gifs, rodape].filter(Boolean).map(String);

  return {
    guildId: destino.guildId,
    canalId: destino.canalId,
    msgId: enviada.mensagem.id,
    ...(anexosExtras.length ? { anexosExtras } : {}),
    comReply: enviada.comReply,
    webhookId: enviada.webhookId
  };
}

function entregar(destino, entrega) {
  return (destino.modoEnvio || MODO_ENVIO) === 'webhook'
    ? entregarPorWebhookFluxer(destino, entrega)
    : entregarPorEmbed(destino, entrega);
}

function montarEdicao(message, info, opcoes) {
  return {
    corpoEmbed: { embeds: [montarEmbedGlobal(message, info, opcoes).toJSON()] },
    corpoWebhook: montarCorpoEdicaoWebhook(message, info, opcoes)
  };
}

async function editarCopia(copia, edicao, credenciais) {
  if (copia.webhookId) return editarMensagemWebhook(copia, credenciais, edicao.corpoWebhook);
  await editarMensagem(copia.canalId, copia.msgId, edicao.corpoEmbed);
  return 'editada';
}

function apagarCopia(copia, credenciais) {
  return apagarPartes(copia, parte => apagarCopiaNoTransporte(parte, credenciais));
}

async function buscarMensagem(canalId, msgId) {
  const canal = await client.channels.fetch(String(canalId));
  return canal.messages.fetch(String(msgId));
}

function buscarUsuario(userId) {
  return client.users.fetch(String(userId));
}

function nomeServidor(guildId) {
  const guild = client.guilds.get(String(guildId));
  return guild && guild.name ? guild.name : null;
}

function iconeServidor(guildId) {
  const guild = client.guilds.get(String(guildId));
  return guild ? obterIconeServidor(guild) : null;
}

function enviarAnuncio(canalId, _anuncio, embed) {
  return enviarMensagem(canalId, { embeds: [embed] });
}

async function enviarEnquete(canalId, embed, extras) {
  let enviada;
  if (extras.imagem) {
    try {
      enviada = await enviarMensagem(canalId, { content: extras.resultado?.legenda, files: [{ name: 'enquete.png', data: extras.imagem }] });
    } catch (e) {
      if (![400, 403, 413, 415].includes(statusDe(e))) throw e;
    }
  }
  if (!enviada) enviada = await enviarMensagem(canalId, extras.resultado ? { content: extras.resultado.resumo } : { embeds: [embed] });
  await reagirEnquete('fluxer', canalId, enviada.id, extras.reacoes || [], (emoji) => enviada.react(emoji));
  return { msgId: enviada.id };
}

async function editarEnquete(copia, embed, extras) {
  if (extras.imagem) {
    try {
      const files = [{ name: 'enquete.png', data: extras.imagem }];
      return await editarMensagem(copia.canalId, copia.msgId, { embeds: [] }, files);
    } catch (e) {
      if (![400, 403, 413, 415].includes(statusDe(e))) throw e;
    }
  }
  return editarMensagem(copia.canalId, copia.msgId, { attachments: [], embeds: [embed.toJSON()] });
}

function enviarEmbed(canalId, embed) {
  return enviarMensagem(canalId, { embeds: [embed] });
}

function enviarAviso(canalId, texto) {
  return enviarMensagem(canalId, { content: texto });
}

module.exports = {
  nome: 'fluxer',
  enfileirar,
  criarPreparo,
  entregar,
  montarEdicao,
  editarCopia,
  apagarCopia,
  buscarMensagem,
  buscarUsuario,
  nomeServidor,
  iconeServidor,
  enviarAnuncio,
  enviarAviso,
  enviarEnquete,
  editarEnquete,
  enviarEmbed
};
