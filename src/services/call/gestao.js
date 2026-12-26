const { presentes, perfil } = require('./presenca');
const { executar, salas, salvar, retirar } = require('./sessoes');
const { permitido, desconectar, informar } = require('./global');

function opcoes(dados) {
  const lista = [];
  lista.push({ acao: 'bots', nome: (dados.botsAtivos ? 'Desligar' : 'Ligar') + ' áudio dos bots', ativo: !dados.botsAtivos });
  for (const local of dados.servidores) {
    const origem = local.plataforma[0].toUpperCase() + local.plataforma.slice(1);
    const nome = local.nome.slice(0, 40) + ' · ' + origem;
    if (local.chave !== dados.dono.plataforma + ':' + dados.dono.guildId) {
      lista.push({ acao: 'remover', chave: local.chave, nome: 'Remover ' + nome });
      lista.push({ acao: 'bloquear', chave: local.chave, nome: 'Bloquear ' + nome });
    }
    for (const [id, { membro }] of presentes(local)) {
      if (!membro || (dados.dono.id === id && dados.dono.plataforma === local.plataforma)) continue;
      const pessoa = perfil(membro, id);
      if (dados.codigo === 'GLOBAL') {
        if (!pessoa.bot && local.plataforma !== 'stoat') lista.push({ acao: 'desconectar', chave: local.chave, id,
          nome: pessoa.nome.slice(0, 25) + ' · ' + local.nome.slice(0, 20) + ' · ' + id.slice(-6) });
        continue;
      }
      if (!pessoa.bot) lista.push({ acao: 'transferir', chave: local.chave, id, nome: 'Transferir para ' + pessoa.nome.slice(0, 36) + ' · ' + origem });
    }
  }
  for (const chave of dados.bloqueados) lista.push({ acao: 'desbloquear', chave, nome: 'Desbloquear ' + chave });
  return lista.map(item => ({ ...item, nome: item.nome.replace(/[\r\n@`*_<>]/g, ' ') }));
}

function gerenciar(codigo, autor, item) {
  return executar(async () => {
    const sala = salas.get(codigo);
    const origem = sala?.dados.servidores.find(s => s.chave === autor.plataforma + ':' + autor.guildId);
    if (!origem || origem.mensagemId !== autor.mensagemId || !await permitido(sala.dados, autor, item.acao)) return 'Painel expirado.';
    if (!presentes(origem).has(autor.id)) return 'Entre na chamada para gerenciar.';
    const dados = structuredClone(sala.dados);
    const alvo = dados.servidores.find(s => s.chave === item.chave);
    if (item.acao === 'bots') {
      dados.botsAtivos = item.ativo;
      await salvar(sala, dados);
      sala.avisar = true;
      return item.ativo ? 'Áudio dos bots ligado.' : 'Áudio dos bots desligado.';
    }
    if (item.acao === 'desbloquear') {
      dados.bloqueados = dados.bloqueados.filter(k => k !== item.chave);
      await salvar(sala, dados);
      return 'Servidor desbloqueado.';
    }
    if (!alvo) return 'O servidor saiu da sala.';
    if (item.acao === 'desconectar' && dados.codigo === 'GLOBAL') {
      try {
        if (!await desconectar(alvo, item.id)) return 'Participante indisponível.';
      } catch { return 'Confira se o Global pode mover membros no servidor de destino.'; }
      await informar(alvo, autor, 'Participante ' + item.id + ' desconectado');
      return 'Participante desconectado.';
    }
    if (item.acao === 'transferir') {
      const membro = presentes(alvo).get(item.id)?.membro;
      const pessoa = perfil(membro, item.id);
      if (!membro || pessoa.bot) return 'Participante indisponível.';
      dados.dono = { ...pessoa, plataforma: alvo.plataforma, guildId: alvo.guildId };
      await salvar(sala, dados);
      return 'Propriedade transferida.';
    }
    if (alvo.chave === dados.dono.plataforma + ':' + dados.dono.guildId) return 'Transfira a sala primeiro.';
    if (item.acao !== 'bloquear' && item.acao !== 'remover') return 'Opção inválida.';
    await retirar(sala, alvo, item.acao === 'bloquear');
    if (dados.codigo === 'GLOBAL') await informar(alvo, autor, 'Servidor desconectado');
    return item.acao === 'bloquear' ? 'Servidor bloqueado.' : 'Servidor removido.';
  });
}

module.exports = { opcoes, gerenciar };
