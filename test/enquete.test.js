const test = require('node:test');
const assert = require('node:assert/strict');
require('./harness/falsos');

function casa(doc, filtro) {
  return Object.entries(filtro).every(([chave, esperado]) => {
    const partes = chave.split('.');
    let valores = [doc];
    for (const parte of partes) valores = valores.flatMap((v) => (Array.isArray(v) ? v : [v])).map((v) => (v == null ? undefined : v[parte]));
    valores = valores.flatMap((v) => (Array.isArray(v) ? v : [v]));
    if (esperado !== null && typeof esperado === 'object' && !(esperado instanceof Date)) {
      if ('$ne' in esperado) return valores.every((v) => v !== esperado.$ne);
      if ('$lte' in esperado) return valores.some((v) => v <= esperado.$lte);
      return false;
    }
    return valores.some((v) => (v instanceof Date && esperado instanceof Date ? v.getTime() === esperado.getTime() : v === esperado));
  });
}

function modelo() {
  const docs = [];
  let seq = 1;
  const consulta = (lista) => {
    const c = { lean: () => c, sort: () => c, then: (ok, err) => Promise.resolve(lista()).then(ok, err) };
    return c;
  };
  return {
    docs,
    create: async (d) => { const doc = { _id: `e${seq++}`, copias: [], encerrada: false, ultimoVoto: null, ...d }; docs.push(doc); return { ...doc, toObject: () => ({ ...doc }) }; },
    find: (f = {}) => consulta(() => docs.filter((d) => casa(d, f)).map((d) => ({ ...d }))),
    findOne: (f) => consulta(() => { const d = docs.find((x) => casa(x, f)); return d ? { ...d } : null; }),
    exists: (f) => consulta(() => (docs.some((d) => casa(d, f)) ? { _id: 1 } : null)),
    updateOne: async (f, up, opts = {}) => {
      let d = docs.find((x) => casa(x, f));
      if (!d && opts.upsert) { d = { ...f }; docs.push(d); Object.assign(d, up.$setOnInsert || {}); }
      if (d && up.$set) Object.assign(d, up.$set);
      return { matchedCount: d ? 1 : 0 };
    },
    findOneAndUpdate: (f, up) => consulta(() => { const d = docs.find((x) => casa(x, f)); if (d) Object.assign(d, up.$set); return d ? { ...d } : null; }),
    deleteMany: async (f) => {
      let n = 0;
      for (let i = docs.length - 1; i >= 0; i--) if (casa(docs[i], f)) { docs.splice(i, 1); n++; }
      return { deletedCount: n };
    }
  };
}

function injetar(caminho, exports) {
  const p = require.resolve(caminho);
  require.cache[p] = { id: p, filename: p, loaded: true, exports, children: [], paths: [] };
}

const Enquete = modelo();
const Voto = modelo();
const destinos = [
  { guildId: 'g1', plataforma: 'fluxer', canalId: 'c1', filtrarPalavroes: true, filtrarLinks: false },
  { guildId: 'g2', plataforma: 'discord', canalId: 'c2', filtrarPalavroes: true, filtrarLinks: false },
  { guildId: 'g3', plataforma: 'stoat', canalId: 'c3', filtrarPalavroes: true, filtrarLinks: false }
];

injetar('../src/models/Enquete', Enquete);
injetar('../src/models/VotoEnquete', Voto);
injetar('../src/services/destinos', {
  listarDestinosAtivos: async () => destinos,
  registrarSucessoDestino() {},
  tratarFalhaDestino: async () => {}
});
injetar('../src/services/pontes', { pontePorCanal: async () => null });

const { registrarPlataforma } = require('../src/plataformas');
const servico = require('../src/services/enquete');
const visual = require('../src/services/enquete/visual');
const fluxo = require('../src/services/enquete/fluxo');

const chamadas = [];
let proximo = 1;
for (const nome of ['fluxer', 'discord', 'stoat']) {
  registrarPlataforma({
    nome,
    buscarUsuario: async (id) => ({ username: `user-${id}`, globalName: `Nome ${id}`, displayAvatarURL: () => `https://avatar/${id}.png` }),
    enviarEnquete: async (canalId, embed, extras) => { chamadas.push({ tipo: 'enviar', nome, canalId, embed, extras }); return { msgId: `${nome}-${proximo++}` }; },
    editarEnquete: async (copia, embed, extras) => { chamadas.push({ tipo: 'editar', nome, copia, embed, extras }); },
    enviarEmbed: async (canalId, embed) => { chamadas.push({ tipo: 'embed', nome, canalId, embed }); }
  });
}

const criador = { plataforma: 'fluxer', id: 'u1', nome: 'xMqR' };

async function novaEnquete(extra = {}) {
  chamadas.length = 0;
  return servico.criarEnquete({
    canalOrigemId: 'c1',
    criador,
    titulo: 'Se você fosse um animal, qual seria?',
    multipla: false,
    opcoes: ['Gato', 'Cachorro', 'Passarinho', 'Outro/Não quero responder'],
    duracaoMs: 60_000,
    ...extra
  });
}

test('lerSimNao, lerOpcoes e lerDuracao', () => {
  assert.equal(fluxo.lerSimNao('Sim'), true);
  assert.equal(fluxo.lerSimNao('não'), false);
  assert.equal(fluxo.lerSimNao('talvez'), null);
  assert.deepEqual(fluxo.lerOpcoes('a, b, c').opcoes, ['a', 'b', 'c']);
  assert.deepEqual(fluxo.lerOpcoes('* um\n* dois\n* três').opcoes, ['um', 'dois', 'três']);
  assert.deepEqual(fluxo.lerOpcoes('1. um\n2) dois').opcoes, ['um', 'dois']);
  assert.ok(fluxo.lerOpcoes('só uma').erro);
  assert.ok(fluxo.lerOpcoes('a,b,c,d,e,f').erro);
  assert.ok(fluxo.lerOpcoes('a, A').erro);
  assert.equal(fluxo.lerDuracao('10 minutos'), 10 * 60_000);
  assert.equal(fluxo.lerDuracao('1 hora'), 3_600_000);
  assert.equal(fluxo.lerDuracao('1 dia'), 86_400_000);
  assert.equal(fluxo.lerDuracao('10m'), 600_000);
  assert.equal(fluxo.lerDuracao('8 dias'), null);
  assert.equal(fluxo.lerDuracao('0 minutos'), null);
  assert.equal(fluxo.lerDuracao('amanhã'), null);
});

test('enquete é enviada para todos os destinos com reações ou botões', async () => {
  const { enviados, total } = await novaEnquete();
  assert.equal(enviados, 3);
  assert.equal(total, 3);
  const fluxer = chamadas.find((c) => c.nome === 'fluxer');
  const discord = chamadas.find((c) => c.nome === 'discord');
  const stoat = chamadas.find((c) => c.nome === 'stoat');
  assert.equal(fluxer.extras.reacoes.length, 4);
  assert.match(fluxer.extras.reacoes[0], /^<:circuleum:1577430327280795648>$/);
  assert.equal(stoat.extras.reacoes[1], ':01M8SY223B6P19HWBTER4YZ2BX:');
  assert.equal(discord.extras.botoes[0].components.length, 5);
  assert.match(discord.extras.botoes[0].components[4].custom_id, /^enq\|e\d+\|u$/);
  assert.ok(discord.extras.botoes[0].components.every((b) => b.style === 2));
});

test('votar por reação conta, troca em escolha única e remove', async () => {
  const { enquete } = await novaEnquete();
  const copia = enquete.copias.find((c) => c.plataforma === 'fluxer');
  const base = { msgId: copia.msgId, plataforma: 'fluxer' };
  const A = { id: '1577430327280795648' };
  const B = { id: '1577430334692130817' };

  assert.equal(await servico.tratarReacaoEnquete({ ...base, emoji: A, usuarioId: 'u9' }), true);
  assert.equal(Voto.docs.filter((v) => v.usuarioId === 'u9').length, 1);
  await servico.tratarReacaoEnquete({ ...base, emoji: B, usuarioId: 'u9' });
  const votos = Voto.docs.filter((v) => v.usuarioId === 'u9');
  assert.equal(votos.length, 1);
  assert.equal(votos[0].opcao, 1);
  assert.equal(votos[0].nome, 'Nome u9');

  await servico.tratarRemocaoEnquete({ ...base, emoji: B, usuarioId: 'u9' });
  assert.equal(Voto.docs.filter((v) => v.usuarioId === 'u9').length, 0);
  assert.equal(await servico.tratarReacaoEnquete({ ...base, emoji: { id: null, name: '❤️' }, usuarioId: 'u9' }), false);
  assert.equal(await servico.tratarReacaoEnquete({ msgId: 'outra', plataforma: 'fluxer', emoji: A, usuarioId: 'u9' }), false);
});

test('múltipla escolha aceita vários votos e Stoat usa ULID', async () => {
  const { enquete } = await novaEnquete({ multipla: true });
  const copia = enquete.copias.find((c) => c.plataforma === 'stoat');
  const base = { msgId: copia.msgId, plataforma: 'stoat', usuarioId: 'u5' };
  await servico.tratarReacaoEnquete({ ...base, emoji: null, emojiId: '01M8SY1TXKCJJJSKXWPFQJ5WA1' });
  await servico.tratarReacaoEnquete({ ...base, emoji: null, emojiId: '01M8SY2AT972XNPMD3P79ZRTWY' });
  assert.equal(Voto.docs.filter((v) => v.usuarioId === 'u5').length, 2);
});

test('botão do Discord alterna o voto e responde em privado', async () => {
  const { enquete } = await novaEnquete();
  const copia = enquete.copias.find((c) => c.plataforma === 'discord');
  const respostas = [];
  const interacao = {
    message: { id: copia.msgId },
    user: { id: 'd1' },
    reply: async (r) => respostas.push(r),
    deferUpdate: async () => {}
  };
  await servico.tratarBotaoEnquete(interacao, ['enq', String(enquete._id), '2']);
  assert.match(respostas[0].content, /Você votou em "Passarinho"/);
  assert.equal(respostas[0].ephemeral, true);
  await servico.tratarBotaoEnquete(interacao, ['enq', String(enquete._id), '2']);
  assert.match(respostas[1].content, /Voto removido/);
  assert.equal(Voto.docs.filter((v) => v.usuarioId === 'd1').length, 0);
});

test('reação de usuários envia a lista uma vez por minuto por pessoa', async () => {
  const { enquete } = await novaEnquete();
  const copia = enquete.copias.find((c) => c.plataforma === 'fluxer');
  const base = { msgId: copia.msgId, plataforma: 'fluxer' };
  await servico.tratarReacaoEnquete({ ...base, emoji: { id: '1577430327280795648' }, usuarioId: 'u7' });
  chamadas.length = 0;
  await servico.tratarReacaoEnquete({ ...base, emoji: { id: null, name: '👥' }, usuarioId: 'u7' });
  await servico.tratarReacaoEnquete({ ...base, emoji: { id: null, name: '👥' }, usuarioId: 'u7' });
  const embeds = chamadas.filter((c) => c.tipo === 'embed');
  assert.equal(embeds.length, 1);
  assert.match(embeds[0].embed.data.title, /Votaram em:/);
  assert.match(embeds[0].embed.data.description, /Nome u7/);
  assert.match(embeds[0].embed.data.description, /Votou em "Gato" \(\+1\)/);
  await servico.tratarReacaoEnquete({ ...base, emoji: { id: null, name: '👥' }, usuarioId: 'u8' });
  assert.equal(chamadas.filter((c) => c.tipo === 'embed').length, 2);
});

test('encerra enquetes vencidas, atualiza a original e envia o resultado', async () => {
  const { enquete } = await novaEnquete();
  const copiaFluxer = enquete.copias.find((c) => c.plataforma === 'fluxer');
  for (const [u, id] of [['a', '1577430327280795648'], ['b', '1577430327280795648'], ['c', '1577430334692130817']]) {
    await servico.tratarReacaoEnquete({ msgId: copiaFluxer.msgId, plataforma: 'fluxer', emoji: { id }, usuarioId: u });
  }
  const doc = Enquete.docs.find((d) => d._id === enquete._id);
  doc.terminaEm = new Date(Date.now() - 1000);
  chamadas.length = 0;
  await servico.encerrarVencidas();
  assert.equal(doc.encerrada, true);
  assert.equal(chamadas.filter((c) => c.tipo === 'editar').length, 3);
  const resultados = chamadas.filter((c) => c.tipo === 'embed');
  assert.equal(resultados.length, 3);
  const texto = resultados.find((r) => r.nome === 'fluxer').embed.data.description;
  assert.match(texto, /#1 Gato/);
  assert.match(texto, /#2 Cachorro/);
  chamadas.length = 0;
  await servico.encerrarVencidas();
  assert.equal(chamadas.length, 0);
  assert.equal(await servico.tratarReacaoEnquete({ msgId: copiaFluxer.msgId, plataforma: 'fluxer', emoji: { id: '1577430327280795648' }, usuarioId: 'z' }), false);
});

test('visual: ranking, rodapé e etiquetas de plataforma', () => {
  const enquete = {
    _id: 'x',
    titulo: 'Título',
    opcoes: ['Gato', 'Cachorro', 'Passarinho', 'Outro/Não quero responder'],
    terminaEm: new Date(Date.now() + 240_000),
    criador: { plataforma: 'fluxer', id: 'u1', nome: 'xMqR' },
    ultimoVoto: { plataforma: 'discord', usuarioId: 'd1', nome: 'Guidf', avatar: 'https://a/b.png', opcao: 0 }
  };
  const spec = visual.montarEnquete({ enquete, contagem: [13, 16, 10, 3], plataforma: 'fluxer' });
  assert.equal(spec.author.name, 'xMqR iniciou uma enquete:');
  assert.equal(spec.author.url, 'https://web.fluxer.app/users/u1');
  assert.match(spec.title, /\(<t:\d+:R>\)$/);
  assert.match(spec.fields[0].name, /Gato \(#2\)$/);
  assert.match(spec.fields[1].name, /Cachorro \(#1\)$/);
  assert.match(spec.fields[2].name, /Passarinho \(#3\)$/);
  assert.doesNotMatch(spec.fields[3].name, /\(#/);
  assert.equal(spec.fields[3].value, '*3 pessoas votaram em "Outro/N..."*');
  assert.equal(spec.footer.text, '[Discord] Guidf escolheu a opção "Gato"');
  assert.equal(spec.color, 0x0330EF);

  const discord = visual.montarEnquete({ enquete, contagem: [0, 0, 0, 0], plataforma: 'discord' });
  assert.match(discord.author.name, /^\[Fluxer\] xMqR/);
  assert.doesNotMatch(discord.title, /<t:/);
  assert.match(discord.description, /Clique nos botões/);
  assert.equal(discord.footer.text, 'Guidf escolheu a opção "Gato"');
  assert.equal(discord.fields[0].value, '*0 pessoas votaram em "Gato"*');

  const stoat = visual.paraStoat(visual.montarEnquete({ enquete, contagem: [1, 0, 0, 0], plataforma: 'stoat' }));
  assert.match(stoat.description, /\[\[Fluxer\] xMqR iniciou uma enquete:\]\(https:\/\/web\.fluxer\.app\/users\/u1\)/);
  assert.equal(stoat.footer.text.startsWith('[Discord]'), true);
});

test('visual: resultado com variações de sobra', () => {
  const copia = { plataforma: 'fluxer', guildId: 'g1', canalId: 'c1', msgId: 'm1' };
  const base = { enquete: { titulo: 'Se você fosse um animal, qual seria?', criador: { plataforma: 'fluxer', id: 'u1', nome: 'xMqR' } }, plataforma: 'fluxer', copia };

  const quatro = visual.montarResultado({ ...base, enquete: { ...base.enquete, opcoes: ['Gato', 'Cachorro', 'Passarinho', 'Outro'] }, contagem: [13, 16, 10, 3] });
  assert.match(quatro.title, /^Resultado da Enquete: \[Se você fosse\.\.\.\]\(https:\/\/fluxer\.com\/channels\/g1\/c1\/m1\)$/);
  assert.match(quatro.description, /^## .*#1 Cachorro \(\[16 votos\]\(/);
  assert.match(quatro.description, /### #2 Gato \(\[13 votos\]/);
  assert.match(quatro.description, /> A outra opção titulada como: \*\*Outro\*\* teve \*\(3 votos\)\*/);

  const cinco = visual.montarResultado({ ...base, enquete: { ...base.enquete, opcoes: ['a', 'b', 'c', 'd', 'e'] }, contagem: [9, 8, 7, 2, 2] });
  assert.match(cinco.description, /> As outras opções tituladas como: \*\*d\*\*, \*\*e\*\* obtiveram \*\(2 votos\)\* cada/);

  const vazio = visual.montarResultado({ ...base, enquete: { ...base.enquete, opcoes: ['a', 'b'] }, contagem: [0, 0] });
  assert.equal(vazio.description, 'Ninguém votou nessa enquete.');

  const discord = visual.montarVotantes({ enquete: { ...base.enquete, opcoes: ['a', 'b'] }, votos: [{ plataforma: 'stoat', usuarioId: 's1', nome: 'Caique', opcao: 1 }], plataforma: 'discord', copia: { ...copia, plataforma: 'discord' } });
  assert.equal(discord.title, null);
  assert.match(discord.description, /^## .*Votaram em: \[Se você fosse\.\.\.\]/);
  assert.match(discord.description, /- \[Stoat\] \[Caique\]\(https:\/\/stoat\.chat\): Votou em "b" \(\+1\)/);
});
