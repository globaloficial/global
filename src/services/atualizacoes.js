const Atualizacao = require('../models/Atualizacao');
const Contador = require('../models/Contador');
const { AUTORES_ATUALIZACOES, ehDev } = require('../config');
const { API } = require('./suporte/config');
const { ErroPainel } = require('./dashboard/erros');

const TAGS = [
  { id: 'novidade', nome: 'Novidade' },
  { id: 'melhoria', nome: 'Melhoria' },
  { id: 'correcao', nome: 'Correção' },
  { id: 'plataformas', nome: 'Plataformas' },
  { id: 'pontes', nome: 'Pontes' },
  { id: 'painel', nome: 'Painel' },
  { id: 'site', nome: 'Site' },
  { id: 'seguranca', nome: 'Segurança' },
  { id: 'manutencao', nome: 'Manutenção' },
  { id: 'aviso', nome: 'Aviso' }
];

const LIMITES = {
  titulo: 100,
  descricao: 220,
  conteudo: 8000,
  imagemBytes: 2.5 * 1024 * 1024
};

function ehAutor(usuario) {
  return Boolean(usuario) && ((usuario.plataforma === 'fluxer' && ehDev(usuario.id)) || AUTORES_ATUALIZACOES.includes(`${usuario.plataforma}:${usuario.id}`));
}

function exigirAutor(usuario) {
  if (!ehAutor(usuario)) throw new ErroPainel(403, 'Sem permissão para publicar atualizações');
}

function urlDaImagem(item) {
  return item.imagemTipo ? `${API}/updates/${item.numero}/imagem?v=${item.imagemVersao}` : null;
}

function resumo(item) {
  return {
    numero: item.numero,
    titulo: item.titulo,
    descricao: item.descricao,
    tag: item.tag,
    data: item.data.getTime(),
    imagem: urlDaImagem(item)
  };
}

function completo(item) {
  return { ...resumo(item), conteudo: item.conteudo, publicado: item.publicado };
}

function texto(valor, campo, maximo, obrigatorio = false) {
  const limpo = String(valor ?? '').replace(/\r\n/g, '\n').trim();
  if (obrigatorio && !limpo) throw new ErroPainel(400, `Preencha o campo ${campo}`);
  if (limpo.length > maximo) throw new ErroPainel(400, `O campo ${campo} aceita até ${maximo} caracteres`);
  return limpo;
}

function lerData(valor) {
  const data = valor ? new Date(valor) : new Date();
  if (Number.isNaN(data.getTime())) throw new ErroPainel(400, 'Data inválida');
  return data;
}

function lerTag(valor) {
  if (!TAGS.some((tag) => tag.id === valor)) throw new ErroPainel(400, 'Tag inválida');
  return valor;
}

function lerImagem(dados) {
  if (!Buffer.isBuffer(dados) || dados.length < 24 ||
      !dados.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      dados.toString('ascii', 12, 16) !== 'IHDR') throw new ErroPainel(400, 'Envie uma imagem PNG');
  if (dados.length > LIMITES.imagemBytes) throw new ErroPainel(413, 'A imagem passa de 2,5 MB');
  return { tipo: 'image/png', dados };
}

async function proximoNumero() {
  const contador = await Contador.findOneAndUpdate({ chave: 'atualizacoes' }, { $inc: { valor: 1 } }, { upsert: true, new: true });
  return contador.valor;
}

async function listarPublicas() {
  const itens = await Atualizacao.find({ publicado: true }).select('-imagemDados -conteudo').sort({ data: -1, numero: -1 });
  return itens.map(resumo);
}

async function obterPublica(numero) {
  const item = await Atualizacao.findOne({ numero, publicado: true }).select('-imagemDados');
  return item ? completo(item) : null;
}

async function imagemPublica(numero) {
  const item = await Atualizacao.findOne({ numero, publicado: true, imagemTipo: { $ne: null } }).select('imagemTipo imagemDados');
  return item ? { tipo: item.imagemTipo, dados: item.imagemDados } : null;
}

async function listarTodas(usuario) {
  exigirAutor(usuario);
  const itens = await Atualizacao.find().select('-imagemDados').sort({ numero: -1 });
  return { atualizacoes: itens.map(completo), tags: TAGS };
}

async function criar(usuario, corpo) {
  exigirAutor(usuario);

  const imagem = corpo.imagem ? lerImagem(corpo.imagem) : null;
  const item = await Atualizacao.create({
    numero: await proximoNumero(),
    titulo: texto(corpo.titulo, 'título', LIMITES.titulo, true),
    descricao: texto(corpo.descricao, 'descrição', LIMITES.descricao, true),
    conteudo: texto(corpo.conteudo, 'conteúdo', LIMITES.conteudo),
    tag: lerTag(corpo.tag),
    data: lerData(corpo.data),
    publicado: corpo.publicado !== false,
    imagemTipo: imagem ? imagem.tipo : null,
    imagemDados: imagem ? imagem.dados : null,
    imagemVersao: imagem ? 1 : 0
  });

  return completo(item);
}

async function alterar(usuario, numero, corpo) {
  exigirAutor(usuario);

  const item = await Atualizacao.findOne({ numero });
  if (!item) throw new ErroPainel(404, 'Atualização não encontrada');

  if ('titulo' in corpo) item.titulo = texto(corpo.titulo, 'título', LIMITES.titulo, true);
  if ('descricao' in corpo) item.descricao = texto(corpo.descricao, 'descrição', LIMITES.descricao, true);
  if ('conteudo' in corpo) item.conteudo = texto(corpo.conteudo, 'conteúdo', LIMITES.conteudo);
  if ('tag' in corpo) item.tag = lerTag(corpo.tag);
  if ('data' in corpo) item.data = lerData(corpo.data);
  if ('publicado' in corpo) item.publicado = Boolean(corpo.publicado);

  if (corpo.removerImagem) {
    item.imagemTipo = null;
    item.imagemDados = null;
    item.imagemVersao += 1;
  } else if (corpo.imagem) {
    const imagem = lerImagem(corpo.imagem);
    item.imagemTipo = imagem.tipo;
    item.imagemDados = imagem.dados;
    item.imagemVersao += 1;
  }

  await item.save();
  return completo(item);
}

async function remover(usuario, numero) {
  exigirAutor(usuario);

  const resultado = await Atualizacao.deleteOne({ numero });
  if (!resultado.deletedCount) throw new ErroPainel(404, 'Atualização não encontrada');
  return { ok: true };
}

module.exports = { TAGS, LIMITES, ehAutor, listarPublicas, obterPublica, imagemPublica, listarTodas, criar, alterar, remover };
