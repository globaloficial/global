const { randomUUID } = require('node:crypto');
const Badge = require('../models/Badge');
const { ROTULO_BADGE } = require('../config');
const { ErroPainel } = require('./dashboard/erros');

const azuis = ['developer', 'staff', 'verified'];
const brancas = ['contributor', 'partner', 'active', 'otobank'];
const originais = [...azuis, ...brancas];
const protegidas = ['developer', 'staff'];
const indice = nome => nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
let cache;
let versao = 0;

async function carregar() {
  const registros = await Badge.find({}).lean();
  const lista = new Map(originais.map(id => [id, { id, nome: ROTULO_BADGE[id], icone: id }]));
  for (const { chave, nome, icone } of registros) lista.set(chave, { id: chave, nome, icone });
  return [...lista.values()].map(b => ({
    ...b, azul: azuis.includes(b.id), protegida: protegidas.includes(b.id)
  }));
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

async function salvar(chave, dados) {
  const lista = await catalogo();
  if (chave && !lista.some(b => b.id === chave)) throw new ErroPainel(404, 'Badge não encontrada.');
  const nome = typeof dados.nome === 'string' ? dados.nome.trim().replace(/ +/g, ' ') : '';
  if (!/^[\p{L}\d][\p{L}\d -]{1,23}$/u.test(nome)) {
    throw new ErroPainel(400, 'Use de 2 a 24 letras, números, espaços ou hífens.');
  }
  const icones = azuis.includes(chave) ? azuis : brancas;
  if (!icones.includes(dados.icone)) throw new ErroPainel(400, 'Escolha um ícone da categoria.');
  const normalizado = indice(nome);
  const conflito = () => new ErroPainel(409, 'Já existe uma badge com esse nome.');
  if (lista.some(b => b.id !== chave && indice(b.nome) === normalizado) ||
      originais.some(id => id !== chave && [id, indice(ROTULO_BADGE[id])].includes(normalizado))) throw conflito();
  const id = chave || randomUUID();
  try {
    await Badge.updateOne({ chave: id }, { $set: { nome, indice: normalizado, icone: dados.icone } }, { upsert: true });
  } catch (e) {
    if (e.code === 11000) throw conflito();
    throw e;
  }
  cache = null;
  invalidarPerfil();
  return id;
}

module.exports = { azuis, brancas, originais, catalogo, salvar, invalidarPerfil, versaoPerfil: () => versao };
