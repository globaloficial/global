const api = require('./api');
const { contarComunidades, textoComunidades } = require('../../services/comunidades');
const { log, errMsg } = require('../../util/logger');

let timer;
let indice = 0;
const textos = [
  () => 'Globalmente conversando',
  async () => textoComunidades((await contarComunidades()).stoat, ' no Stoat'),
  async () => textoComunidades((await contarComunidades()).total, ' no total'),
  () => '@global | g.ajuda'
];

async function atualizar() {
  try {
    const text = await textos[indice]();
    await api.requisitar('PATCH', '/users/@me', { corpo: { status: { text, presence: 'Online' } } });
    indice = (indice + 1) % textos.length;
  } catch (e) {
    log.warn('STOAT', 'Falha ao atualizar status ' + errMsg(e));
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
}

module.exports = { iniciar, parar, atualizar };
