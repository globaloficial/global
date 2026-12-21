const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Mixer, AMOSTRAS } = require('../src/services/call/audio/mixer');
const { participantes, autorizar, adicionar, novaSala } = require('../src/services/call/sala');

const a = { chave: 'discord:1', plataforma: 'discord', guildId: '1', canalId: '10', nome: 'Café' };
const b = { chave: 'fluxer:2', plataforma: 'fluxer', guildId: '2', canalId: '20', nome: 'Lua' };
const c = { chave: 'discord:3', plataforma: 'discord', guildId: '3', canalId: '30', nome: 'Órbita' };
const canais = [
  { chave: a.chave, usuarios: [{ id: '1' }] },
  { chave: b.chave, usuarios: [{ id: '2', bot: true }] },
  { chave: c.chave, usuarios: [] }
];
const amostras = n => new Int16Array(AMOSTRAS).fill(n);

test('mistura falas simultâneas sem retornar a voz local e separa o volume musical', () => {
  const mixer = new Mixer();
  mixer.configurar(canais, 75, 40);
  mixer.receber(a.chave, '1', amostras(1000));
  mixer.receber(b.chave, '2', amostras(2000));
  mixer.receber(a.chave, '2', amostras(5000));
  const recebidos = new Map();
  const falando = mixer.ciclo(1000, (k, v) => recebidos.set(k, v));
  assert.deepEqual(falando, ['discord:1/1', 'fluxer:2/2']);
  assert.deepEqual(recebidos.get(a.chave), amostras(800));
  assert.deepEqual(recebidos.get(b.chave), amostras(750));
  assert.deepEqual(recebidos.get(c.chave), amostras(Math.round(1550 / Math.sqrt(2))));
  assert.deepEqual(mixer.ciclo(1500, assert.fail), []);
});

test('recompõe blocos de 10 ms, limita atrasos e limpa voz ao pausar', () => {
  const m = new Mixer();
  m.configurar(canais, 100, 40);
  m.receber(a.chave, '1', amostras(800).subarray(0, 480));
  m.ciclo(100, assert.fail);
  m.receber(a.chave, '1', amostras(800).subarray(480));
  let saidas = 0;
  m.ciclo(120, (destino, som) => {
    assert.notEqual(destino, a.chave);
    assert.deepEqual(som, amostras(800));
    saidas++;
  });
  assert.equal(saidas, 2);
  for (let i = 0; i < 100; i++) m.receber(a.chave, '1', amostras(1000 + i));
  m.ciclo(140, (_, som) => assert.equal(som[0], 1094));
  m.configurar([], 0, 0);
  m.receber(a.chave, '1', amostras(500));
  m.configurar(canais, 100, 40);
  assert.deepEqual(m.ciclo(160, assert.fail), []);
});

test('somente participantes autorizados e o bot de música escolhido entram no áudio', () => {
  const sala = novaSala({ id: '1', plataforma: 'discord' });
  adicionar(sala, a);
  adicionar(sala, b);
  const listar = s => new Map(s === a ? [
    ['1', { membro: { username: 'Ana' } }],
    ['3', { membro: { username: 'Bia' }, mudo: true }]
  ] : [['2', { membro: { username: 'Música', bot: true } }]]);
  const ler = () => participantes(sala, new Set(['discord:1/1']), listar);
  assert.equal(ler().servidores[0].participantes[0].nome, 'Ouvinte');
  assert.equal(ler().servidores[1].participantes.length, 0);
  autorizar(sala, 'discord:1/1', true);
  autorizar(sala, 'discord:1/3', true);
  sala.botMusica = 'fluxer:2/2';
  assert.deepEqual(ler().canais[0].usuarios, [{ id: '1', bot: false }]);
  assert.equal(ler().servidores[0].participantes[0].falando, true);
  assert.equal(ler().canais[1].usuarios[0].bot, true);
  autorizar(sala, 'discord:1/1', false);
  assert.equal(ler().canais[0].usuarios.length, 0);
  adicionar(sala, c);
  assert.deepEqual(sala.permissoes, []);
  assert.equal(sala.botMusica, null);
});

test('não aceita o mesmo servidor, bloqueados nem um sexto destino', () => {
  const sala = novaSala({});
  sala.bloqueados.push(b.chave);
  adicionar(sala, a);
  assert.throws(() => adicionar(sala, a), /conectado/);
  assert.throws(() => adicionar(sala, b), /bloqueado/);
  for (let i = 3; i <= 6; i++) adicionar(sala, { chave: 'fluxer:' + i });
  assert.throws(() => adicionar(sala, c), /cinco/);
});

test('ciclo de voz transfere dados Opus reais, sem gravar áudio', () => {
  const Opus = require('opusscript');
  const codec = new Opus(48000, 1, Opus.Application.AUDIO);
  const mixer = new Mixer();
  mixer.configurar(canais, 100, 40);
  const tom = Int16Array.from(amostras(0), (_, i) => Math.round(12000 * Math.sin(i * Math.PI / 48)));
  const comprimido = codec.encode(Buffer.from(tom.buffer), AMOSTRAS);
  const pcm = codec.decode(comprimido);
  mixer.receber(a.chave, '1', new Int16Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 2));
  const pacotes = [];
  mixer.ciclo(2000, (destino, frame) => {
    pacotes.push([destino, codec.encode(Buffer.from(frame.buffer), AMOSTRAS)]);
  });
  codec.delete();
  assert.deepEqual(pacotes.map(([destino]) => destino), [b.chave, c.chave]);
  assert.ok(pacotes.every(([, dados]) => dados.length > 10));
});
