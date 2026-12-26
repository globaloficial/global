const { organizar } = require('./painel');

function ajustarVolume(valor) {
  const entrada = String(valor).trim();
  if (!/^(?:[1-9]\d?|100)%?$/.test(entrada)) throw new RangeError('Informe um volume de 1 a 100%.');
  return parseInt(entrada, 10);
}

function aplicarControle(call, autor, acao, valor = '') {
  if (call.status === 'Encerrada') throw new Error('Esta conexão já foi encerrada.');
  const local = call.servidores.find(s => s.plataforma === autor.plataforma && s.guildId === autor.guildId);
  if (!local || local.mensagemId !== autor.mensagemId || !local.mensagemId) {
    throw new Error('Este painel não está mais ativo.');
  }
  const autorizado = call.codigo === 'GLOBAL'
    ? autor.equipeGlobal === true && ['volume', 'musica', 'anterior'].includes(acao)
    : autor.id === call.dono.id && autor.plataforma === call.dono.plataforma;
  if (!autor.id || (acao !== 'proxima' && !autorizado)) {
    throw new Error('Só o proprietário pode alterar a conexão.');
  }
  if (acao === 'anterior' || acao === 'proxima') {
    const { atual, paginas } = organizar(call.servidores, local.pagina);
    const pagina = acao === 'anterior' ? Math.max(1, atual - 1) : atual % paginas + 1;
    return { ...call, servidores: call.servidores.map(s => s === local ? { ...s, pagina } : s) };
  }
  switch (acao) {
    case 'volume':
    case 'musica':
      return { ...call, [acao]: ajustarVolume(valor) };
    case 'pausar':
      if (['Conectada', 'Reconectando', 'Limite excedido'].includes(call.status)) return { ...call, status: 'Pausada' };
      break;
    case 'retomar':
      if (call.status === 'Pausada') return { ...call, status: 'Conectada' };
      break;
    case 'encerrar':
      if (valor === 'confirmar') return { ...call, status: 'Encerrada' };
      throw new Error('Confirme para encerrar a conexão.');
  }
  throw new Error('Controle indisponível no estado atual da conexão.');
}

module.exports = { aplicarControle };
