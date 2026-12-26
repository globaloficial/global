const { reservar, documento, chavePersistida } = require('./auxiliares');
const Call = require('../../models/Call');
const { info, sucesso, erroSimples } = require('../../util/respostas');
const { gerarAjuda } = require('../../util/render/ajuda');
const { imagem } = require('../imagens');
const { guildLocal, canalAtual, validarCanal, presentes, perfil } = require('./presenca');
const { Publicacao } = require('./publicacao');
const { novaSala, adicionar, participantes, MAX_SALAS, MAX_PESSOAS } = require('./sala');
const { salas, resumo, preparar, executar, salvar, disponivel } = require('./sessoes');

const { mostrarConsulta, escolherSala } = require('./consulta');

function ajuda(plataforma) {
  const prefixo = plataforma === 'discord' ? '/' : 'g.';
  const grupos = [
    { titulo: 'Como começar', itens: [
      [prefixo + 'call iniciar', 'Abra uma sala e compartilhe o código.'],
      [prefixo + 'call entrar global', 'Entre na sala pública com seu canal e bots.'],
      [prefixo + 'call entrar <código>', 'Conecte seu canal à sala de outro servidor.'],
      [prefixo + 'painel', 'Escolha uma das chamadas do servidor.']
    ] },
    { titulo: 'Ajuda e controles', itens: [
      [prefixo + 'call ajuda', 'Veja os comandos e controles de voz.'],
      ['Pausar ou retomar', 'Interrompa ou continue a transmissão.'],
      ['Gerenciar', 'Ajuste o áudio, os servidores e o dono.'],
      ['Encerrar', 'Confirme para desconectar todos.']
    ] }
  ];
  return imagem('call-guia', grupos, Infinity, () => gerarAjuda(grupos, true));
}

function contexto(msg) {
  const plataforma = msg.plataforma || 'fluxer';
  const guildId = msg.guildId || msg.guild?.id;
  const chave = plataforma + ':' + guildId;
  const id = msg.author.id;
  return { plataforma, guildId, chave, id, canalId: msg.channel.id, origem: chave + '/' + msg.channel.id + '/' + id };
}

function proprietario(dados, ctx) {
  return dados.codigo !== 'GLOBAL' && dados.dono.id === ctx.id && dados.dono.plataforma === ctx.plataforma;
}

async function conectar(msg, ctx, acao, codigo) {
  const canalId = canalAtual(ctx);
  if (!canalId) return msg.reply(info('Entre em um canal de voz deste servidor primeiro.'));
  const { chave, guildId, plataforma, id } = ctx;
  const guild = guildLocal(ctx);
  if (!guild || !disponivel()) return msg.reply(erroSimples('Servidor indisponível.'));
  const local = { chave, guildId, plataforma, canalId, painelId: ctx.canalId, nome: guild.name, iconeUrl: guild.iconURL?.({ size: 128 }), pagina: 1 };
  if (!await validarCanal(local, id).catch(() => false)) {
    return msg.reply(erroSimples('Canal indisponível.', 'Confira as permissões de voz, mensagens, anexos e reações do Global.'));
  }
  const resultado = await executar(async () => {
    if (!disponivel()) return 'Salas indisponíveis.';
    const erro = reservar(local, [...salas.values()]);
    if (erro) return erro;
    if (local.vozId && !await validarCanal(local, local.vozId).catch(() => false)) return 'Confira as permissões de voz do bot auxiliar.';
    const membro = presentes(local).get(id);
    if (!membro) return 'Entre no canal de voz escolhido antes de conectar.';
    const global = acao === 'entrar' && codigo === 'GLOBAL';
    const criar = acao !== 'entrar' || (global && !salas.has(codigo));
    if (criar && salas.size >= MAX_SALAS) return 'Já existem três chamadas no beta. Tente mais tarde.';
    const dono = global ? { id: 'GLOBAL', nome: 'Global', plataforma: 'global', guildId: 'GLOBAL' }
      : { ...perfil(membro.membro || msg.author, id), plataforma, guildId };
    const sala = criar ? preparar(global ? { ...novaSala(dono), codigo } : novaSala(dono)) : salas.get(codigo);
    if (!sala) return 'Código de sala inválido ou expirado.';
    const dados = structuredClone(sala.dados);
    try { adicionar(dados, local); } catch (e) { return e.message; }
    if (participantes(dados, new Set()).humanos.size > MAX_PESSOAS) return 'A sala aceita até 20 pessoas.';
    if (criar) {
      await Call.create(documento(dados));
      sala.dados = dados;
      salas.set(dados.codigo, sala);
    } else await salvar(sala, dados);
    return null;
  });
  if (resultado) return msg.reply(erroSimples(resultado));
  return msg.reply(sucesso('Conectando em <#' + canalId + '>.', 'O painel aparecerá aqui.'));
}

async function exibir(sala, ctx) {
  const local = sala.dados.servidores.find(s => s.chave === ctx.chave);
  if (!local || !presentes(local).has(ctx.id)) return 'Entre no canal de voz conectado para ver o painel.';
  const dono = proprietario(sala.dados, ctx);
  const chave = local.chave + (dono ? '/dono' : '/leitura/' + ctx.id);
  sala.pedidos ??= new Map();
  const espera = (sala.pedidos.get(chave) || 0) - Date.now();
  if (espera > 0) return 'Aguarde ' + Math.ceil(espera / 1000) + 's para pedir outro painel.';
  sala.pedidos.set(chave, Date.now() + 15000);
  setTimeout(() => { if (sala.pedidos.get(chave) <= Date.now()) sala.pedidos.delete(chave); }, 16000).unref();
  if (!dono && sala.dados.codigo === 'GLOBAL') {
    try {
      await mostrarConsulta(sala, local, ctx);
      return null;
    } catch {
      sala.pedidos.delete(chave);
      return 'Não consegui mostrar os painéis desta sala.';
    }
  }
  const painel = new Publicacao();
  const anterior = sala.paineis.get(local.chave) || new Publicacao();
  if (dono) sala.renovando = local.chave;
  try {
    if (dono) {
      await anterior.fila;
      await anterior.recuperar(local);
    }
    const copia = { ...local, mensagemId: null, imagemId: null };
    await painel.atualizar({ ...resumo(sala), leitura: !dono }, copia);
    if (!painel.mensagem) throw new Error('Painel indisponível.');
    if (dono) {
      const registro = await Call.updateOne({ codigo: sala.dados.codigo, 'servidores.chave': chavePersistida(local) }, {
        $set: { 'servidores.$.mensagemId': copia.mensagemId, 'servidores.$.imagemId': copia.imagemId }
      });
      if (!registro.matchedCount) throw new Error('Sala encerrada.');
      local.mensagemId = copia.mensagemId;
      local.imagemId = copia.imagemId;
      sala.paineis.set(local.chave, painel);
      await anterior.apagar();
    } else {
      setTimeout(() => painel.apagar(), 60000).unref();
    }
    return null;
  } catch {
    sala.pedidos.delete(chave);
    await painel.apagar();
    return 'Não consegui enviar o painel. Confira as permissões do Global no canal.';
  } finally {
    if (dono) sala.renovando = null;
  }
}

async function abrirPainel(msg) {
  const ctx = contexto(msg);
  if (!['discord', 'fluxer', 'stoat'].includes(ctx.plataforma)) return;
  const resultado = await executar(() => {
    const conexoes = [...salas.values()].filter(s => s.dados.servidores.some(l => l.chave === ctx.chave));
    if (conexoes.length > 1) return escolherSala(conexoes, ctx);
    const sala = conexoes[0];
    return sala ? exibir(sala, ctx) : 'Nenhuma chamada ativa neste servidor.';
  });
  if (resultado) return msg.reply(info(resultado));
}

async function comando(msg, args = []) {
  const ctx = contexto(msg);
  if (!ctx.guildId || !['discord', 'fluxer', 'stoat'].includes(ctx.plataforma)) return;
  const acao = (args[0] || '').toLowerCase();
  if (acao === 'info') return abrirPainel(msg);
  if (!['criar', 'iniciar', 'entrar'].includes(acao)) {
    return msg.reply({ files: [{ name: 'call.png', data: await ajuda(ctx.plataforma) }] });
  }
  if (!disponivel()) return msg.reply(erroSimples('As salas de voz estão indisponíveis no momento.'));
  const codigo = (args[1] || '').toUpperCase();
  if (acao === 'entrar' && !codigo) return msg.reply(info('Faltou o código da sala.', 'Exemplo de entrada com código · `g.call entrar ABCD-1234`'));
  return conectar(msg, ctx, acao, codigo);
}

module.exports = { comando, abrirPainel, contexto, proprietario };
