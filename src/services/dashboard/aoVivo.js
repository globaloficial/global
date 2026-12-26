const MensagemPainel = require('../../models/MensagemPainel');
const { RETENCAO_MENSAGENS_MS } = require('../../config');
const { ErroPainel } = require('./erros');

const ocupadas = new Set();
const porPagina = 100;

function midiasDaMensagem(message) {
  const midias = [];
  for (const item of message.attachments?.values?.() || []) {
    const tipo = String(item.contentType || item.content_type || '').toLowerCase();
    const nome = String(item.filename || item.name || item.url || '').split(/[?#]/)[0];
    if (tipo.startsWith('video/') || /\.(mp4|mov|webm|m4v|avi|mkv|ogv|3gp)$/i.test(nome)) midias.push('[video]');
    else if (tipo.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|bmp|heic|svg)$/i.test(nome)) midias.push('[imagem]');
    else midias.push('[arquivo]');
  }
  if (message.stickers?.size || message.stickers?.length) midias.push('[imagem]');
  return midias;
}

async function registrar(message, info) {

  const autor = message.author;
  await MensagemPainel.updateOne({ _id: String(message.id) }, { $setOnInsert: {
    ponteId: info.ponteId || null, em: new Date(), plataforma: info.plataforma, texto: String(message.content || '').slice(0, 4000),
    midias: midiasDaMensagem(message),
    usuario: { id: String(autor.id), nome: info.nickname, username: info.username, avatar: info.avatarUrl, criado: autor.createdTimestamp || null },
    servidor: { id: info.guildId, nome: info.nomeServidor, icone: info.iconeServidor || require('../chat/mensagem').obterIconeServidor(message.guild) }
  } }, { upsert: true });
}

async function atualizar(id, texto, message = null) {
  const dados = {
    texto: String(texto || '').slice(0, 4000),
    ...(message ? { midias: midiasDaMensagem(message) } : {})
  };
  await MensagemPainel.updateOne({ _id: String(id) }, { $set: dados });
}

async function remover(id) {
  await MensagemPainel.deleteMany({ _id: String(id) });
}

function recente() {
  return { em: { $gt: new Date(Date.now() - RETENCAO_MENSAGENS_MS) } };
}

async function listar(antes = null, ponteId = null) {
  const filtro = { ...recente(), ponteId };
  if (antes) {
    const partes = /^(\d{13}):([A-Z0-9]{1,26})$/.exec(antes);
    if (!partes) throw new ErroPainel(400, 'Página inválida.');
    const em = new Date(Number(partes[1]));
    Object.assign(filtro, { $or: [{ em: { $lt: em } }, { em, _id: { $lt: partes[2] } }] });
  }
  const docs = await MensagemPainel.find(filtro).sort({ em: -1, _id: -1 }).limit(porPagina + 1).lean();
  const mensagens = docs.slice(0, porPagina).map(({ _id, em, ...m }) => ({ ...m, id: _id, em: em.getTime() }));
  const ultima = mensagens.at(-1);
  const proxima = docs.length > porPagina ? ultima.em + ':' + ultima.id : null;
  return { mensagens, proxima };
}

async function moderar(usuario, id, acao, corpo, ponteId = null) {
  if ((!usuario.equipe && !ponteId) || (ponteId && acao === 'banir')) throw new ErroPainel(403, 'Área restrita');
  const Mensagem = require('../../models/MensagemGlobal');
  const Auditoria = require('../../models/AlteracaoPainel');
  const { obterPlataforma } = require('../../plataformas');
  const { editarCopias, apagarCopiasDoGrupo } = require('../chat/sincronizacao');
  const { analisarConteudo, configDaGuild, motivoFiltroGuild } = require('../filtros/moderacao');
  const { infoMensagem } = require('../chat/mensagem');
  const m = await MensagemPainel.findOne({ _id: id, ponteId, ...recente() }).lean();
  if (!m || !['editar', 'apagar', 'banir'].includes(acao)) throw new ErroPainel(404, 'Mensagem indisponível');
  if (ocupadas.has(id)) throw new ErroPainel(409, 'Moderação em andamento');
  const motivo = String(corpo.motivo || '').trim().slice(0, 200);
  if (!motivo) throw new ErroPainel(400, 'Informe o motivo.');
  ocupadas.add(id);
  try {
    const origem = await Mensagem.findOne({ grupoId: id, msgId: id, ponteId, autorId: m.usuario.id, plataforma: m.plataforma }).lean();
    if (!origem) throw new ErroPainel(404, 'A mensagem já foi removida.');
    await Auditoria.create({
      privado: true, guildId: origem.guildId, plataforma: m.plataforma, userId: usuario.id,
      userNome: usuario.nome, userPlataforma: usuario.plataforma, campo: 'moderacao:' + acao,
      para: { mensagem: id, autor: origem.autorId, motivo }
    });
    if (acao === 'banir') {
      await require('./equipe').bloquear(usuario, { tipo: 'usuario', id: origem.autorId, motivo }, m);
      return { resultado: 'Usuário bloqueado no Global.' };
    }
    const msg = await obterPlataforma(m.plataforma).buscarMensagem(origem.canalId, id);
    if (String(msg.author.id) !== origem.autorId || msg.author.bot) throw new ErroPainel(409, 'Autor inválido');
    if (acao === 'apagar') {
      await msg.delete();
      await apagarCopiasDoGrupo(id);
      const pendente = await Mensagem.exists({ grupoId: id, msgId: { $ne: id } });
      return { resultado: pendente ? 'Original removida. Há cópias pendentes.' : 'Mensagem removida.' };
    }
    if (typeof corpo.texto !== 'string' || !corpo.texto.trim() || corpo.texto.length > 1500 || /@everyone|@here|<[@#]/i.test(corpo.texto)) {
      throw new ErroPainel(400, 'Use até 1.500 caracteres, sem menções.');
    }
    const texto = '[Editada pela moderação] ' + corpo.texto.trim();
    const analise = analisarConteudo(texto);
    const ponte = ponteId && await require('../pontes').pontePorCodigo(ponteId);
    if (ponteId ? (!ponte || require('../filtros/regras').filtrarPonte(analise, ponte, origem.guildId, usuario.nome, 'saida')) : motivoFiltroGuild(analise, await configDaGuild(origem.guildId))) throw new ErroPainel(400, 'Texto bloqueado pelos filtros.');
    const copias = await Mensagem.find({ grupoId: id, msgId: { $ne: id }, ponteId }).lean();
    const nova = Object.create(msg, { content: { value: texto }, contentBruto: { value: texto } });
    const info = await infoMensagem(msg, ponteId);
    const r = await editarCopias(id, nova, m.plataforma, ponteId, info, analise, copias);
    if (r.editadas) await atualizar(id, texto);
    return { resultado: `${r.editadas} de ${r.total} cópias editadas. O original permanece no canal de origem.` };
  } finally {
    ocupadas.delete(id);
  }
}

module.exports = { registrar, atualizar, remover, listar, moderar };
