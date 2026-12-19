const mensagens = new Map();
const ocupadas = new Set();
const prazo = 10 * 60 * 1000;

function remover(id) {
  mensagens.delete(String(id));
}

function limpar() {
  for (const [id, m] of mensagens) if (Date.now() - m.em >= prazo) remover(id);
}

setInterval(limpar, 60000).unref();

function registrar(message, info) {
  const id = String(message.id);
  const autor = message.author;
  if (info.ponteId) return;
  mensagens.set(id, {
    id, em: Date.now(), plataforma: info.plataforma, texto: String(message.content || '').slice(0, 4000),
    usuario: { id: String(autor.id), nome: info.nickname, username: info.username, avatar: info.avatarUrl, criado: autor.createdTimestamp || null },
    servidor: { id: info.guildId, nome: info.nomeServidor, icone: info.iconeServidor || require('../chat/mensagem').obterIconeServidor(message.guild) }
  });
  if (mensagens.size > 100) remover(mensagens.keys().next().value);
}

function atualizar(id, texto) {
  const m = mensagens.get(id);
  if (m) m.texto = String(texto || '').slice(0, 4000);
}

function listar() {
  limpar();
  return [...mensagens.values()].reverse();
}

async function moderar(usuario, id, acao, corpo) {
  const { ErroPainel } = require('./erros');
  if (!usuario.equipe) throw new ErroPainel(403, 'Área restrita');
  const Mensagem = require('../../models/MensagemGlobal');
  const Auditoria = require('../../models/AlteracaoPainel');
  const { obterPlataforma } = require('../../plataformas');
  const { editarCopias, apagarCopiasDoGrupo } = require('../chat/sincronizacao');
  const { analisarConteudo, configDaGuild, motivoFiltroGuild } = require('../filtros/moderacao');
  const { infoMensagem } = require('../chat/mensagem');
  limpar();
  const m = mensagens.get(id);
  if (!m || !['editar', 'apagar', 'banir'].includes(acao)) throw new ErroPainel(404, 'Mensagem indisponível');
  if (ocupadas.has(id)) throw new ErroPainel(409, 'Moderação em andamento');
  const motivo = String(corpo.motivo || '').trim().slice(0, 200);
  if (!motivo) throw new ErroPainel(400, 'Informe o motivo.');
  ocupadas.add(id);
  try {
    const origem = await Mensagem.findOne({ grupoId: id, msgId: id, ponteId: null, autorId: m.usuario.id, plataforma: m.plataforma }).lean();
    if (!origem) throw new ErroPainel(404, 'A mensagem já foi removida.');
    await Auditoria.create({
      privado: true, guildId: origem.guildId, plataforma: m.plataforma, userId: usuario.id,
      userNome: usuario.nome, userPlataforma: usuario.plataforma, campo: 'moderacao:' + acao,
      para: { mensagem: id, autor: origem.autorId, motivo }
    });
    if (acao === 'banir') {
      await require('./equipe').bloquear(usuario, { tipo: 'usuario', id: origem.autorId, motivo });
      return { resultado: 'Usuário bloqueado no Global.' };
    }
    const msg = await obterPlataforma(m.plataforma).buscarMensagem(origem.canalId, id);
    if (String(msg.author.id) !== origem.autorId || msg.author.bot) throw new ErroPainel(409, 'Autor inválido');
    if (acao === 'apagar') {
      await msg.delete();
      await apagarCopiasDoGrupo(id);
      remover(id);
      const pendente = await Mensagem.exists({ grupoId: id, msgId: { $ne: id } });
      return { resultado: pendente ? 'Original removida. Há cópias pendentes.' : 'Mensagem removida.' };
    }
    if (typeof corpo.texto !== 'string' || !corpo.texto.trim() || corpo.texto.length > 1500 || /@everyone|@here|<[@#]/i.test(corpo.texto)) {
      throw new ErroPainel(400, 'Use até 1.500 caracteres, sem menções.');
    }
    const texto = '[Editada pela moderação] ' + corpo.texto.trim();
    const analise = analisarConteudo(texto);
    if (motivoFiltroGuild(analise, await configDaGuild(origem.guildId))) throw new ErroPainel(400, 'Texto bloqueado pelos filtros.');
    const copias = await Mensagem.find({ grupoId: id, msgId: { $ne: id }, ponteId: null }).lean();
    const nova = Object.create(msg, { content: { value: texto }, contentBruto: { value: texto } });
    const info = await infoMensagem(msg);
    const r = await editarCopias(id, nova, m.plataforma, null, info, analise, copias);
    if (r.editadas) atualizar(id, texto);
    return { resultado: `${r.editadas} de ${r.total} cópias editadas. O original permanece no canal de origem.` };
  } finally {
    ocupadas.delete(id);
  }
}

module.exports = { registrar, atualizar, remover, listar, moderar };
