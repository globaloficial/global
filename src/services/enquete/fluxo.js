const { PREFIXO } = require('../../config');
const Guild = require('../../models/Guild');
const { pontePorCanal } = require('../pontes');
const { ehStaffOuDono, estaBloqueado } = require('../permissoes');
const { analisarConteudo } = require('../filtros/moderacao');
const { EMOJI, sucesso } = require('../../util/respostas');
const { log, errMsg } = require('../../util/logger');
const { criarEnquete, enqueteAtivaDoUsuario } = require('./index');

const INATIVIDADE_MS = 3 * 60_000;
const TITULO_MAX = 100;
const OPCAO_MAX = 40;
const OPCOES_MIN = 2;
const OPCOES_MAX = 5;
const DURACAO_MIN_MS = 60_000;
const DURACAO_MAX_MS = 7 * 24 * 60 * 60_000;

const UNIDADES = [
  { padrao: /^(m|min|mins|minuto|minutos)$/, ms: 60_000 },
  { padrao: /^(h|hr|hrs|hora|horas)$/, ms: 60 * 60_000 },
  { padrao: /^(d|dia|dias)$/, ms: 24 * 60 * 60_000 }
];

const fluxos = new Map();
const emAndamento = new Set();

function lerSimNao(texto) {
  const valor = String(texto || '').trim().toLowerCase().replace(/[.!]/g, '');
  if (['sim', 's', 'yes', 'y'].includes(valor)) return true;
  if (['não', 'nao', 'n', 'no'].includes(valor)) return false;
  return null;
}

function lerOpcoes(texto) {
  const linhas = String(texto || '').split('\n').map((l) => l.trim()).filter(Boolean);
  let itens = linhas.length > 1 ? linhas : String(texto || '').split(',');
  itens = itens
    .map((item) => item.trim().replace(/^(?:[*\-•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

  if (itens.length < OPCOES_MIN || itens.length > OPCOES_MAX) {
    return { erro: `Escreva de ${OPCOES_MIN} a ${OPCOES_MAX} opções.` };
  }
  if (itens.some((item) => item.length > OPCAO_MAX)) {
    return { erro: `Cada opção pode ter no máximo ${OPCAO_MAX} caracteres.` };
  }
  const unicas = new Set(itens.map((item) => item.toLowerCase()));
  if (unicas.size !== itens.length) return { erro: 'As opções não podem se repetir.' };
  return { opcoes: itens };
}

function lerDuracao(texto) {
  const m = String(texto || '').trim().toLowerCase().match(/^(\d{1,4})\s*([a-zçã]+)$/);
  if (!m) return null;
  const unidade = UNIDADES.find((u) => u.padrao.test(m[2]));
  if (!unidade) return null;
  const ms = Number(m[1]) * unidade.ms;
  return ms >= DURACAO_MIN_MS && ms <= DURACAO_MAX_MS ? ms : null;
}

function chaveDe(message) {
  return `${message.plataforma || 'fluxer'}:${message.channel.id}:${message.author.id}`;
}

function chaveDoUsuario(message) {
  return `${message.plataforma || 'fluxer'}:${message.author.id}`;
}

function perguntar(fluxo, etapa) {
  const quem = `<@${fluxo.message.author.id}>`;
  const perguntas = {
    1: aviso(EMOJI.editar, quem + ' Qual é o título da enquete?', '1/4 · Digite `cancelar` para sair.'),
    2: aviso(EMOJI.info, quem + ' Permitir vários votos?', '2/4 · Responda com sim ou não.'),
    3: aviso(EMOJI.conversa, quem + ' Quais são as opções?', '3/4 · Envie de 2 a 5 opções em lista ou separadas por vírgulas.'),
    4: aviso(EMOJI.espera, quem + ' Quanto tempo vai durar?', '4/4 · Use de 1 minuto a 7 dias. Exemplo: 1 hora.')
  };
  return fluxo.message.channel.send(perguntas[etapa]);
}

function aviso(emoji, texto, dica) {
  return `${emoji} ${texto}\n-# ${dica}`;
}

function avisar(fluxo, emoji, texto, dica) {
  return fluxo.message.channel.send(aviso(emoji, texto, dica));
}

function encerrarFluxo(fluxo) {
  clearTimeout(fluxo.timer);
  fluxos.delete(fluxo.chave);
  emAndamento.delete(fluxo.chaveUsuario);
}

function armarTimer(fluxo) {
  clearTimeout(fluxo.timer);
  fluxo.timer = setTimeout(() => {
    encerrarFluxo(fluxo);
    avisar(fluxo, EMOJI.espera, 'A criação da enquete expirou.', 'Você ficou 3 minutos sem responder.').catch(() => {});
  }, INATIVIDADE_MS);
  if (fluxo.timer.unref) fluxo.timer.unref();
}

function conteudoProibido(fluxo, texto) {
  if (fluxo.staff) return false;
  const analise = analisarConteudo(texto);
  return Boolean(analise.palavra || analise.link);
}

async function finalizar(fluxo, duracaoMs) {
  const { message } = fluxo;
  encerrarFluxo(fluxo);
  const autor = message.author;
  const plataforma = message.plataforma || 'fluxer';
  try {
    const { enviados } = await criarEnquete({
      canalOrigemId: message.channel.id,
      criador: { plataforma, id: String(autor.id), nome: autor.globalName || autor.displayName || autor.username },
      titulo: fluxo.titulo,
      multipla: fluxo.multipla,
      opcoes: fluxo.opcoes,
      duracaoMs,
      staff: fluxo.staff
    });
    if (enviados === 0) {
      await message.channel.send(aviso(EMOJI.erro, 'A enquete não chegou a nenhum servidor.', 'Confira a conexão e tente de novo.'));
      return;
    }
    await message.channel.send(sucesso('Enquete enviada', `Sua enquete foi enviada para **${enviados}** servidor(es).`));
  } catch (e) {
    log.error('ENQUETE', `Erro ao criar a enquete: ${errMsg(e)}`, e);
    await message.channel.send(aviso(EMOJI.erro, 'Não consegui criar a enquete.', 'Tente de novo em instantes.')).catch(() => {});
  }
}

async function processar(fluxo, texto) {
  armarTimer(fluxo);

  if (/^cancelar$/i.test(texto)) {
    encerrarFluxo(fluxo);
    await avisar(fluxo, EMOJI.info, 'Enquete cancelada.', 'Você pode criar outra quando quiser.');
    return;
  }

  if (fluxo.etapa === 1) {
    if (!texto || texto.length > TITULO_MAX) {
      await avisar(fluxo, EMOJI.editar, 'Título inválido.', `Use de 1 a ${TITULO_MAX} caracteres.`);
      return;
    }
    if (conteudoProibido(fluxo, texto)) {
      await avisar(fluxo, EMOJI.espera, 'O filtro bloqueou o título.', 'Retire os links ou as palavras proibidas.');
      return;
    }
    fluxo.titulo = texto;
    fluxo.etapa = 2;
    await perguntar(fluxo, 2);
    return;
  }

  if (fluxo.etapa === 2) {
    const multipla = lerSimNao(texto);
    if (multipla === null) {
      await avisar(fluxo, EMOJI.info, 'Não entendi sua resposta.', 'Responda com `sim` ou `não`.');
      return;
    }
    fluxo.multipla = multipla;
    fluxo.etapa = 3;
    await perguntar(fluxo, 3);
    return;
  }

  if (fluxo.etapa === 3) {
    const lidas = lerOpcoes(texto);
    if (lidas.erro) {
      await avisar(fluxo, EMOJI.editar, lidas.erro, 'Separe as opções por vírgula ou uma por linha.');
      return;
    }
    if (conteudoProibido(fluxo, lidas.opcoes.join('\n'))) {
      await avisar(fluxo, EMOJI.espera, 'O filtro bloqueou uma opção.', 'Retire os links ou as palavras proibidas.');
      return;
    }
    fluxo.opcoes = lidas.opcoes;
    fluxo.etapa = 4;
    await perguntar(fluxo, 4);
    return;
  }

  const duracao = lerDuracao(texto);
  if (!duracao) {
    await avisar(fluxo, EMOJI.info, 'Escolha uma duração de 1 minuto a 7 dias.', 'Exemplos: `10 minutos`, `1 hora` ou `1 dia`.');
    return;
  }
  await finalizar(fluxo, duracao);
}

async function tratarRespostaEnquete(message) {
  const fluxo = fluxos.get(chaveDe(message));
  if (!fluxo) return false;
  const texto = String(message.content || '').trim();
  if (texto.startsWith(PREFIXO)) return false;

  const anterior = fluxo.fila;
  fluxo.fila = anterior.then(() => processar(fluxo, texto)).catch((e) => {
    log.error('ENQUETE', `Erro no fluxo da enquete: ${errMsg(e)}`, e);
  });
  await fluxo.fila;
  return true;
}

async function iniciarFluxo(message) {
  const plataforma = message.plataforma || 'fluxer';
  const autorId = String(message.author.id);

  if ((await estaBloqueado('usuario', autorId)) || (message.guildId && await estaBloqueado('servidor', String(message.guildId)))) {
    await message.reply(aviso(EMOJI.espera, 'Você não pode criar enquetes.', 'Verifique se há um bloqueio na sua conta ou no servidor.'));
    return;
  }

  const ponte = await pontePorCanal(message.channel.id);
  const conectado = ponte || (message.guildId && await Guild.exists({ guildId: String(message.guildId), canalId: { $ne: null } }));
  if (!conectado) {
    await message.reply(aviso(EMOJI.mundo, 'Este servidor está desconectado.', `Use \`${PREFIXO}conectar\` para conectar ao Global.`));
    return;
  }

  if (emAndamento.has(`${plataforma}:${autorId}`) || await enqueteAtivaDoUsuario(plataforma, autorId)) {
    await message.reply(aviso(EMOJI.espera, 'Você já tem uma enquete em andamento.', 'Aguarde o fim dela antes de criar outra.'));
    return;
  }

  const fluxo = {
    chave: chaveDe(message),
    chaveUsuario: chaveDoUsuario(message),
    message,
    etapa: 1,
    staff: await ehStaffOuDono(autorId),
    fila: Promise.resolve(),
    timer: null
  };
  fluxos.set(fluxo.chave, fluxo);
  emAndamento.add(fluxo.chaveUsuario);
  armarTimer(fluxo);
  await perguntar(fluxo, 1);
}

module.exports = { iniciarFluxo, tratarRespostaEnquete, lerSimNao, lerOpcoes, lerDuracao };
