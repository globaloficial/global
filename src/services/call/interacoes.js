const { opcoes, gerenciar } = require('./gestao');
const { controles } = require('./painel');
const { aplicarControle } = require('./controles');
const { participantes } = require('./sala');
const { contexto, proprietario } = require('./comandos');
const { canalLocal, presentes } = require('./presenca');
const { salas, executar, salvar, encerrar } = require('./sessoes');
const { mensagemSegura } = require('./publicacao');
const { log } = require('../../util/logger');

const menus = new Map();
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
    const local = dados.servidores.find(s => s.chave === autor.plataforma + ':' + autor.guildId);
    if (!local || !proprietario(dados, autor)) return 'Só o proprietário pode alterar a sala.';
    if (!presentes(local).has(autor.id)) return 'Entre na chamada para gerenciar.';
    const { servidores } = participantes(dados, sala.voz.falando);
    let novo;
    try {
      novo = aplicarControle({ ...dados, servidores, status: sala.status }, autor, acao, valor);
    } catch (e) {
      return e.message;
    }
    if (acao === 'encerrar') await encerrar(sala);
    else {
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
    mensagemId: modal ? origem : acao === 'escolher' ? menus.get(origem)?.autor.mensagemId : i.message.id
  };
  const sala = salas.get(codigo);
  const local = sala?.dados.servidores.find(s => s.chave === 'discord:' + i.guildId);
  const negar = content => i.reply({ content, flags: 64 });
  if (!local || local.mensagemId !== autor.mensagemId || local.canalId !== i.channelId) return negar('Painel expirado.');
  if (!proprietario(sala.dados, autor)) return negar('Só o proprietário pode alterar a sala.');
  if (!presentes(local).has(autor.id)) return negar('Entre na chamada para gerenciar.');
  if (acao === 'escolher') {
    const menu = menus.get(origem);
    if (!menu || menu.codigo !== codigo || menu.autor.id !== autor.id || menu.autor.mensagemId !== local.mensagemId) return negar('Menu expirado.');
    const item = menu.lista[Number(i.values[0])];
    if (!item) return negar('Opção inválida.');
    menus.delete(origem);
    await i.deferUpdate();
    const texto = await gerenciar(codigo, autor, item).catch(() => 'Não consegui salvar a alteração.');
    return i.editReply({ content: texto, components: [] });
  }
  if (!modal && limitar(autor)) return negar('Aguarde três segundos.');
  if (acao === 'gerenciar') {
    const lista = opcoes(sala.dados);
    menus.set(i.id, { autor, codigo, lista });
    setTimeout(() => menus.delete(i.id), 60000).unref();
    const components = [];
    for (let n = 0; n < Math.min(125, lista.length); n += 25) {
      components.push({ type: 1, components: [{
        type: 3, custom_id: 'call:' + codigo + ':escolher:' + i.id + ':' + n,
        placeholder: n ? 'Mais opções' : 'Escolha uma ação',
        options: lista.slice(n, n + 25).map((item, j) => ({ label: item.nome, value: String(n + j) }))
      }] });
    }
    return i.reply({ content: '**Gerenciar sala** · A ação escolhida será aplicada imediatamente.', flags: 64, components });
  }
  if (!modal && requerValor.has(acao)) {
    const confirmar = acao === 'encerrar';
    return i.showModal({
      title: confirmar ? 'Encerrar a sala' : acao === 'musica' ? 'Volume dos bots' : 'Volume da conversa',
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
    if (!proprietario(sala.dados, autor) || !presentes(local).has(id) || limitar(autor)) return true;
    const canal = await canalLocal(local);
    if (requerValor.has(acao) || acao === 'gerenciar') {
      const chave = local.chave + '/' + local.canalId + '/' + id;
      const lista = acao === 'gerenciar' ? opcoes(sala.dados) : [];
      const pedido = { autor, codigo, acao, lista };
      respostas.set(chave, pedido);
      let instrucao = acao === 'encerrar' ? 'Digite `confirmar` para encerrar a sala.' : 'Envie o volume de 1 a 100%.';
      if (lista.length) {
        instrucao = '**Gerenciar sala** · Envie o número da ação em até 30 segundos.';
        for (let n = 0; n < lista.length; n += 18) {
          const linhas = lista.slice(n, n + 18).map((item, j) => (n + j + 1) + '. ' + item.nome);
          const parte = await canal.send(mensagemSegura(linhas.join('\n')));
          setTimeout(() => parte.delete().catch(() => {}), 30000).unref();
        }
      } else instrucao += ' Você tem 30 segundos.';
      const aviso = await canal.send(mensagemSegura(instrucao));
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
  if (!pedido) return false;
  const valor = msg.content.trim().toLowerCase();
  if (pedido.acao === 'gerenciar') {
    const item = pedido.lista[Number(valor) - 1];
    if (!/^\d+$/.test(valor) || !item) return false;
    respostas.delete(origem);
    await msg.reply(await gerenciar(pedido.codigo, pedido.autor, item));
    return true;
  }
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
