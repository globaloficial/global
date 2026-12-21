const { randomInt } = require('node:crypto');
const { perfil, presentes } = require('./presenca');

const MAX_SALAS = 3;
const MAX_SERVIDORES = 5;
const MAX_PESSOAS = 20;

function codigoNovo() {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const grupo = () => Array.from({ length: 4 }, () => alfabeto[randomInt(alfabeto.length)]).join('');
  return grupo() + '-' + grupo();
}

function duracao(inicio) {
  const s = Math.max(0, Math.floor((Date.now() - inicio) / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function destinos(sala) {
  return sala.servidores.map(s => s.chave + '/' + s.canalId).sort();
}

function autorizar(sala, pessoa, habilitar) {
  sala.permissoes = sala.permissoes.filter(p => p.pessoa !== pessoa);
  if (habilitar) sala.permissoes.push({ pessoa, data: Date.now(), destinos: destinos(sala) });
}

function participantes(sala, falando, listar = presentes) {
  const atuais = destinos(sala);
  const autorizados = new Set(sala.permissoes.filter(p =>
    atuais.every(d => p.destinos.includes(d))).map(p => p.pessoa));
  const humanos = new Set();
  const canais = [];
  const servidores = sala.servidores.map(s => {
    const usuarios = [];
    const membros = [];
    for (const [id, { membro, mudo }] of listar(s)) {
      const pessoa = s.chave + '/' + id;
      const dados = perfil(membro, id);
      const musica = dados.bot && pessoa === sala.botMusica;
      if (dados.bot && !musica) continue;
      if (!dados.bot) humanos.add(pessoa);
      if (musica || (!dados.bot && autorizados.has(pessoa))) {
        if (!mudo && membro) usuarios.push({ id, bot: dados.bot });
        membros.push({ ...dados, mudo, falando: !mudo && falando.has(pessoa) });
      } else membros.push({ nome: 'Ouvinte', mudo: true, falando: false });
    }
    canais.push({ chave: s.chave, usuarios });
    return { ...s, participantes: membros };
  });
  return { humanos, canais, servidores };
}

function novaSala(dono) {
  return {
    codigo: codigoNovo(), inicio: Date.now(), dono, volume: 75, musica: 40,
    botMusica: null, pausada: false, bloqueados: [], permissoes: [], servidores: [], vaziaDesde: null
  };
}

function adicionar(sala, local) {
  if (sala.bloqueados.includes(local.chave)) throw new Error('Este servidor está bloqueado nesta sala.');
  if (sala.servidores.length >= MAX_SERVIDORES) throw new Error('A sala já tem cinco servidores.');
  if (sala.servidores.some(s => s.chave === local.chave)) throw new Error('Servidor já conectado.');
  sala.servidores.push(local);
  sala.permissoes = [];
  sala.botMusica = null;
}

module.exports = { adicionar, autorizar, participantes, duracao, novaSala, MAX_SALAS, MAX_PESSOAS };
