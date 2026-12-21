const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Mixer, AMOSTRAS } = require('../src/services/call/audio/mixer');
const { participantes, adicionar, novaSala } = require('../src/services/call/sala');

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

test('bots entram automaticamente e a preferência de voz acompanha a conta na mesma plataforma', async t => {
  const Registro = require('../src/models/AutorizacaoVoz');
  const { permitir, revogar } = require('../src/services/call/autorizacoes');
  t.mock.method(Registro, 'updateOne', async () => ({}));
  t.mock.method(Registro, 'deleteOne', async () => ({}));
  const autor = { plataforma: 'discord', id: '1', mensagemId: '10' };
  const sala = novaSala({});
  adicionar(sala, a);
  adicionar(sala, b);
  const listar = s => new Map([
    ['1', { membro: { username: 'Ana' }, mudo: s === c }],
    ['2', { membro: { username: 'Rádio', bot: true } }],
    ['3', { membro: { username: 'Piano', bot: true } }]
  ]);
  const ler = () => participantes(sala, new Set(['discord:1/1']), listar);
  assert.equal(ler().servidores[0].participantes[0].nome, 'Ouvinte');
  assert.deepEqual(ler().canais[1].usuarios.map(u => u.id), ['2', '3']);
  await permitir(autor);
  adicionar(sala, c);
  assert.equal(ler().servidores[0].participantes[0].falando, true);
  assert.equal(ler().servidores[1].participantes[0].nome, 'Ouvinte');
  assert.equal(ler().servidores[2].participantes[0].nome, 'Ana');
  sala.botsAtivos = false;
  assert.deepEqual(ler().canais.flatMap(canal => canal.usuarios), [{ id: '1', bot: false }]);
  const outra = novaSala({});
  adicionar(outra, a);
  assert.equal(participantes(outra, new Set(), listar).servidores[0].participantes[0].nome, 'Ana');
  await revogar(autor);
  assert.equal(ler().canais[0].usuarios.length, 0);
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
