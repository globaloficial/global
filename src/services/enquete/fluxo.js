const { PREFIXO } = require('../../config');
const Guild = require('../../models/Guild');
const { pontePorCanal } = require('../pontes');
const { ehStaffOuDono, estaBloqueado } = require('../permissoes');
const { analisarConteudo } = require('../filtros/moderacao');
const { erroSimples, sucesso } = require('../../util/respostas');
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
    1: `${quem} [1/4] Qual o título da enquete? (escreva \`cancelar\` para sair)`,
    2: `${quem} [2/4] Você quer que as pessoas votem em mais de uma opção? (Responda com sim ou não)`,
    3: `${quem} [3/4] Em forma de lista ou separado as opções por vírgula, escreva de 2 a 5 opções para a enquete:`,
    4: `${quem} [4/4] Quando irá terminar a enquete? \`(10 minutos/1 hora/1 dia)\``
  };
  return fluxo.message.channel.send(perguntas[etapa]);
}

function avisar(fluxo, texto) {
  return fluxo.message.channel.send(`<@${fluxo.message.author.id}> ${texto}`);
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
    avisar(fluxo, 'Tempo esgotado, a criação da enquete foi cancelada.').catch(() => {});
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
      await message.channel.send(erroSimples('Enquete não enviada', 'Não consegui enviar a enquete para nenhum servidor.'));
      return;
    }
    await message.channel.send(sucesso('Enquete enviada', `Sua enquete foi enviada para **${enviados}** servidor(es).`));
  } catch (e) {
    log.error('ENQUETE', `Erro ao criar a enquete: ${errMsg(e)}`, e);
    await message.channel.send(erroSimples('Enquete não enviada', 'Ocorreu um erro ao criar a enquete, tente novamente.')).catch(() => {});
  }
}

async function processar(fluxo, texto) {
  armarTimer(fluxo);

  if (/^cancelar$/i.test(texto)) {
    encerrarFluxo(fluxo);
    await avisar(fluxo, 'Criação da enquete cancelada.');
    return;
  }

  if (fluxo.etapa === 1) {
    if (!texto || texto.length > TITULO_MAX) {
      await avisar(fluxo, `O título precisa ter de 1 a ${TITULO_MAX} caracteres, tente novamente.`);
      return;
    }
    if (conteudoProibido(fluxo, texto)) {
      await avisar(fluxo, 'O título contém uma palavra proibida ou link, tente novamente.');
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
      await avisar(fluxo, 'Responda apenas com `sim` ou `não`.');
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
      await avisar(fluxo, `${lidas.erro} Tente novamente.`);
      return;
    }
    if (conteudoProibido(fluxo, lidas.opcoes.join('\n'))) {
      await avisar(fluxo, 'Alguma opção contém uma palavra proibida ou link, tente novamente.');
      return;
    }
    fluxo.opcoes = lidas.opcoes;
    fluxo.etapa = 4;
    await perguntar(fluxo, 4);
    return;
  }

  const duracao = lerDuracao(texto);
  if (!duracao) {
    await avisar(fluxo, 'Tempo inválido, use por exemplo `10 minutos`, `1 hora` ou `1 dia` (de 1 minuto a 7 dias).');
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
    await message.reply(erroSimples('Sem permissão', 'Você não pode criar enquetes.'));
    return;
  }

  const ponte = await pontePorCanal(message.channel.id);
  const conectado = ponte || (message.guildId && await Guild.exists({ guildId: String(message.guildId), canalId: { $ne: null } }));
  if (!conectado) {
    await message.reply(erroSimples('Servidor não conectado', `Conecte este servidor ao Global com \`${PREFIXO}conectar\` para criar uma enquete.`));
    return;
  }

  if (emAndamento.has(`${plataforma}:${autorId}`) || await enqueteAtivaDoUsuario(plataforma, autorId)) {
    await message.reply(erroSimples('Enquete em andamento', 'Você já está criando ou tem uma enquete em andamento, aguarde ela terminar.'));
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
