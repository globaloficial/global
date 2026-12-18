const Guild = require('../models/Guild');
const Ponte = require('../models/Ponte');
const { log, errMsg } = require('../util/logger');
const { pontePorCanal, removerParticipante } = require('./pontes');
const { limparFalhasDestino } = require('./destinos');
const { logErroServidor } = require('./logsGlobal');

function erroDeCanalInexistente(e) {
  const status = Number(e?.status ?? e?.statusCode ?? e?.response?.status);
  const code = Number(e?.code ?? e?.rawError?.code);
  if (status === 404 || code === 10003) return true;
  return /unknown channel|canal não encontrado|NotFound/i.test(errMsg(e));
}

async function desconectarCanalRemovido(canalId) {
  const id = String(canalId);
  let removidos = 0;

  const globais = await Guild.find({ canalId: id }).lean();
  for (const g of globais) {
    await Guild.updateOne(
      { guildId: g.guildId, canalId: id },
      { canalId: null, pausado: false, filtrarPalavroes: false, filtrarLinks: false }
    );
    limparFalhasDestino(g.guildId);
    removidos += 1;
    log.warn('LIMPEZA', `Canal ${id} deletado: servidor ${g.guildId} desconectado do global.`);
    logErroServidor(g.guildId, null, 'Canal Deletado', 'O canal conectado ao Global foi deletado; a conexão foi removida automaticamente.');
  }

  const ponte = await pontePorCanal(id);
  const participante = ponte && ponte.participantes.find((p) => String(p.canalId) === id);
  if (participante) {
    await removerParticipante(ponte, participante.guildId);
    removidos += 1;
    log.warn('LIMPEZA', `Canal ${id} deletado: servidor ${participante.guildId} removido da ponte ${ponte.codigo}.`);
    logErroServidor(participante.guildId, null, 'Canal Deletado', `O canal da ponte ${ponte.codigo} foi deletado; o servidor foi removido da ponte.`);
  }

  return removidos;
}

async function varrerCanaisInexistentes(plataforma, buscarCanal) {
  const alvos = new Set();
  const globais = await Guild.find({ plataforma, canalId: { $ne: null } }).lean();
  for (const g of globais) alvos.add(String(g.canalId));
  const pontes = await Ponte.find({}).lean();
  for (const ponte of pontes) {
    for (const p of ponte.participantes || []) {
      if (p.plataforma === plataforma && p.canalId) alvos.add(String(p.canalId));
    }
  }

  let total = 0;
  for (const canalId of alvos) {
    try {
      await buscarCanal(canalId);
    } catch (e) {
      if (!erroDeCanalInexistente(e)) continue;
      try {
        total += await desconectarCanalRemovido(canalId);
      } catch (err) {
        log.error('LIMPEZA', `Erro ao desconectar canal ${canalId}: ${errMsg(err)}`);
      }
    }
  }
  if (total) log.info('LIMPEZA', `${total} conexão(ões) de canais deletados removida(s) (${plataforma}).`);
  return total;
}

module.exports = { desconectarCanalRemovido, varrerCanaisInexistentes, erroDeCanalInexistente };
