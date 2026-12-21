const { ApplicationCommandOptionType } = require('discord.js');
const { PREFIXO } = require('../../config');
const { COMANDOS_SLASH } = require('../../util/conversao');
const { log, errMsg } = require('../../util/logger');
const { comandos, tratarComando } = require('../../handlers/commandHandler');
const { criarInteracaoCompat } = require('./compat');
const { tratarComponente } = require('./botoes');

const CATEGORIAS = ['conexao', 'geral'];

const tipo = ApplicationCommandOptionType;

function campo(name, description, required = true) {
  return { type: tipo.String, name, description, required };
}

function sub(name, description, ...options) {
  return { type: tipo.Subcommand, name, description, options };
}

function opcoes(nome) {
  const codigo = campo('codigo', 'Código compartilhado por quem criou a sala');
  if (nome === 'call') return [
    sub('iniciar', 'Cria uma sala no seu canal de voz'),
    sub('entrar', 'Conecta seu canal de voz a outra sala', codigo),
    sub('ajuda', 'Mostra os comandos e controles da chamada')
  ];
  if (nome === 'perfil') return [{ type: tipo.User, name: 'usuario', description: 'Pessoa cujo perfil quer ver' }];
  if (nome === 'ponte') return [
    sub('criar', 'Cria uma ponte', campo('nome', 'Nome da ponte', false)),
    sub('entrar', 'Entra em uma ponte', codigo),
    sub('listar', 'Lista as pontes'),
    sub('sair', 'Desconecta este canal'),
    sub('remover', 'Remove um servidor da ponte', codigo, campo('servidor', 'ID do servidor')),
    sub('encerrar', 'Encerra uma ponte', codigo),
    sub('ajuda', 'Mostra como usar pontes')
  ];
  if (nome === 'automod') {
    const choices = [
      { name: 'Filtrar links', value: 'links on' },
      { name: 'Liberar links', value: 'links off' },
      { name: 'Filtrar palavrões', value: 'palavroes on' },
      { name: 'Liberar palavrões', value: 'palavroes off' }
    ];
    return [{ ...campo('filtro', 'Escolha um filtro ou abra o painel', false), choices }];
  }
  if (nome === 'config') {
    const valores = ['modo embed', 'modo webhook', 'servidor mostrar', 'servidor ocultar', 'perfil mostrar', 'perfil ocultar', 'recebidas mostrar', 'recebidas ocultar'];
    return [{ ...campo('ajuste', 'Escolha um ajuste ou abra o painel', false), choices: valores.map(value => ({ name: value, value })) }];
  }
  return [];
}

function definicoes() {
  return [...COMANDOS_SLASH]
    .filter((nome) => comandos.has(nome))
    .map((nome) => ({
      name: nome,
      description: String(comandos.get(nome).description || nome).slice(0, 100),
      options: opcoes(nome)
    }));
}

async function registrarSlash(client) {
  const lista = definicoes();
  await client.application.commands.set(lista);
  log.ok('DISCORD', `${lista.length} comando(s) slash registrado(s).`);
}

async function tratarComandoSlash(interacao) {
  const argumentos = interacao.options.data.flatMap(o => o.type === tipo.Subcommand
    ? [o.name, ...(o.options || []).map(v => v.value)] : [o.value]).join(' ');
  const compat = criarInteracaoCompat(interacao, argumentos);
  const conteudo = `${PREFIXO}${interacao.commandName} ${argumentos}`.trim();

  await interacao.deferReply();
  const tratado = await tratarComando(compat, conteudo, CATEGORIAS);
  if (!compat.jaRespondeu()) {
    await interacao.deleteReply().catch(() => {});
    if (!tratado) log.warn('DISCORD', `Slash /${interacao.commandName} sem comando correspondente`);
  }
}

async function tratarInteracao(interacao) {
  try {
    if (interacao.customId?.startsWith('call:')) return await require('../../services/call/interacoes').interacaoDiscord(interacao);
    if (interacao.isChatInputCommand()) return await tratarComandoSlash(interacao);
    if (interacao.isButton() || interacao.isModalSubmit()) return await tratarComponente(interacao);
  } catch (e) {
    log.error('DISCORD', `Erro ao tratar interação: ${errMsg(e)}`, e);
  }
  return false;
}

module.exports = { registrarSlash, tratarInteracao, definicoes };
