const { randomUUID } = require('node:crypto');
const api = require('./api');
const { meuId } = require('./dados');
const { salvarCredencial } = require('../../services/webhooks');

const criando = new Map();
const espera = new Map();

function caminho(id, token) {
  return '/webhooks/' + encodeURIComponent(id) + '/' + encodeURIComponent(token);
}

async function preparar(destino, conferir) {
  const { canalId, webhookCanalId, webhookId, webhookToken } = destino;
  if (webhookId && webhookToken && webhookCanalId === canalId) {
    if (!conferir) return { webhookId, webhookToken };
    try {
      const atual = await api.requisitar('GET', caminho(webhookId, webhookToken));
      if (atual.channel_id === canalId) return { webhookId, webhookToken };
    } catch (e) {
      if (![401, 404].includes(e.status)) throw e;
    }
  }
  const rota = '/channels/' + canalId + '/webhooks';
  const lista = await api.requisitar('GET', rota);
  const anterior = lista.find(w => w.creator_id === meuId() && w.name === 'Global' && w.token);
  const hook = anterior || await api.requisitar('POST', rota, { corpo: { name: 'Global' } });
  const id = hook.id || hook._id;
  if (!id || !hook.token || hook.channel_id !== canalId) throw new Error('Webhook indisponível.');
  if (!anterior && Number.isSafeInteger(hook.permissions) && !(hook.permissions & (1 << 27))) {
    const permissions = hook.permissions + (1 << 27);
    await api.requisitar('PATCH', '/webhooks/' + id, { corpo: { permissions } }).catch(e => {
      if (e.status !== 403) throw e;
    });
  }
  const credencial = { webhookId: id, webhookToken: hook.token, webhookCanalId: canalId };
  await salvarCredencial(destino, credencial);
  return credencial;
}

function obter(destino, conferir = false) {
  const id = destino.canalId;
  if (destino.canalPaiId) return null;
  if (!conferir && espera.get(id) > Date.now()) return null;
  if (criando.has(id)) return criando.get(id);
  const tarefa = preparar(destino, conferir).then(credencial => {
    espera.delete(id);
    return credencial;
  }).catch(e => {
    espera.set(id, Date.now() + 300000);
    if (conferir) throw e;
    return null;
  }).finally(() => criando.delete(id));
  criando.set(id, tarefa);
  return tarefa;
}

async function verificarWebhook(destino) {
  try {
    const hook = await obter(destino, true);
    return { ok: !!hook };
  } catch (e) {
    return { ok: false, limite: e.status === 429, motivo: 'Confira a permissão Gerenciar Webhooks neste canal.' };
  }
}

async function enviar(destino, corpo) {
  const hook = await obter(destino);
  if (!hook) return null;
  try {
    await api.respeitarJanelaDoCanal(destino.canalId);
    const enviada = await api.requisitar('POST', caminho(hook.webhookId, hook.webhookToken), {
      corpo, cabecalhos: { 'Idempotency-Key': randomUUID() }
    });
    return { enviada, webhookId: hook.webhookId, excluir: () => api.requisitar('DELETE', caminho(hook.webhookId, hook.webhookToken) + '/' + enviada._id) };
  } catch (e) {
    if (![400, 401, 403, 404].includes(e.status)) throw e;
    if ([401, 404].includes(e.status) && !corpo.replies) {
      await require('../../services/webhooks').esquecerWebhook(destino);
    }
    return null;
  }
}

function rotaCopia(copia, credenciais) {
  const chave = copia.ponteId ? copia.ponteId + ':' + copia.guildId : copia.guildId;
  const cred = credenciais?.get(chave);
  if (!cred?.webhookToken || cred.webhookId !== copia.webhookId) return null;
  return caminho(cred.webhookId, cred.webhookToken) + '/' + copia.msgId;
}

module.exports = { enviar, verificarWebhook, rotaCopia };
