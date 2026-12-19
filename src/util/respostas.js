const { log } = require('./logger');

const APRESENTACAO = 'Olá, eu sou o Global, um aplicativo que conecta comunidades do Fluxer com o Discord e Stoat, meu prefixo é `g.` e utilize `g.ajuda` para ver meus comandos.\n-# **Acesse** o meu **[site](<https://globalbot.site>)** para saber mais sobre mim.';

async function enviarDica(message, texto) {
  const dica = '-# **Dica:** ' + texto;
  try {
    if (message.interacao) await message.reply(dica);
    else await message.channel.send(dica);
  } catch (e) {
    log.warn('CMD', 'Não consegui enviar a dica: ' + String(e));
  }
}

const EMOJI = {
  sucesso: '<:checkboxcirclefill:1562606683371339777>',
  erro: '<:closecirclefill:1562606683371339786>',
  info: '<:information2fill:1562606683371339784>',
  ligado: '<:togglefill:1562606683371339783>',
  desligado: '<:toggleline:1562606683371339782>',
  mundo: '<:earthline1:1562606683371339780>',
  pincel: '<:brushaifill:1562606683371339785>',
  editar: '<:editfill:1571001388731731968>',
  externo: '<:externallinkfill:1571009623865962496>',
  privado: '<:chatprivatefill:1571009637010907136>',
  janela: '<:windowfill:1571271490920263680>',
  conversa: '<:discussfill:1571271962750091265>',
  terminal: '<:terminalwindowfill:1571274108375674881>',
  coracao: '<:heart2fill:1562975992086007808>',
  pingue: '<:pingpongfill:1571277394264719361>'
};

const SUPORTE = 'https://globalbot.site/suporte';
const LINHA_ERRO = 'Precisa de ajuda? [Fale com o suporte](<' + SUPORTE + '>).';

function montar(emoji, titulo, texto, { acima = null, abaixo = null } = {}) {
  const dica = [acima, texto, abaixo].filter(Boolean).join(' ').replace(/\n(?!-# )/g, '\n-# ');
  return emoji + ' ' + titulo + (dica ? '\n-# ' + dica : '');
}

function sucesso(titulo, texto, opcoes) {
  return montar(EMOJI.sucesso, titulo, texto, opcoes);
}

function info(titulo, texto, opcoes) {
  return montar(EMOJI.info, titulo, texto, opcoes);
}

function espera(titulo, texto, opcoes) {
  return montar(EMOJI.erro, titulo, texto, opcoes);
}

function erro(titulo, texto, opcoes) {
  return montar(EMOJI.erro, titulo, texto || LINHA_ERRO, opcoes);
}

const erroSimples = erro;

function usoIncorreto(_message, _prefixo, titulo, uso) {
  return montar(EMOJI.terminal, titulo, 'Use `' + uso + '`.');
}

const SEM_PERMISSAO = {
  canais: espera('Sem permissão.', 'Peça a permissão **Gerenciar canais**.'),
  painel: espera('Sem acesso ao painel.', 'Peça a permissão **Gerenciar Canais**.'),
  staff: espera('Acesso restrito.', 'Só a equipe do Global pode usar este comando.'),
  dono: espera('Acesso restrito.', 'Só o desenvolvedor do Global pode fazer isso.')
};

function semConexao(prefixo) {
  return montar(EMOJI.mundo, 'Servidor desconectado.', 'Use `' + prefixo + 'conectar` para entrar no Global.');
}

function mencao(id) {
  return `<@${id}>`;
}

module.exports = {
  APRESENTACAO,
  enviarDica,
  EMOJI,
  SUPORTE,
  LINHA_ERRO,
  montar,
  sucesso,
  info,
  espera,
  erro,
  erroSimples,
  usoIncorreto,
  SEM_PERMISSAO,
  semConexao,
  mencao
};
