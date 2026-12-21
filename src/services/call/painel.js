const { FLAG_COMPONENTES_V2, separador } = require('../../plataformas/discord/componentes');

const controles = {
  volume: ['volumeupfill', 'Volume'],
  musica: ['music2fill', 'Música'],
  pausar: ['pausefill', 'Pausar'],
  retomar: ['playfill', 'Retomar'],
  sair: ['logoutboxrfill', 'Sair'],
  encerrar: ['stopfill', 'Encerrar'],
  anterior: ['arrowleftsfill', 'Anterior'],
  proxima: ['arrowrightsfill', 'Próxima']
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
  return lista;
}

function painelDiscord(call, pagina, arquivo, ids) {
  const botoes = acoes(call.status, pagina.paginas).map(acao => {
    const [name, label] = controles[acao];
    const id = ids[name];
    return {
      type: 2, style: 2, custom_id: `call:${call.codigo}:${acao}`,
      ...(id ? { emoji: { name, id } } : { label }),
      disabled: (acao === 'anterior' && pagina.atual === 1) || (acao === 'proxima' && pagina.atual === pagina.paginas)
    };
  });
  const components = [];
  components.push({ type: 12, items: [{ media: { url: 'attachment://call.png' } }] });
  if (botoes.length) {
    components.push({ type: 10, content: atividade(call.servidores) }, separador());
    while (botoes.length) components.push({ type: 1, components: botoes.splice(0, 5) });
  }
  return { flags: FLAG_COMPONENTES_V2, files: [{ attachment: arquivo, name: 'call.png' }], components, allowedMentions: { parse: [] } };
}

function painelFluxer(call, pagina, data, ids) {
  const reacoes = acoes(call.status, pagina.paginas).map(acao => {
    const [nome] = controles[acao];
    if (!ids[nome]) throw new Error('Falta o emoji do Fluxer: ' + nome);
    return { acao, emoji: nome + ':' + ids[nome] };
  });
  return {
    imagem: { files: [{ name: 'call.png', data }] },
    mensagem: reacoes.length ? { content: atividade(call.servidores), allowedMentions: { parse: [] } } : null,
    reacoes
  };
}

module.exports = { organizar, atividade, painelDiscord, painelFluxer };
