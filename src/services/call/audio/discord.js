const Opus = require('opusscript');
const { DecoderDiscord } = require('./decoder');
const { joinVoiceChannel, VoiceConnectionStatus, EndBehaviorType } = require('@discordjs/voice');
const { CabecalhoRtp, RecepcaoMusical, metricasDiscord } = require('./recepcao');
const { AMOSTRAS } = require('./mixer');

function conectarDiscord(local, mixer, emitir) {
  const { guildId, canalId, chave } = local;
  const encoder = new Opus(48000, 1, Opus.Application.AUDIO);
  encoder.setBitrate(64000);
  const entradas = new Map();
  let adaptador;
  let encerrada = false;
  const conexao = joinVoiceChannel({
    guildId, channelId: canalId, selfDeaf: false, selfMute: false,
    adapterCreator: metodos => {
      adaptador = metodos;
      return {
        sendPayload: pacote => { if (!encerrada) emitir('gateway', pacote); return true; },
        destroy: () => {}
      };
    }
  });
  function falha() {
    if (!encerrada) emitir('falha');
  }
  conexao.on('error', falha);
  const cabecalho = new CabecalhoRtp(conexao.receiver.ssrcMap);
  const metricas = metricasDiscord();
  conexao.on(VoiceConnectionStatus.Ready, (_, estado) => {
    const rede = estado.networking.state;
    cabecalho.conectar('udp' in rede ? rede.udp : null);
    emitir('pronto');
  });
  conexao.on(VoiceConnectionStatus.Disconnected, falha);
  conexao.on(VoiceConnectionStatus.Destroyed, falha);

  function ouvir(id) {
    if (encerrada || entradas.has(id) || !mixer.permite(chave, id)) return;
    const bot = mixer.destinos.get(chave).get(id).bot;
    const decoder = new DecoderDiscord(bot);
    const musica = bot ? new RecepcaoMusical(decoder, pcm => mixer.receber(chave, id, pcm), metricas) : null;
    const entrada = conexao.receiver.subscribe(id, { end: { behavior: EndBehaviorType.Manual } });
    entradas.set(id, entrada);
    entrada.on('data', pacote => {
      if (!mixer.permite(chave, id)) return;
      if (musica) {
        const rtp = cabecalho.atual;
        musica.receber(pacote, rtp?.id === id ? rtp : null);
        return;
      }
      try {
        const dados = decoder.decode(pacote);
        mixer.receber(chave, id, new Int16Array(dados.buffer, dados.byteOffset, dados.length / 2));
      } catch {
        return;
      }
    });
    entrada.on('error', () => {
      if (bot) metricas.erros++;
      entrada.destroy();
    });
    entrada.once('close', () => {
      if (entradas.get(id) === entrada) entradas.delete(id);
      musica?.limpar();
      decoder.delete();
      if (!encerrada && mixer.permite(chave, id)) setTimeout(() => ouvir(id), 100).unref();
    });
  }

  conexao.receiver.speaking.on('start', ouvir);
  return {
    metricas,
    sinal(tipo, dados) {
      if (tipo === 'estado') adaptador.onVoiceStateUpdate(dados);
      if (tipo === 'servidor') adaptador.onVoiceServerUpdate(dados);
    },
    atualizar() {
      for (const [id, stream] of entradas) if (!mixer.permite(chave, id)) stream.destroy();
      for (const id of mixer.destinos.get(chave)?.keys() || []) ouvir(id);
      if (!mixer.destinos.size) conexao.setSpeaking(false);
    },
    enviar(pcm) {
      if (conexao.state.status !== VoiceConnectionStatus.Ready) return;
      const audio = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
      conexao.playOpusPacket(encoder.encode(audio, AMOSTRAS));
    },
    silenciar() {
      if (!encerrada) conexao.setSpeaking(false);
    },
    fechar() {
      encerrada = true;
      cabecalho.conectar(null);
      for (const entrada of entradas.values()) entrada.destroy();
      encoder.delete();
      if (conexao.state.status !== VoiceConnectionStatus.Destroyed) conexao.destroy();
    }
  };
}

module.exports = { conectarDiscord };
