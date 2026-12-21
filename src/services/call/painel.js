const { FLAG_COMPONENTES_V2, separador } = require('../../plataformas/discord/componentes');

const { aviso } = require('./autorizacoes');

const controles = {
  permitir: { nome: 'checkboxcirclefill', discord: '1571357853590229042', fluxer: '1562606683371339777' },
  revogar:  { nome: 'closecirclefill',    discord: '1571357854995189881', fluxer: '1562606683371339786' },
  volume:   { nome: 'volumeupfill',    discord: '1584679223875084328', fluxer: '1584680188640231428' },
  musica:   { nome: 'music2fill',      discord: '1584679212198002738', fluxer: '1584680188640231432' },
  pausar:   { nome: 'pausefill',       discord: '1584679209320587424', fluxer: '1584680188640231431' },
  retomar:  { nome: 'playfill',        discord: '1584679206829301920', fluxer: '1584680188640231430' },
  sair:     { nome: 'logoutboxrfill',  discord: '1584679214727168100', fluxer: '1584680188640231425' },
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
      const origem = servidor.plataforma === 'discord' ? 'Discord' : 'Fluxer';
      linhas.push(`-# [${origem}${pessoa.bot ? ' | BOT' : ''}] ${nome} está falando...`);
    }
  }
  if (omitidos) linhas.push(`-# +${omitidos} falando...`);
  return linhas.join('\n') || '-# Ninguém está falando, tem alguém aí...?';
}

function acoes(status, paginas) {
  if (status === 'Encerrada') return [];
  const lista = ['volume', 'musica', status === 'Pausada' ? 'retomar' : 'pausar', 'sair', 'encerrar'];
  if (paginas > 1) lista.push('anterior', 'proxima');
  return [...lista, 'permitir', 'revogar'];
}

function painelDiscord(call, pagina, arquivo, url = 'attachment://call.png') {
  const botoes = acoes(call.status, pagina.paginas).map(acao => {
    const { nome, discord } = controles[acao];
    return {
      type: 2, style: 2, custom_id: `call:${call.codigo}:${acao}`,
      emoji: { name: nome, id: discord },
      ...(acao === 'permitir' ? { label: 'Permitir em todas' } : acao === 'revogar' ? { label: 'Revogar' } : {}),
      disabled: (acao === 'anterior' && pagina.atual === 1) || (acao === 'proxima' && pagina.atual === pagina.paginas)
    };
  });
  const components = [];
  components.push({ type: 12, items: [{ media: { url } }] });
  if (botoes.length) {
    components.push({ type: 10, content: atividade(call.servidores) + '\n-# ' + aviso }, separador());
    while (botoes.length) components.push({ type: 1, components: botoes.splice(0, 5) });
  }
  return { flags: FLAG_COMPONENTES_V2, files: [{ attachment: arquivo, name: 'call.png' }], components, allowedMentions: { parse: [] } };
}

function painelFluxer(call, pagina, data) {
  const reacoes = acoes(call.status, pagina.paginas).map(acao => {
    const { nome, fluxer } = controles[acao];
    return { acao, emoji: nome + ':' + fluxer };
  });
  const icone = acao => '<:' + controles[acao].nome + ':' + controles[acao].fluxer + '>';
  const content = [
    atividade(call.servidores), '-# ' + aviso,
    '-# ' + icone('permitir') + ' Permitir em todas · ' + icone('revogar') + ' Revogar'
  ].join('\n');
  return {
    imagem: { files: [{ name: 'call.png', data }] },
    mensagem: reacoes.length ? { content, allowedMentions: { parse: [] } } : null,
    reacoes
  };
}

module.exports = { controles, organizar, atividade, painelDiscord, painelFluxer };
