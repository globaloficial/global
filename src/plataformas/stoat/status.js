const api = require('./api');
const dados = require('./dados');
const { contarComunidades, textoComunidades } = require('../../services/comunidades');
const { log, errMsg } = require('../../util/logger');

let timer;
let emCurso = false;
let confirmado = false;
let proximaTentativa = 0;
let indice = 0;
const textos = [
  () => 'Globalmente conversando',
  async () => textoComunidades((await contarComunidades()).stoat, ' no Stoat'),
  async () => textoComunidades((await contarComunidades()).total, ' no total'),
  () => '@global | g.ajuda'
];

async function atualizar() {
  const id = dados.meuId();
  if (!id || emCurso || Date.now() < proximaTentativa) return;
  emCurso = true;
  try {
    const texto = textos[indice];
    indice = (indice + 1) % textos.length;
    const text = await texto();
    const usuario = await api.requisitar('PATCH', '/users/' + id, { corpo: { status: { text, presence: 'Online' } } });
    if (usuario?._id !== id || usuario.status?.text !== text) {
      throw new Error('A API não confirmou o texto da presença');
    }
    dados.definirEu(usuario);
    if (!confirmado) {
      log.ok('STOAT', 'Status confirmado pela API. Rotação a cada 30 segundos.');
      confirmado = true;
    }
  } catch (e) {
    if (e.status === 429) proximaTentativa = Date.now() + (e.retryAfter || 30) * 1000;
    log.warn('STOAT', 'Falha ao atualizar status ' + errMsg(e));
  } finally {
    emCurso = false;
  }
}

function iniciar() {
  if (timer) return;
  atualizar();
  timer = setInterval(atualizar, 30000);
  timer.unref();
}

function parar() {
  clearInterval(timer);
  timer = null;
  confirmado = false;
  indice = 0;
  proximaTentativa = 0;
}

module.exports = { iniciar, parar, atualizar };
