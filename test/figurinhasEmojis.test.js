const H = require('./harness/falsos');
H.instalarApi(H.criarApi());
const test = require('node:test');
const assert = require('node:assert/strict');
const { urlDaFigurinha, prepararAnexos } = require('../src/services/chat/anexos');
const { montarPayloadWebhook } = require('../src/services/chat/mensagem');

test('figurinha do Discord pede tamanho pequeno ao CDN', () => {
  assert.equal(urlDaFigurinha('https://cdn.discordapp.com/stickers/123.png'), 'https://cdn.discordapp.com/stickers/123.png?size=160');
  assert.equal(urlDaFigurinha('https://fluxerusercontent.com/stickers/1.png'), 'https://fluxerusercontent.com/stickers/1.png');
});

test('emojis personalizados viram arquivos pequenos', async () => {
  const pedidos = [];
  const original = global.fetch;
  global.fetch = async (url) => {
    pedidos.push(String(url));
    return { ok: true, headers: { get: () => null }, arrayBuffer: async () => new Uint8Array([1, 2]).buffer };
  };
  try {
    const anexos = await prepararAnexos({ plataforma: 'fluxer', content: 'oi <:feliz:111> <a:danca:222> <:feliz:111>', attachments: [], stickers: [] });
    assert.deepEqual(anexos.emojis.map((e) => e.name), ['feliz.png', 'danca.gif']);
    assert.ok(pedidos.every((p) => p.includes('size=48')));
    const info = { nickname: 'a', username: 'a', ocultarServidor: true, ocultarPerfil: true };
    const entre = montarPayloadWebhook({ content: 'x' }, info, anexos, { rotulo: 'Fluxer' });
    assert.equal(entre.files.length, 2);
    const mesma = montarPayloadWebhook({ content: 'x' }, info, anexos, {});
    assert.equal(mesma.files, undefined);
  } finally {
    global.fetch = original;
  }
});
