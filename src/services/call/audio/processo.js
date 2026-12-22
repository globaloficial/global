const { metricasDiscord } = require('./recepcao');
const { Mixer } = require('./mixer');

const mixer = new Mixer();
const canais = new Map();
let anteriores = '';
let pulso = Date.now();

function avisar(chave, tipo, dados = null) {
  if (process.connected) process.send({ chave, tipo, dados });
}

function remover(chave) {
  const canal = canais.get(chave);
  canais.delete(chave);
  if (canal) Promise.resolve(canal.fechar()).catch(() => {});
}

process.on('message', mensagem => {
  const { tipo, chave, dados } = Object(mensagem);
  try {
    if (tipo === 'pulso') pulso = Date.now();
    else if (tipo === 'abrir') {
      remover(chave);
      const conectar = dados.plataforma === 'discord'
        ? require('./discord').conectarDiscord : require('./fluxer').conectarLiveKit;
      const canal = conectar(dados, mixer, (evento, valor) => avisar(chave, evento, valor));
      canais.set(chave, canal);
      if (dados.plataforma === 'fluxer') avisar(chave, 'entrar');
    } else if (tipo === 'fechar') remover(chave);
    else if (tipo === 'configurar') {
      mixer.configurar(dados.canais, dados.volume, dados.musica);
      for (const canal of canais.values()) canal.atualizar();
    } else canais.get(chave)?.sinal(tipo, dados);
  } catch {
    avisar(chave, 'falha');
  }
});

let maiorAtraso = 0;
setInterval(() => {
  let entrada = 0;
  let saida = 0;
  let interrupcoes = 0;
  let estendidas = 0;
  const discord = metricasDiscord();
  for (const fonte of mixer.fontes.values()) {
    if (!fonte.bot) continue;
    estendidas += fonte.estendidas;
    fonte.estendidas = 0;
    entrada += fonte.descartados;
    interrupcoes += fonte.interrupcoes;
    fonte.descartados = fonte.interrupcoes = 0;
  }
  for (const canal of canais.values()) {
    saida += canal.descartes?.() || 0;
    if (!canal.metricas) continue;
    for (const campo of Object.keys(discord)) {
      discord[campo] += canal.metricas[campo];
      canal.metricas[campo] = 0;
    }
  }
  if (entrada || saida || interrupcoes || maiorAtraso > 100 || discord.erros || discord.perdidos || discord.compensadas || discord.cadencia || estendidas) {
    avisar('', 'qualidade', { entrada, saida, interrupcoes, maiorAtraso, discord, estendidas });
  }
  maiorAtraso = 0;
}, 60000).unref();

let proximo = performance.now();
function processar() {
  if (Date.now() - pulso > 6000) process.exit(1);
  const ativos = mixer.ciclo(Date.now(), (chave, pcm, musica) => {
    try { canais.get(chave)?.enviar(pcm, musica); } catch { avisar(chave, 'falha'); }
  }, chave => canais.get(chave)?.silenciar?.());
  const assinatura = ativos.join(',');
  if (anteriores !== assinatura) {
    anteriores = assinatura;
    avisar('', 'fala', ativos);
  }
  const agora = performance.now();
  maiorAtraso = Math.max(maiorAtraso, Math.round(agora - proximo));
  proximo = Math.max(proximo + 20, agora - 320);
  setTimeout(processar, Math.max(10, Math.round(proximo - agora)));
}
processar();
process.on('disconnect', () => process.exit(0));
