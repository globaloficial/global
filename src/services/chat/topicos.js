const Topico = require('../../models/Topico');
const Guild = require('../../models/Guild');
const Bloqueio = require('../../models/Bloqueio');
const { client } = require('../../lib/client');
const { erro } = require('../../util/respostas');
const { log, errMsg } = require('../../util/logger');
const { canalAdulto, servidorAdulto } = require('../filtros/adulto');
const { analisarConteudo, motivoFiltroGuild } = require('../filtros/moderacao');
const { listarDestinosAtivos } = require('../destinos');
const { pontePorCanal, destinosDaPonte } = require('../pontes');

const redes = { fluxer: 'Fluxer', discord: 'Discord' };
const criando = new Map();

function cliente(plataforma) {
  return plataforma === 'discord' ? require('../../lib/discordClient').discordClient : client;
}

function canalDaMensagem(message) {
  return message.raw?.channel || message.interacao?.channel || message.channel;
}

function ehTopico(canal) {
  return [10, 11, 12].includes(canal?.type);
}

function paiDoTopico(message) {
  const canal = canalDaMensagem(message);
  return ehTopico(canal) ? canal.parentId : null;
}

function buscarCanal(plataforma, id) {
  return canalPorId(cliente(plataforma).channels, id);
}

function canalPorId(canais, id) {
  return canais.cache?.get(id) || canais.get?.(id) || canais.fetch(id);
}

async function validarTopico(message) {
  const canal = canalDaMensagem(message);
  if (!ehTopico(canal)) return true;
  if (canal.type === 12 || !canal.parentId || canal.locked || canal.archived) {
    await message.reply(erro('Tópico indisponível.', 'Escolha um tópico público e desbloqueado.'));
    return false;
  }
  const pai = await buscarCanal(message.plataforma || 'fluxer', canal.parentId);
  if (!pai || canalAdulto(pai)) {
    await message.reply(erro('Canal indisponível.', 'Escolha um tópico de um canal sem restrição de idade.'));
    return false;
  }
  return true;
}

async function nomeDoAutor(plataforma, topico) {
  const bot = cliente(plataforma);
  const guild = topico.guild || client.guilds.get(topico.guildId);
  const id = topico.ownerId;
  const membro = plataforma === 'discord'
    ? guild?.members.cache.get(id) || await guild?.members.fetch(id).catch(() => null)
    : guild?.members?.get(id) || await guild?.fetchMember?.(id).catch(() => null);
  const autor = membro?.user || await bot.users.fetch(id);
  if (autor.bot) return null;
  return membro?.nick || membro?.nickname || membro?.displayName || autor.globalName || autor.displayName || autor.username;
}

function nomeDoTopico(nome, plataforma, apelido) {
  const sufixo = ' | ' + redes[plataforma] + ' | ' + apelido.trim().slice(0, 48).replace(/[\uD800-\uDBFF]$/, '');
  const titulo = nome.trim().slice(0, 100 - sufixo.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  return titulo + sufixo;
}

async function criarCopia(destino, nome, grupoId, ponteId) {
  const { plataforma, guildId, canalId: canalPaiId } = destino;
  const pai = await buscarCanal(plataforma, canalPaiId);
  if (!pai || ![0, 5].includes(pai.type) || canalAdulto(pai)) return;
  if (servidorAdulto(pai.guild || client.guilds.get(guildId))) return;
  const copia = await pai.threads.create({ name: nome, type: pai.type === 5 ? 10 : 11 });
  await Topico.updateOne({ plataforma, canalId: copia.id }, {
    $setOnInsert: { grupoId, guildId, canalPaiId, ponteId }
  }, { upsert: true });
}

async function criarGrupo(plataforma, topico) {
  const { id: canalId, guildId, parentId: canalPaiId, ownerId } = topico;
  if (!ownerId || ownerId === cliente(plataforma).user?.id || !canalPaiId || topico.archived || topico.locked) return;
  if (await Topico.exists({ plataforma, canalId })) return;
  const ponte = await pontePorCanal(canalPaiId);
  const ponteId = ponte?.codigo || null;
  const canais = ponte ? destinosDaPonte(ponte, null) : await listarDestinosAtivos();
  const origem = canais.find(d => d.guildId === guildId && d.plataforma === plataforma && d.canalId === canalPaiId);
  if (!origem || origem.canalPaiId || await Bloqueio.exists({ tipo: 'usuario', id: ownerId })) return;
  const bloqueados = new Set(await Bloqueio.find({ tipo: 'servidor' }).distinct('id'));
  if (bloqueados.has(guildId) || await pontePorCanal(canalId) || await Guild.exists({ canalId })) return;
  const pai = await buscarCanal(plataforma, canalPaiId);
  if (!pai || canalAdulto(pai) || servidorAdulto(topico.guild || client.guilds.get(guildId))) return;
  const autor = await nomeDoAutor(plataforma, topico);
  if (!autor) return;
  const nome = nomeDoTopico(topico.name, plataforma, autor);
  const analise = analisarConteudo(nome);
  if (!ponte && motivoFiltroGuild(analise, origem)) return;
  const grupoId = plataforma + ':' + canalId;
  const salvo = await Topico.updateOne({ plataforma, canalId }, {
    $setOnInsert: { grupoId, guildId, canalPaiId, ponteId }
  }, { upsert: true });
  if (salvo.matchedCount) return;

  const destinos = canais.filter(d => d.guildId !== guildId && redes[d.plataforma] && !d.canalPaiId &&
    !bloqueados.has(d.guildId) && (ponte || !motivoFiltroGuild(analise, d)));
  for (let i = 0; i < destinos.length; i += 5) {
    await Promise.all(destinos.slice(i, i + 5).map(d =>
      criarCopia(d, nome, grupoId, ponteId).catch(e => log.warn('TOPICO', 'Falha ao criar em ' + d.canalId + ': ' + errMsg(e)))
    ));
  }
}

function espelharTopico(plataforma, topico) {
  if (!redes[plataforma] || ![10, 11].includes(topico.type) || canalAdulto(topico)) return;
  const chave = plataforma + ':' + topico.id;
  if (!criando.has(chave)) {
    const tarefa = criarGrupo(plataforma, topico).finally(() => criando.delete(chave));
    criando.set(chave, tarefa);
  }
  return criando.get(chave);
}

async function vinculoDoTopico(plataforma, guildId, canal) {
  await criando.get(plataforma + ':' + canal.id);
  const vinculo = await Topico.findOne({ plataforma, guildId, canalId: canal.id, canalPaiId: canal.parentId }).lean();
  if (vinculo) await criando.get(vinculo.grupoId);
  return vinculo;
}

async function rotaDaMensagem(message) {
  const plataforma = message.plataforma || 'fluxer';
  const canalId = String(message.channel.id);
  const guildId = message.guildId || message.guild?.id;
  if (!guildId) return null;
  const canal = canalDaMensagem(message);
  if (ehTopico(canal)) {
    if (canal.type === 12 || !canal.parentId || canal.locked) return null;
    const pai = await buscarCanal(plataforma, canal.parentId);
    if (!pai || canalAdulto(pai)) return null;
  }
  const vinculo = ehTopico(canal) ? await vinculoDoTopico(plataforma, guildId, canal) : null;
  const direta = await pontePorCanal(canalId);
  const global = direta ? null : await Guild.findOne({ guildId }).lean();
  const conectado = (id, ponte) => {
    const atual = ponte ? ponte.participantes.find(p => p.guildId === guildId) : global;
    return atual && !atual.pausado && atual.canalId === id && (atual.plataforma || 'fluxer') === plataforma;
  };
  if (conectado(canalId, direta)) return { ponte: direta, grupoTopico: null };
  if (!vinculo || direta || global?.canalId === canalId) return null;
  const ponte = await pontePorCanal(canal.parentId);
  if ((ponte?.codigo || null) !== vinculo.ponteId || !conectado(canal.parentId, ponte)) return null;
  return { ponte, grupoTopico: vinculo.grupoId };
}

async function destinosDoTopico(grupoId, ponteId, destinos) {
  const canais = await Topico.find({ grupoId, ponteId }).lean();
  const porPai = new Map();
  for (const c of canais) porPai.set(c.plataforma + ':' + c.canalPaiId, c);
  const saida = [];
  for (const d of destinos) {
    const topico = porPai.get(d.plataforma + ':' + d.canalId);
    if (!topico || d.guildId !== topico.guildId || d.canalPaiId) continue;
    saida.push({ ...d, canalPaiId: d.canalId, canalId: topico.canalId });
  }
  return saida;
}

module.exports = { espelharTopico, rotaDaMensagem, destinosDoTopico, validarTopico, paiDoTopico };
