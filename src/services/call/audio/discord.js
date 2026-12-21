const { Readable } = require('node:stream');
const Opus = require('opusscript');
const {
  joinVoiceChannel, VoiceConnectionStatus, createAudioPlayer, createAudioResource,
  StreamType, EndBehaviorType, AudioPlayerStatus, NoSubscriberBehavior
} = require('@discordjs/voice');
const { AMOSTRAS } = require('./mixer');

function conectarDiscord(local, mixer, emitir) {
  const { guildId, canalId, chave } = local;
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
  const encoder = new Opus(48000, 1, Opus.Application.AUDIO);
  encoder.setBitrate(64000);
  const entradas = new Map();
  let adaptador;
  let saida;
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
  conexao.subscribe(player);
  function falha() {
    if (!encerrada) emitir('falha');
  }
  player.on('error', falha);
  conexao.on('error', falha);
  conexao.on(VoiceConnectionStatus.Ready, () => emitir('pronto'));
  conexao.on(VoiceConnectionStatus.Disconnected, falha);
  conexao.on(VoiceConnectionStatus.Destroyed, falha);

  function ouvir(id) {
    if (encerrada || entradas.has(id) || !mixer.permite(chave, id)) return;
    const decoder = new Opus(48000, 1, Opus.Application.VOIP);
    const entrada = conexao.receiver.subscribe(id, {
      end: { behavior: EndBehaviorType.AfterInactivity, duration: 500 }
    });
    entradas.set(id, entrada);
    entrada.on('data', pacote => {
      if (!mixer.permite(chave, id)) return;
      try {
        const dados = decoder.decode(pacote);
        mixer.receber(chave, id, new Int16Array(dados.buffer, dados.byteOffset, dados.length / 2));
      } catch {
        return;
      }
    });
    entrada.on('error', () => entrada.destroy());
    entrada.once('close', () => {
      if (entradas.get(id) === entrada) entradas.delete(id);
      decoder.delete();
    });
  }

  conexao.receiver.speaking.on('start', ouvir);
  return {
    sinal(tipo, dados) {
      if (tipo === 'estado') adaptador.onVoiceStateUpdate(dados);
      if (tipo === 'servidor') adaptador.onVoiceServerUpdate(dados);
    },
    atualizar() {
      for (const [id, stream] of entradas) if (!mixer.permite(chave, id)) stream.destroy();
      for (const id of conexao.receiver.speaking.users.keys()) ouvir(id);
      if (!mixer.destinos.size) player.stop(true);
    },
    enviar(pcm) {
      if (conexao.state.status !== VoiceConnectionStatus.Ready) return;
      if (!saida || saida.destroyed || player.state.status === AudioPlayerStatus.Idle) {
        saida?.destroy();
        saida = new Readable({ objectMode: true, highWaterMark: 4, read() {} });
        player.play(createAudioResource(saida, { inputType: StreamType.Opus, silencePaddingFrames: 0 }));
      }
      if (saida.readableLength >= 6) saida.read();
      saida.push(encoder.encode(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength), AMOSTRAS));
    },
    fechar() {
      encerrada = true;
      for (const entrada of entradas.values()) entrada.destroy();
      player.stop(true);
      saida?.destroy();
      encoder.delete();
      if (conexao.state.status !== VoiceConnectionStatus.Destroyed) conexao.destroy();
    }
  };
}

module.exports = { conectarDiscord };
