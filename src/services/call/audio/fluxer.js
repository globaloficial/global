const {
  Room, RoomEvent, TrackKind, TrackSource, TrackPublishOptions,
  LocalAudioTrack, AudioSource, AudioFrame, AudioStream
} = require('@livekit/rtc-node');
const { AMOSTRAS } = require('./mixer');

function idUsuario(identity, plataforma = 'fluxer') {
  if (plataforma === 'stoat') return /^[0-9A-HJKMNP-TV-Z]{26}$/.test(identity) ? identity : undefined;
  return /^(?:m:|user_)?(\d+)(?:_.*)?$/.exec(identity)?.[1];
}

class FilaAudio {
  pendentes = [];
  enviando = false;
  iniciando = true;
  descartados = 0;

  constructor(capturar, falha) {
    this.capturar = capturar;
    this.falha = falha;
  }

  limpar() {
    this.pendentes.length = 0;
    this.iniciando = true;
  }

  async enviar(pcm, musica = false) {
    if (this.pendentes.length >= (musica ? 75 : 12)) {
      this.pendentes.shift();
      this.descartados++;
    }
    this.pendentes.push(pcm);
    if (this.iniciando && musica && this.pendentes.length < 21) return;
    this.iniciando = false;
    if (this.enviando) return;
    this.enviando = true;
    try {
      while (this.pendentes.length) await this.capturar(this.pendentes.shift());
    } catch {
      this.limpar();
      this.falha();
    } finally {
      this.enviando = false;
    }
  }
}

function conectarLiveKit(local, mixer, emitir) {
  const { chave } = local;
  const sala = new Room();
  const fonte = new AudioSource(48000, 1, 1000);
  const trilha = LocalAudioTrack.createAudioTrack('Global', fonte);
  const leitores = new Map();
  const pedidos = new Set();
  let encerrada = false;
  let conectando = false;
  const fila = new FilaAudio(pcm => fonte.captureFrame(new AudioFrame(pcm, 48000, 1, AMOSTRAS)), falha);

  function falha() {
    if (!encerrada) emitir('falha');
  }

  function cancelar(sid) {
    const leitor = leitores.get(sid);
    leitores.delete(sid);
    if (leitor) leitor.cancel().catch(() => {});
  }

  async function ouvir(track, pub, participante) {
    const id = idUsuario(participante.identity, local.plataforma);
    if (track.kind !== TrackKind.KIND_AUDIO || !id || !mixer.permite(chave, id) || encerrada) return;
    cancelar(pub.sid);
    const stream = new AudioStream(track, { sampleRate: 48000, numChannels: 1, frameSizeMs: 20 });
    const leitor = stream.getReader();
    leitores.set(pub.sid, leitor);
    try {
      while (!encerrada && mixer.permite(chave, id)) {
        const { done, value } = await leitor.read();
        if (done || leitores.get(pub.sid) !== leitor) break;
        mixer.receber(chave, id, value.data);
      }
    } finally {
      if (leitores.get(pub.sid) === leitor) cancelar(pub.sid);
    }
  }

  function atualizar() {
    if (encerrada || !sala.isConnected) return;
    if (!mixer.destinos.size) {
      fila.limpar();
      fonte.clearQueue();
    }
    for (const p of sala.remoteParticipants.values()) {
      const id = idUsuario(p.identity, local.plataforma);
      for (const pub of p.trackPublications.values()) {
        if (pub.kind !== TrackKind.KIND_AUDIO || pub.source === TrackSource.SOURCE_SCREENSHARE_AUDIO) continue;
        const permitir = !!id && mixer.permite(chave, id);
        if (permitir === pedidos.has(pub.sid)) continue;
        if (permitir) pedidos.add(pub.sid);
        else {
          pedidos.delete(pub.sid);
          cancelar(pub.sid);
        }
        pub.setSubscribed(permitir);
      }
    }
  }

  sala.on(RoomEvent.Disconnected, falha);
  sala.on(RoomEvent.Reconnecting, () => emitir('aguardando'));
  sala.on(RoomEvent.Reconnected, () => { atualizar(); emitir('pronto'); });
  sala.on(RoomEvent.TrackPublished, atualizar);
  sala.on(RoomEvent.TrackSubscribed, (t, p, u) => ouvir(t, p, u).catch(falha));
  sala.on(RoomEvent.TrackUnsubscribed, (_, p) => cancelar(p.sid));
  sala.on(RoomEvent.TrackUnpublished, p => { cancelar(p.sid); pedidos.delete(p.sid); });

  async function conectar(dados) {
    if (dados.e2ee_key) return emitir('incompativel');
    if (conectando || !dados.endpoint) return falha();
    conectando = true;
    const url = new URL(dados.endpoint.includes('://') ? dados.endpoint : 'wss://' + dados.endpoint);
    const token = dados.token || url.searchParams.get('access_token');
    if (!token || !['https:', 'wss:'].includes(url.protocol)) return falha();
    const caminho = url.pathname.replace(/\/rtc\/?$/, '');
    await sala.connect('wss://' + url.host + caminho, token, { autoSubscribe: false, dynacast: false });
    if (encerrada) return sala.disconnect();
    await sala.localParticipant.publishTrack(trilha, new TrackPublishOptions({
      source: TrackSource.SOURCE_MICROPHONE, dtx: false, red: true, audioEncoding: { maxBitrate: 64000n }
    }));
    atualizar();
    emitir('pronto');
  }

  return {
    atualizar,
    sinal(tipo, dados) {
      if (tipo === 'servidor') conectar(dados).catch(falha);
    },
    enviar(pcm, musica) {
      if (!encerrada && sala.isConnected) fila.enviar(pcm, musica);
    },
    descartes() {
      const total = fila.descartados;
      fila.descartados = 0;
      return total;
    },
    silenciar() {
      fila.iniciando = true;
    },
    async fechar() {
      encerrada = true;
      fila.limpar();
      for (const sid of leitores.keys()) cancelar(sid);
      await sala.disconnect().catch(() => {});
      await trilha.close(false);
      await fonte.close();
    }
  };
}

module.exports = { conectarLiveKit, idUsuario, FilaAudio };
