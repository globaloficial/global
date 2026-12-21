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
        ? require('./discord').conectarDiscord : require('./fluxer').conectarFluxer;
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
  proximo = Math.max(proximo + 20, agora - 40);
  setTimeout(processar, Math.max(10, Math.round(proximo - agora)));
}
processar();
process.on('disconnect', () => process.exit(0));
