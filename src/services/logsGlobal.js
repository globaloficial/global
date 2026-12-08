const { LOGS_WEBHOOK_URL } = require('../config');
const { log, errMsg } = require('../util/logger');

const NOME_WEBHOOK = 'Logs do Global';
const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };

const CORES = {
  comando: 0x3b82f6,
  servidor: 0x22c55e,
  editada: 0xeab308,
  apagada: 0xef4444,
  naoEnviada: 0xf97316,
  erro: 0xa855f7
};

const LIMITE_FILA = 200;
const MAX_TENTATIVAS = 3;
const LIMITE_CAMPO = 1000;
const LIMITE_CONTEUDO = 900;
const CACHE_MAX = 5000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const JANELA_ERRO_MS = 10 * 60 * 1000;

const fila = [];
const mensagens = new Map();
const errosRecentes = new Map();
let processando = false;
let avisouFalha = false;

function ativo() {
  return Boolean(LOGS_WEBHOOK_URL);
}

function rotulo(plataforma) {
  return ROTULO_PLATAFORMA[plataforma] || 'Fluxer';
}

function cortar(texto, limite = LIMITE_CAMPO) {
  const t = String(texto == null ? '' : texto);
  return t.length > limite ? `${t.slice(0, limite - 3)}...` : t;
}

function bloco(texto, limite = LIMITE_CONTEUDO) {
  const t = cortar(String(texto || '').replace(/```/g, "'''"), limite);
  return t.trim() ? `\`\`\`\n${t}\n\`\`\`` : '*Sem texto*';
}

function campo(name, value, inline = true) {
  return { name, value: cortar(value || '-') || '-', inline };
}

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function enviarEmbed(embed) {
  for (let tentativa = 0; tentativa < MAX_TENTATIVAS; tentativa++) {
    const resposta = await fetch(LOGS_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: NOME_WEBHOOK, embeds: [embed], allowed_mentions: { parse: [] } })
    });
    if (resposta.ok) return;
    if (resposta.status === 429) {
      const corpo = /** @type {any} */ (await resposta.json().catch(() => ({})));
      const espera = Number(corpo && corpo.retry_after);
      await esperar(Math.min(Math.max(Number.isFinite(espera) ? espera * (espera > 100 ? 1 : 1000) : 1000, 250), 15_000));
      continue;
    }
    throw new Error(`HTTP ${resposta.status}`);
  }
  throw new Error('limite de tentativas');
}

async function processarFila() {
  if (processando) return;
  processando = true;
  while (fila.length > 0) {
    const embed = fila.shift();
    try {
      await enviarEmbed(embed);
      avisouFalha = false;
    } catch (e) {
      if (!avisouFalha) {
        avisouFalha = true;
        log.warn('LOGS', `Falha ao enviar log para o webhook: ${errMsg(e)}`);
      }
    }
    await esperar(400);
  }
  processando = false;
}

function enfileirar({ cor, titulo, descricao = '', campos, miniatura = null }) {
  if (!ativo()) return;
  /** @type {any} */
  const embed = {
    color: cor,
    description: cortar(`# ${titulo}${descricao ? `\n${descricao}` : ''}`, 3500),
    fields: campos.filter(Boolean).slice(0, 25),
    timestamp: new Date().toISOString()
  };
  if (miniatura) embed.thumbnail = { url: miniatura };
  if (fila.length >= LIMITE_FILA) fila.shift();
  fila.push(embed);
  processarFila().catch(() => {});
}

function seguro(funcao) {
  return (...args) => {
    try {
      return funcao(...args);
    } catch (e) {
      log.warn('LOGS', `Erro ao montar log: ${errMsg(e)}`);
      return undefined;
    }
  };
}

function iconeDaGuild(guild) {
  if (!guild) return null;
  const { obterIconeServidor } = require('./chat/mensagem');
  return obterIconeServidor(guild);
}

function contextoDaMensagem(message) {
  const autor = message.author || {};
  const guild = message.guild || null;
  return {
    plataforma: message.plataforma || 'fluxer',
    usuario: autor.globalName || autor.displayName || autor.username || 'Desconhecido',
    usuarioId: String(autor.id || '-'),
    avatar: typeof autor.displayAvatarURL === 'function' ? autor.displayAvatarURL() : null,
    servidor: guild && guild.name ? guild.name : 'Desconhecido',
    servidorId: String(message.guildId || (guild && guild.id) || '-'),
    canalId: String((message.channel && message.channel.id) || message.channelId || '-')
  };
}

function camposDoUsuario(ctx) {
  return [
    campo('Usuário', ctx.usuario),
    campo('ID do usuário', ctx.usuarioId),
    campo('Plataforma', rotulo(ctx.plataforma)),
    campo('Servidor', ctx.servidor),
    campo('ID do servidor', ctx.servidorId),
    campo('ID do canal', ctx.canalId)
  ];
}

function podarCache() {
  const limite = Date.now() - CACHE_TTL_MS;
  for (const [id, item] of mensagens) {
    if (item.criadoEm < limite || mensagens.size > CACHE_MAX) mensagens.delete(id);
    else break;
  }
}

const lembrarMensagem = seguro((message) => {
  if (!ativo() || !message || !message.id) return;
  podarCache();
  mensagens.set(String(message.id), {
    ...contextoDaMensagem(message),
    conteudo: message.content || '',
    naoEnviada: false,
    criadoEm: Date.now()
  });
});

const logComando = seguro((message, nome, args) => {
  const ctx = contextoDaMensagem(message);
  enfileirar({
    cor: CORES.comando,
    titulo: 'Comando Executado',
    miniatura: ctx.avatar,
    campos: [
      ...camposDoUsuario(ctx),
      campo('Comando', bloco(`g.${nome}${args && args.length ? ` ${args.join(' ')}` : ''}`, 500), false)
    ]
  });
});

const logServidorAdicionado = seguro((plataforma, guild) => {
  enfileirar({
    cor: CORES.servidor,
    titulo: 'Servidor Adicionado',
    miniatura: iconeDaGuild(guild),
    campos: [
      campo('Servidor', guild.name || 'Desconhecido'),
      campo('ID do servidor', String(guild.id)),
      campo('Plataforma', rotulo(plataforma))
    ]
  });
});

const logMensagemApagada = seguro((id) => {
  const item = mensagens.get(String(id));
  if (!item || item.naoEnviada) return;
  enfileirar({
    cor: CORES.apagada,
    titulo: 'Mensagem Apagada',
    miniatura: item.avatar,
    campos: [
      ...camposDoUsuario(item),
      campo('Mensagem', bloco(item.conteudo), false)
    ]
  });
  mensagens.delete(String(id));
});

const logMensagemEditada = seguro((message, conteudoAnterior) => {
  const ctx = contextoDaMensagem(message);
  const guardada = mensagens.get(String(message.id));
  const antes = conteudoAnterior != null ? conteudoAnterior : (guardada ? guardada.conteudo : null);
  if (guardada) guardada.conteudo = message.content || '';
  enfileirar({
    cor: CORES.editada,
    titulo: 'Mensagem Editada',
    miniatura: ctx.avatar,
    campos: [
      ...camposDoUsuario(ctx),
      campo('Antes', antes == null ? '*Indisponível*' : bloco(antes), false),
      campo('Depois', bloco(message.content), false)
    ]
  });
});

const logMensagemNaoEnviada = seguro((message, motivo) => {
  const ctx = contextoDaMensagem(message);
  const guardada = mensagens.get(String(message.id));
  if (guardada) guardada.naoEnviada = true;
  enfileirar({
    cor: CORES.naoEnviada,
    titulo: 'Mensagem Não Enviada',
    miniatura: ctx.avatar,
    campos: [
      ...camposDoUsuario(ctx),
      campo('Motivo', motivo, false),
      campo('Mensagem', bloco(message.content), false)
    ]
  });
});

function dadosDoServidor(guildId, plataformaInformada) {
  const { obterPlataforma, listarPlataformas } = require('../plataformas');
  const ordem = [obterPlataforma(plataformaInformada), ...listarPlataformas()].filter(Boolean);
  for (const adaptador of ordem) {
    const nome = adaptador.nomeServidor(guildId);
    if (nome) {
      return {
        plataforma: adaptador.nome,
        nome,
        icone: typeof adaptador.iconeServidor === 'function' ? adaptador.iconeServidor(guildId) : null
      };
    }
  }
  return { plataforma: plataformaInformada || null, nome: 'Desconhecido', icone: null };
}

const logErroServidor = seguro((guildId, plataformaInformada, titulo, detalhe) => {
  const chave = `${guildId}:${titulo}`;
  const agora = Date.now();
  if (agora - (errosRecentes.get(chave) || 0) < JANELA_ERRO_MS) return;
  errosRecentes.set(chave, agora);
  if (errosRecentes.size > 1000) {
    for (const [k, t] of errosRecentes) if (agora - t > JANELA_ERRO_MS) errosRecentes.delete(k);
  }

  const servidor = dadosDoServidor(String(guildId), plataformaInformada);
  enfileirar({
    cor: CORES.erro,
    titulo,
    miniatura: servidor.icone,
    campos: [
      campo('Servidor', servidor.nome),
      campo('ID do servidor', String(guildId)),
      campo('Plataforma', servidor.plataforma ? rotulo(servidor.plataforma) : 'Desconhecida'),
      campo('Detalhe', bloco(detalhe, 600), false)
    ]
  });
});

module.exports = {
  CORES,
  lembrarMensagem,
  logComando,
  logServidorAdicionado,
  logMensagemApagada,
  logMensagemEditada,
  logMensagemNaoEnviada,
  logErroServidor
};
