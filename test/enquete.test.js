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
    create: async (d) => { const doc = { _id: `e${seq++}`, copias: [], encerrada: false, ...d }; docs.push(doc); return { ...doc, toObject: () => ({ ...doc }) }; },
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

const { createCanvas, loadImage } = require('@napi-rs/canvas');
const foto = createCanvas(32, 32);
const ctx = foto.getContext('2d');
ctx.fillStyle = 'red';
ctx.fillRect(0, 0, 32, 32);
const avatar = foto.toDataURL('image/png');
const chamadas = [];
let proximo = 1;
for (const nome of ['fluxer', 'discord', 'stoat']) {
  registrarPlataforma({
    nome,
    buscarUsuario: async (id) => ({ username: `user-${id}`, globalName: `Nome ${id}`, displayAvatarURL: () => avatar }),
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
  assert.equal(fluxer.extras.imagem.readUInt32BE(16), 1600);
  assert.equal(fluxer.extras.imagem.readUInt32BE(20), 900);
  assert.equal(discord.extras.imagem, fluxer.extras.imagem);
  assert.equal(stoat.extras.imagem, fluxer.extras.imagem);
  assert.equal(fluxer.extras.reacoes.length, 5);
  assert.equal(fluxer.extras.reacoes[4], '<:groupfill:1571280987730477058>');
  assert.equal(stoat.extras.reacoes[4], ':01M8TM3Y5VYJXK2890D4SEQWXB:');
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
  await servico.tratarReacaoEnquete({ ...base, emoji: { id: '1571280987730477058', name: 'groupfill' }, usuarioId: 'u7' });
  await servico.tratarReacaoEnquete({ ...base, emoji: { id: '1571280987730477058', name: 'groupfill' }, usuarioId: 'u7' });
  const embeds = chamadas.filter((c) => c.tipo === 'embed');
  assert.equal(embeds.length, 1);
  assert.match(embeds[0].embed.data.description, /^# <:groupfill:1571280987730477058> Votaram em:/);
  assert.match(embeds[0].embed.data.description, /Nome u7/);
  assert.match(embeds[0].embed.data.description, /Votou em "Gato" \(\+1\)/);
  await servico.tratarReacaoEnquete({ ...base, emoji: { id: '1571280987730477058', name: 'groupfill' }, usuarioId: 'u8' });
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
  const resultados = chamadas.filter(c => c.tipo === 'enviar');
  assert.equal(resultados.length, 3);
  for (const { nome, extras } of resultados) {
    const copia = enquete.copias.find(c => c.plataforma === nome);
    const imagem = await loadImage(extras.imagem);
    assert.equal(imagem.width, 1600);
    assert.equal(imagem.height, 900);
    assert.equal(extras.resultado.legenda, '-# Enquete iniciada por [xMqR](https://fluxer.com/users/u1). Clique [aqui](' + visual.linkDaCopia(copia) + ') para saber mais.');
    assert.match(extras.resultado.resumo, /Gato · \*2\* votos/);
    assert.equal(extras.botoes, undefined);
    assert.equal(extras.reacoes, undefined);
  }
  chamadas.length = 0;
  await servico.encerrarVencidas();
  assert.equal(chamadas.length, 0);
  assert.equal(await servico.tratarReacaoEnquete({ msgId: copiaFluxer.msgId, plataforma: 'fluxer', emoji: { id: '1577430327280795648' }, usuarioId: 'z' }), false);
});

test('visual: layout na descrição, ranking, rodapé e etiquetas', () => {
  const enquete = {
    _id: 'x',
    titulo: 'Título',
    opcoes: ['Gato', 'Cachorro', 'Passarinho', 'Outro/Não quero responder'],
    terminaEm: new Date(Date.now() + 240_000),
    criador: { plataforma: 'fluxer', id: 'u1', nome: 'xMqR' },
    ultimoVoto: { plataforma: 'discord', usuarioId: 'd1', nome: 'Guidf', avatar: 'https://a/b.png', opcao: 0 }
  };
  const spec = visual.montarEnquete({ enquete, contagem: [13, 16, 10, 3], plataforma: 'fluxer' });
  assert.deepEqual(spec.author, { name: 'xMqR iniciou uma enquete:', url: 'https://fluxer.com/users/u1' });
  assert.equal(spec.title, undefined);
  const [titulo, instrucao] = spec.description.split('\n');
  assert.equal(instrucao, undefined);
  assert.match(titulo, /^# <:chat1fill:\d+> Título \(<t:\d+:R>\)$/);
  assert.match(spec.fields[0].name, /Gato \(#2\)\*\*$/);
  assert.match(spec.fields[1].name, /Cachorro \(#1\)\*\*$/);
  assert.match(spec.fields[2].name, /Passarinho \(#3\)\*\*$/);
  assert.doesNotMatch(spec.fields[3].name, /\(#/);
  assert.equal(spec.fields[3].value, '*3* votos');
  assert.equal(spec.footer.text, '[Discord] Guidf escolheu a opção "Gato"');
  assert.equal(spec.footer.iconURL, 'https://a/b.png');
  assert.equal(spec.color, 0x0330EF);

  const discord = visual.montarEnquete({ enquete: { ...enquete, ultimoVoto: null }, contagem: [0, 0, 0, 0], plataforma: 'discord' });
  assert.equal(discord.author.name, '[Fluxer] xMqR iniciou uma enquete:');
  assert.doesNotMatch(discord.description, /Clique|Reaja/);
  assert.equal(discord.footer, null);

  const encerrada = visual.montarEnquete({ enquete, contagem: [1, 0, 0, 0], plataforma: 'fluxer', encerrada: true });
  assert.match(encerrada.description, /\(encerrada\)/);

  const stoat = visual.paraStoat(visual.montarEnquete({ enquete, contagem: [1, 0, 0, 0], plataforma: 'stoat' }));
  assert.equal(stoat.title, undefined);
  assert.match(stoat.description, /^\*\*\[\[Fluxer\] xMqR iniciou uma enquete:\]\(https:\/\/fluxer\.com\/users\/u1\)\*\*\n# /);
});

test('visual: resultado sem votos e lista de votantes', () => {
  const copia = { plataforma: 'fluxer', guildId: 'g1', canalId: 'c1', msgId: 'm1' };
  const criador = { plataforma: 'fluxer', id: 'u1', nome: 'xMqR' };
  const base = { enquete: { titulo: 'Se você fosse um animal, qual seria?', criador }, plataforma: 'fluxer', copia };

  const vazio = visual.montarResultado({ ...base, enquete: { ...base.enquete, opcoes: ['a', 'b'] }, contagem: [0, 0] });
  assert.match(vazio.resumo, /a · \*0\* votos/);

  const votantes = visual.montarVotantes({
    enquete: { ...base.enquete, opcoes: ['a', 'b'] },
    votos: [{ plataforma: 'stoat', usuarioId: 's1', nome: 'Caique', opcao: 1 }, { plataforma: 'discord', usuarioId: 'd1', nome: 'Guidf', opcao: 0 }],
    plataforma: 'stoat',
    copia: { ...copia, plataforma: 'stoat' }
  });
  const v = votantes.description.split('\n');
  assert.match(v[0], /^# <:groupfill:\d+> Votaram em: \[Se você fosse\.\.\.\]\(/);
  assert.equal(v[1], '- [Caique](https://globalbot.site/perfil/stoat/s1): Votou em "b" (+1)');
  assert.match(v[2], /^- \[\[Discord\] Guidf\]\(https:\/\/discord\.com\/users\/d1\): Votou em "a" \(\+1\)$/);
});

test('voto rápido: reagir, desreagir e reagir em todas deixa um único voto', async () => {
  const { enquete } = await novaEnquete();
  const copia = enquete.copias.find((c) => c.plataforma === 'fluxer');
  const ids = ['1577430327280795648', '1577430334692130817', '1577430354627670016', '1577430365851615232'];
  const base = { msgId: copia.msgId, plataforma: 'fluxer', usuarioId: 'rapido' };
  await Promise.all([
    ...ids.map((id) => servico.tratarReacaoEnquete({ ...base, emoji: { id } })),
    servico.tratarRemocaoEnquete({ ...base, emoji: { id: ids[0] } }),
    servico.tratarReacaoEnquete({ ...base, emoji: { id: ids[1] } })
  ]);
  const votos = Voto.docs.filter((v) => v.usuarioId === 'rapido');
  assert.equal(votos.length, 1);
});

test('rodapé reflete o último voto existente', async () => {
  const { enquete } = await novaEnquete();
  const copia = enquete.copias.find((c) => c.plataforma === 'fluxer');
  const base = { msgId: copia.msgId, plataforma: 'fluxer' };
  await servico.tratarReacaoEnquete({ ...base, usuarioId: 'p1', emoji: { id: '1577430327280795648' } });
  await servico.tratarReacaoEnquete({ ...base, usuarioId: 'p2', emoji: { id: '1577430334692130817' } });
  await servico.tratarRemocaoEnquete({ ...base, usuarioId: 'p2', emoji: { id: '1577430334692130817' } });
  chamadas.length = 0;
  const { atualizarCopias } = servico;
  await atualizarCopias(enquete._id);
  const editada = chamadas.find((c) => c.tipo === 'editar' && c.nome === 'fluxer');
  const imagem = await loadImage(editada.extras.imagem);
  ctx.drawImage(imagem, 162, 1318, 1, 1, 0, 0, 1, 1);
  assert.deepEqual([...ctx.getImageData(0, 0, 1, 1).data], [255, 0, 0, 255]);
  assert.match(editada.embed.data.footer.text, /Nome p1 escolheu a opção "Gato"/);
});

test('avisos da enquete usam emoji do Global e dica em uma segunda linha', async t => {
  const { EMOJI } = require('../src/util/respostas');
  const Guild = require('../src/models/Guild');
  const mensagens = [];
  const enviar = async texto => mensagens.push(texto);
  const msg = { author: { id: 'autor-teste' }, channel: { id: 'teste', send: enviar }, reply: enviar };
  await fluxo.iniciarFluxo(msg);
  assert.ok(mensagens.pop().startsWith(EMOJI.mundo + ' '));
  t.mock.method(Guild, 'exists', async () => true);
  msg.guildId = 'servidor-teste';
  await fluxo.iniciarFluxo(msg);
  await fluxo.iniciarFluxo(msg);
  assert.match(mensagens.pop(), /Qual é o título/);
  for (const content of ['a'.repeat(101), 'Qual fruta?', 'talvez', 'sim', 'uva, uva', 'uva, pera', '8 dias', 'cancelar']) {
    await fluxo.tratarRespostaEnquete({ ...msg, content });
    const resposta = mensagens.pop();
    if (!resposta.startsWith('<@')) assert.match(resposta, /^<:\w+:\d+> [^\n]+\n-# [^\n]+$/);
  }
});

test('botão de enquete encerrada usa emoji do Discord em resposta privada', async () => {
  const respostas = [];
  await servico.tratarBotaoEnquete({ message: { id: 'encerrada' }, reply: async r => respostas.push(r) }, ['enq', 'fim', '0']);
  assert.equal(respostas[0].ephemeral, true);
  assert.match(respostas[0].content, /^<:closecirclefill:\d+> Esta enquete já terminou\.\n-# /);
});

test('o mesmo usuário publica duas enquetes sem esperar a primeira terminar', async t => {
  t.mock.method(require('../src/models/Guild'), 'exists', async () => true);
  const enviar = async () => {};
  const msg = { author: { id: 'duas', username: 'Lia' }, guildId: 'g1', channel: { id: 'c1', send: enviar }, reply: enviar };
  for (const titulo of ['Café?', 'Chá?']) {
    await fluxo.iniciarFluxo(msg);
    for (const content of [titulo, 'não', 'sim, não', '10 minutos']) {
      assert.equal(await fluxo.tratarRespostaEnquete({ ...msg, content }), true);
    }
  }
  const abertas = Enquete.docs.filter(e => e.criador.id === 'duas' && !e.encerrada);
  assert.deepEqual(abertas.map(e => e.titulo), ['Café?', 'Chá?']);
  assert.ok(abertas.every(e => e.copias.length === 3));
});
