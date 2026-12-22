const api = require('./api');
const dados = require('./dados');
const { guildCompat, autorCompat, enviarComArquivos, permissoesDoMembro } = require('./compat');
const { corpoDoTexto } = require('./texto');

const canais = new Map();
const consultas = new Set();

function entrar(canal, estado) {
  if (!estado?.id || !canal) return;
  if (!canais.has(canal)) canais.set(canal, new Map());
  canais.get(canal).set(estado.id, estado);
}

function sair(canal, id) {
  const lista = canais.get(canal);
  lista?.delete(id);
  if (!lista?.size) canais.delete(canal);
}

function evento(e) {
  if (e.type === 'Ready' || e.type === 'Offline') canais.clear();
  for (const canal of e.voice_states || []) {
    for (const estado of canal.participants) entrar(canal.id, estado);
  }
  if (e.type === 'VoiceChannelJoin') entrar(e.id, e.state);
  if (e.type === 'VoiceChannelLeave') sair(e.id, e.user);
  if (e.type === 'VoiceChannelMove') {
    sair(e.from, e.user);
    entrar(e.to, e.state);
  }
  if (e.type === 'UserVoiceStateUpdate') {
    const estado = canais.get(e.channel_id)?.get(e.id);
    if (estado) Object.assign(estado, e.data);
  }
  if (e.type === 'ChannelDelete') canais.delete(e.id);
  if (e.type === 'ServerDelete') {
    for (const id of canais.keys()) if (dados.canalEmCache(id)?.server === e.id) canais.delete(id);
  }
}

function atual(ctx) {
  for (const [canal, usuarios] of canais) {
    if (usuarios.has(ctx.id) && dados.canalEmCache(canal)?.server === ctx.guildId) return canal;
  }
  return null;
}

function presentes(local) {
  const lista = new Map();
  for (const [id, estado] of canais.get(local.canalId) || []) {
    if (id === dados.meuId()) continue;
    const usuario = dados.usuarioEmCache(id);
    if (!usuario && !consultas.has(id)) {
      consultas.add(id);
      dados.obterUsuario(id).catch(() => {}).finally(() => setTimeout(() => consultas.delete(id), 5000).unref());
    }
    lista.set(id, { membro: usuario && autorCompat(usuario, null, null), mudo: estado.is_publishing === false });
  }
  return lista;
}

const VER = 1n << 20n;
const HISTORICO = 1n << 21n;
const ENVIAR = 1n << 22n;
const EMBEDS = 1n << 26n;
const ANEXAR = 1n << 27n;
const REAGIR = 1n << 29n;
const CONECTAR = 1n << 30n;
const FALAR = 1n << 31n;
const OUVIR = 1n << 36n;

async function validar(local, id) {
  const bot = dados.meuId();
  if (!bot || atual({ ...local, id }) !== local.canalId) return false;
  const servidor = await dados.obterServidor(local.guildId);
  const voz = await dados.obterCanal(local.canalId);
  const painel = await dados.obterCanal(local.painelId || local.canalId);
  const acesso = await permissoesDoMembro(servidor, bot, voz);
  const chat = await permissoesDoMembro(servidor, bot, painel);
  const chamada = VER | CONECTAR | FALAR | OUVIR | ENVIAR;
  const controles = VER | HISTORICO | ENVIAR | EMBEDS | ANEXAR | REAGIR;
  return (acesso & chamada) === chamada && (chat & controles) === controles;
}

async function credenciais(id) {
  const config = await api.obterConfiguracao();
  const node = config.features?.livekit?.nodes?.[0]?.name;
  const { token, url } = await api.requisitar('POST', '/channels/' + id + '/join_call', {
    corpo: { node, force_disconnect: false }
  });
  if (!token || !url) throw new Error('Servidor de voz do Stoat indisponível.');
  return { token, endpoint: url };
}

function mensagem(canal, raw) {
  const id = raw._id;
  return {
    id,
    reactions: { cache: new Map(Object.entries(raw.reactions || {}).map(([emoji, ids]) => [emoji, { me: ids.includes(dados.meuId()) }])) },
    react: emoji => api.reagirMensagem(canal, id, emoji),
    removeReaction: (emoji, usuario) => api.removerReacao(canal, id, emoji, usuario),
    delete: () => api.apagarMensagem(canal, id),
    edit: payload => api.editarMensagem(canal, id, { content: corpoDoTexto(payload) }),
    reply: async payload => mensagem(canal, await enviarComArquivos(canal, payload, [{ id, mention: false }]))
  };
}

async function canal(local, id) {
  const c = await dados.obterCanal(id);
  if (!c || c.server !== local.guildId || (id === local.canalId && !c.voice && c.channel_type !== 'VoiceChannel')) {
    throw new Error('Canal indisponível no Stoat.');
  }
  return {
    id, nsfw: c.nsfw, guildId: c.server,
    isVoice: () => !!c.voice || c.channel_type === 'VoiceChannel',
    messages: { fetch: async msgId => mensagem(id, await api.obterMensagemApi(id, msgId)) },
    send: async payload => mensagem(id, await enviarComArquivos(id, payload))
  };
}

async function imagem(canal, anterior, payload) {
  const media = await api.enviarArquivo(payload.files[0].data, 'call.png');
  const corpo = { content: corpoDoTexto(payload), embeds: [{ media }] };
  if (!anterior) return mensagem(canal, await api.enviarMensagem(canal, corpo));
  await api.editarMensagem(canal, anterior.id, corpo);
  return anterior;
}

function servidor(local) {
  return guildCompat(dados.servidorEmCache(local.guildId));
}

module.exports = { evento, validar, atual, presentes, credenciais, canal, imagem, servidor };
