const { contar, medir } = require('./desempenho');

function criarCache(limite, nome = 'imagens') {
  const dados = new Map();
  const pendentes = new Map();
  let tamanho = 0;

  function remover(chave) {
    tamanho -= dados.get(chave).peso;
    dados.delete(chave);
  }

  return function obter(chave, validade, gerar) {
    const entrada = dados.get(chave);
    if (entrada && entrada.expira > Date.now()) {
      dados.delete(chave);
      dados.set(chave, entrada);
      contar('cache.' + nome);
      return Promise.resolve(entrada.valor);
    }
    if (entrada) remover(chave);
    if (pendentes.has(chave)) {
      contar('agrupadas');
      return pendentes.get(chave);
    }
    const tarefa = Promise.resolve().then(() => gerar()).then((valor) => {
      if (!valor || !validade) return valor;
      const peso = (valor.byteLength ?? valor.width * valor.height * 4) + chave.length * 2;
      if (!Number.isFinite(peso) || peso > limite) return valor;
      while (tamanho + peso > limite || dados.size >= 256) remover(dados.keys().next().value);
      dados.set(chave, { valor, peso, expira: Date.now() + validade });
      tamanho += peso;
      return valor;
    }).finally(() => pendentes.delete(chave));
    pendentes.set(chave, tarefa);
    return tarefa;
  };
}

const imagens = criarCache(24 * 1024 * 1024);
const fotos = criarCache(8 * 1024 * 1024, 'fotos');
const fila = [];
let ativas = 0;

function processar() {
  if (ativas >= 2 || !fila.length) return;
  const { tipo, gerar, resolver, rejeitar } = fila.shift();
  ativas++;
  const inicio = performance.now();
  Promise.resolve().then(() => gerar()).then(resolver, rejeitar).finally(() => {
    medir('render.' + tipo, inicio);
    ativas--;
    setImmediate(processar);
  });
}

function imagem(tipo, dados, validade, gerar) {
  const chave = JSON.stringify([tipo, dados]);
  return imagens(chave, validade, () => new Promise((resolver, rejeitar) => {
    if (fila.length >= 12) {
      contar('filaCheia');
      rejeitar(new Error('Fila de imagens cheia'));
      return;
    }
    fila.push({ tipo, gerar, resolver, rejeitar });
    setImmediate(processar);
  }));
}

module.exports = { criarCache, fotos, imagem };
