const Topico = require('../../models/Topico');
const Guild = require('../../models/Guild');
const { erro } = require('../../util/respostas');
const { canalAdulto } = require('../filtros/adulto');
const { pontePorCanal } = require('../pontes');
const { buscarCanal, aguardarTopico } = require('./espelhamento');

function canalDaMensagem(message) {
  if (message.plataforma === 'stoat') return message.topico || message.channel;
  return message.raw?.channel || message.interacao?.channel || message.channel;
}

function ehTopico(canal) {
  return [10, 11, 12].includes(canal?.type);
}

function paiDoTopico(message) {
  const canal = canalDaMensagem(message);
  return ehTopico(canal) ? canal.parentId : null;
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

async function vinculoDoTopico(plataforma, guildId, canal) {
  const chave = plataforma + ':' + canal.id;
  await aguardarTopico(chave);
  const filtro = { plataforma, guildId, canalId: canal.id, canalPaiId: canal.parentId };
  const vinculo = await Topico.findOne(filtro).lean();
  if (!vinculo || vinculo.arquivado || vinculo.bloqueado) return null;
  if (vinculo.grupoId === chave) return vinculo;
  const pendente = aguardarTopico(vinculo.grupoId);
  if (pendente) {
    await pendente;
    if (!await Topico.exists({ ...filtro, grupoId: vinculo.grupoId })) return null;
  }
  const fechado = await Topico.exists({ grupoId: vinculo.grupoId, $or: [{ arquivado: true }, { bloqueado: true }] });
  return fechado ? null : vinculo;
}

async function rotaDaMensagem(message) {
  const plataforma = message.plataforma || 'fluxer';
  const canalId = String(message.channel.id);
  const guildId = message.guildId || message.guild?.id;
  if (!guildId) return null;
  const canal = canalDaMensagem(message);
  if (ehTopico(canal)) {
    if (canal.type === 12 || !canal.parentId || canal.locked || canal.archived) return null;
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
    if (d.plataforma === 'stoat') {
      const dados = require('../../plataformas/stoat/dados');
      const pai = await dados.obterCanal(d.canalId).catch(() => null);
      const canal = await dados.obterCanal(topico.canalId).catch(() => null);
      if (!require('../../plataformas/stoat/topicos').publico(pai) || canal?.description !== 'Global · ' + grupoId || canal.nsfw) continue;
    }
    saida.push({ ...d, canalPaiId: d.canalId, canalId: topico.canalId });
  }
  return saida;
}

module.exports = { rotaDaMensagem, destinosDoTopico, validarTopico, paiDoTopico };
