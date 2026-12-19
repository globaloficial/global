const { contar } = require('./desempenho');
const { log, errMsg } = require('../util/logger');

const atualizacoes = new Map();

async function atualizar(guildId, ponteId, tarefa) {
  const chave = guildId + ':' + (ponteId || '');
  const anterior = atualizacoes.get(chave);
  if (anterior && anterior.total >= 4) {
    contar('painelOcupado');
    return false;
  }
  const grupo = anterior || { total: 0, espera: Promise.resolve() };
  grupo.total++;
  const atual = grupo.espera.then(tarefa);
  grupo.espera = atual.catch(() => {});
  atualizacoes.set(chave, grupo);
  try {
    return await atual;
  } finally {
    if (--grupo.total === 0) atualizacoes.delete(chave);
  }
}

async function reagir(plataforma, canalId, mensagemId, emojis, enviar) {
  const fila = plataforma === 'stoat' ? require('../plataformas/stoat/fila')
    : plataforma === 'discord' ? require('../plataformas/discord/fila') : require('./entrega/fila');
  let falhas = 0;
  for (const emoji of emojis) {
    try {
      await fila.enfileirar(canalId, () => enviar(emoji), {
        prioridade: 'baixa', idempotente: true, dedupe: 'reacao:' + mensagemId + ':' + emoji
      });
    } catch (e) {
      falhas++;
      contar('falhasReacao');
      log.warn('PAINEL', `Falha na reação em ${plataforma}: ${errMsg(e)}`);
    }
  }
  return falhas;
}

module.exports = { atualizar, reagir };
