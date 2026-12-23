const test = require('node:test');
const assert = require('node:assert/strict');
const { loadImage } = require('@napi-rs/canvas');
const { organizar, atividade, painelDiscord, painelFluxer } = require('../src/services/call/painel');
const { gerarPainelCall } = require('../src/util/render/painelCall');

function conexao(tamanhos) {
  const servidores = tamanhos.map((n, i) => ({
    nome: 'Servidor ' + i,
    plataforma: i % 2 ? 'discord' : 'fluxer',
    participantes: Array.from({ length: n }, (_, j) => ({ nome: 'Pessoa ' + j, falando: j === n - 1 }))
  }));
  return {
    servidores, codigo: 'K7MX-4R2F', dono: { nome: 'xMqR' },
    duracao: '00:18:42', status: 'Conectada', volume: 75, musica: 40
  };
}

test('call mantém os totais e prioriza a fala sem alterar a lista de origem', () => {
  const { servidores } = conexao([12, 11, 9]);
  const pagina = organizar(servidores);
  assert.equal(pagina.total, 32);
  assert.equal(pagina.visiveis.length, 3);
  assert.ok(pagina.visiveis.every(s => s.membros.length === 6 && s.membros[0].falando));
  assert.equal(servidores[0].participantes[0].nome, 'Pessoa 0');
});

test('call distribui 18 servidores em três páginas e reajusta depois de uma saída', () => {
  const { servidores } = conexao(Array(18).fill(5));
  const paginas = [1, 2, 3].map(n => organizar(servidores, n));
  assert.deepEqual(paginas.map(p => p.visiveis.length), [8, 8, 2]);
  assert.equal(new Set(paginas.flatMap(p => p.visiveis.map(s => s.nome))).size, 18);
  assert.equal(organizar(servidores.slice(0, 16), 3).atual, 2);
  assert.equal(organizar(servidores, 0).atual, 1);
});

test('atividade inclui bots de outras páginas e limita o texto sem menções', () => {
  const { servidores } = conexao([0, 1]);
  const bot = servidores[1].participantes[0];
  bot.bot = true;
  bot.nome = 'Música';
  assert.equal(atividade(servidores), '-# [BOT] Música está falando...');
  bot.falando = false;
  assert.match(atividade(servidores), /Ninguém/);
  bot.falando = true;
  bot.nome = '@everyone\n'.repeat(20);
  const texto = atividade(Array(40).fill(servidores[1]));
  assert.ok(texto.length < 2000);
  assert.doesNotMatch(texto, /@/);
  assert.match(texto, /\+28 falando/);
});

test('Discord e Fluxer mostram servidores e código antes da imagem e atividade depois', () => {
  const call = conexao([4, 4]);
  const pagina = organizar(call.servidores);
  const { components } = painelDiscord(call, pagina, Buffer.alloc(1));
  assert.deepEqual(components.map(c => c.type), [10, 12, 10, 14, 1]);
  assert.ok(components[4].components.every(b => b.style === 2));
  const painel = painelFluxer(call, pagina, null);
  assert.equal(painel.imagem.content, components[0].content);
  assert.match(painel.imagem.content, /compartilhado com \*\*2\*\* servidores/);
  assert.ok(painel.imagem.content.includes(call.codigo));
  assert.match(painel.mensagem.content, /está falando/);
  assert.equal(painel.mensagem.content, components[2].content);
  assert.doesNotMatch(painel.mensagem.content, /Sala|Permitir|Revogar/);
  call.status = 'Encerrada';
  assert.equal(painelDiscord(call, pagina, null).components.length, 1);
  assert.deepEqual(painelFluxer(call, pagina, null).reacoes, []);
});

test('erros e instruções no Discord usam texto sem embed nem contêiner', () => {
  const { normalizarResposta } = require('../src/plataformas/discord/compat');
  const { erro, info } = require('../src/util/respostas');
  for (const texto of [erro('Sem acesso.'), info('Escolha uma opção.'), 'Digite confirmar.']) {
    const resposta = normalizarResposta(texto);
    assert.ok(resposta.content);
    assert.equal(resposta.components, undefined);
    assert.equal(resposta.embeds, undefined);
  }
});

test('painel gera PNG nos quatro tamanhos, inclusive sem fotos', async () => {
  for (const tamanhos of [[4, 4], [5, 5, 5], [12, 11, 9], Array(18).fill(5)]) {
    const call = conexao(tamanhos);
    const { arquivo, pagina } = await gerarPainelCall(call);
    assert.equal(pagina.total, tamanhos.reduce((a, b) => a + b));
    const imagem = await loadImage(arquivo);
    assert.equal(imagem.width, 1350);
    assert.ok(imagem.height > 700 && imagem.height < 1500);
  }
});

const { aplicarControle } = require('../src/services/call/controles');

test('controles validam proprietário, plataforma, painel atual, limites e confirmação', () => {
  const call = conexao([2, 2]);
  const autor = { plataforma: 'fluxer', id: '1', guildId: 'g1', mensagemId: 'm1' };
  Object.assign(call.dono, autor);
  Object.assign(call.servidores[0], { guildId: 'g1', mensagemId: 'm1' });
  Object.assign(call.servidores[1], { guildId: 'g2', mensagemId: 'm2' });
  const outro = { plataforma: 'discord', id: '1', guildId: 'g2', mensagemId: 'm2' };
  assert.throws(() => aplicarControle(call, outro, 'pausar'), /proprietário/);
  assert.throws(() => aplicarControle(call, { ...autor, mensagemId: 'velha' }, 'pausar'), /painel/);
  for (const v of ['0', '101', '-1', '50x', '4.9']) {
    assert.throws(() => aplicarControle(call, autor, 'volume', v), RangeError);
  }
  assert.equal(aplicarControle(call, autor, 'musica', '1%').musica, 1);
  assert.equal(aplicarControle(call, autor, 'volume', '100').volume, 100);
  const pausa = aplicarControle(call, autor, 'pausar');
  assert.equal(pausa.status, 'Pausada');
  assert.equal(aplicarControle(pausa, autor, 'retomar').status, 'Conectada');
  assert.throws(() => aplicarControle(call, autor, 'encerrar'), /Confirme/);
  assert.equal(aplicarControle(call, autor, 'encerrar', 'confirmar').status, 'Encerrada');
  assert.throws(() => aplicarControle(call, { ...outro, administrador: true }, 'pausar'), /proprietário/);
  assert.equal(call.servidores.length, 2);
});

test('os controles de sala e de voz usam os emojis da plataforma em chamadas ativas e pausadas', () => {
  const call = conexao([4, 4, 2]);
  const pagina = organizar(call.servidores);
  for (const status of ['Conectada', 'Pausada']) {
    call.status = status;
    const botoes = painelDiscord(call, pagina, null).components.at(-1).components;
    const { reacoes } = painelFluxer(call, pagina, null);
    assert.deepEqual(reacoes.map(r => r.acao), ['encerrar', status === 'Pausada' ? 'retomar' : 'pausar', 'gerenciar', 'ajuda', 'proxima']);
    assert.deepEqual(botoes.map(b => b.custom_id.split(':')[2]), reacoes.map(r => r.acao));
    assert.deepEqual(botoes[3].emoji, { name: 'information2fill', id: '1571357856509333524' });
    assert.equal(reacoes[3].emoji, 'information2fill:1562606683371339784');
    assert.deepEqual(botoes[2].emoji, { name: 'edit2fill', id: '1571357876507643954' });
    assert.equal(reacoes[2].emoji, 'editfill:1571001388731731968');
    assert.equal(new Set(reacoes.map(r => r.emoji)).size, reacoes.length);
    assert.equal(new Set(botoes.map(b => b.emoji.id)).size, botoes.length);
    assert.equal(botoes[4].emoji.id, '1584679218275418162');
    assert.equal(reacoes[4].emoji, 'arrowrightsfill:1584680188640231426');
  }
});

test('Discord mostra subcomandos de voz e pede código só para entrar', () => {
  const { comandos } = require('../src/handlers/commandHandler');
  const { definicoes } = require('../src/plataformas/discord/slash');
  const originais = new Map(comandos);
  try {
    for (const name of ['call', 'painel', 'ping', 'ponte', 'config', 'perfil']) comandos.set(name, { name });
    const lista = definicoes();
    const call = lista.find(c => c.name === 'call');
    assert.deepEqual(call.options.map(o => o.name), ['iniciar', 'entrar', 'ajuda']);
    assert.deepEqual(call.options.flatMap(o => o.options).map(o => o.name), ['codigo']);
    assert.equal(call.options[1].options[0].required, true);
    assert.equal(lista.find(c => c.name === 'painel').options.length, 0);
    assert.doesNotMatch(JSON.stringify(lista), /argumentos/);
  } finally {
    comandos.clear();
    for (const [name, cmd] of originais) comandos.set(name, cmd);
  }
});

test('a seta percorre só as páginas do servidor local e volta à primeira', () => {
  const call = conexao([1, 1, 1]);
  const pessoa = { id: '2', plataforma: 'fluxer', guildId: 'g1', mensagemId: 'm1' };
  Object.assign(call.servidores[0], { guildId: 'g1', mensagemId: 'm1' });
  const segunda = aplicarControle(call, pessoa, 'proxima');
  assert.equal(segunda.servidores[0].pagina, 2);
  assert.equal(segunda.servidores[1].pagina, undefined);
  assert.equal(aplicarControle(segunda, pessoa, 'proxima').servidores[0].pagina, 1);
  assert.throws(() => aplicarControle(segunda, pessoa, 'pausar'), /proprietário/);
  const unica = conexao([2, 2]);
  assert.equal(painelFluxer(unica, organizar(unica.servidores), null).reacoes.length, 4);
});
