const { PermissionFlagsBits } = require('discord.js');
const { PermissionFlags } = require('@fluxerjs/core');
const { controles } = require('./painel');
const { aplicarControle } = require('./controles');
const { participantes } = require('./sala');
const { contexto, proprietario, responderCanal } = require('./comandos');
const { guildLocal, canalLocal } = require('./presenca');
const { aviso: avisoVoz } = require('./autorizacoes');
const { salas, compartilhar, executar, salvar, retirar, encerrar } = require('./sessoes');
const { mensagemSegura } = require('./publicacao');
const { log } = require('../../util/logger');

const respostas = new Map();
const intervalos = new Map();
const requerValor = new Set(['volume', 'musica', 'encerrar']);

function limitar(autor) {
  const chave = autor.plataforma + ':' + autor.id;
  if (intervalos.has(chave)) return true;
  intervalos.set(chave, true);
  setTimeout(() => intervalos.delete(chave), 3000).unref();
  return false;
}

function mudar(codigo, autor, acao, valor) {
  return executar(async () => {
    const sala = salas.get(codigo);
    if (!sala) return 'Esta sala já foi encerrada.';
    const { dados } = sala;
    const { servidores } = participantes(dados, sala.voz.falando);
    let novo;
    try {
      novo = aplicarControle({ ...dados, servidores, status: sala.status }, autor, acao, valor);
    } catch (e) {
      return e.message;
    }
    if (acao === 'encerrar') await encerrar(sala);
    else if (acao === 'sair') {
      const local = dados.servidores.find(s => s.chave === autor.plataforma + ':' + autor.guildId);
      await retirar(sala, local);
    } else {
      const atual = structuredClone(dados);
      atual.volume = novo.volume;
      atual.musica = novo.musica;
      if (acao === 'pausar' || acao === 'retomar') atual.pausada = acao === 'pausar';
      atual.servidores.forEach((s, i) => { s.pagina = novo.servidores[i].pagina; });
      await salvar(sala, atual);
    }
    return null;
  });
}

async function interacaoDiscord(i) {
  const [, codigo, acao, origem] = i.customId.split(':');
  const modal = i.isModalSubmit();
  const autor = {
    id: i.user.id, plataforma: 'discord', guildId: i.guildId,
    mensagemId: modal ? origem : i.message.id,
    administrador: i.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
  };
  const sala = salas.get(codigo);
  const local = sala?.dados.servidores.find(s => s.chave === 'discord:' + i.guildId);
  const negar = content => i.reply({ content, flags: 64 });
  if (!local || local.mensagemId !== autor.mensagemId || local.canalId !== i.channelId) return negar('Painel expirado.');
  if (!modal && (acao === 'permitir' || acao === 'revogar')) {
    await i.deferReply({ flags: 64 });
    const texto = await compartilhar(autor, codigo, acao === 'permitir').catch(() => 'Não consegui salvar a escolha. Tente novamente.');
    return i.editReply(texto);
  }
  if (!modal && limitar(autor)) return negar('Aguarde três segundos.');
  if (!modal && requerValor.has(acao)) {
    if (!proprietario(sala.dados, autor)) return negar('Só o proprietário pode alterar a sala.');
    const confirmar = acao === 'encerrar';
    return i.showModal({
      title: confirmar ? 'Encerrar a sala' : acao === 'musica' ? 'Volume da música' : 'Volume da conversa',
      custom_id: i.customId + ':' + autor.mensagemId,
      components: [{ type: 1, components: [{
        type: 4, style: 1, custom_id: 'valor', required: true, max_length: confirmar ? 9 : 4,
        label: confirmar ? 'Digite confirmar para encerrar' : 'Volume de 1 a 100%'
      }] }]
    });
  }
  await i.deferUpdate();
  const valor = modal ? i.fields.getTextInputValue('valor').trim().toLowerCase() : '';
  const aviso = await mudar(codigo, autor, acao, valor).catch(() => 'Não consegui salvar essa alteração.');
  if (aviso) await i.followUp({ content: aviso, flags: 64 });
}

async function reacaoFluxer(payload) {
  const { msgId, usuarioId: id, bot, emoji } = payload;
  if (bot || !id || !msgId) return false;
  for (const sala of salas.values()) {
    const local = sala.dados.servidores.find(s => s.plataforma === 'fluxer' && s.mensagemId === msgId);
    if (!local) continue;
    const acao = Object.keys(controles).find(a => controles[a].fluxer === String(emoji?.id || emoji));
    if (!acao) return true;
    const autor = { plataforma: 'fluxer', id, guildId: local.guildId, mensagemId: msgId, administrador: false };
    const { codigo } = sala.dados;
    const { nome, fluxer } = controles[acao];
    const msg = sala.paineis.get(local.chave)?.mensagem;
    if (msg) msg.removeReaction(nome + ':' + fluxer, id).catch(() => {});
    if (acao === 'permitir' || acao === 'revogar') {
      if (acao === 'permitir' && !msg?.content?.includes(avisoVoz)) return true;
      const texto = await compartilhar(autor, codigo, acao === 'permitir').catch(() => 'Não consegui salvar a escolha. Tente novamente.');
      const canal = await canalLocal(local);
      const retorno = await canal.send(mensagemSegura('-# ' + texto));
      setTimeout(() => retorno.delete().catch(() => {}), 10000).unref();
      return true;
    }
    if (limitar(autor)) return true;
    if (!proprietario(sala.dados, autor) && !['anterior', 'proxima'].includes(acao)) {
      if (acao !== 'sair') return true;
      const guild = guildLocal(local);
      if (!guild || !('fetchMember' in guild)) return true;
      const membro = await guild.fetchMember(id);
      autor.administrador = membro.permissions.has(PermissionFlags.ManageChannels) || membro.permissions.has(PermissionFlags.Administrator);
      if (!autor.administrador) return true;
    }
    const canal = await canalLocal(local);
    if (requerValor.has(acao)) {
      const chave = local.chave + '/' + local.canalId + '/' + id;
      const pedido = { autor, codigo, acao };
      respostas.set(chave, pedido);
      const instrucao = acao === 'encerrar' ? 'Digite `confirmar` para encerrar a sala.' : 'Envie o volume de 1 a 100%.';
      const aviso = await canal.send(mensagemSegura('-# ' + instrucao + ' Você tem 30 segundos.'));
      setTimeout(() => {
        if (respostas.get(chave) === pedido) respostas.delete(chave);
        aviso.delete().catch(() => {});
      }, 30000).unref();
    } else {
      const aviso = await mudar(codigo, autor, acao, '');
      if (aviso) await canal.send(mensagemSegura(aviso));
    }
    return true;
  }
  return false;
}

async function resposta(msg) {
  const { origem } = contexto(msg);
  const pedido = respostas.get(origem);
  if (!pedido) return responderCanal(msg);
  const valor = msg.content.trim().toLowerCase();
  if (pedido.acao === 'encerrar' ? valor !== 'confirmar' : !/^\d{1,3}%?$/.test(valor)) return false;
  respostas.delete(origem);
  const aviso = await mudar(pedido.codigo, pedido.autor, pedido.acao, valor);
  if (aviso) await msg.reply(aviso);
  return true;
}

async function reacao(dados) {
  try { return await reacaoFluxer(dados); }
  catch {
    log.warn('CALL', 'Falha ao processar reação de voz.');
    return true;
  }
}

module.exports = { interacaoDiscord, resposta, reacao };
