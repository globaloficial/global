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
  const mixer = new Mixer(0);
  mixer.configurar(canais, 75, 40);
  mixer.receber(a.chave, '1', amostras(1000));
  mixer.receber(b.chave, '2', amostras(2000));
  mixer.receber(a.chave, '2', amostras(5000));
  const recebidos = new Map();
  const falando = mixer.ciclo(1000, (k, v) => recebidos.set(k, v));
  assert.deepEqual(falando, ['discord:1/1', 'fluxer:2/2']);
  assert.deepEqual(recebidos.get(a.chave), amostras(800));
  assert.deepEqual(recebidos.get(b.chave), amostras(750));
  assert.deepEqual(recebidos.get(c.chave), amostras(1550));
  assert.deepEqual(mixer.ciclo(1500, assert.fail), []);
});

test('recompõe blocos de 10 ms, limita atrasos e limpa voz ao pausar', () => {
  const m = new Mixer(0);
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

test('voz automática respeita microfones silenciados e bots desligados', () => {
  const sala = novaSala({});
  adicionar(sala, a);
  adicionar(sala, b);
  const listar = s => new Map([
    ['1', { membro: { username: 'Ana' }, mudo: s === b }],
    ['2', { membro: { username: 'Rádio', bot: true } }]
  ]);
  const ler = () => participantes(sala, new Set(['discord:1/1']), listar);
  assert.equal(ler().servidores[0].participantes[0].falando, true);
  assert.deepEqual(ler().canais[1].usuarios.map(u => u.id), ['2']);
  sala.botsAtivos = false;
  assert.deepEqual(ler().canais.flatMap(canal => canal.usuarios), [{ id: '1', bot: false }]);
});

test('mantém fala baixa e absorve pacotes que chegam em rajadas', () => {
  const m = new Mixer();
  m.configurar(canais, 100, 100);
  const sinal = [];
  for (let i = 0; i < 34; i++) {
    if (i < 30 && i % 3 === 0) for (let j = 0; j < 3; j++) m.receber(a.chave, '1', amostras(i + j + 1));
    const ativos = m.ciclo(1000 + i * 20, (destino, som) => {
      if (destino === b.chave) sinal.push(som[0]);
    });
    assert.deepEqual(ativos, []);
  }
  assert.deepEqual(sinal, Array.from({ length: 30 }, (_, i) => i + 1));
});

test('Fluxer mantém a ordem quando o envio anterior ainda está pendente', async () => {
  const { FilaAudio } = require('../src/services/call/audio/fluxer');
  const enviados = [];
  const fila = new FilaAudio(async valor => {
    await new Promise(resolve => setImmediate(resolve));
    enviados.push(valor);
  }, assert.fail);
  await Promise.all([1, 2, 3, 4].map(valor => fila.enviar(valor)));
  assert.deepEqual(enviados, [1, 2, 3, 4]);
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
  const mixer = new Mixer(0);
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

test('reproduz 15 segundos em rajadas de cinco pacotes sem perder blocos', () => {
  const mixer = new Mixer();
  mixer.configurar(canais, 100, 100);
  const blocos = [];
  for (let tick = 0; tick < 754; tick++) {
    if (tick < 750 && tick % 5 === 0) {
      for (let i = 1; i <= 5; i++) mixer.receber(a.chave, '1', amostras(tick + i));
    }
    mixer.ciclo(1000 + tick * 20, (destino, som) => {
      if (destino === b.chave) blocos.push(som[480]);
    });
  }
  assert.deepEqual(blocos, Array.from({ length: 750 }, (_, i) => i + 1));
});

test('mantém 30 segundos de música em rajadas de 12 blocos sem atrasar a fala', () => {
  const mixer = new Mixer();
  mixer.configurar(canais, 100, 100);
  const musica = [];
  const voz = [];
  for (let t = 0; t < 1600; t++) {
    if (t < 1500 && t % 12 === 0) {
      for (let j = 0; j < 12; j++) mixer.receber(b.chave, '2', amostras(1000 + t + j));
    }
    if (t < 1500) mixer.receber(a.chave, '1', amostras(4000));
    mixer.ciclo(1000 + t * 20, (destino, som) => {
      if (destino === a.chave) musica.push(som[480]);
      if (destino === b.chave && som[480]) voz.push(t);
      if (destino === c.chave && t >= 100 && t < 1504) assert.equal(som[480], 5000 + t - 100);
    });
  }
  assert.deepEqual(musica, Array.from({ length: 1500 }, (_, i) => 1000 + i));
  assert.deepEqual(voz, Array.from({ length: 1500 }, (_, i) => 4 + i));
});

test('limita picos só no destino com sobrecarga e recupera o ganho aos poucos', () => {
  const mixer = new Mixer(0);
  mixer.configurar(canais, 100, 100);
  mixer.receber(a.chave, '1', amostras(30000));
  mixer.receber(b.chave, '2', amostras(30000));
  const saidas = new Map();
  const receber = (destino, som) => saidas.set(destino, som);
  mixer.ciclo(1000, receber);
  assert.equal(saidas.get(c.chave)[0], 31000);
  assert.equal(saidas.get(b.chave)[0], 30000);
  mixer.receber(a.chave, '1', amostras(10000));
  mixer.ciclo(1020, receber);
  const som = saidas.get(c.chave);
  assert.ok(som[0] < som[959] && som[959] < 10000);
});

test('sinaliza o fim da transmissão uma única vez após o silêncio', () => {
  const mixer = new Mixer(0);
  mixer.configurar(canais, 100, 100);
  mixer.receber(a.chave, '1', amostras(1200));
  const encerrados = [];
  for (let t = 0; t < 20; t++) {
    mixer.ciclo(1000 + t * 20, () => {}, destino => encerrados.push([destino, t]));
  }
  assert.deepEqual(encerrados, [[b.chave, 11], [c.chave, 11]]);
});

test('Discord para Fluxer mantém a música contínua com atrasos variáveis de até 1,9 segundo', async () => {
  const { FilaAudio } = require('../src/services/call/audio/fluxer');
  const mixer = new Mixer();
  mixer.configurar([{ chave: a.chave, usuarios: [{ id: '2', bot: true }] }, canais[1]], 100, 100);
  const capturados = [];
  const fila = new FilaAudio(async pcm => capturados.push(pcm[480]), assert.fail);
  let proximo = 0;
  for (let t = 0; t < 3100; t++) {
    const atraso = [14, 17, 15, 18, 30, 60, 75, 95][Math.floor(t / 250) % 8];
    if (t < 3000 && (t % 250 < 100 || t % 250 >= 100 + atraso)) {
      while (proximo <= t) mixer.receber(a.chave, '2', amostras(1000 + proximo++));
    }
    let envio;
    mixer.ciclo(1000 + t * 20, (destino, pcm, musica) => {
      assert.equal(destino, b.chave);
      assert.equal(musica, true);
      envio = fila.enviar(pcm, musica);
    });
    await envio;
    assert.equal(capturados.length, t < 120 ? 0 : t - 99);
  }
  assert.deepEqual(capturados, Array.from({ length: 3000 }, (_, i) => 1000 + i));
});

test('pausa descarta a música pendente e o Fluxer envia a voz sem espera extra', async () => {
  const { FilaAudio } = require('../src/services/call/audio/fluxer');
  const enviados = [];
  const fila = new FilaAudio(async valor => enviados.push(valor), assert.fail);
  await fila.enviar(1, true);
  await fila.enviar(2, true);
  fila.limpar();
  await fila.enviar(3, false);
  assert.deepEqual(enviados, [3]);
});

test('mantém cinco minutos de música com entrada 1% mais lenta sem esgotar a reserva', () => {
  const mixer = new Mixer();
  mixer.configurar(canais, 100, 100);
  const tom = Int16Array.from(amostras(0), (_, i) => Math.round(6000 * Math.sin(i * Math.PI / 48)));
  let blocos = 0;
  for (let t = 0; t < 15000; t++) {
    if (t % 100 !== 99) mixer.receber(b.chave, '2', tom);
    mixer.ciclo(1000 + t * 20, (destino, pcm) => {
      if (destino !== a.chave) return;
      assert.equal(t, 100 + blocos++);
      assert.equal(pcm[0], 0);
      assert.ok(Math.abs(pcm[24] - 6000) <= 1);
    });
  }
  assert.equal(blocos, 14900);
});

test('o Fluxer preserva a sequência de música mesmo com envio preso por um segundo', async () => {
  const { FilaAudio } = require('../src/services/call/audio/fluxer');
  const enviados = [];
  let liberar;
  const espera = new Promise(resolve => { liberar = resolve; });
  const fila = new FilaAudio(async n => {
    if (!n) await espera;
    enviados.push(n);
  }, assert.fail);
  const blocos = Array.from({ length: 61 }, (_, n) => n);
  const tarefas = blocos.map(n => fila.enviar(n, true));
  liberar();
  await Promise.all(tarefas);
  assert.deepEqual(enviados, blocos);
});

test('ajusta o ritmo da música quando só chegam cinco de cada seis blocos', () => {
  const mixer = new Mixer();
  mixer.configurar(canais, 100, 100);
  const tom = Int16Array.from(amostras(0), (_, i) => Math.round(9000 * Math.sin(i * Math.PI / 48)));
  let tocados = 0;
  for (let t = 0; t < 3000; t++) {
    if (t % 6 !== 5) mixer.receber(b.chave, '2', tom);
    mixer.ciclo(1000 + t * 20, (destino, pcm) => {
      if (destino !== a.chave) return;
      assert.equal(t, tocados++ + 100);
      assert.equal(pcm[480], 0);
      assert.ok(pcm[504] > 8900);
    });
  }
  assert.equal(tocados, 2900);
});

test('ordena a música do Discord na virada da sequência RTP e ignora duplicatas', () => {
  const { EventEmitter } = require('node:events');
  const { CabecalhoRtp, RecepcaoMusical, metricasDiscord } = require('../src/services/call/audio/recepcao');
  const udp = new EventEmitter();
  const cabecalho = new CabecalhoRtp(new Map([[42, { userId: '2' }]]));
  const ordem = [];
  const metricas = metricasDiscord();
  const decoder = { decode: pacote => Buffer.from(amostras(pacote[0]).buffer) };
  const entrada = new RecepcaoMusical(decoder, pcm => ordem.push(pcm[0]), metricas);
  udp.on('message', pacote => {
    assert.equal(cabecalho.atual.id, '2');
    entrada.receber(pacote.subarray(12), cabecalho.atual);
  });
  cabecalho.conectar(udp);
  for (const i of [0, 2, 2, 1, 3, 1]) {
    const pacote = Buffer.alloc(13);
    pacote[0] = 128;
    pacote[1] = 120;
    pacote.writeUInt16BE((65535 + i) & 65535, 2);
    pacote.writeUInt32BE(((i - 1) * AMOSTRAS) >>> 0, 4);
    pacote.writeUInt32BE(42, 8);
    pacote[12] = i;
    udp.emit('message', pacote);
    assert.equal(cabecalho.atual, null);
  }
  cabecalho.conectar(null);
  assert.equal(udp.listenerCount('message'), 1);
  assert.deepEqual(ordem, [0, 1, 2, 3]);
  assert.equal(metricas.perdidos, 0);
  assert.equal(metricas.compensadas, 0);
});

test('compensa perdas recorrentes de pacotes Opus estéreo sem esvaziar a fila', () => {
  const Opus = require('opusscript');
  const { RecepcaoMusical, metricasDiscord } = require('../src/services/call/audio/recepcao');
  const encoder = new Opus(48000, 2, Opus.Application.AUDIO);
  const decoder = new Opus(48000, 1, Opus.Application.AUDIO);
  const mixer = new Mixer();
  mixer.configurar(canais, 100, 100);
  const metricas = metricasDiscord();
  const entrada = new RecepcaoMusical(decoder, pcm => mixer.receber(b.chave, '2', pcm), metricas);
  const tom = Int16Array.from({ length: 1920 }, (_, i) => Math.round(9000 * Math.sin((i >> 1) * Math.PI / 48)));
  const pacote = encoder.encode(Buffer.from(tom.buffer), AMOSTRAS);
  let blocos = 0;
  try {
    for (let t = 0; t < 3100; t++) {
      if (t < 3000 && t % 6 !== 4) entrada.receber(pacote, { ssrc: 1, sequencia: t, tempo: t * AMOSTRAS });
      if (t === 3000) entrada.drenar(true);
      mixer.ciclo(1000 + t * 20, (destino, pcm) => {
        if (destino !== a.chave) return;
        assert.equal(t, 100 + blocos++);
        assert.ok(pcm.some(x => Math.abs(x) > 100));
      });
    }
    assert.equal(metricas.perdidos, 500);
    assert.equal(metricas.compensadas, 500 * AMOSTRAS);
    assert.equal(metricas.erros, 0);
    assert.equal(blocos, 3000);
  } finally {
    entrada.limpar();
    encoder.delete();
    decoder.delete();
  }
});

test('o Opus avança exatamente a duração perdida de 2,5 até 60 ms', () => {
  const Opus = require('opusscript');
  const { quadroPerdido } = require('../src/services/call/audio/compensacao');
  const decoder = new Opus(48000, 1, Opus.Application.AUDIO);
  try {
    for (let n = 120; n <= 2880; n += 120) {
      assert.equal(decoder.decode(quadroPerdido(n)).length / 2, n);
    }
  } finally {
    decoder.delete();
  }
});

test('a música usa o pacote original quando ele chega dez posições atrasado', () => {
  const { RecepcaoMusical, metricasDiscord } = require('../src/services/call/audio/recepcao');
  const metricas = metricasDiscord();
  const ordem = [];
  const decoder = { decode: pacote => Buffer.from(amostras(pacote[0]).buffer) };
  const entrada = new RecepcaoMusical(decoder, pcm => ordem.push(pcm[0]), metricas);
  for (const i of [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 1]) {
    entrada.receber(Buffer.from([i]), { ssrc: 42, sequencia: i, tempo: i * AMOSTRAS });
  }
  assert.deepEqual(ordem, Array.from({ length: 12 }, (_, i) => i));
  assert.equal(metricas.compensadas, 0);
  assert.equal(metricas.perdidos, 0);
});

test('o primeiro bloco real após uma perda mantém a continuidade da nota', () => {
  const Opus = require('opusscript');
  const { RecepcaoMusical, metricasDiscord } = require('../src/services/call/audio/recepcao');
  const encoder = new Opus(48000, 2, Opus.Application.AUDIO);
  const decoder = new Opus(48000, 1, Opus.Application.AUDIO);
  const blocos = [];
  const entrada = new RecepcaoMusical(decoder, pcm => blocos.push(pcm), metricasDiscord());
  try {
    encoder.setBitrate(96000);
    for (let t = 0; t < 120; t++) {
      const tom = Int16Array.from({ length: AMOSTRAS * 2 }, (_, i) => {
        const tempo = (t * AMOSTRAS + (i >> 1)) / 48000;
        return Math.round(12000 * Math.sin(2 * Math.PI * 441 * tempo));
      });
      const pacote = encoder.encode(Buffer.from(tom.buffer), AMOSTRAS);
      if (t % 6 !== 3) entrada.receber(pacote, { ssrc: 1, sequencia: t, tempo: t * AMOSTRAS });
    }
    entrada.drenar(true);
    assert.equal(blocos.length, 120);
    for (let i = 4; i < blocos.length; i += 6) {
      assert.ok(Math.abs(blocos[i][0] - blocos[i - 1].at(-1)) < 1500);
    }
  } finally {
    entrada.limpar();
    encoder.delete();
    decoder.delete();
  }
});

test('a compensação evita quedas bruscas de volume em acordes contínuos', () => {
  const { HistoricoMusical } = require('../src/services/call/audio/compensacao');
  const historico = new HistoricoMusical();
  const acorde = Int16Array.from(amostras(0), (_, i) => {
    const fase = i * Math.PI / 480;
    return Math.round(6000 * Math.sin(4 * fase) + 5000 * Math.sin(5 * fase) + 4000 * Math.sin(6 * fase));
  });
  for (let i = 0; i < 5; i++) historico.guardar(acorde);
  const perdido = acorde.map(x => x / 8);
  const seguinte = acorde.slice();
  historico.reparar(perdido, seguinte);
  assert.deepEqual(perdido.subarray(240), acorde.subarray(240));
  assert.deepEqual(seguinte, acorde);
});

test('não insere compensação quando o relógio RTP avança em dobro mas a música chega em tempo real', () => {
  const { RecepcaoMusical, metricasDiscord } = require('../src/services/call/audio/recepcao');
  const metricas = metricasDiscord();
  const decoder = { decode: p => p };
  const recebidos = [];
  const entrada = new RecepcaoMusical(decoder, pcm => recebidos.push(pcm[0]), metricas);
  for (let i = 0; i < 200; i++) {
    entrada.receber(Buffer.from(amostras(1000 + i).buffer), { ssrc: 1, sequencia: i, tempo: i * 1920 }, 20 * i);
  }
  assert.equal(metricas.compensadas, 0);
  assert.equal(metricas.cadencia, 0);
  assert.deepEqual(recebidos, Array.from({ length: 200 }, (_, i) => 1000 + i));
});

test('30 segundos de música em um minuto de RTP contínuo preservam o tom sem acionar recuperação de perdas', () => {
  const { RecepcaoMusical, metricasDiscord } = require('../src/services/call/audio/recepcao');
  for (const tamanho of [480, 960]) {
    const mixer = new Mixer();
    mixer.configurar(canais, 100, 100);
    const metricas = metricasDiscord();
    const entrada = new RecepcaoMusical({ decode: pacote => pacote }, pcm => mixer.receber(b.chave, '2', pcm), metricas);
    let anterior = 0;
    let ciclos = 0;
    let tocados = 0;
    let salto = 0;
    for (let t = 0; t < 3000; t++) {
      const sequencia = t * AMOSTRAS / (2 * tamanho);
      if (Number.isInteger(sequencia)) {
        const tom = Int16Array.from({ length: tamanho }, (_, i) =>
          Math.round(12000 * Math.sin(2 * Math.PI * 441 * (sequencia * tamanho + i) / 48000)));
        entrada.receber(Buffer.from(tom.buffer), { ssrc: 1, sequencia, tempo: t * AMOSTRAS }, 20 * t);
      }
      mixer.ciclo(1000 + t * 20, (destino, pcm) => {
        if (destino !== a.chave) return;
        tocados++;
        for (const x of pcm) {
          salto = Math.max(salto, Math.abs(x - anterior));
          if (anterior < 0 && x >= 0) ciclos++;
          anterior = x;
        }
      });
    }
    assert.equal(metricas.amostras, 30000 * 48);
    assert.equal(metricas.compensadas, 0);
    assert.equal(metricas.perdidos, 0);
    assert.ok(tocados >= 2899);
    assert.ok(salto < 1000);
    assert.ok(Math.abs(ciclos / (tocados * 0.02) - 441) < 0.5);
    assert.equal(mixer.fontes.get(b.chave + '/2').interrupcoes, 0);
  }
});
