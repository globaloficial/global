const test = require('node:test');
const assert = require('node:assert/strict');
const { criarLimite } = require('../src/services/limitesComandos');
const { criarCache, imagem } = require('../src/services/imagens');
const { reagir } = require('../src/services/controlePainel');
const { criarFila } = require('../src/services/entrega/fila');

test('cooldown avisa uma vez, libera ao expirar e limita o servidor', () => {
  const limitar = criarLimite();
  const msg = { author: { id: '1' }, guildId: 'g' };
  assert.equal(limitar(msg, 'config', 0), null);
  assert.match(limitar(msg, 'config', 1), /10s/);
  assert.equal(limitar(msg, 'config', 9999), '');
  assert.equal(limitar(msg, 'config', 10000), null);
  for (let i = 2; i <= 10; i++) {
    assert.equal(limitar({ ...msg, author: { id: i } }, 'perfil', 10001), null);
  }
  assert.match(limitar(msg, 'ajuda', 10002), /10s/);
  assert.equal(limitar(msg, 'ponte', 10003), '');
  assert.equal(limitar({ ...msg, plataforma: 'discord' }, 'config', 10004), null);
  assert.equal(limitar(msg, 'desconectar', 10005), null);
});

test('cache expira, respeita o orçamento e não retém falhas', async t => {
  let tempo = Date.now();
  t.mock.method(Date, 'now', () => tempo);
  const obter = criarCache(10);
  const criar = () => Buffer.alloc(4);
  const a = await obter('a', 10, criar);
  assert.equal(await obter('a', 10, criar), a);
  await obter('b', 10, criar);
  assert.notEqual(await obter('a', 10, criar), a);
  tempo += 10;
  await assert.rejects(obter('a', 10, () => { throw new Error('erro'); }));
  assert.deepEqual(await obter('a', 10, criar), criar());
});

test('renderizações idênticas compartilham o trabalho e a fila processa duas por vez', async () => {
  let chamadas = 0;
  let pico = 0;
  let ativas = 0;
  const gerar = async () => {
    chamadas++;
    pico = Math.max(pico, ++ativas);
    await new Promise(resolve => setImmediate(resolve));
    ativas--;
    return Buffer.alloc(4);
  };
  await Promise.all(Array.from({ length: 50 }, () => imagem('config', 'igual', 10000, gerar)));
  assert.equal(chamadas, 1);
  const lote = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => imagem('config', i, 1, gerar)));
  assert.equal(pico, 2);
  assert.ok(lote.some(r => r.status === 'rejected'));
  assert.equal(ativas, 0);
});

test('o chat passa à frente das reações e só o emoji limitado é repetido', async () => {
  const fila = criarFila({ concorrencia: 1 });
  const ordem = [];
  await Promise.all([
    fila.enfileirar('c', async () => ordem.push('emoji'), { prioridade: 'baixa' }),
    fila.enfileirar('outro', async () => ordem.push('chat'))
  ]);
  assert.deepEqual(ordem, ['chat', 'emoji']);
  const chamadas = [];
  const falhas = await reagir('fluxer', 'c', 'm', ['a', 'b', 'c'], async e => {
    chamadas.push(e);
    if (chamadas.length === 2) throw Object.assign(new Error('429'), { status: 429, retry_after: 0.05 });
  });
  assert.equal(falhas, 0);
  assert.deepEqual(chamadas, ['a', 'b', 'b', 'c']);
});
