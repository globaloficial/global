const { EMOJIS } = require('../../plataformas/discord/emojis');
const { IDS, emojiDoStoat } = require('../../plataformas/stoat/emojis');
const { FLAG_COMPONENTES_V2, separador } = require('../../plataformas/discord/componentes');

const controles = {
  gerenciar: { nome: 'editfill', discord: EMOJIS.editfill[1], fluxer: '1571001388731731968' },
  ajuda: { nome: 'information2fill', discord: EMOJIS.information2fill[1], fluxer: '1562606683371339784' },
  volume:   { nome: 'volumeupfill',    discord: '1584679223875084328', fluxer: '1584680188640231428' },
  musica:   { nome: 'music2fill',      discord: '1584679212198002738', fluxer: '1584680188640231432' },
  pausar:   { nome: 'pausefill',       discord: '1584679209320587424', fluxer: '1584680188640231431' },
  retomar:  { nome: 'playfill',        discord: '1584679206829301920', fluxer: '1584680188640231430' },
  encerrar: { nome: 'stopfill',        discord: '1584679226232016967', fluxer: '1584680188640231429' },
  anterior: { nome: 'arrowleftsfill',  discord: '1584679221521940602', fluxer: '1584680188640231427' },
  proxima:  { nome: 'arrowrightsfill', discord: '1584679218275418162', fluxer: '1584680188640231426' }
};

function organizar(servidores, pagina = 1) {
  const total = servidores.reduce((soma, s) => soma + s.participantes.length, 0);
  const compacto = servidores.length > 6;
  const capacidade = compacto ? 8 : total > 10 ? 3 : 2;
  const paginas = Math.max(1, Math.ceil(servidores.length / capacidade));
  const atual = Math.max(1, Math.min(paginas, Math.trunc(pagina) || 1));
  const inicio = (atual - 1) * capacidade;
  const visiveis = servidores.slice(inicio, inicio + capacidade)
    .sort((a, b) => b.plataforma.localeCompare(a.plataforma))
    .map(({ participantes, ...servidor }) => ({
      ...servidor,
      quantidade: participantes.length,
      membros: [...participantes].sort((a, b) => Number(!!b.falando) - Number(!!a.falando))
        .slice(0, compacto ? 4 : total > 20 ? 6 : 10)
    }));
  return { total, quantidade: servidores.length, compacto, atual, paginas, visiveis };
}

function atividade(servidores) {
  const linhas = [];
  let omitidos = 0;
  for (const servidor of servidores) {
    for (const pessoa of servidor.participantes) {
      if (!pessoa.falando) continue;
      if (linhas.length >= 12) {
        omitidos++;
        continue;
      }
      const nome = pessoa.nome.slice(0, 48).replace(/[\r\n@*_~<>\\`|[\]]/g, ' ');
      linhas.push(`-# ${pessoa.bot ? '[BOT] ' : ''}${nome} está falando...`);
    }
  }
  if (omitidos) linhas.push(`-# +${omitidos} falando...`);
  return linhas.join('\n') || '-# Ninguém está falando, tem alguém aí...?';
}

const rotulos = {
  encerrar: 'Encerrar', pausar: 'Pausar', retomar: 'Retomar', gerenciar: 'Gerenciar', ajuda: 'Ajuda', proxima: 'Próxima página'
};

function acoes(status, paginas = 1, codigo = '') {
  if (status === 'Encerrada') return [];
  const lista = codigo === 'GLOBAL' ? ['gerenciar', 'ajuda'] : ['encerrar', status === 'Pausada' ? 'retomar' : 'pausar', 'gerenciar', 'ajuda'];
  if (paginas > 1) lista.push('proxima');
  return lista;
}

function icone(acao, plataforma) {
  const c = controles[acao];
  if (plataforma === 'stoat') return emojiDoStoat(c.nome);
  const nome = plataforma === 'discord' ? EMOJIS[c.nome]?.[0] || c.nome : c.nome;
  return '<:' + nome + ':' + c[plataforma] + '>';
}

function reacaoDe(acao, plataforma = 'fluxer') {
  const c = controles[acao];
  if (plataforma === 'stoat') return IDS[c.nome];
  return c.nome + ':' + c.fluxer;
}

function cabecalho(call) {
  const n = call.servidores.length;
  if (call.status === 'Encerrada') return '-# Sala encerrada.';
  const estado = n === 1 ? 'Aguardando outro servidor.' : call.status === 'Conectada'
    ? 'O áudio desta sala está sendo compartilhado com **' + n + '** servidores.'
    : 'Transmissão interrompida · ' + call.status + ' · **' + n + '** servidores.';
  return '-# ' + estado + '\n-# Sala `' + call.codigo + '`';
}

function fala(call) {
  if (call.status === 'Pausada') return '-# Áudio pausado.';
  return atividade(call.servidores);
}

function painelDiscord(call, pagina, arquivo, url = 'attachment://call.png') {
  const botoes = acoes(call.status, pagina.paginas, call.codigo).map(acao => {
    const { nome, discord } = controles[acao];
    return {
      type: 2, style: 2, custom_id: `call:${call.codigo}:${acao}`,
      emoji: { name: EMOJIS[nome]?.[0] || nome, id: discord },
      label: rotulos[acao], disabled: !!call.leitura
    };
  });
  const components = [];
  if (botoes.length) components.push({ type: 10, content: cabecalho(call) });
  components.push({ type: 12, items: [{ media: { url } }] });
  if (botoes.length) components.push({ type: 10, content: fala(call) }, separador(), { type: 1, components: botoes });
  return { flags: FLAG_COMPONENTES_V2, files: [{ attachment: arquivo, name: 'call.png' }], components, allowedMentions: { parse: [] } };
}

function painelFluxer(call, pagina, data) {
  const reacoes = acoes(call.status, pagina.paginas, call.codigo).map(acao => ({ acao, emoji: reacaoDe(acao) }));
  const content = fala(call) + (call.leitura ? '\n-# Somente leitura' : '');
  return {
    imagem: { content: cabecalho(call), allowedMentions: { parse: [] }, files: [{ name: 'call.png', data }] },
    mensagem: reacoes.length ? { content, allowedMentions: { parse: [] } } : null,
    reacoes
  };
}

module.exports = { controles, organizar, atividade, painelDiscord, painelFluxer, icone, reacaoDe, acoes, rotulos };
