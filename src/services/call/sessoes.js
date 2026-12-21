const autorizacoes = require('./autorizacoes');
const Call = require('../../models/Call');
const { log } = require('../../util/logger');
const { Publicacao, mensagemSegura } = require('./publicacao');
const { participantes, duracao, MAX_PESSOAS } = require('./sala');
const { canalLocal, presentes } = require('./presenca');
const { Voz } = require('./voz');

const salas = new Map();
let iniciado = false;
let timer;
let fila = Promise.resolve();

function executar(tarefa) {
  const resultado = fila.then(() => tarefa());
  fila = resultado.catch(() => {});
  return resultado;
}

function porServidor(chave) {
  return [...salas.values()].find(s => s.dados.servidores.some(l => l.chave === chave));
}

function preparar(dados) {
  return {
    dados, voz: new Voz(), paineis: new Map(), status: 'Reconectando',
    humanos: new Set(), avisar: true, atualizando: false, gravando: false, finalizada: false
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
    const resultado = await Call.replaceOne({ codigo: anterior.codigo }, dados, { runValidators: true });
    if (!resultado.matchedCount) throw new Error('A sala já foi encerrada.');
    sala.dados = dados;
  } finally {
    sala.gravando = false;
  }
  if (dados.servidores.length !== anterior.servidores.length) sala.avisar = true;
  atualizarVoz(sala);
}

function atualizarVoz(sala) {
  const { dados, voz } = sala;
  const pronto = voz.sincronizar(dados.servidores);
  const { humanos, canais } = participantes(dados, voz.falando);
  const lotada = humanos.size > MAX_PESSOAS;
  const incompativel = [...voz.canais.values()].some(c => c.incompativel);
  sala.status = incompativel ? 'Incompatível' : dados.pausada ? 'Pausada' : lotada ? 'Limite excedido' : pronto ? 'Conectada' : 'Reconectando';
  const ativa = !sala.gravando && !sala.finalizada && sala.status === 'Conectada' && dados.servidores.length > 1;
  voz.configurar(ativa ? canais : [], dados.volume, dados.musica);
  if (dados.vaziaDesde && humanos.size) dados.vaziaDesde = null;
  if (!humanos.size && !dados.vaziaDesde) dados.vaziaDesde = Date.now();
  if ([...humanos].some(p => !sala.humanos.has(p))) sala.avisar = true;
  sala.humanos = humanos;
}

function compartilhar(autor, codigo, permitir) {
  return executar(async () => {
    if (!permitir) {
      try {
        const remocao = autorizacoes.revogar(autor);
        for (const sala of salas.values()) {
          const presente = sala.dados.servidores.some(s => s.plataforma === autor.plataforma && sala.humanos.has(s.chave + '/' + autor.id));
          if (presente) {
            try { atualizarVoz(sala); } catch { silenciar(sala); }
          }
        }
        await remocao;
      } catch {
        return 'A voz foi desativada nesta execução, mas não consegui salvar. Use `g.call revogar` novamente antes do reinício.';
      }
      return 'Compartilhamento desativado em todas as calls desta conta.';
    }
    const sala = salas.get(codigo);
    const local = sala?.dados.servidores.find(s => s.chave === autor.plataforma + ':' + autor.guildId);
    if (!local || local.mensagemId !== autor.mensagemId || !autor.mensagemId) return 'Painel expirado.';
    const membro = presentes(local).get(autor.id)?.membro;
    if (!membro || (membro.user || membro).bot) return 'Entre neste canal de voz para autorizar.';
    await autorizacoes.permitir(autor);
    atualizarVoz(sala);
    return 'Compartilhamento ativado em todas as calls desta conta. Use `g.call revogar` para parar.';
  });
}

async function avisarEntrada(sala) {
  const { dados, humanos } = sala;
  const nomes = dados.servidores.map(s => s.nome.replace(/[\r\n@*_~<>`]/g, '').slice(0, 55)).join(', ');
  const aviso = [
    `Esta sala conecta **${dados.servidores.length} servidor(es)** e **${humanos.size} participante(s)**. Destinos: ${nomes}.`,
    '-# Quem permitiu compartilha voz, nome e avatar automaticamente com os servidores conectados. Use o painel ou `g.call revogar` para parar.',
    dados.botsAtivos === false ? '-# Áudio de bots desativado.' : '-# O áudio dos outros bots também é retransmitido.'
  ].join('\n');
  await Promise.all(dados.servidores.map(async local => {
    const canal = await canalLocal(local);
    const msg = await canal.send(mensagemSegura(aviso));
    setTimeout(() => msg.delete().catch(() => {}), 15000).unref();
  }));
}

async function publicar(sala) {
  if (sala.atualizando) return;
  sala.atualizando = true;
  try {
    const dados = sala.dados;
    if (sala.avisar && Date.now() >= (sala.proximoAviso || 0)) {
      sala.avisar = false;
      sala.proximoAviso = Date.now() + 5000;
      await avisarEntrada(sala).catch(() => { sala.avisar = true; });
    }
    if (sala.finalizada || sala.dados !== dados) return;
    const call = resumo(sala);
    await Promise.allSettled(dados.servidores.map(async local => {
      const painel = sala.paineis.get(local.chave) || new Publicacao();
      sala.paineis.set(local.chave, painel);
      const anterior = [local.imagemId, local.mensagemId].join('/');
      try {
        await painel.atualizar(call, local);
        if (anterior !== [local.imagemId, local.mensagemId].join('/') || painel.pendente) {
          painel.pendente = true;
          await executar(async () => {
            const atual = sala.dados.servidores.find(s => s.chave === local.chave && s.canalId === local.canalId);
            if (!atual || !salas.has(dados.codigo)) return;
            atual.mensagemId = local.mensagemId;
            atual.imagemId = local.imagemId;
            await Call.updateOne({ codigo: dados.codigo, 'servidores.chave': local.chave }, {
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
  return p.atualizar(call, local, true).catch(() => log.warn('CALL', 'Painel final indisponível em ' + local.chave));
}

async function encerrar(sala) {
  sala.finalizada = true;
  silenciar(sala);
  try {
    await Call.deleteOne({ codigo: sala.dados.codigo });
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
  if (local.chave === dono.plataforma + ':' + dono.guildId || sala.dados.servidores.length === 1) return encerrar(sala);
  const dados = structuredClone(sala.dados);
  dados.servidores = dados.servidores.filter(s => s.chave !== local.chave);
  if (bloquear) dados.bloqueados.push(local.chave);
  await salvar(sala, dados);
  await finalizarPainel(sala, local);
}

function canalRemovido(plataforma, canalId, guildId = '') {
  for (const sala of salas.values()) {
    const local = sala.dados.servidores.find(s => s.plataforma === plataforma && (s.canalId === canalId || s.guildId === guildId));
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
      if (sala.dados.vaziaDesde && Date.now() - sala.dados.vaziaDesde >= 300000) {
        executar(() => sala.dados.vaziaDesde && encerrar(sala)).catch(() => log.warn('CALL', 'Falha ao fechar sala vazia.'));
      } else publicar(sala).catch(() => log.warn('CALL', 'Falha ao atualizar sala.'));
    } catch {
      silenciar(sala);
      log.warn('CALL', 'Falha ao atualizar a conexão de voz.');
    }
  }
}

async function iniciar() {
  if (iniciado) return;
  await Call.init();
  await autorizacoes.carregar();
  for (const dados of await Call.find({}, { permissoes: 0, botMusica: 0 }).lean()) {
    if (!dados.servidores.length) continue;
    const estado = { ...dados };
    estado.botsAtivos ??= true;
    delete estado._id;
    salas.set(dados.codigo, preparar(estado));
  }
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
}

module.exports = {
  salas, compartilhar, porServidor, executar, salvar, preparar, retirar, encerrar, iniciar, parar,
  atualizarVoz, mensagemRemovida, canalRemovido, disponivel: () => iniciado
};
