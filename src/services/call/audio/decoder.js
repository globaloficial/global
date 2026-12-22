const Opus = require('opusscript');

function duracaoQuadro(config) {
  if (config < 12) return [10, 20, 40, 60][config & 3];
  if (config < 16) return config & 1 ? 20 : 10;
  return 2.5 * (1 << (config & 3));
}

function separarQuadros(pacote, codigo, quantidade) {
  let inicio = codigo === 3 ? 2 : 1;
  let fim = pacote.length;
  if (codigo === 3 && (pacote[1] & 64)) {
    let tamanho;
    do {
      if (inicio >= fim) throw new Error('Preenchimento Opus inválido');
      tamanho = pacote[inicio++];
      fim -= tamanho === 255 ? 254 : tamanho;
    } while (tamanho === 255);
  }

  const tamanhos = [];
  if (codigo === 2 || (codigo === 3 && (pacote[1] & 128))) {
    let usados = 0;
    for (let i = 1; i < quantidade; i++) {
      if (inicio >= fim) throw new Error('Tamanho de quadro Opus ausente');
      let n = pacote[inicio++];
      if (n >= 252) {
        if (inicio >= fim) throw new Error('Tamanho de quadro Opus incompleto');
        n += 4 * pacote[inicio++];
      }
      tamanhos.push(n);
      usados += n;
    }
    tamanhos.push(fim - inicio - usados);
  } else {
    const n = (fim - inicio) / quantidade;
    if (!Number.isInteger(n)) throw new Error('Quadros Opus de tamanho desigual');
    for (let i = 0; i < quantidade; i++) tamanhos.push(n);
  }

  return tamanhos.map(n => {
    if (n < 0 || n > 1275 || inicio + n > fim) throw new Error('Quadro Opus inválido');
    const quadro = Buffer.allocUnsafe(n + 1);
    quadro[0] = pacote[0] & 0xfc;
    quadro.set(pacote.subarray(inicio, inicio + n), 1);
    inicio += n;
    return quadro;
  });
}

class DecoderDiscord extends Opus {
  constructor(bot) {
    super(48000, 1, bot ? Opus.Application.AUDIO : Opus.Application.VOIP);
  }

  decode(pacote) {
    const codigo = pacote[0] & 3;
    const quantidade = codigo === 3 ? pacote[1] & 63 : codigo === 0 ? 1 : 2;
    const duracao = quantidade * duracaoQuadro(pacote[0] >> 3);
    if (!pacote.length || !quantidade || duracao > 120) throw new Error('Duração Opus inválida');
    if (duracao <= 60) return super.decode(pacote);
    const quadros = separarQuadros(pacote, codigo, quantidade);
    return Buffer.concat(quadros.map(quadro => super.decode(quadro)));
  }
}

module.exports = { DecoderDiscord };
