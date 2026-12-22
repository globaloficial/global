const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');

H.instalarApi(H.criarApi());

const pontes = require('../src/services/pontes');
const Ponte = require('../src/models/Ponte');
const conectar = require('../src/commands/conexao/conectar');
const pausar = require('../src/commands/conexao/pausar');
const retomar = require('../src/commands/conexao/retomar');
const desconectar = require('../src/commands/conexao/desconectar');
const ponte = require('../src/commands/conexao/ponte');

function conferirResposta(texto, emoji, mensagem, dica) {
  const linhas = texto.split('\n');
  assert.equal(linhas.length, 2);
  assert.ok(linhas[0].startsWith(`<:${emoji}:`));
  assert.match(linhas[0], mensagem);
  assert.ok(linhas[1].startsWith('-# '));
  assert.match(linhas[1], dica);
}

function ctx(guildId, canalId, podeGerenciar = true) {
  const respostas = [], dicas = [];
  return {
    respostas, dicas,
    plataforma: 'fluxer',
    guildId,
    guild: { id: guildId, name: `Servidor ${guildId}` },
    channel: { id: canalId, guildId, send: async texto => dicas.push(texto) },
    author: { id: 'u-dono', bot: false },
    podeGerenciarCanais: async () => podeGerenciar,
    reply: async (t) => { respostas.push(t.files ? t : (t.content ?? t)); return { id: 'r' }; }
  };
}

async function limpar() {
  await Ponte.deleteMany({});
  await pontes.recarregarPontes();
  H.popularDestinos(0);
}

test('conectar, pausar, retomar e desconectar a conexão global do canal', async () => {
  await limpar();
  const c = ctx('g1', 'c1');

  await conectar.execute(c);
  const { content, files } = c.respostas[0];
  assert.ok(!content);
  assert.deepEqual(c.dicas, ['-# **Dica:** Acesse a [dashboard](<https://globalbot.site/dashboard>) para ter opções de configurações mais amplas.']);
  assert.equal(files[0].name, 'conectado.png');
  assert.equal(files[0].data.readUInt32BE(16), 1600);
  assert.equal(files[0].data.readUInt32BE(20), 900);

  await pausar.execute(c);
  conferirResposta(c.respostas[1], 'checkboxcirclefill', /Pausei/, /g\.retomar/);
  assert.equal(H.dados.get('Guild').find((g) => g.guildId === 'g1').pausado, true);

  await pausar.execute(c);
  conferirResposta(c.respostas[2], 'errorwarningfill', /já está pausada/, /g\.retomar/);

  await retomar.execute(c);
  conferirResposta(c.respostas[3], 'checkboxcirclefill', /Retomei/, /g\.pausar/);

  await retomar.execute(c);
  conferirResposta(c.respostas[4], 'errorwarningfill', /já está ativa/, /g\.pausar/);

  const outroCanal = ctx('g1', 'c9');
  await pausar.execute(outroCanal);
  conferirResposta(outroCanal.respostas[0], 'closecirclefill', /não tem uma conexão/, /g\.ponte/);

  await desconectar.execute(c);
  conferirResposta(c.respostas[5], 'checkboxcirclefill', /Desconectei/, /g\.conectar/);
  assert.equal(H.dados.get('Guild').find((g) => g.guildId === 'g1').canalId, null);

  await desconectar.execute(c);
  conferirResposta(c.respostas[6], 'closecirclefill', /não tem uma conexão/, /g\.conectar/);
});

test('pausar e desconectar valem para a conexão privada do canal', async () => {
  await limpar();
  const a = ctx('g1', 'c1');
  await ponte.execute(a, ['criar']);
  assert.match(a.respostas[0], /Ponte criada com sucesso/);
  assert.match(a.respostas[0], /Ponte Privada de Servidor g1/);

  await pausar.execute(a);
  conferirResposta(a.respostas[1], 'checkboxcirclefill', /Conexão Privada/, /g\.retomar/);
  const [ativa] = await Ponte.find({}).lean();
  assert.equal(ativa.participantes[0].pausado, true);

  await desconectar.execute(a);
  conferirResposta(a.respostas[2], 'checkboxcirclefill', /Conexão Privada/, /g\.ponte/);
  assert.equal((await Ponte.find({}).lean()).length, 0);
});

test('canal com conexão e sem permissão são recusados', async () => {
  await limpar();
  const c = ctx('g1', 'c1');
  await conectar.execute(c);
  await conectar.execute(c);
  assert.match(c.respostas[1], /já tem uma conexão ativa/);

  const semPermissao = ctx('g1', 'c1', false);
  await pausar.execute(semPermissao);
  conferirResposta(semPermissao.respostas[0], 'closecirclefill', /Gerenciar canais/, /administrador/);
});

test('conectar confirma em texto se o canal recusar a imagem', async () => {
  await limpar();
  const c = ctx('g1', 'c1');
  const responder = c.reply;
  c.reply = async (resposta) => {
    if (resposta.files) throw new Error('Sem permissão para anexos');
    return responder(resposta);
  };
  await conectar.execute(c);
  assert.match(c.respostas[0], /Canal conectado com sucesso/);
  assert.match(c.respostas[0], /g\.automod/);
  assert.match(c.respostas[0], /webhook|g\.config/);
  assert.ok(c.dicas[0].includes('https://globalbot.site/dashboard'));
  assert.equal(H.dados.get('Guild').find((g) => g.guildId === 'g1').canalId, 'c1');
});

test('transferência exige comando exato, mesmo administrador e mesmo canal em até 30s', async (t) => {
  await limpar();
  const origem = ctx('gx', 'cx');
  await conectar.execute(origem, ['->', 'exemplo']);
  assert.equal(origem.respostas.length, 0);
  await conectar.execute(origem);
  const ativo = () => H.dados.get('Guild').find((g) => g.guildId === 'gx').canalId;
  const destino = ctx('gx', 'cy');
  const outro = ctx('gx', 'cy');
  outro.author.id = 'outro';
  const agora = Date.now();
  const relogio = t.mock.method(Date, 'now', () => agora);
  await conectar.execute(destino);
  assert.match(destino.respostas[0], /<#cx>.*\n-# .*30 segundos/);
  await conectar.execute(outro);
  assert.equal(ativo(), 'cx');
  await conectar.execute(ctx('gx', 'cz'));
  await conectar.execute(destino);
  assert.equal(ativo(), 'cx');
  relogio.mock.mockImplementation(() => agora + 30001);
  await conectar.execute(destino);
  assert.equal(ativo(), 'cx');
  await conectar.execute(ctx('gx', 'cy', false));
  assert.equal(ativo(), 'cx');
  await conectar.execute(destino);
  assert.equal(ativo(), 'cy');
});
