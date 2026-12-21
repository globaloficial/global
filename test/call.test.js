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
  assert.equal(atividade(servidores), '-# [Discord | BOT] Música está falando...');
  bot.falando = false;
  assert.match(atividade(servidores), /Ninguém/);
  bot.falando = true;
  bot.nome = '@everyone\n'.repeat(20);
  const texto = atividade(Array(40).fill(servidores[1]));
  assert.ok(texto.length < 2000);
  assert.doesNotMatch(texto, /@/);
  assert.match(texto, /\+28 falando/);
});

test('Discord separa a atividade dos botões secundários, alterna pausa e bloqueia a primeira seta', () => {
  const call = conexao(Array(18).fill(2));
  const pagina = organizar(call.servidores);
  call.status = 'Pausada';
  const { components } = painelDiscord(call, pagina, Buffer.alloc(1));
  assert.deepEqual(components.map(c => c.type), [12, 10, 14, 1, 1]);
  assert.equal(components[3].components.length, 5);
  assert.ok(components[3].components.every(b => b.style === 2));
  assert.equal(components[3].components[2].emoji.id, '1584679206829301920');
  assert.equal(components[4].components[0].disabled, true);
  assert.equal(components[4].components[1].disabled, false);
  call.status = 'Encerrada';
  assert.equal(painelDiscord(call, pagina, null).components.length, 1);
});

test('Fluxer mantém a mensagem de atividade separada da imagem e exige os IDs locais', () => {
  const call = conexao([4, 4]);
  const pagina = organizar(call.servidores);
  const painel = painelFluxer(call, pagina, null);
  assert.equal(painel.imagem.content, undefined);
  assert.match(painel.mensagem.content, /Gerenciar/);
  assert.doesNotMatch(painel.mensagem.content, /Permitir|Revogar/);
  assert.match(painel.mensagem.content, /Fluxer/);
  assert.equal(painel.reacoes[2].emoji, 'pausefill:1584680188640231431');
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
  const esperados = [
    ['volume', 'volumeupfill', '1584679223875084328', '1584680188640231428'],
    ['musica', 'music2fill', '1584679212198002738', '1584680188640231432'],
    ['pausar', 'pausefill', '1584679209320587424', '1584680188640231431'],
    ['retomar', 'playfill', '1584679206829301920', '1584680188640231430'],
    ['gerenciar', 'infocardfill1', '1583660020749574214', '1583194225292349440'],
    ['encerrar', 'stopfill', '1584679226232016967', '1584680188640231429'],
    ['anterior', 'arrowleftsfill', '1584679221521940602', '1584680188640231427'],
    ['proxima', 'arrowrightsfill', '1584679218275418162', '1584680188640231426'],
  ];
  for (const status of ['Conectada', 'Pausada']) {
    call.status = status;
    const ativos = esperados.filter(([acao]) => acao !== (status === 'Pausada' ? 'pausar' : 'retomar'));
    const discord = painelDiscord(call, pagina, null);
    const botoes = discord.components.filter(c => c.type === 1).flatMap(c => c.components);
    const { reacoes } = painelFluxer(call, pagina, null);
    assert.equal(botoes.length, ativos.length);
    assert.equal(reacoes.length, ativos.length);
    ativos.forEach(([acao, nome, idDiscord, idFluxer], i) => {
      assert.equal(botoes[i].custom_id, `call:${call.codigo}:${acao}`);
      assert.deepEqual(botoes[i].emoji, { name: nome, id: idDiscord });
      assert.deepEqual(reacoes[i], { acao, emoji: nome + ':' + idFluxer });
    });
  }
  call.status = 'Encerrada';
  assert.deepEqual(painelFluxer(call, pagina, null).reacoes, []);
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
