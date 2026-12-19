const { reagir } = require('./controlePainel');
const Painel = require('../models/Painel');
const { pontePorCodigo } = require('./pontes');
const { obterPlataforma } = require('../plataformas');
const { nomeCanal } = require('./painelPonteImagem');
const { EMOJIS, emojiDiscord } = require('../plataformas/discord/emojis');
const { IDS, emojiDoStoat } = require('../plataformas/stoat/emojis');
const api = require('../plataformas/stoat/api');
const dados = require('../plataformas/stoat/dados');

const EMOJI_COMUNIDADE = '<:communityfill:1571280344701743105>';
const COOLDOWN = 5000;
const emEspera = new Set();

async function registrarLista(message, enviada, guildId, ponteId) {
  const id = enviada?.id || enviada?._id;
  if (!id) throw new Error('Mensagem do painel sem ID');
  const messageId = String(id);
  await Painel.updateOne({ messageId }, {
    $set: { tipo: 'listaponte', guildId, ponteId, userId: String(message.author.id) }
  }, { upsert: true });

  const plataforma = message.plataforma || 'fluxer';
  const emoji = plataforma === 'stoat' ? IDS.communityfill
    : plataforma === 'discord' ? EMOJIS.communityfill.join(':') : EMOJI_COMUNIDADE.slice(2, -1);
  await reagir(plataforma, message.channel.id, messageId, [emoji], (valor) =>
    plataforma === 'stoat' ? api.reagirMensagem(message.channel.id, messageId, valor) : enviada.react(valor));
}

function limpar(valor) {
  return String(valor).replace(/[\r\n|`]/g, ' ').replace(/([*_~\\])/g, '\\$1').replace(/@/g, '@\u200b');
}

async function comunidade(p) {
  const plataforma = obterPlataforma(p.plataforma);
  const nome = plataforma?.nomeServidor?.(p.guildId) || p.nomeServidor || 'Servidor';
  let canal = nomeCanal(p);
  if (!canal) {
    try {
      let encontrado;
      if (p.plataforma === 'stoat') encontrado = await dados.obterCanal(p.canalId);
      else if (p.plataforma === 'discord') encontrado = await require('../lib/discordClient').discordClient.channels.fetch(p.canalId);
      else encontrado = await require('../lib/client').client.channels.fetch(p.canalId);
      if (encontrado?.name) canal = `#${encontrado.name}`;
    } catch (_) {}
  }
  return { nome: limpar(nome).slice(0, 100), canal: limpar(canal || `#${p.canalId}`).slice(0, 100), id: p.guildId };
}

function resposta(ponte, comunidades, plataforma) {
  const nome = limpar(ponte.nome || 'Ponte sem nome');
  const titulo = `Comunidades da Ponte __${nome}__`;
  const allowedMentions = { parse: [], repliedUser: false };
  if (plataforma === 'fluxer') {
    const linhas = comunidades.map((p) => `| ${p.nome.slice(0, 55)} | ${p.canal.slice(0, 65)} | \`${p.id}\` |`);
    const content = [`### ${EMOJI_COMUNIDADE} ${titulo}`, '| Servidor | Canal | ID do servidor |', '| --- | --- | --- |', ...linhas].join('\n');
    return { content, allowedMentions };
  }

  const stoat = plataforma === 'stoat';
  const emoji = stoat ? emojiDoStoat('communityfill') : emojiDiscord('communityfill');
  const description = `### ${emoji} ${titulo}`;
  if (stoat) {
    const linhas = comunidades.map((p) => `**${p.nome.slice(0, 80)}** · ${p.canal.slice(0, 80)}`);
    return { embeds: [{ description: [description, ...linhas].join('\n'), colour: '#050506' }] };
  }
  const fields = comunidades.map((p) => ({ name: p.nome, value: p.canal, inline: true }));
  return { embeds: [{ description, color: 0x050506, fields }], allowedMentions };
}

async function responderLista(painel, plataforma, enviar) {
  const id = painel.messageId;
  if (emEspera.has(id)) return true;
  emEspera.add(id);
  try {
    const ponte = await pontePorCodigo(painel.ponteId);
    if (!ponte || !ponte.participantes.some((p) => p.guildId === painel.guildId)) return true;
    const comunidades = await Promise.all(ponte.participantes.map(comunidade));
    await enviar(resposta(ponte, comunidades, plataforma));
    return true;
  } finally {
    setTimeout(() => emEspera.delete(id), COOLDOWN).unref();
  }
}

async function reacaoDiscord(reacao, usuario) {
  if (!usuario || usuario.bot || ![EMOJIS.communityfill[1], EMOJIS.groupfill[1]].includes(reacao.emoji.id)) return false;
  const msg = reacao.message;
  const painel = await Painel.findOne({ messageId: msg.id, tipo: 'listaponte' }).lean();
  if (!painel || msg.guildId !== painel.guildId) return false;
  const membro = await msg.guild.members.fetch(usuario.id);
  const { podeGerenciar } = require('../plataformas/discord/compat');
  if (!podeGerenciar(membro.permissions, usuario.id)) return true;
  return responderLista(painel, 'discord', (opcoes) => msg.reply(opcoes));
}

async function reacaoStoat(evento) {
  if (![IDS.communityfill, IDS.groupfill].includes(evento.emoji_id) || evento.user_id === dados.meuId()) return false;
  const painel = await Painel.findOne({ messageId: evento.id, tipo: 'listaponte' }).lean();
  if (!painel) return false;
  const { podeGerenciar } = require('../plataformas/stoat/compat');
  const servidor = await dados.obterServidor(painel.guildId);
  if (!(await podeGerenciar(servidor, evento.user_id))) return true;
  return responderLista(painel, 'stoat', (opcoes) => api.enviarMensagem(evento.channel_id, {
    ...opcoes, replies: [{ id: evento.id, mention: false }]
  }));
}

module.exports = { EMOJI_COMUNIDADE, registrarLista, responderLista, reacaoDiscord, reacaoStoat };
