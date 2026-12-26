const { gerenciar } = require('./gestao');
const { controles, icone, acoes, reacaoDe, organizar } = require('./painel');
const { menu, ajuda } = require('./menu');
const { gerarMenuCall } = require('../../util/render/painelCall');
const { reagir } = require('../controlePainel');
const { aplicarControle } = require('./controles');
const { participantes } = require('./sala');
const { contexto } = require('./comandos');
const { permitido } = require('./global');
const { destino, canalPainel, presentes, perfil } = require('./presenca');
const { salas, executar, salvar, encerrar } = require('./sessoes');
const { mensagemSegura } = require('./publicacao');
const { log } = require('../../util/logger');

const { escolher } = require('./consulta');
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
    if (!local || !await permitido(dados, autor, acao)) return 'Só o proprietário pode alterar a sala.';
    if (!presentes(local).has(autor.id)) return 'Entre na chamada para gerenciar.';
    const { servidores } = participantes(dados, sala.voz.falando);
    let novo;
    try {
      novo = aplicarControle({ ...dados, servidores, status: sala.status }, { ...autor, equipeGlobal: dados.codigo === 'GLOBAL' }, acao, valor);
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

function nomeDoAutor(local, autor) {
  const membro = presentes(local).get(autor.id)?.membro;
  return perfil(membro, autor.id).nome.replace(/[\r\n@`*_~<>|]/g, ' ').slice(0, 48);
}

async function responder(painel, conteudo) {
  return painel.reply({ ...conteudo, allowedMentions: { parse: [], repliedUser: false } });
}

async function mostrar(sala, local, autor, painel, tipo, pagina = 0) {
  const discord = local.plataforma === 'discord';
  const guia = tipo === 'ajuda';
  const dados = guia ? { ...ajuda(sala.status, organizar(participantes(sala.dados, sala.voz.falando).servidores).paginas, sala.dados.codigo), opcoesMenu: [] } : menu(sala, local, tipo, pagina);
  if (!dados.linhas.length) {
    const texto = tipo === 'transferir' ? 'Não há outro participante na sala.' : 'Não há servidores disponíveis para esta ação.';
    return responder(painel, mensagemSegura(icone('gerenciar', local.plataforma) + ' ' + texto));
  }
  const data = await gerarMenuCall(dados.titulo, dados.linhas);
  const name = guia ? 'ajuda.png' : 'gerenciar.png';
  const payload = { files: [discord ? { attachment: data, name } : { name, data }], components: discord && !guia ? [] : undefined };
  if (discord && !guia) {
    const botoes = dados.opcoesMenu.map((opcao, i) => ({
      type: 2, style: 2, custom_id: 'call:' + sala.dados.codigo + ':item:' + i, emoji: opcao.emoji
    }));
    while (botoes.length) payload.components.push({ type: 1, components: botoes.splice(0, 5) });
  }
  const msg = await responder(painel, payload);
  if (guia) return;
  const registro = { autor, codigo: sala.dados.codigo, opcoes: dados.opcoesMenu, msg, painel };
  menus.set(msg.id, registro);
  setTimeout(() => {
    if (menus.delete(msg.id)) msg.delete().catch(() => {});
  }, 60000).unref();
  if (!discord) {
    const emojis = dados.opcoesMenu.map(o => o[local.plataforma]);
    await reagir(local.plataforma, destino(local), msg.id, emojis, e => msg.react(e));
  }
}

function consumir(registro) {
  if (!registro) return;
  menus.delete(registro.msg.id);
  registro.msg.delete().catch(() => {});
}

async function aplicar(sala, local, autor, painel, item, valor = '') {
  const { codigo } = sala.dados;
  const { acao } = item;
  const emoji = item.reacao || icone(controles[acao] ? acao : 'gerenciar', local.plataforma);
  const nome = nomeDoAutor(local, autor);
  let texto;
  if (['bots', 'transferir', 'remover', 'bloquear', 'desbloquear'].includes(acao)) {
    texto = await gerenciar(codigo, autor, item);
  } else {
    texto = await mudar(codigo, autor, acao, valor);
    if (!texto) {
      if (acao === 'encerrar') return;
      texto = {
        pausar: 'Áudio pausado.', retomar: 'Áudio retomado.',
        volume: 'Volume das vozes ajustado para ' + sala.dados.volume + '%.',
        musica: 'Volume dos bots ajustado para ' + sala.dados.musica + '%.'
      }[acao];
    }
  }
  if (texto) await responder(painel, mensagemSegura(emoji + ' **' + nome + '** ' + texto));
}

async function interacaoDiscord(i) {
  const [, codigo, acao, campo] = i.customId.split(':');
  if (acao === 'consulta') {
    if (!await escolher('discord', i.message.id, i.user.id, campo, i)) {
      return i.reply({ content: 'Consulta expirada ou de outro participante.', flags: 64 });
    }
    return;
  }
  const modal = i.isModalSubmit();
  const registro = acao === 'item' ? menus.get(i.message.id) : null;
  const painel = registro?.painel || i.message;
  const autor = {
    id: i.user.id, plataforma: 'discord', guildId: i.guildId,
    mensagemId: modal ? campo : painel?.id
  };
  const sala = salas.get(codigo);
  const local = sala?.dados.servidores.find(s => s.chave === 'discord:' + i.guildId);
  const negar = content => i.reply({ content: '<:closecirclefill:1571357854995189881> ' + content, flags: 64 });
  if (!local || local.mensagemId !== autor.mensagemId || destino(local) !== i.channelId) return negar('Painel expirado.');
  if (registro && (registro.autor.id !== autor.id || registro.codigo !== codigo)) return negar('Este menu pertence a outra pessoa.');
  if (!await permitido(sala.dados, autor, acao)) return negar(codigo === 'GLOBAL' ? 'Somente a equipe do Global pode moderar.' : 'Só o proprietário pode alterar a sala.');
  if (!presentes(local).has(autor.id)) return negar('Entre na chamada primeiro.');
  if (!registro && !modal && limitar(autor)) return negar('Aguarde três segundos.');
  const opcao = registro?.opcoes[Number(campo)];
  const item = registro ? opcao?.item : { acao };
  if (!item) return negar('Menu expirado.');
  if (opcao && !controles[item.acao]) item.reacao = '<:' + opcao.emoji.name + ':' + opcao.emoji.id + '>';
  if (!modal && requerValor.has(item.acao)) {
    const fechar = item.acao === 'encerrar';
    const nome = nomeDoAutor(local, autor).slice(0, 18);
    await i.showModal({
      title: nome + (fechar ? ' · Encerrar sala' : item.acao === 'musica' ? ' · Volume dos bots' : ' · Volume da voz'),
      custom_id: 'call:' + codigo + ':' + item.acao + ':' + autor.mensagemId,
      components: [{ type: 1, components: [{
        type: 4, style: 1, custom_id: 'valor', required: true, max_length: fechar ? 9 : 4,
        label: fechar ? 'Digite confirmar para encerrar' : 'Volume de 1 a 100%'
      }] }]
    });
    consumir(registro);
    return;
  }
  await i.deferUpdate();
  consumir(registro);
  try {
    const alvo = painel || sala.paineis.get(local.chave)?.mensagem || await (await canalPainel(local)).messages.fetch(local.mensagemId);
    if (acao === 'ajuda' || acao === 'gerenciar' || item.abrir) {
      return await mostrar(sala, local, autor, alvo, item.abrir || (acao === 'ajuda' ? 'ajuda' : 'inicio'), item.pagina);
    }
    const valor = modal ? i.fields.getTextInputValue('valor').trim().toLowerCase() : '';
    await aplicar(sala, local, autor, alvo, item, valor);
  } catch {
    await i.followUp({ content: '<:closecirclefill:1571357854995189881> Não consegui concluir essa ação.', flags: 64 });
  }
}

async function reacaoPainel({ plataforma = 'fluxer', msgId, usuarioId: id, bot, emoji }) {
  if (bot || !id || !msgId) return false;
  if (await escolher(plataforma, msgId, id, emoji)) return true;
  const registro = menus.get(msgId);
  const origem = registro?.autor.mensagemId || msgId;
  const normalizar = e => e.replace(/\uFE0F/g, '');
  const valor = normalizar(String(emoji?.id || emoji?.name || emoji));
  for (const sala of salas.values()) {
    const local = sala.dados.servidores.find(s => s.plataforma === plataforma && s.mensagemId === origem);
    if (!local) continue;
    const autor = { plataforma, id, guildId: local.guildId, mensagemId: origem };
    const painel = registro?.painel || sala.paineis.get(local.chave)?.mensagem;
    if (!painel || (registro && (registro.autor.id !== id || registro.codigo !== sala.dados.codigo))) return true;
    const opcao = registro?.opcoes.find(o => (plataforma === 'stoat' ? normalizar(o.stoat) : o.fluxer.split(':')[1]) === valor);
    const tecla = acoes(sala.status, organizar(participantes(sala.dados, sala.voz.falando).servidores).paginas, sala.dados.codigo).find(a => (plataforma === 'stoat' ? normalizar(reacaoDe(a, plataforma)) : controles[a].fluxer) === valor);
    const item = registro ? opcao?.item : tecla && { acao: tecla };
    if (!item) return true;
    if (opcao && !controles[item.acao]) item.reacao = plataforma === 'stoat' ? ':' + opcao.stoat + ':' : '<:' + opcao.fluxer + '>';
    const reacao = opcao?.[plataforma] || reacaoDe(tecla, plataforma);
    (registro?.msg || painel).removeReaction(reacao, id).catch(() => {});
    if (!await permitido(sala.dados, autor, item.acao || item.abrir)) return true;
    if (!presentes(local).has(id) || (!registro && limitar(autor))) return true;
    consumir(registro);
    if (item.abrir || item.acao === 'gerenciar' || item.acao === 'ajuda') {
      await mostrar(sala, local, autor, painel, item.abrir || (item.acao === 'ajuda' ? 'ajuda' : 'inicio'), item.pagina);
    } else if (requerValor.has(item.acao)) {
      const chave = local.chave + '/' + destino(local) + '/' + id;
      const pedido = { sala, local, autor, painel, item };
      const instrucao = item.acao === 'encerrar' ? 'digite `confirmar` para encerrar a sala.' : 'envie o volume de 1 a 100%.';
      const prefixo = icone(item.acao, plataforma) + ' **' + nomeDoAutor(local, autor) + '** ';
      const aviso = await responder(painel, mensagemSegura(prefixo + instrucao + ' Você tem 30 segundos.'));
      respostas.set(chave, pedido);
      setTimeout(() => {
        if (respostas.get(chave) === pedido) respostas.delete(chave);
        aviso.delete().catch(() => {});
      }, 30000).unref();
    } else await aplicar(sala, local, autor, painel, item);
    return true;
  }
  return false;
}

async function resposta(msg) {
  const { origem } = contexto(msg);
  const pedido = respostas.get(origem);
  if (!pedido) return false;
  const valor = msg.content.trim().toLowerCase();
  if (pedido.item.acao === 'encerrar' ? valor !== 'confirmar' : !/^\d{1,3}%?$/.test(valor)) return false;
  respostas.delete(origem);
  const { sala, local, autor, painel, item } = pedido;
  await aplicar(sala, local, autor, painel, item, valor);
  return true;
}

async function reacao(dados) {
  try { return await reacaoPainel(dados); }
  catch {
    log.warn('CALL', 'Falha ao processar reação de voz.');
    return true;
  }
}

module.exports = { interacaoDiscord, resposta, reacao };
