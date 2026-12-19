const { contar } = require('./desempenho');
const { espera } = require('../util/respostas');
const { idDoServidor } = require('../util/ids');
const { COOLDOWN_PERFIL } = require('../config');

const intervalos = new Map(Object.entries({
  config: 10000, automod: 10000, perfil: COOLDOWN_PERFIL, botinfo: 10000,
  ponte: 5000, ajuda: 3000, verreacao: 5000, enquete: 10000, ping: 3000
}));

function criarLimite() {
  const usuarios = new Map();
  const servidores = new Map();
  let limpeza = 0;
  return (message, nome, agora = Date.now()) => {
    const duracao = intervalos.get(nome);
    if (!duracao) return null;
    if (agora >= limpeza) {
      for (const mapa of [usuarios, servidores]) {
        for (const [id, item] of mapa) if (item.fim <= agora) mapa.delete(id);
      }
      limpeza = agora + 10000;
    }
    const plataforma = message.plataforma || 'fluxer';
    const usuario = plataforma + ':' + message.author.id;
    const chave = usuario + ':' + nome;
    const servidor = plataforma + ':' + (idDoServidor(message) || usuario);
    let janela = servidores.get(servidor);
    if (!janela || agora >= janela.fim) {
      janela = { fim: agora + 10000, total: 0, avisado: false };
      servidores.set(servidor, janela);
    }
    const anterior = usuarios.get(chave);
    const bloqueio = janela.total >= 10 ? janela : anterior;
    if (bloqueio && agora < bloqueio.fim) {
      contar('limitados');
      if (bloqueio.avisado) return '';
      bloqueio.avisado = true;
      return espera('Calma aí!', `Tente novamente em ${Math.ceil((bloqueio.fim - agora) / 1000)}s.`);
    }
    janela.total++;
    usuarios.set(chave, { fim: agora + duracao, avisado: false });
    return null;
  };
}

module.exports = { criarLimite };
