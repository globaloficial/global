const { gerarMenuCall, gerarPainelCall } = require('../../util/render/painelCall');
const { canalPainel, presentes, destino, validarCanal, canalLocal } = require('./presenca');
const { reagir } = require('../controlePainel');
const { LETRAS, IDS_DISCORD, indiceDoEmoji, emojiDaOpcao, reacaoDaOpcao } = require('../enquete/emojis');
const { resumo, salas } = require('./sessoes');

const consultas = new Map();

async function publicar(local, autor, arquivo, content, opcoes) {
  const canal = await canalPainel(local);
  const { plataforma } = local;
  const discord = plataforma === 'discord';
  const name = 'paineis.png';
  const components = discord ? [{ type: 1, components: opcoes.map((_, i) => ({
    type: 2, style: 2, custom_id: 'call:lista:consulta:' + i,
    emoji: { name: LETRAS[i], id: IDS_DISCORD[i] }
  })) }] : undefined;
  const msg = await canal.send({ content, components, files: [discord ? { attachment: arquivo, name } : { data: arquivo, name }] });
  const key = plataforma + ':' + msg.id;
  const registro = { msg, autor, opcoes };
  consultas.set(key, registro);
  setTimeout(() => {
    if (consultas.get(key) !== registro) return;
    consultas.delete(key);
    msg.delete().catch(() => {});
  }, 60000).unref();
  if (!discord) {
    const emojis = opcoes.map((_, i) => plataforma === 'stoat' ? reacaoDaOpcao(plataforma, i).slice(1, -1) : emojiDaOpcao(i).slice(2, -1));
    await reagir(plataforma, destino(local), msg.id, emojis, e => msg.react(e));
  }
}

function conexao(sala, autor) {
  return sala.dados.servidores.find(s => s.chave === autor.chave);
}

function presenteNoServidor(autor) {
  return [...salas.values()].some(s => {
    const local = conexao(s, autor);
    return local && presentes(local).has(autor.id);
  });
}

async function escolherSala(conexoes, autor, voltar = false) {
  const origem = conexoes.map(s => conexao(s, autor)).find(l => l && presentes(l).has(autor.id));
  if (!origem) return 'Entre em um dos canais de voz conectados.';
  const principal = conexoes.find(s => conexao(s, autor) === origem);
  principal.pedidos ??= new Map();
  const chave = origem.chave + '/consulta/' + autor.id;
  if (!voltar && principal.pedidos.get(chave) > Date.now()) return 'Aguarde 15s para pedir outro painel.';
  principal.pedidos.set(chave, Date.now() + 15000);
  setTimeout(() => { if (principal.pedidos.get(chave) <= Date.now()) principal.pedidos.delete(chave); }, 16000).unref();
  const opcoes = [], linhas = [];
  for (const sala of conexoes) {
    const local = conexao(sala, autor);
    if (!local || sala.finalizada || !await validarCanal(local, autor.id).catch(() => false)) continue;
    const call = resumo(sala);
    const membros = call.servidores.flatMap(s => s.participantes);
    const mesmoPainel = destino(local) === destino(origem);
    const canal = await canalLocal(local).catch(() => null);
    const nome = call.codigo === 'GLOBAL' ? 'Call Global' : 'Call privada';
    const nomes = membros.map(p => (p.bot ? '[BOT] ' : '') + p.nome);
    linhas.push({
      icone: String.fromCharCode(65 + linhas.length),
      nome: nome + (mesmoPainel && canal?.name ? ' · ' + canal.name : '') + ' · ' + membros.length + ' na sala',
      descricao: mesmoPainel ? nomes.join(', ') || 'Sem participantes' : 'Confira os participantes no canal de origem.'
    });
    opcoes.push({ sala, local, pagina: 1 });
  }
  if (!opcoes.length) return 'Nenhum painel disponível para sua conta.';
  const arquivo = await gerarMenuCall('Chamadas do servidor', linhas);
  await publicar(origem, autor, arquivo, 'Escolha uma call. O painel abre no canal de origem dela.', opcoes);
  return null;
}

async function mostrarConsulta(sala, local, autor, numero = 1) {
  const call = resumo(sala);
  const { pagina, arquivo } = await gerarPainelCall(call, numero);
  const opcoes = [{ sala, local, pagina: 0 }];
  let content = 'A · Chamadas do servidor';
  if (pagina.paginas > 1) {
    opcoes.push({ sala, local, pagina: pagina.atual % pagina.paginas + 1 });
    content += '   B · Próxima página';
  }
  if (sala.finalizada || !presenteNoServidor(autor)) return;
  await publicar(local, autor, arquivo, content, opcoes);
}

async function escolher(plataforma, msgId, id, emoji, interacao = null) {
  const key = plataforma + ':' + msgId;
  const registro = consultas.get(key);
  if (!registro) return false;
  const { autor, opcoes, msg } = registro;
  const opcao = opcoes[interacao ? Number(emoji) : indiceDoEmoji(plataforma, emoji)];
  if (id !== autor.id || !opcao || !presenteNoServidor(autor)) return false;
  const { sala, local, pagina } = opcao;
  const atual = conexao(sala, autor);
  if (salas.get(sala.dados.codigo) !== sala || !atual || atual.canalId !== local.canalId || destino(atual) !== destino(local)) return false;
  consultas.delete(key);
  if (interacao) await interacao.deferUpdate();
  await msg.delete().catch(() => {});
  if (!pagina) await escolherSala([...salas.values()].filter(s => conexao(s, autor)), autor, true);
  else if (await validarCanal(atual, id).catch(() => false)) await mostrarConsulta(sala, atual, autor, pagina);
  return true;
}

module.exports = { mostrarConsulta, escolher, escolherSala };
