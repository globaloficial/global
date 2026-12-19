const { log } = require('../util/logger');

const contadores = new Map();
let cpu = process.cpuUsage();
let inicio = performance.now();

function contar(nome, valor = 1) {
  contadores.set(nome, (contadores.get(nome) || 0) + valor);
}

function medir(nome, desde) {
  contar(nome);
  contar(nome + 'Ms', Math.round(performance.now() - desde));
}

function registrar() {
  const agora = performance.now();
  const uso = process.cpuUsage();
  const tempo = uso.user + uso.system - cpu.user - cpu.system;
  const memoria = Math.round(process.memoryUsage().rss / 1048576);
  const percentual = (tempo / (agora - inicio) / 10).toFixed(1);
  cpu = uso;
  inicio = agora;
  if (!contadores.size) return;
  const resumo = Array.from(contadores, ([nome, valor]) => nome + '=' + valor).join(' ');
  contadores.clear();
  log.info('DESEMPENHO', `RAM=${memoria}MB CPU=${percentual}% ${resumo}`);
}

setInterval(registrar, 60000).unref();

module.exports = { contar, medir };
