const { Webhook } = require('@fluxerjs/core');
const { client } = require('../lib/client');
const Guild = require('../models/Guild');
const { log, errMsg } = require('../util/logger');
const { ehRateLimit } = require('../util/ratelimit');
const { definirWebhookDoParticipante, credenciaisDasPontes, carregarPontes } = require('./pontes');
const { logErroServidor } = require('./logsGlobal');

const NOME_WEBHOOK = 'Global';
const ESPERA_NOVA_TENTATIVA_MS = 60 * 60 * 1000;

function credencialValida(destino) {
  return !!destino.webhookId && !!destino.webhookToken && destino.webhookCanalId === destino.canalId;
}

function chaveCredencial(guildId, ponteId) {
  return ponteId ? `${ponteId}:${guildId}` : String(guildId);
}

async function salvarCredencial(destino, credencial) {
  if (destino.ponteId) {
    await definirWebhookDoParticipante(destino.ponteId, destino.guildId, credencial);
    return;
  }
  await Guild.updateOne({ guildId: String(destino.guildId) }, { $set: credencial });
}

function esquecerWebhook(destino) {
  return salvarCredencial(destino, { webhookId: null, webhookToken: null, webhookCanalId: null });
}

async function carregarCredenciais(copias) {
  const globais = [...new Set(copias.filter((c) => !c.ponteId).map((c) => String(c.guildId)))];
  const mapa = new Map();

  if (globais.length > 0) {
    const guilds = await Guild.find({ guildId: { $in: globais }, webhookId: { $ne: null } })
      .select('+webhookToken')
      .lean();
    for (const g of guilds) {
      if (g.webhookToken) mapa.set(g.guildId, { webhookId: g.webhookId, webhookToken: g.webhookToken });
    }
  }

  if (copias.some((c) => c.ponteId)) {
    await carregarPontes();
    for (const [chave, cred] of credenciaisDasPontes(copias)) mapa.set(chave, cred);
  }

  return mapa;
}

function descreverMotivo(e) {
  const codigo = Number(e && (e.code ?? (e.rawError && e.rawError.code)));
  const explicacoes = {
    50013: 'o Global não tem a permissão Gerenciar Webhooks neste canal',
    50001: 'o Global não consegue ver este canal (falta Ver Canal ou Acesso)',
    30007: 'o canal já tem o máximo de webhooks (15), apague algum',
    60003: 'o servidor exige verificação em duas etapas (2FA) para ações de moderação e o dono do bot não tem 2FA'
  };
  const base = errMsg(e);
  return explicacoes[codigo] ? `${explicacoes[codigo]} (${base})` : base;
}

function criarGerenciadorWebhooks({ montar, buscarCanal, plataforma = 'fluxer' }) {
  const criacoesEmAndamento = new Map();
  const bloqueadosAte = new Map();
  const ultimosMotivos = new Map();

  function webhookDe(guildId, canalId, webhookId, token) {
    return montar({
      guildId: String(guildId),
      canalId: String(canalId),
      webhookId: String(webhookId),
      token
    });
  }

  async function removerWebhookAntigo(destino) {
    if (!destino.webhookId || !destino.webhookToken) return;
    try {
      await webhookDe(destino.guildId, destino.webhookCanalId || destino.canalId, destino.webhookId, destino.webhookToken).delete();
    } catch (_) {
      return;
    }
  }

  async function reaproveitarWebhook(canal) {
    if (typeof canal['fetchWebhooks'] !== 'function') return null;
    try {
      const lista = await canal['fetchWebhooks']();
      const todos = Array.from(typeof lista.values === 'function' ? lista.values() : lista);
      return todos.find((w) => w && w.token && w.name === NOME_WEBHOOK) || null;
    } catch (_) {
      return null;
    }
  }

  async function criarWebhook(destino) {
    const canal = await buscarCanal(destino.canalId);
    if (!canal || typeof canal['createWebhook'] !== 'function') {
      throw new Error(`Canal ${destino.canalId} não aceita webhook`);
    }

    let nova;
    try {
      nova = await canal['createWebhook']({ name: NOME_WEBHOOK });
    } catch (e) {
      if (ehRateLimit(e)) throw e;
      nova = await reaproveitarWebhook(canal);
      if (!nova) throw e;
    }
    if (!nova.token) throw new Error('A API não devolveu o token do webhook');

    await salvarCredencial(destino, {
      webhookId: String(nova.id),
      webhookToken: nova.token,
      webhookCanalId: String(destino.canalId)
    });
    await removerWebhookAntigo(destino);
    return nova;
  }

  async function obterWebhook(destino) {
    if (destino.canalPaiId) destino = { ...destino, canalId: destino.canalPaiId };
    if (credencialValida(destino)) {
      return webhookDe(destino.guildId, destino.canalId, destino.webhookId, destino.webhookToken);
    }

    const chave = `${destino.ponteId || 'global'}:${destino.guildId}:${destino.canalId}`;
    if ((bloqueadosAte.get(chave) || 0) > Date.now()) return null;

    let tarefa = criacoesEmAndamento.get(chave);
    if (!tarefa) {
      tarefa = criarWebhook(destino).finally(() => criacoesEmAndamento.delete(chave));
      criacoesEmAndamento.set(chave, tarefa);
    }

    try {
      return await tarefa;
    } catch (e) {
      if (ehRateLimit(e)) throw e;
      bloqueadosAte.set(chave, Date.now() + ESPERA_NOVA_TENTATIVA_MS);
      ultimosMotivos.set(String(destino.canalId), descreverMotivo(e));
      logErroServidor(destino.guildId, plataforma, 'Falha ao Criar Webhook', `Canal ${destino.canalId}: ${descreverMotivo(e)}`);
      log.warn(
        'WEBHOOK',
        `Servidor ${destino.guildId}: não consegui criar o webhook, usando envio normal por ${ESPERA_NOVA_TENTATIVA_MS / 60_000} min (${errMsg(e)})`
      );
      return null;
    }
  }

  async function verificarWebhook(destino) {
    if (destino.canalPaiId) destino = { ...destino, canalId: destino.canalPaiId };
    const chave = `${destino.ponteId || 'global'}:${destino.guildId}:${destino.canalId}`;
    bloqueadosAte.delete(chave);
    if (credencialValida(destino)) return { ok: true };
    try {
      await criarWebhook(destino);
      ultimosMotivos.delete(String(destino.canalId));
      return { ok: true };
    } catch (e) {
      if (ehRateLimit(e)) return { ok: false, limite: true };
      const motivo = descreverMotivo(e);
      ultimosMotivos.set(String(destino.canalId), motivo);
      log.warn('WEBHOOK', `Servidor ${destino.guildId}: atualizar falhou no canal ${destino.canalId} (${motivo})`);
      return { ok: false, motivo };
    }
  }

  function webhookDaCopia(copia, credenciais) {
    const cred = credenciais.get(chaveCredencial(copia.guildId, copia.ponteId));
    if (!cred || !copia.webhookId || cred.webhookId !== String(copia.webhookId)) return null;
    return webhookDe(copia.guildId, copia.canalPaiId || copia.canalId, cred.webhookId, cred.webhookToken);
  }

  return { obterWebhook, esquecerWebhook, verificarWebhook, webhookDaCopia, motivoDaFalha: (canalId) => ultimosMotivos.get(String(canalId)) || null };
}

const gerenciadorFluxer = criarGerenciadorWebhooks({
  montar: ({ guildId, canalId, webhookId, token }) => Webhook.fromToken(client, webhookId, token, {
    guildId,
    channelId: canalId,
    name: NOME_WEBHOOK
  }),
  buscarCanal: (canalId) => client.channels.fetch(String(canalId)),
  plataforma: 'fluxer'
});

module.exports = {
  salvarCredencial,
  criarGerenciadorWebhooks,
  carregarCredenciais,
  esquecerWebhook,
  obterWebhook: gerenciadorFluxer.obterWebhook,
  verificarWebhook: gerenciadorFluxer.verificarWebhook,
  webhookDaCopia: gerenciadorFluxer.webhookDaCopia
};
