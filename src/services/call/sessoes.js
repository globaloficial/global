const { documento, restaurar, chavePersistida, iniciarAuxiliares, pararAuxiliares } = require('./auxiliares');
const Call = require('../../models/Call');
const { log } = require('../../util/logger');
const { icone } = require('./painel');
const { Publicacao, mensagemSegura } = require('./publicacao');
const { participantes, duracao, MAX_PESSOAS } = require('./sala');
const { canalLocal, presentes, perfil } = require('./presenca');
const { Voz } = require('./voz');

const salas = new Map();
const LIMITE_VAZIO = 5 * 60 * 1000;
let iniciado = false;
let timer;
let fila = Promise.resolve();

function executar(tarefa) {
  const resultado = fila.then(() => tarefa());
  fila = resultado.catch(() => {});
  return resultado;
}

function porServidor(chave) {
  const locais = [...salas.values()].filter(s => s.dados.servidores.some(l => l.chave === chave));
  return locais.find(s => s.dados.servidores.some(l => l.chave === chave && !l.vozId)) || locais[0];
}

function preparar(dados) {
  return {
    dados, vazios: new Map(), voz: new Voz(), paineis: new Map(), status: 'Reconectando',
    humanos: new Set(), avisados: new Set(), avisar: true, atualizando: false, gravando: false, finalizada: false
  };
}

function resumo(sala) {
  const { dados, voz, status } = sala;
  const { servidores } = participantes(dados, voz.falando);
  return { ...dados, servidores, status, duracao: duracao(dados.inicio) };
}

function silenciar(sala) {
  sala.voz.configurar([], 0, 0);
}

async function salvar(sala, dados) {
  const anterior = sala.dados;
  sala.gravando = dados.pausada || dados.servidores.length !== anterior.servidores.length ||
    dados.botsAtivos !== anterior.botsAtivos;
  if (sala.gravando) silenciar(sala);
  try {
    const resultado = await Call.replaceOne({ codigo: anterior.codigo }, documento(dados), { runValidators: true });
    if (!resultado.matchedCount) throw new Error('A sala já foi encerrada.');
    sala.dados = dados;
  } finally {
    sala.gravando = false;
  }
  if (dados.servidores.length !== anterior.servidores.length) {
    sala.avisar = true;
    sala.avisados.clear();
  }
  atualizarVoz(sala);
}

function atualizarVoz(sala) {
  const { dados, voz } = sala;
  const pronto = voz.sincronizar(dados.servidores);
  const { humanos, canais, servidores } = participantes(dados, voz.falando);
  require("../dashboard/calls").atividade(sala, servidores);
  const lotada = humanos.size > MAX_PESSOAS;
  const incompativel = [...voz.canais.values()].some(c => c.incompativel);
  sala.status = incompativel ? 'Incompatível' : dados.pausada ? 'Pausada' : lotada ? 'Limite excedido' : pronto ? 'Conectada' : 'Reconectando';
  const ativa = !sala.gravando && !sala.finalizada && sala.status === 'Conectada' && dados.servidores.length > 1;
  for (const pessoa of sala.avisados) if (!humanos.has(pessoa)) sala.avisados.delete(pessoa);
  for (const canal of canais) {
    canal.usuarios = canal.usuarios.filter(u => u.bot || sala.avisados.has(canal.chave + '/' + u.id));
  }
  voz.configurar(ativa ? canais : [], dados.volume, dados.musica);
  marcarVazios(sala, servidores, Date.now());
  if ([...humanos].some(p => !sala.humanos.has(p))) sala.avisar = true;
  sala.humanos = humanos;
}

function marcarVazios(sala, servidores, agora) {
  for (const chave of sala.vazios.keys()) {
    if (!servidores.some(s => s.chave === chave)) sala.vazios.delete(chave);
  }
  for (const { chave, participantes } of servidores) {
    if (participantes.some(p => !p.bot)) sala.vazios.delete(chave);
    else if (!sala.vazios.has(chave)) sala.vazios.set(chave, agora);
  }
}

function sucessor(servidores) {
  for (const local of servidores) {
    for (const [id, { membro }] of presentes(local)) {
      if (!membro) continue;
      const pessoa = perfil(membro, id);
      if (!pessoa.bot) return { ...pessoa, plataforma: local.plataforma, guildId: local.guildId };
    }
  }
  return null;
}

async function retirarVazios(sala, agora = Date.now()) {
  if (sala.finalizada) return;
  const { dados, vazios } = sala;
  marcarVazios(sala, participantes(dados, sala.voz.falando).servidores, agora);
  const saidas = dados.servidores.filter(s => vazios.has(s.chave) && agora - vazios.get(s.chave) >= LIMITE_VAZIO);
  if (saidas.length === dados.servidores.length) return encerrar(sala);
  const restantes = dados.servidores.filter(s => !saidas.includes(s));
  const origem = dados.dono.plataforma + ':' + dados.dono.guildId;
  const novoDono = dados.codigo === 'GLOBAL' || restantes.some(s => s.chave === origem) ? null : sucessor(restantes);
  if (!saidas.length && !novoDono) return;
  await salvar(sala, { ...dados, servidores: restantes, dono: novoDono || dados.dono });
  await Promise.all(saidas.map(local => finalizarPainel(sala, local)));
}

async function avisarEntrada(sala) {
  const { dados, humanos } = sala;
  const n = dados.servidores.length;
  const destinos = dados.servidores.map(s => s.nome.replace(/[\r\n@*_~<>`]/g, '').slice(0, 55)).join(', ');
  const resumo = n === 1 ? 'Aguardando outro servidor.' : 'Sua voz será retransmitida entre **' + n + ' servidores**.';
  const aviso = [
    resumo + ' **' + humanos.size + (humanos.size === 1 ? ' participante**' : ' participantes**') + ' · ' + destinos,
    '-# Silencie o microfone para só ouvir. ' + (dados.botsAtivos ? 'Áudio de bots ligado.' : 'Áudio de bots desligado.')
  ].join('\n');
  await Promise.all(dados.servidores.map(async local => {
    if (local.plataforma === 'discord' || local.plataforma === 'stoat') {
      const canal = await canalLocal(local);
      const msg = await canal.send(mensagemSegura(aviso));
      setTimeout(() => msg.delete().catch(() => {}), 30000).unref();
    }
    if (sala.dados === dados) {
      for (const pessoa of humanos) if (pessoa.startsWith(local.chave + '/')) sala.avisados.add(pessoa);
    } else sala.avisar = true;
  }));
}

async function publicar(sala) {
  if (sala.atualizando) return;
  sala.atualizando = true;
  try {
    const dados = sala.dados;
    if (sala.avisar && Date.now() >= (sala.proximoAviso || 0)) {
      sala.avisar = false;
      sala.proximoAviso = Date.now() + 1500;
      await avisarEntrada(sala).catch(() => { sala.avisar = true; });
    }
    if (sala.finalizada || sala.dados !== dados) return;
    const call = resumo(sala);
    await Promise.allSettled(dados.servidores.map(async local => {
      if (sala.renovando === local.chave) return;
      const painel = sala.paineis.get(local.chave) || new Publicacao();
      sala.paineis.set(local.chave, painel);
      const anterior = [local.imagemId, local.mensagemId].join('/');
      try {
        await painel.atualizar(call, local);
        if (anterior !== [local.imagemId, local.mensagemId].join('/') || painel.pendente) {
          painel.pendente = true;
          await executar(async () => {
            const atual = sala.dados.servidores.find(s => s.chave === local.chave && s.canalId === local.canalId);
            if (!atual || !salas.has(dados.codigo) || sala.paineis.get(local.chave) !== painel) return;
            atual.mensagemId = local.mensagemId;
            atual.imagemId = local.imagemId;
            await Call.updateOne({ codigo: dados.codigo, 'servidores.chave': chavePersistida(local) }, {
              $set: { 'servidores.$.mensagemId': local.mensagemId, 'servidores.$.imagemId': local.imagemId }
            });
            painel.pendente = false;
          });
        }
      } catch (e) {
        painel.tentativa = Date.now() + 15000;
        log.warn('CALL', 'Falha ao publicar painel em ' + local.chave + ' (' + (e.code || e.status || 'envio') + ')');
      }
    }));
  } finally {
    sala.atualizando = false;
  }
}

function finalizarPainel(sala, local) {
  const p = sala.paineis.get(local.chave) || new Publicacao();
  const call = { ...resumo(sala), status: 'Encerrada', servidores: [], codigo: 'Conexão encerrada' };
  sala.paineis.delete(local.chave);
  return p.atualizar(call, local, true).then(async () => {
    if (!p.mensagem) return;
    const acao = sala.finalizada ? 'Sala encerrada.' : 'Servidor desconectado.';
    await p.mensagem.reply({ content: icone('encerrar', local.plataforma) + ' ' + acao, allowedMentions: { parse: [], repliedUser: false } });
  }).catch(() => log.warn('CALL', 'Painel final indisponível em ' + local.chave));
}

async function encerrar(sala) {
  sala.finalizada = true;
  silenciar(sala);
  try {
    await Call.deleteOne({ codigo: sala.dados.codigo });
    require("../dashboard/calls").atividade(sala, []);
  } catch (e) {
    sala.finalizada = false;
    throw e;
  }
  salas.delete(sala.dados.codigo);
  sala.voz.fechar();
  await Promise.all(sala.dados.servidores.map(local => finalizarPainel(sala, local)));
}

async function retirar(sala, local, bloquear = false) {
  const { dono } = sala.dados;
  if ((sala.dados.codigo !== 'GLOBAL' && local.chave === dono.plataforma + ':' + dono.guildId) || sala.dados.servidores.length === 1) return encerrar(sala);
  const dados = structuredClone(sala.dados);
  dados.servidores = dados.servidores.filter(s => s.chave !== local.chave);
  if (bloquear) dados.bloqueados.push(local.chave);
  await salvar(sala, dados);
  await finalizarPainel(sala, local);
}

function canalRemovido(plataforma, canalId, guildId = '') {
  for (const sala of salas.values()) {
    const local = sala.dados.servidores.find(s => s.plataforma === plataforma && (s.canalId === canalId || s.painelId === canalId || s.guildId === guildId));
    if (!local) continue;
    silenciar(sala);
    executar(() => retirar(sala, local)).catch(() => log.warn('CALL', 'Falha ao retirar canal apagado.'));
  }
}

function mensagemRemovida(plataforma, id) {
  for (const sala of salas.values()) {
    for (const local of sala.dados.servidores) {
      if (local.plataforma === plataforma) sala.paineis.get(local.chave)?.apagada(local, id);
    }
  }
}

function ciclo() {
  for (const sala of salas.values()) {
    if (sala.finalizada) continue;
    try {
      atualizarVoz(sala);
      const { dono, servidores } = sala.dados;
      const semDono = sala.dados.codigo !== 'GLOBAL' && !servidores.some(s => s.chave === dono.plataforma + ':' + dono.guildId);
      const venceu = [...sala.vazios.values()].some(inicio => Date.now() - inicio >= LIMITE_VAZIO);
      if (!sala.limpando && (venceu || (semDono && sala.humanos.size))) {
        sala.limpando = true;
        executar(() => retirarVazios(sala))
          .catch(() => log.warn('CALL', 'Falha ao desconectar servidores vazios.'))
          .finally(() => { sala.limpando = false; });
      } else if (!sala.limpando) publicar(sala).catch(() => log.warn('CALL', 'Falha ao atualizar sala.'));
    } catch {
      silenciar(sala);
      log.warn('CALL', 'Falha ao atualizar a conexão de voz.');
    }
  }
}

async function iniciar() {
  if (iniciado) return;
  await Call.init();
  for (const dados of await Call.find({}, { permissoes: 0, botMusica: 0 }).lean()) {
    if (!dados.servidores.length) continue;
    const estado = { ...dados, servidores: dados.servidores.map(restaurar) };
    estado.botsAtivos ??= true;
    delete estado._id;
    salas.set(dados.codigo, preparar(estado));
  }
  await iniciarAuxiliares(salas);
  iniciado = true;
  timer = setInterval(ciclo, 1000);
  timer.unref();
  ciclo();
}

async function parar() {
  clearInterval(timer);
  iniciado = false;
  await fila;
  for (const sala of salas.values()) {
    sala.finalizada = true;
    sala.voz.fechar();
  }
  salas.clear();
  await pararAuxiliares();
}

module.exports = {
  salas, resumo, avisarEntrada, porServidor, executar, salvar, preparar, retirar, encerrar, iniciar, parar,
  atualizarVoz, retirarVazios, mensagemRemovida, canalRemovido, disponivel: () => iniciado
};
