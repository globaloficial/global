const Opus = require('opusscript');
const { joinVoiceChannel, VoiceConnectionStatus, EndBehaviorType } = require('@discordjs/voice');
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
  conexao.on(VoiceConnectionStatus.Ready, () => emitir('pronto'));
  conexao.on(VoiceConnectionStatus.Disconnected, falha);
  conexao.on(VoiceConnectionStatus.Destroyed, falha);

  function ouvir(id) {
    if (encerrada || entradas.has(id) || !mixer.permite(chave, id)) return;
    const decoder = new Opus(48000, 1, Opus.Application.VOIP);
    const entrada = conexao.receiver.subscribe(id, { end: { behavior: EndBehaviorType.Manual } });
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
      for (const entrada of entradas.values()) entrada.destroy();
      encoder.delete();
      if (conexao.state.status !== VoiceConnectionStatus.Destroyed) conexao.destroy();
    }
  };
}

module.exports = { conectarDiscord };
