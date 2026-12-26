const { opcoes } = require('./gestao');
const { acoes, rotulos, organizar, reacaoDe, controles } = require('./painel');
const { participantes } = require('./sala');
const { LETRAS, IDS_DISCORD, reacaoDaOpcao, emojiDaOpcao } = require('../enquete/emojis');

const descricoes = {
  encerrar: 'Desconecta todos os servidores após a confirmação do dono.',
  pausar: 'Interrompe o áudio sem fechar a sala.',
  retomar: 'Volta a transmitir a conversa e os bots ligados.',
  gerenciar: 'Altera os servidores, o dono, os volumes e as páginas do painel.',
  proxima: 'Avança uma página e volta à primeira depois da última.',
  ajuda: 'Mostra este guia. Só o dono pode alterar a sala.'
};

function ajuda(status, paginas = 1, codigo = '') {
  return {
    titulo: 'Controles da sala',
    linhas: acoes(status, paginas, codigo).map(acao => ({ icone: acao, nome: rotulos[acao],
      descricao: codigo === 'GLOBAL' && acao !== 'proxima' ? (acao === 'gerenciar'
        ? 'Equipe do Global · volumes e desconexões.' : 'Use o painel e chame bots de música no seu canal.') : descricoes[acao] }))
  };
}

function menu(sala, local, tipo = 'inicio', pagina = 0) {
  const { dados } = sala;
  let titulo = 'Gerenciar sala';
  let itens;
  if (dados.codigo === 'GLOBAL' && tipo === 'inicio') {
    titulo = 'Moderação da Call Global';
    itens = [
      { abrir: 'remover', nome: 'Desconectar servidor', descricao: 'Remove apenas a conexão selecionada.' },
      { abrir: 'desconectar', nome: 'Desconectar pessoa', descricao: 'Discord e Fluxer · exige permissão para mover membros.' },
      { abrir: 'ajustes', nome: 'Volume', descricao: 'Ajuste as vozes e os bots de música.' }
    ];
  } else if (tipo === 'inicio') {
    itens = [
      { acao: 'bots', ativo: !dados.botsAtivos, nome: (dados.botsAtivos ? 'Desligar' : 'Ligar') + ' áudio dos bots', descricao: 'Aplica a mudança a todos os servidores.' },
      { abrir: 'remover', nome: 'Remover servidores', descricao: 'Desconecte um servidor sem impedir que volte.' },
      { abrir: 'bloquear', nome: 'Bloquear servidores', descricao: 'Bloqueie um servidor ou desfaça um bloqueio.' },
      { abrir: 'transferir', nome: 'Transferir a sala', descricao: 'Escolha quem assume o painel.' },
      { abrir: 'ajustes', nome: 'Volumes e páginas', descricao: 'Ajuste a voz e os bots ou navegue pelo painel.' }
    ];
  } else if (tipo === 'ajustes') {
    titulo = 'Volumes e páginas';
    const { servidores } = participantes(dados, sala.voz.falando);
    const p = organizar(servidores, local.pagina);
    itens = [
      { acao: 'volume', nome: 'Volume das vozes', descricao: 'Atual · ' + dados.volume + '%' },
      { acao: 'musica', nome: 'Volume dos bots', descricao: 'Atual · ' + dados.musica + '%' }
    ];
    if (p.atual > 1) itens.push({ acao: 'anterior', nome: 'Página anterior', descricao: 'Voltar à página ' + (p.atual - 1) });
    if (p.atual < p.paginas) itens.push({ acao: 'proxima', nome: 'Próxima página', descricao: 'Ir à página ' + (p.atual + 1) });
  } else {
    const transferir = tipo === 'transferir';
    titulo = tipo === 'desconectar' ? 'Desconectar pessoa' : transferir ? 'Novo proprietário' : tipo === 'remover' ? 'Remover servidor' : 'Bloqueios da sala';
    itens = opcoes(dados).filter(item => item.acao === tipo || (tipo === 'bloquear' && item.acao === 'desbloquear'))
      .map(item => ({ ...item, descricao: transferir ? 'A pessoa assume os controles.' : 'A alteração será aplicada ao selecionar.' }));
  }
  const total = Math.ceil(itens.length / 5);
  if (total > 1) titulo += ' · ' + (pagina + 1) + '/' + total;
  const linhas = itens.slice(pagina * 5, pagina * 5 + 5).map((item, i) => ({ ...item, icone: String.fromCharCode(65 + i) }));
  const opcoesMenu = [];
  linhas.forEach((item, i) => opcoesMenu.push({
    item, emoji: { name: LETRAS[i], id: IDS_DISCORD[i] }, fluxer: emojiDaOpcao(i).slice(2, -1), stoat: reacaoDaOpcao('stoat', i).slice(1, -1)
  }));
  for (const acao of ['anterior', 'proxima']) {
    const alvo = acao === 'anterior' ? pagina - 1 : pagina + 1;
    if (alvo < 0 || alvo >= total) continue;
    const c = controles[acao];
    opcoesMenu.push({ item: { abrir: tipo, pagina: alvo }, emoji: { name: c.nome, id: c.discord }, fluxer: reacaoDe(acao), stoat: reacaoDe(acao, 'stoat') });
  }
  return { titulo, linhas, opcoesMenu };
}

module.exports = { menu, ajuda };
