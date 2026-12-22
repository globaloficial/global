const { test } = require('node:test');
const assert = require('node:assert/strict');
const Opus = require('opusscript');
const { DecoderDiscord } = require('../src/services/call/audio/decoder');
const { RecepcaoMusical, metricasDiscord } = require('../src/services/call/audio/recepcao');

function acordes(t) {
  const encoder = new Opus(48000, 2, Opus.Application.AUDIO);
  t.after(() => encoder.delete());
  encoder.setBitrate(96000);
  return Array.from({ length: 6 }, (_, bloco) => {
    const audio = Int16Array.from({ length: 1920 }, (_, i) => {
      const tempo = (bloco * 960 + (i >> 1)) / 48000;
      return Math.round(10000 * Math.sin(2 * Math.PI * (i % 2 ? 440 : 554) * tempo));
    });
    const pacote = encoder.encode(Buffer.from(audio.buffer), 960);
    assert.equal(pacote[0], 0xfc);
    return pacote;
  });
}

function agrupar(quadros) {
  const tamanhos = quadros.slice(0, -1).flatMap(q => {
    const n = q.length - 1;
    if (n < 252) return [n];
    const primeiro = 252 + n % 4;
    return [primeiro, (n - primeiro) / 4];
  });
  const cabecalho = Buffer.from([0xff, 128 + quadros.length, ...tamanhos]);
  return Buffer.concat([cabecalho, ...quadros.map(q => q.subarray(1))]);
}

test('preserva todas as amostras de pacotes Opus de 80, 100 e 120 ms', t => {
  const quadros = acordes(t);
  const referencia = new Opus(48000, 1, Opus.Application.AUDIO);
  const decoder = new DecoderDiscord(true);
  t.after(() => { referencia.delete(); decoder.delete(); });
  for (const n of [4, 5, 6]) {
    const partes = quadros.slice(0, n);
    const esperado = Buffer.concat(partes.map(q => referencia.decode(q)));
    assert.deepEqual(decoder.decode(agrupar(partes)), esperado);
  }
});

test('desconta preenchimento de múltiplos bytes em pacotes de tamanho constante', t => {
  const decoder = new DecoderDiscord(true);
  t.after(() => decoder.delete());
  const quadro = acordes(t)[0].subarray(1);
  const pacote = Buffer.concat([Buffer.from([0xff, 0x46, 255, 6]), ...Array(6).fill(quadro), Buffer.alloc(260)]);
  assert.equal(decoder.decode(pacote).length, 5760 * 2);
});

test('209 pacotes de 120 ms entregam 25,08 s originais sem esticar nem repetir trechos', t => {
  const decoder = new DecoderDiscord(true);
  const metricas = metricasDiscord();
  const pacote = agrupar(acordes(t));
  const entregues = [];
  const entrada = new RecepcaoMusical(decoder, pcm => entregues.push(pcm.length), metricas);
  t.after(() => { entrada.limpar(); decoder.delete(); });
  for (let i = 0; i < 209; i++) {
    entrada.receber(pacote, { ssrc: 1, sequencia: i, tempo: i * 5760 }, i * 120);
  }
  assert.deepEqual(entregues, Array(209).fill(5760));
  assert.equal(metricas.amostras / 48, 25080);
  assert.equal(metricas.compensadas, 0);
  assert.equal(metricas.cadencia, 0);
  assert.equal(metricas.erros, 0);
});

test('rejeita pacotes incompletos e durações impossíveis antes de decodificar', t => {
  const decoder = new DecoderDiscord(true);
  t.after(() => decoder.delete());
  for (const bytes of [[], [0xff], [0xff, 7], [0xff, 0x46, 255], [0xff, 0x86, 253], [0xff, 6, 1]]) {
    assert.throws(() => decoder.decode(Buffer.from(bytes)), /Opus/);
  }
});
