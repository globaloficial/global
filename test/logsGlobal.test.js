const test = require('node:test');
const assert = require('node:assert/strict');

process.env.LOGS_WEBHOOK_URL = 'https://exemplo.test/api/webhooks/1/token';

const enviados = [];
global.fetch = async (url, opcoes) => {
  enviados.push({ url, corpo: JSON.parse(opcoes.body) });
  return { ok: true, status: 200 };
};

const logs = require('../src/services/logsGlobal');

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function mensagem(extra = {}) {
  return {
    id: 'm1',
    plataforma: 'discord',
    content: 'olá mundo',
    guildId: 'g1',
    guild: { id: 'g1', name: 'Servidor X' },
    channel: { id: 'c1' },
    author: { id: 'u1', username: 'ana', displayAvatarURL: () => 'https://cdn.test/a.png' },
    ...extra
  };
}

test('comando envia embed com título #, campos e miniatura', async () => {
  enviados.length = 0;
  logs.logComando(mensagem(), 'ping', ['a']);
  await esperar(50);
  assert.equal(enviados.length, 1);
  const { corpo } = enviados[0];
  assert.equal(corpo.username, 'Logs do Global');
  const embed = corpo.embeds[0];
  assert.match(embed.description, /^# Comando Executado/);
  assert.equal(embed.color, logs.CORES.comando);
  assert.equal(embed.thumbnail.url, 'https://cdn.test/a.png');
  const nomes = embed.fields.map((f) => f.name);
  assert.ok(nomes.includes('Plataforma') && nomes.includes('Comando'));
  assert.equal(embed.fields.find((f) => f.name === 'Plataforma').value, 'Discord');
  assert.match(embed.fields.find((f) => f.name === 'Comando').value, /g\.ping a/);
});

test('mensagem apagada usa o conteúdo guardado e não repete', async () => {
  enviados.length = 0;
  logs.lembrarMensagem(mensagem());
  logs.logMensagemApagada('m1');
  logs.logMensagemApagada('m1');
  await esperar(500);
  assert.equal(enviados.length, 1);
  assert.match(enviados[0].corpo.embeds[0].description, /^# Mensagem Apagada/);
  assert.match(enviados[0].corpo.embeds[0].fields.find((f) => f.name === 'Mensagem').value, /olá mundo/);
});

test('mensagem não enviada não gera log de exclusão', async () => {
  enviados.length = 0;
  logs.lembrarMensagem(mensagem({ id: 'm2' }));
  logs.logMensagemNaoEnviada(mensagem({ id: 'm2' }), 'Cooldown');
  logs.logMensagemApagada('m2');
  await esperar(500);
  assert.equal(enviados.length, 1);
  assert.match(enviados[0].corpo.embeds[0].description, /^# Mensagem Não Enviada/);
});

test('cada tipo tem cor diferente', () => {
  assert.equal(new Set(Object.values(logs.CORES)).size, Object.keys(logs.CORES).length);
});
