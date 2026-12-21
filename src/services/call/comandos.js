const Call = require('../../models/Call');
const { membroPodeGerenciarCanais } = require('../permissoes');
const { info, sucesso, erroSimples } = require('../../util/respostas');
const { ehSnowflake, extrairId } = require('../../util/ids');
const { gerarAjuda } = require('../../util/render/ajuda');
const { imagem } = require('../imagens');
const { guildLocal, validarCanal, presentes, perfil } = require('./presenca');
const { link } = require('./publicacao');
const { novaSala, adicionar, participantes, autorizar, MAX_SALAS, MAX_PESSOAS } = require('./sala');
const { salas, preparar, executar, salvar, porServidor, retirar, encerrar, disponivel } = require('./sessoes');

const escolhas = new Map();

function ajuda() {
  const grupos = [
    { titulo: 'Salas de voz', itens: [
      ['g.call criar', 'Escolha um canal de voz para abrir a sala.'],
      ['g.call entrar <código>', 'Conecte seu canal a uma sala existente.'],
      ['g.call info [código]', 'Abra o painel da sua sala.'],
      ['g.call listar', 'Confira os servidores da conexão.']
    ] },
    { titulo: 'Na chamada', itens: [
      ['g.call permitir', 'Compartilhe voz, nome e avatar nesta sala.'],
      ['g.call revogar', 'Interrompa o compartilhamento.'],
      ['g.call musica <id>', 'Selecione um bot autorizado ou use off.'],
      ['g.call gerenciar', 'Confira os controles do proprietário.']
    ] }
  ];
  return imagem('call-ajuda', grupos, Infinity, () => gerarAjuda(grupos));
}

function contexto(msg) {
  const plataforma = msg.plataforma || 'fluxer';
  const guildId = msg.guildId || msg.guild?.id;
  const chave = plataforma + ':' + guildId;
  const id = msg.author.id;
  return { plataforma, guildId, chave, id, pessoa: chave + '/' + id, origem: chave + '/' + msg.channel.id + '/' + id };
}

function proprietario(dados, ctx) {
  return dados.dono.id === ctx.id && dados.dono.plataforma === ctx.plataforma;
}

function selecionar(msg, ctx, acao, codigo) {
  const espera = { acao, codigo };
  escolhas.set(ctx.origem, espera);
  setTimeout(() => {
    if (escolhas.get(ctx.origem) === espera) escolhas.delete(ctx.origem);
  }, 30000).unref();
  return msg.reply(info('Em qual canal de voz você quer conectar?', 'Entre nele e envie aqui a menção ou o ID do canal em até 30 segundos.'));
}

async function conectar(msg, ctx, acao, codigo, canal) {
  const canalId = canal.replace(/^<#(\d+)>$/, '$1');
  if (!ehSnowflake(canalId)) return msg.reply(erroSimples('Informe um canal de voz válido.'));
  const { chave, guildId, plataforma, id } = ctx;
  const guild = guildLocal(ctx);
  if (!guild || !disponivel()) return msg.reply(erroSimples('Servidor indisponível.'));
  const local = { chave, guildId, plataforma, canalId, nome: guild.name, iconeUrl: guild.iconURL?.({ size: 128 }), pagina: 1 };
  if (!await validarCanal(local, id).catch(() => false)) {
    return msg.reply(erroSimples('Canal indisponível.', 'Confira as permissões de voz, mensagens, anexos e reações do Global.'));
  }
  const resultado = await executar(async () => {
    if (!disponivel()) return 'Salas indisponíveis.';
    if (porServidor(chave)) return 'Este servidor já tem uma sala. Use `g.call info`.';
    const membro = presentes(local).get(id);
    if (!membro) return 'Entre no canal de voz escolhido antes de conectar.';
    const criar = acao === 'criar';
    if (criar && salas.size >= MAX_SALAS) return 'Já existem três chamadas no beta. Tente mais tarde.';
    const sala = criar ? preparar(novaSala({ ...perfil(membro.membro || msg.author, id), plataforma, guildId })) : salas.get(codigo);
    if (!sala) return 'Código de sala inválido ou expirado.';
    const dados = structuredClone(sala.dados);
    try { adicionar(dados, local); } catch (e) { return e.message; }
    if (participantes(dados, new Set()).humanos.size > MAX_PESSOAS) return 'A sala aceita até 20 pessoas.';
    if (criar) {
      await Call.create(dados);
      sala.dados = dados;
      salas.set(dados.codigo, sala);
    } else await salvar(sala, dados);
    return null;
  });
  if (resultado) return msg.reply(erroSimples(resultado));
  return msg.reply(sucesso('Conectando em <#' + canalId + '>.', 'O código e os controles ficam no chat do canal de voz.'));
}

async function comando(msg, args = []) {
  const ctx = contexto(msg);
  const [sub = '', valor = '', alvo = ''] = args;
  const acao = sub.toLowerCase();
  if (!ctx.guildId || !['discord', 'fluxer'].includes(ctx.plataforma)) return;
  if (!acao || acao === 'ajuda') {
    return msg.reply({ files: [{ name: 'call.png', data: await ajuda() }] });
  }
  if (!disponivel()) return msg.reply(erroSimples('As salas de voz estão indisponíveis no momento.'));
  if (acao === 'criar' || acao === 'entrar') {
    const codigo = acao === 'entrar' ? valor.toUpperCase() : '';
    if (acao === 'entrar' && !codigo) return msg.reply(info('Use `g.call entrar <código>`.'));
    const canal = acao === 'criar' ? valor : alvo;
    if (!canal) return selecionar(msg, ctx, acao, codigo);
    escolhas.delete(ctx.origem);
    return conectar(msg, ctx, acao, codigo, canal);
  }

  const sala = porServidor(ctx.chave);
  if (!sala || (acao === 'info' && valor && valor.toUpperCase() !== sala.dados.codigo)) {
    return msg.reply(info('Nenhuma sala encontrada neste servidor.', 'Use `g.call criar` ou `g.call entrar <código>`.'));
  }
  const local = sala.dados.servidores.find(s => s.chave === ctx.chave);
  const dono = proprietario(sala.dados, ctx);
  if (acao === 'info') {
    const painel = sala.paineis.get(local.chave);
    if (dono && painel && (!painel.mensagem || painel.recriacoes.length > 3)) {
      painel.recriacoes = [];
      painel.assinatura = '';
      painel.tentativa = 0;
    }
    const destino = local.mensagemId && painel?.mensagem ? '[Abrir painel](<' + link(local) + '>)' : 'Preparando o painel';
    return msg.reply(info(destino + ' em <#' + local.canalId + '>.'));
  }
  if (acao === 'revogar') {
    await executar(async () => {
      const dados = structuredClone(sala.dados);
      autorizar(dados, ctx.pessoa, false);
      try {
        await salvar(sala, dados);
      } catch (erro) {
        autorizar(sala.dados, ctx.pessoa, false);
        throw erro;
      }
    });
    return msg.reply(sucesso('Compartilhamento interrompido.'));
  }
  if (msg.channel.id !== local.canalId) return msg.reply(info('Use esse comando em <#' + local.canalId + '>.'));
  if (acao === 'listar') {
    const lista = sala.dados.servidores.map(s => {
      const nome = s.nome.replace(/[\r\n@`*_<>]/g, ' ');
      return `**${nome}** · ${s.plataforma} · ${presentes(s).size} na sala` + (dono ? ' · `' + s.guildId + '`' : '');
    });
    return msg.reply('**Servidores conectados**\n' + lista.join('\n'));
  }
  if (acao === 'gerenciar') {
    return msg.reply('**Gerenciar sala**\n`g.call transferir <id do participante>`\n`g.call remover <id do servidor>`\n`g.call bloquear <id do servidor>`\n`g.call desbloquear <id do servidor>`\n`g.call musica <id ou off>`\n-# Administradores locais podem usar `g.call sair`.');
  }
  const admin = acao === 'sair' && !dono && await membroPodeGerenciarCanais(msg);
  const resultado = await executar(async () => {
    if (porServidor(ctx.chave) !== sala) return 'Esta conexão foi encerrada.';
    const dados = structuredClone(sala.dados);
    if (acao === 'permitir') {
      if (!presentes(local).has(ctx.id)) return 'Entre no canal de voz antes de autorizar.';
      if (dados.servidores.length < 2) return 'Aguarde outro servidor entrar para autorizar o compartilhamento.';
      autorizar(dados, ctx.pessoa, true);
      await salvar(sala, dados);
      return 'Voz, nome e avatar autorizados para estes servidores. Use `g.call revogar` para parar.';
    }
    if (!proprietario(dados, ctx) && !admin) return 'Apenas o proprietário pode alterar a sala.';
    if (acao === 'sair') {
      if (dados.dono.guildId === local.guildId && dados.dono.plataforma === local.plataforma) {
        if (valor !== 'confirmar') return 'Sair encerrará a sala. Use `g.call sair confirmar` ou transfira a propriedade.';
        await encerrar(sala);
      } else await retirar(sala, local);
      return 'Servidor desconectado.';
    }
    if (acao === 'remover' || acao === 'bloquear') {
      const destino = dados.servidores.find(s => s.guildId === valor && s.chave !== ctx.chave);
      if (!destino || destino.chave === dados.dono.plataforma + ':' + dados.dono.guildId) return 'Escolha outro servidor com `g.call listar`.';
      await retirar(sala, destino, acao === 'bloquear');
      return acao === 'bloquear' ? 'Servidor bloqueado nesta sala.' : 'Servidor removido da sala.';
    }
    if (acao === 'desbloquear') {
      dados.bloqueados = dados.bloqueados.filter(k => k.split(':')[1] !== valor);
      await salvar(sala, dados);
      return 'Lista de bloqueios atualizada.';
    }
    if (acao === 'musica' && valor === 'off') {
      dados.botMusica = null;
      await salvar(sala, dados);
      return 'Bot de música desligado.';
    }
    if (acao !== 'transferir' && acao !== 'musica') return 'Use `g.call ajuda` para conferir os comandos.';
    const id = extrairId(valor);
    const destino = dados.servidores.find(s => presentes(s).has(id));
    if (!destino) return 'Informe o ID de alguém na chamada.';
    const pessoa = perfil(presentes(destino).get(id).membro, id);
    if (acao === 'musica') {
      const permitidos = (process.env.CALL_BOTS_MUSICA || '').split(',').map(x => x.trim());
      if (!pessoa.bot || !permitidos.includes(destino.plataforma + ':' + id)) return 'Esse bot de música não está autorizado.';
      dados.botMusica = destino.chave + '/' + id;
    } else {
      if (pessoa.bot || !dados.permissoes.some(p => p.pessoa === destino.chave + '/' + id)) return 'Escolha alguém que autorizou o compartilhamento.';
      dados.dono = { ...pessoa, plataforma: destino.plataforma, guildId: destino.guildId };
    }
    await salvar(sala, dados);
    return acao === 'musica' ? 'Bot de música selecionado.' : 'Propriedade transferida.';
  });
  return msg.reply(info(resultado));
}

async function responderCanal(msg) {
  const ctx = contexto(msg);
  const espera = escolhas.get(ctx.origem);
  const texto = (msg.contentBruto || msg.content || '').trim();
  if (!espera || !/^(?:<#\d{15,25}>|\d{15,25})$/.test(texto)) return false;
  escolhas.delete(ctx.origem);
  await conectar(msg, ctx, espera.acao, espera.codigo, texto);
  return true;
}

module.exports = { comando, responderCanal, contexto, proprietario };
