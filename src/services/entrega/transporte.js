const { Routes } = require('@fluxerjs/core');
const { client } = require('../../lib/client');
const { marcarEnvio, ehRateLimit } = require('../../util/ratelimit');
const { log, errMsg } = require('../../util/logger');
const { obterWebhook, esquecerWebhook, webhookDaCopia } = require('../webhooks');
const { enfileirar, cancelarPendente, statusDe } = require('./fila');

function enviarMensagem(canalId, opcoes) {
  return enfileirar(canalId, () => {
    marcarEnvio(canalId);
    return client.channels.send(String(canalId), opcoes);
  });
}

function webhookInvalido(e) {
  const code = Number(e?.code ?? e?.rawError?.code);
  const status = statusDe(e);
  return status === 404 || status === 401 || code === 10015;
}

async function enviarWebhook(webhook, destino, payload) {
  if (!destino.canalPaiId) return webhook.send(payload, true);
  const { avatarUrl, allowedMentions, replyTo, files, ping, ...body } = payload;
  if (avatarUrl) body.avatar_url = avatarUrl;
  body.allowed_mentions = { parse: [], users: allowedMentions?.users || [], replied_user: ping === true };
  if (replyTo) {
    body.message_reference = {
      channel_id: destino.canalId, message_id: replyTo.messageId, guild_id: destino.guildId
    };
  }
  if (files?.length) body.attachments = files.map((f, id) => ({ id, filename: f.filename || f.name }));
  const rota = Routes.webhookExecute(webhook.id, webhook.token);
  const mensagem = await client.rest.post(rota + '?wait=true&thread_id=' + destino.canalId, { auth: false, body, files });
  if (!mensagem || typeof mensagem !== 'object' || !('id' in mensagem)) throw new Error('Webhook sem ID da mensagem');
  return { id: String(mensagem.id) };
}

function rotaDaCopia(webhook, copia) {
  return Routes.webhookMessage(webhook.id, webhook.token, copia.msgId) + '?thread_id=' + copia.canalId;
}

async function executarWebhook(destino, payload) {
  const webhook = await obterWebhook(destino);
  if (!webhook) return null;

  marcarEnvio(destino.canalId);
  try {
    const mensagem = await enviarWebhook(webhook, destino, payload);
    return { mensagem, webhookId: String(webhook.id) };
  } catch (e) {
    if (!webhookInvalido(e) || (destino.canalPaiId && statusDe(e) === 404 && Number(e.code) !== 10015)) throw e;
  }

  await esquecerWebhook(destino);
  const novo = await obterWebhook({ ...destino, webhookId: null, webhookToken: null, webhookCanalId: null });
  if (!novo) return null;

  marcarEnvio(destino.canalId);
  const mensagem = await enviarWebhook(novo, destino, payload);
  return { mensagem, webhookId: String(novo.id) };
}

async function enviarPorWebhook(destino, payload, alvoReply) {
  if (alvoReply) {
    try {
      const enviada = await executarWebhook(destino, {
        ...payload,
        replyTo: { channelId: alvoReply.canalId, messageId: alvoReply.msgId, guildId: destino.guildId },
        ping: false
      });
      return enviada && { ...enviada, comReply: true };
    } catch (e) {
      if (ehRateLimit(e)) throw e;
      log.warn('GLOBAL', `Reply por webhook falhou no servidor ${destino.guildId}, enviando sem reply: ${errMsg(e)}`);
    }
  }

  const enviada = await executarWebhook(destino, payload);
  return enviada && { ...enviada, comReply: false };
}

function editarMensagem(canalId, msgId, body, files = undefined) {
  return enfileirar(
    canalId,
    () => client.rest.patch(Routes.channelMessage(String(canalId), String(msgId)), { body, files }),
    { prioridade: 'alta', idempotente: true, dedupe: `edit:${msgId}` }
  );
}

function editarMensagemWebhook(copia, credenciais, body) {
  const webhook = webhookDaCopia(copia, credenciais);
  if (!webhook) return Promise.resolve('sem-webhook');

  return enfileirar(
    copia.canalId,
    async () => {
      if (copia.canalPaiId) {
        await client.rest.patch(rotaDaCopia(webhook, copia), {
          auth: false, body: { content: body.content, allowed_mentions: { parse: [] } }
        });
      } else await webhook.editMessage(String(copia.msgId), body);
      return 'editada';
    },
    { prioridade: 'alta', idempotente: true, dedupe: `edit:${copia.msgId}` }
  );
}

function apagarMensagem(canalId, msgId) {
  cancelarPendente(canalId, `edit:${msgId}`);
  return enfileirar(
    canalId,
    async () => {
      try {
        await client.rest.delete(Routes.channelMessage(String(canalId), String(msgId)));
        return 'apagada';
      } catch (e) {
        if (statusDe(e) === 404) return 'ausente';
        throw e;
      }
    },
    { prioridade: 'alta', idempotente: true, dedupe: `del:${msgId}` }
  );
}

function apagarCopia(copia, credenciais) {
  const webhook = webhookDaCopia(copia, credenciais);
  if (!webhook) return apagarMensagem(copia.canalId, copia.msgId);

  cancelarPendente(copia.canalId, `edit:${copia.msgId}`);
  return enfileirar(
    copia.canalId,
    async () => {
      try {
        if (copia.canalPaiId) await client.rest.delete(rotaDaCopia(webhook, copia), { auth: false });
        else await webhook.deleteMessage(String(copia.msgId));
        return 'apagada';
      } catch (e) {
        if (statusDe(e) === 404) return 'ausente';
        throw e;
      }
    },
    { prioridade: 'alta', idempotente: true, dedupe: `del:${copia.msgId}` }
  );
}

function erroPermanente(e) {
  const s = statusDe(e);
  return typeof s === 'number' && s >= 400 && s < 500 && s !== 408 && s !== 429;
}

module.exports = {
  enviarMensagem,
  enviarPorWebhook,
  editarMensagem,
  editarMensagemWebhook,
  apagarMensagem,
  apagarCopia,
  erroPermanente
};
