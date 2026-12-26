const { separarGif, enviarComplemento, apagarPartes } = require('../../services/chat/anexos');
const { Routes } = require('discord.js');
const { discordClient } = require('../../lib/discordClient');
const { MODO_ENVIO, COR_PADRAO_ANUNCIO } = require('../../config');
const { log, errMsg } = require('../../util/logger');
const { ehRateLimit, marcarEnvio } = require('../../util/ratelimit');
const { emojiDiscord } = require('./emojis');
const { nomeWebhookDiscord, limitar, textoDoBotParaDiscord } = require('../../util/conversao');
const { cartaoDiscord } = require('../../services/chat/cartao');
const { montarPayloadWebhook, montarCorpoEdicaoWebhook, obterIconeServidor, infoParaDestinoDiscord, montarRodape, rodapeSeparado } = require('../../services/chat/mensagem');
const { ErroSemWebhook } = require('../../services/entrega/semWebhook');
const { statusDe } = require('../../services/entrega/fila');
const fila = require('./fila');
const webhooks = require('./webhooks');
const { criarMensagemCompat } = require('./compat');

const LIMITE_CONTEUDO = 2000;
const CODIGO_WEBHOOK_INEXISTENTE = 10015;

function linkDaMensagem(guildId, canalId, msgId) {
  return `https://discord.com/channels/${guildId}/${canalId}/${msgId}`;
}

function criarPreparo({ message, info: infoOriginal, obterAnexos, conteudo, rotulo }) {
  const info = infoParaDestinoDiscord(infoOriginal);
  const opcoes = { conteudo, rotulo };
  const cartao = mencao => cartaoDiscord(message, info, opcoes, mencao);
  let payloadPronto = null;
  const payloadWebhook = () => {
    if (!payloadPronto) {
      payloadPronto = obterAnexos().then((anexos) => {
        const base = montarPayloadWebhook(message, info, anexos, opcoes);
        return {
          username: nomeWebhookDiscord(base.username),
          content: base.content,
          ...(base.embeds && { embeds: base.embeds }),
          avatarURL: base.avatarUrl,
          files: (base.files || []).map((a) => ({ name: a.name, attachment: a.data })),
          allowedMentions: { parse: [] }
        };
      });
    }
    return payloadPronto;
  };

  const emojisExtras = async () => {
    const anexos = await obterAnexos();
    const emojis = opcoes.rotulo && anexos.emojis && !anexos.emojis.somente ? anexos.emojis : null;
    const partes = separarGif(message, conteudo, anexos, montarRodape(info));
    return {
      gifs: partes.gifs,
      principalGif: partes.principalGif,
      gifSo: partes.principalGif || anexos.gifSo,
      antes: emojis ? emojis.antes : [],
      depois: emojis ? emojis.depois : [],
      rodape: rodapeSeparado(anexos, opcoes) ? partes.rodape : ''
    };
  };

  return { cartao, payloadWebhook, emojisExtras, conteudo, obterAnexos };
}

function webhookInvalido(e) {
  const codigo = Number(e && (e.code ?? (e.rawError && e.rawError.code)));
  const status = statusDe(e);
  return status === 404 || status === 401 || codigo === CODIGO_WEBHOOK_INEXISTENTE;
}

function usernameRejeitado(e) {
  return Number(e && e.code) === 50035 && /username/i.test(errMsg(e));
}

function semCardDePerfil(payload) {
  const conteudo = payload && typeof payload.content === 'string' ? payload.content : '';
  const links = conteudo.match(/https?:\/\//g) || [];
  const soPerfil = links.length === 1 && /discord\.com\/users\/\d+/.test(conteudo);
  if (!soPerfil) return payload;
  return { ...payload, flags: (payload.flags || 0) | FLAG_SEM_EMBEDS };
}

async function enviarComWebhook(webhook, payload) {
  const corpo = semCardDePerfil(payload);
  try {
    return await webhook.send(corpo);
  } catch (e) {
    if (!usernameRejeitado(e)) throw e;
    return webhook.send({ ...corpo, username: 'Global' });
  }
}

async function executarWebhook(destino, payload) {
  if (destino.canalPaiId) payload = { ...payload, threadId: destino.canalId };
  const webhook = await webhooks.obterWebhook(destino);
  if (!webhook) return null;

  marcarEnvio(destino.canalId);
  try {
    const mensagem = await enviarComWebhook(webhook, payload);
    return { mensagem, webhookId: String(webhook.id) };
  } catch (e) {
    if (!webhookInvalido(e) || (destino.canalPaiId && statusDe(e) === 404 && Number(e.code) !== CODIGO_WEBHOOK_INEXISTENTE)) throw e;
  }

  await webhooks.esquecerWebhook(destino);
  const novo = await webhooks.obterWebhook({ ...destino, webhookId: null, webhookToken: null, webhookCanalId: null });
  if (!novo) return null;

  marcarEnvio(destino.canalId);
  const mensagem = await enviarComWebhook(novo, payload);
  return { mensagem, webhookId: String(novo.id) };
}

const FLAG_SEM_EMBEDS = 1 << 2;

const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord' };

function mencaoDoAutorRespondido(origemReply, mencao) {
  return origemReply && origemReply.plataforma === 'discord' && mencao ? mencao : null;
}

const REGEX_MENCAO_PREVIA = /(<@[!&]?(?:\d+|[0-9A-HJKMNP-TV-Z]{26})>|<#\d+>)/;

function linkDaPrevia(texto, link) {
  const partes = String(texto || 'mensagem').split(REGEX_MENCAO_PREVIA);
  const saida = [];
  for (const parte of partes) {
    if (!parte) continue;
    if (REGEX_MENCAO_PREVIA.test(parte)) {
      saida.push(parte);
      continue;
    }
    const seg = parte.replace(/[[\]]/g, '').trim();
    if (seg) saida.push(`[${seg}](<${link}>)`);
  }
  return saida.length ? saida.join(' ') : `[mensagem](<${link}>)`;
}

function conteudoWebhookDoDestino(base, alvoReply, destino, previa, origemReply, nomeReply) {
  let prefixoReply = '';
  if (alvoReply) {
    const rotulo = ROTULO_PLATAFORMA[origemReply && origemReply.plataforma] || 'Global';
    const local = origemReply?.plataforma === 'discord';
    const doDiscord = local && origemReply.autorId;
    const plataforma = local ? '' : ' [' + rotulo + ']';
    const nome = String(nomeReply || '').replace(/[[\]<>@`*_~|]/g, '').trim();
    const autor = doDiscord ? ` <@${origemReply.autorId}> :` : nome ? ` ${nome} :` : ':';
    const link = linkDaMensagem(destino.guildId, alvoReply.canalId, alvoReply.msgId);
    prefixoReply = `-# ${emojiDiscord('reply_l')}${emojiDiscord('reply_r')}Respondendo a${plataforma}${autor} ${linkDaPrevia(previa, link)}\n`;
  }
  return limitar(`${prefixoReply}${base.content}`, LIMITE_CONTEUDO);
}

async function enviarExtra(destino, base, arquivos, rodape = '', gif = false) {
  if (arquivos.length === 0 && !rodape) return;
  try {
    const extra = await executarWebhook(destino, {
      username: base.username,
      avatarURL: base.avatarURL,
      files: arquivos.map((a) => ({ name: a.name, attachment: a.data })),
      ...(rodape ? { content: rodape, ...(!gif && { flags: FLAG_SEM_EMBEDS }) } : {}),
      allowedMentions: { parse: [] }
    });
    return extra?.mensagem?.id;
  } catch (e) {
    log.warn('GLOBAL', `Falha ao enviar complemento no servidor ${destino.guildId}: ${errMsg(e)}`);
  }
}

async function entregarPorWebhook(destino, entrega) {
  const { preparo, mencao, origemReply, alvoReply, previaReply, nomeReply } = entrega;
  const base = await preparo.payloadWebhook();
  const extras = await preparo.emojisExtras();
  const pinga = mencaoDoAutorRespondido(origemReply, mencao);
  const separarResposta = extras.principalGif && alvoReply;
  const principal = separarResposta ? { ...base, content: '' } : base;
  const payload = {
    ...principal,
    content: conteudoWebhookDoDestino(principal, alvoReply, destino, previaReply, origemReply, nomeReply),
    ...(extras.gifSo && !separarResposta ? {} : { flags: FLAG_SEM_EMBEDS }),
    allowedMentions: pinga ? { parse: [], users: [origemReply.autorId] } : { parse: [] }
  };

  const antes = await enviarExtra(destino, base, extras.antes);
  const enviada = await executarWebhook(destino, payload);
  if (!enviada) return null;
  if (!enviada.mensagem || !enviada.mensagem.id) throw new Error('Webhook não retornou a mensagem criada');
  const depois = await enviarExtra(destino, base, extras.depois);
  const gifs = [];
  const links = separarResposta ? [base.content, ...extras.gifs] : extras.gifs || [];
  for (const gif of links) gifs.push(await enviarExtra(destino, base, [], gif, true));
  const rodape = await enviarExtra(destino, base, [], extras.rodape);
  const anexosExtras = [antes, depois, ...gifs, rodape].filter(Boolean).map(String);
  return {
    guildId: destino.guildId,
    canalId: destino.canalId,
    msgId: enviada.mensagem.id,
    ...(anexosExtras.length ? { anexosExtras } : {}),
    comReply: false,
    webhookId: enviada.webhookId
  };
}

function enviarPelaApi(canalId, corpo) {
  marcarEnvio(canalId);
  return discordClient.rest.post(Routes.channelMessages(String(canalId)), { body: corpo });
}

async function entregarPorEmbed(destino, entrega) {
  const { preparo, origemReply, alvoReply } = entrega;
  const mencao = mencaoDoAutorRespondido(origemReply, entrega.mencao);

  const corpo = {
    ...preparo.cartao(mencao),
    allowed_mentions: mencao ? { parse: [], users: [origemReply.autorId], replied_user: false } : { parse: [] }
  };

  let enviada;
  let comReply = false;
  if (alvoReply) {
    try {
      enviada = await enviarPelaApi(destino.canalId, {
        ...corpo,
        message_reference: {
          message_id: String(alvoReply.msgId),
          channel_id: String(alvoReply.canalId),
          guild_id: String(destino.guildId),
          fail_if_not_exists: false
        }
      });
      comReply = true;
    } catch (e) {
      if (ehRateLimit(e)) throw e;
      log.warn('GLOBAL', `Reply falhou no servidor ${destino.guildId}, enviando sem reply: ${errMsg(e)}`);
    }
  }
  if (!enviada) enviada = await enviarPelaApi(destino.canalId, corpo);

  const complemento = await enviarComplemento(preparo.obterAnexos, (arquivos, texto) => {
    marcarEnvio(destino.canalId);
    const body = {
      allowed_mentions: { parse: [] },
      ...(texto && { content: texto }),
      ...(arquivos.length && { attachments: arquivos.map((a, id) => ({ id, filename: a.name })) })
    };
    return discordClient.rest.post(Routes.channelMessages(String(destino.canalId)), {
      body, files: arquivos.map(({ name, data, contentType }) => ({ name, data, contentType }))
    });
  }, id => discordClient.rest.delete(Routes.channelMessage(String(destino.canalId), id || enviada.id)));
  return { guildId: destino.guildId, canalId: destino.canalId, msgId: enviada.id, comReply, ...complemento };
}

async function entregar(destino, entrega) {
  if ((destino.modoEnvio || MODO_ENVIO) !== 'webhook') return entregarPorEmbed(destino, entrega);
  const porWebhook = await entregarPorWebhook(destino, entrega);
  if (!porWebhook) throw new ErroSemWebhook(destino);
  return porWebhook;
}

function montarEdicao(message, infoOriginal, opcoes) {
  const info = infoParaDestinoDiscord(infoOriginal);
  return {
    corpoEmbed: { ...cartaoDiscord(message, info, opcoes), embeds: [], content: null, allowed_mentions: { parse: [] } },
    corpoWebhook: montarCorpoEdicaoWebhook(message, info, opcoes)
  };
}

function editarCopia(copia, edicao, credenciais) {
  const opcoes = { prioridade: 'alta', idempotente: true, dedupe: `edit:${copia.msgId}` };

  if (copia.webhookId) {
    const webhook = webhooks.webhookDaCopia(copia, credenciais);
    if (!webhook) return Promise.resolve('sem-webhook');
    return fila.enfileirar(copia.canalId, async () => {
      const corpo = semCardDePerfil(edicao.corpoWebhook);
      await webhook.editMessage(String(copia.msgId), copia.canalPaiId ? { ...corpo, threadId: copia.canalId } : corpo);
      return 'editada';
    }, opcoes);
  }

  return fila.enfileirar(copia.canalId, async () => {
    await discordClient.rest.patch(Routes.channelMessage(String(copia.canalId), String(copia.msgId)), { body: edicao.corpoEmbed });
    return 'editada';
  }, opcoes);
}

function apagarCopia(copia, credenciais) {
  return apagarPartes(copia, parte => apagarMensagem(parte, credenciais));
}

function apagarMensagem(copia, credenciais) {
  fila.cancelarPendente(copia.canalId, `edit:${copia.msgId}`);
  const webhook = copia.webhookId ? webhooks.webhookDaCopia(copia, credenciais) : null;

  return fila.enfileirar(copia.canalId, async () => {
    try {
      if (webhook) await webhook.deleteMessage(String(copia.msgId), copia.canalPaiId ? copia.canalId : undefined);
      else await discordClient.rest.delete(Routes.channelMessage(String(copia.canalId), String(copia.msgId)));
      return 'apagada';
    } catch (e) {
      if (statusDe(e) === 404) return 'ausente';
      throw e;
    }
  }, { prioridade: 'alta', idempotente: true, dedupe: `del:${copia.msgId}` });
}

async function buscarMensagem(canalId, msgId) {
  const canal = await discordClient.channels.fetch(String(canalId));
  const mensagem = await canal['messages'].fetch(String(msgId));
  return criarMensagemCompat(mensagem);
}

function buscarUsuario(userId) {
  return discordClient.users.fetch(String(userId));
}

function nomeServidor(guildId) {
  const guild = discordClient.guilds.cache.get(String(guildId));
  return guild && guild.name ? guild.name : null;
}

function iconeServidor(guildId) {
  const guild = discordClient.guilds.cache.get(String(guildId));
  return guild ? obterIconeServidor(guild) : null;
}

function corNumerica(cor) {
  if (typeof cor === 'number') return cor;
  const texto = String(cor || '').replace('#', '');
  const valor = parseInt(texto, 16);
  return Number.isFinite(valor) ? valor : COR_PADRAO_ANUNCIO;
}

function enviarAviso(canalId, texto) {
  return fila.enfileirar(canalId, () => enviarPelaApi(canalId, { content: textoDoBotParaDiscord(texto), allowed_mentions: { parse: [] } }));
}

async function publicarEnquete(canalId, msgId, embed, extras) {
  const enviar = (dados) => msgId
    ? discordClient.rest.patch(Routes.channelMessage(String(canalId), String(msgId)), dados)
    : discordClient.rest.post(Routes.channelMessages(String(canalId)), dados);
  const base = { components: extras.botoes || [], allowed_mentions: { parse: [] } };
  if (!msgId) marcarEnvio(canalId);
  if (extras.imagem) {
    try {
      return await enviar({
        body: { ...base, content: extras.resultado?.legenda, embeds: [], attachments: [{ id: 0, filename: 'enquete.png' }] },
        files: [{ name: 'enquete.png', data: extras.imagem }]
      });
    } catch (e) {
      if (![400, 403, 413, 415].includes(statusDe(e))) throw e;
    }
  }
  if (extras.resultado) return enviar({ body: { ...base, content: extras.resultado.resumo } });
  return enviar({ body: { ...base, attachments: [], embeds: [embed] } });
}

async function enviarEnquete(canalId, embed, extras) {
  const enviada = await fila.enfileirar(canalId, () => publicarEnquete(canalId, null, embed, extras));
  return { msgId: enviada.id };
}

function editarEnquete(copia, embed, extras) {
  return fila.enfileirar(copia.canalId, async () => {
    await publicarEnquete(copia.canalId, copia.msgId, embed, extras);
    return 'editada';
  }, { prioridade: 'alta', idempotente: true, dedupe: `edit:${copia.msgId}` });
}

function enviarEmbed(canalId, embed) {
  return fila.enfileirar(canalId, () => enviarPelaApi(canalId, { embeds: [embed], allowed_mentions: { parse: [] } }));
}

function enviarAnuncio(canalId, anuncio) {
  const embed = { color: corNumerica(anuncio.cor) };
  if (anuncio.titulo) embed.title = limitar(anuncio.titulo, 256);
  if (anuncio.descricao) embed.description = limitar(anuncio.descricao, 4096);
  if (anuncio.autor) embed.author = { name: limitar(anuncio.autor, 256) };
  if (anuncio.footer) embed.footer = { text: limitar(anuncio.footer, 2048) };

  return fila.enfileirar(canalId, () => enviarPelaApi(canalId, { embeds: [embed], allowed_mentions: { parse: [] } }));
}

module.exports = {
  nome: 'discord',
  conteudoWebhookDoDestino,
  enfileirar: fila.enfileirar,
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
