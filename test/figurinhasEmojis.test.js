const H = require('./harness/falsos');
H.instalarApi(H.criarApi());
const test = require('node:test');
const assert = require('node:assert/strict');
const { urlDaFigurinha, prepararAnexos } = require('../src/services/chat/anexos');
const { montarPayloadWebhook, montarRodape, rodapeSeparado } = require('../src/services/chat/mensagem');
const { emojisDasPontas, conteudoParaDestino } = require('../src/util/emojisMensagem');

const info = { nickname: 'a', username: 'a', ocultarServidor: true, ocultarPerfil: true };

function simularCdn() {
  const original = global.fetch;
  const pedidos = [];
  global.fetch = async (url) => {
    pedidos.push(String(url));
    return { ok: true, headers: { get: () => null }, arrayBuffer: async () => new Uint8Array([1, 2]).buffer };
  };
  return { pedidos, restaurar: () => { global.fetch = original; } };
}

test('figurinha do Discord pede tamanho pequeno ao CDN', () => {
  assert.equal(urlDaFigurinha('https://cdn.discordapp.com/stickers/123.png'), 'https://cdn.discordapp.com/stickers/123.png?size=160');
  assert.equal(urlDaFigurinha('https://fluxerusercontent.com/stickers/1.png'), 'https://fluxerusercontent.com/stickers/1.png');
});

test('separa emojis do começo e do fim, o do meio fica no texto', () => {
  const pontas = emojisDasPontas({ content: '<:a:1> <a:b:2> oi <:c:3> tudo <:d:4>' });
  assert.deepEqual(pontas.antes.map((e) => e.nome), ['a', 'b']);
  assert.deepEqual(pontas.depois.map((e) => e.nome), ['d']);
  assert.equal(conteudoParaDestino({ content: '<:a:1> <a:b:2> oi <:c:3> tudo <:d:4>' }, 'fluxer', 'discord'), 'oi :c: tudo');
});

test('mensagem do Discord usa o texto bruto para achar os emojis', () => {
  const message = { plataforma: 'discord', content: ':circuleum: KKK', contentBruto: '<:circuleum:99> KKK' };
  assert.deepEqual(emojisDasPontas(message).antes.map((e) => e.id), ['99']);
  assert.equal(conteudoParaDestino(message, 'discord', 'fluxer'), 'KKK');
  assert.equal(conteudoParaDestino(message, 'discord', 'stoat'), ':circuleum: KKK');
  assert.equal(conteudoParaDestino(message, 'discord', 'discord'), ':circuleum: KKK');
});

test('emojis do começo e do fim viram arquivos separados da mensagem', async () => {
  const cdn = simularCdn();
  try {
    const anexos = await prepararAnexos({ plataforma: 'discord', content: ':a: oi :b:', contentBruto: '<:a:1> oi <a:b:2>', attachments: [], stickers: [] });
    assert.deepEqual(anexos.emojis.antes.map((e) => e.name), ['a.png']);
    assert.deepEqual(anexos.emojis.depois.map((e) => e.name), ['b.gif']);
    assert.equal(anexos.emojis.somente, false);
    assert.ok(cdn.pedidos.every((p) => p.startsWith('https://cdn.discordapp.com/emojis/') && p.includes('size=48')));
    const comRodape = { ...info, ocultarServidor: false, nomeServidor: 'Ponte', ocultarPerfil: false, perfilUrl: 'https://x/u/1' };
    const payload = montarPayloadWebhook({ content: 'oi' }, comRodape, anexos, { rotulo: 'Discord', conteudo: 'oi' });
    assert.equal(payload.files, undefined);
    assert.equal(payload.content, 'oi');
    assert.equal(rodapeSeparado(anexos, { rotulo: 'Discord' }), true);
    assert.match(montarRodape(comRodape), /^-# Ponte · \[Ver perfil\]/);
  } finally {
    cdn.restaurar();
  }
});

test('mensagem só com emoji sai como uma única mensagem com a imagem', async () => {
  const cdn = simularCdn();
  try {
    const anexos = await prepararAnexos({ plataforma: 'fluxer', content: '<:teste:5>', attachments: [], stickers: [] });
    assert.equal(anexos.emojis.somente, true);
    const payload = montarPayloadWebhook({ content: '<:teste:5>' }, info, anexos, { rotulo: 'Fluxer', conteudo: '' });
    assert.deepEqual(payload.files.map((f) => f.name), ['teste.png']);
  } finally {
    cdn.restaurar();
  }
});
