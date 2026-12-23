const { randomUUID } = require('node:crypto');
const Badge = require('../models/Badge');
const { badges } = require('../util/emojis');
const { trocarEmojis } = require('../plataformas/discord/emojis');
const { ROTULO_BADGE } = require('../config');
const { ErroPainel } = require('./dashboard/erros');

const azuis = ['developer', 'staff', 'verified'];
const brancas = ['contributor', 'partner', 'active', 'otobank'];
const originais = [...azuis, ...brancas];
const indice = nome => nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
let cache;
let versao = 0;

async function carregar() {
  const registros = await Badge.find({}).lean();
  const lista = new Map(originais.map(id => [id, { id, nome: ROTULO_BADGE[id], icone: id, emojis: undefined }]));
  for (const { chave, nome, icone, versaoImagem, emojis } of registros) {
    const imagem = versaoImagem ? '/api/dash/icones/' + versaoImagem : null;
    lista.set(chave, { id: chave, nome, icone, emojis, ...(imagem && { imagem }) });
  }
  return [...lista.values()].map(b => {
    const fluxer = badges[b.icone];
    const emojis = fluxer ? { fluxer, discord: trocarEmojis(fluxer), ...b.emojis } : b.emojis;
    return { ...b, emojis, azul: azuis.includes(b.id), protegida: azuis.includes(b.id) };
  });
}

function catalogo() {
  if (!cache || cache.ate <= Date.now()) {
    const atual = { ate: Date.now() + 30000, dados: carregar() };
    cache = atual;
    atual.dados.catch(() => { if (cache === atual) cache = null; });
  }
  return cache.dados;
}

function invalidarPerfil() {
  versao++;
}

async function normalizarIcone(bytes) {
  try {
    if (!Buffer.isBuffer(bytes) || bytes.length > 256 * 1024 ||
        !bytes.subarray(0, 16).equals(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')) ||
        bytes.readUInt32BE(16) !== 128 || bytes.readUInt32BE(20) !== 128) throw new Error();
    const { createCanvas, loadImage } = require('@napi-rs/canvas');
    const imagem = await loadImage(bytes);
    const tela = createCanvas(128, 128);
    tela.getContext('2d').drawImage(imagem, 0, 0, 128, 128);
    return await tela.encode('png');
  } catch {
    throw new ErroPainel(400, 'Imagem inválida. Escolha outro ícone.');
  }
}

async function imagemBadge(versaoImagem) {
  if (!/^[0-9a-f-]{36}$/.test(versaoImagem)) return null;
  const doc = await Badge.findOne({ versaoImagem }).select('+imagem').lean();
  if (!doc?.imagem) return null;
  return Buffer.isBuffer(doc.imagem) ? doc.imagem : Buffer.from(doc.imagem.buffer);
}

function validarEmojis(entrada) {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) throw new ErroPainel(400, 'Confira os emojis.');
  const emojis = {};
  for (const rede of ['discord', 'fluxer', 'stoat']) {
    const valor = entrada[rede];
    if (valor === '' || valor == null) continue;
    const formato = rede === 'stoat' ? /^:[0-9A-HJKMNP-TV-Z]{26}:$/ : /^<a?:[a-zA-Z0-9_]{2,32}:\d{15,25}>$/;
    if (typeof valor !== 'string' || !formato.test(valor)) throw new ErroPainel(400, 'Emoji inválido para ' + rede + '.');
    emojis[rede] = valor;
  }
  return emojis;
}

async function salvar(chave, dados) {
  const lista = await catalogo();
  if (chave && !lista.some(b => b.id === chave)) throw new ErroPainel(404, 'Badge não encontrada.');
  const nome = typeof dados.nome === 'string' ? dados.nome.trim().replace(/ +/g, ' ') : '';
  if (!/^[\p{L}\d][\p{L}\d -]{1,23}$/u.test(nome)) {
    throw new ErroPainel(400, 'Use de 2 a 24 letras, números, espaços ou hífens.');
  }
  const icones = azuis.includes(chave) ? azuis : brancas;
  const personalizado = dados.icone === 'personalizado';
  const anterior = lista.find(b => b.id === chave);
  if (personalizado && !dados.imagem && !anterior?.imagem) throw new ErroPainel(400, 'Escolha uma imagem.');
  if (!personalizado && !icones.includes(dados.icone)) throw new ErroPainel(400, 'Escolha um ícone da categoria.');
  const normalizado = indice(nome);
  const conflito = () => new ErroPainel(409, 'Já existe uma badge com esse nome.');
  if ((normalizado === 'dev' && chave !== 'developer') || lista.some(b => b.id !== chave && indice(b.nome) === normalizado) ||
      originais.some(id => id !== chave && [id, indice(ROTULO_BADGE[id])].includes(normalizado))) throw conflito();
  const id = chave || randomUUID();
  const campos = { nome, indice: normalizado, icone: dados.icone };
  if (personalizado && dados.imagem) {
    campos.imagem = await normalizarIcone(dados.imagem);
    campos.versaoImagem = randomUUID();
  }
  if (dados.emojis !== undefined) {
    campos.emojis = validarEmojis(dados.emojis);
  }
  const remover = personalizado ? {} : { $unset: { imagem: 1, versaoImagem: 1 } };
  try {
    await Badge.updateOne({ chave: id }, { $set: campos, ...remover }, { upsert: true });
  } catch (e) {
    if (e.code === 11000) throw conflito();
    throw e;
  }
  cache = null;
  invalidarPerfil();
  return id;
}

module.exports = { validarEmojis, azuis, brancas, originais, catalogo, salvar, imagemBadge, invalidarPerfil, versaoPerfil: () => versao };
