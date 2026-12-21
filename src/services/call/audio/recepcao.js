class CabecalhoRtp {
  atual = null;
  udp = null;

  constructor(mapa) {
    this.mapa = mapa;
    this.tipoOpus = require('@discordjs/voice').RTP_OPUS_PAYLOAD_TYPE;
  }

  ler = pacote => {
    this.atual = null;
    if (pacote.length < 12 || pacote[0] >> 6 !== 2 || (pacote[1] & 127) !== this.tipoOpus) return;
    const ssrc = pacote.readUInt32BE(8);
    const usuario = this.mapa.get(ssrc);
    if (usuario) this.atual = {
      id: usuario.userId, ssrc, sequencia: pacote.readUInt16BE(2), tempo: pacote.readUInt32BE(4)
    };
  };

  limpar = () => { this.atual = null; };

  conectar(udp) {
    this.udp?.off('message', this.ler);
    this.udp?.off('message', this.limpar);
    this.limpar();
    this.udp = udp;
    udp?.prependListener('message', this.ler);
    udp?.on('message', this.limpar);
  }
}

function metricasDiscord() {
  return { amostras: 0, compensadas: 0, erros: 0, perdidos: 0, semRtp: 0 };
}

const distancia = (a, b) => (a - b) & 65535;

class RecepcaoMusical {
  pendentes = new Map();
  proximo = null;
  tempo = null;
  ssrc = null;
  timer = null;
  ultimo = 0;

  constructor(decoder, entregar, metricas) {
    this.decoder = decoder;
    this.entregar = entregar;
    this.metricas = metricas;
  }

  limpar() {
    clearTimeout(this.timer);
    this.timer = null;
    this.pendentes.clear();
    this.proximo = this.tempo = null;
  }

  receber(pacote, rtp) {
    const agora = performance.now();
    if (!rtp || rtp.ssrc !== this.ssrc || agora - this.ultimo > 1000) {
      if (!rtp) this.drenar(true);
      this.limpar();
      this.ssrc = rtp?.ssrc;
    }
    this.ultimo = agora;
    if (!rtp) {
      this.metricas.semRtp++;
      this.decodificar(pacote, null);
      return;
    }
    const { sequencia } = rtp;
    this.proximo ??= sequencia;
    if (distancia(sequencia, this.proximo) >= 32768 || this.pendentes.has(sequencia)) return;
    this.pendentes.set(sequencia, { pacote, tempo: rtp.tempo });
    this.drenar(false);
  }

  drenar(forcar) {
    while (this.pendentes.size) {
      if (!this.pendentes.has(this.proximo)) {
        if (!forcar && this.pendentes.size < 6) break;
        let salto = Infinity;
        for (const seq of this.pendentes.keys()) salto = Math.min(salto, distancia(seq, this.proximo));
        this.metricas.perdidos += salto;
        this.proximo = (this.proximo + salto) & 65535;
      }
      const { pacote, tempo } = this.pendentes.get(this.proximo);
      this.pendentes.delete(this.proximo);
      this.proximo = (this.proximo + 1) & 65535;
      this.decodificar(pacote, tempo);
    }
    if (!this.pendentes.size) {
      clearTimeout(this.timer);
      this.timer = null;
    } else if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.drenar(true);
      }, 100);
    }
  }

  decodificar(pacote, tempo) {
    const falta = this.tempo == null || tempo == null ? 0 : (tempo - this.tempo) >>> 0;
    if (falta > 0 && falta <= 2880 && falta % 120 === 0) {
      try {
        const plc = this.decoder.decode(Buffer.alloc(0));
        const n = Math.min(falta, plc.byteLength / 2);
        this.entregar(new Int16Array(plc.buffer, plc.byteOffset, n));
        this.metricas.compensadas += n;
      } catch {
        this.metricas.erros++;
      }
    }
    try {
      const dados = this.decoder.decode(pacote);
      const pcm = new Int16Array(dados.buffer, dados.byteOffset, dados.length / 2);
      this.tempo = tempo == null ? null : (tempo + pcm.length) >>> 0;
      this.metricas.amostras += pcm.length;
      this.entregar(pcm);
    } catch {
      this.metricas.erros++;
      this.tempo = tempo;
    }
  }
}

module.exports = { CabecalhoRtp, RecepcaoMusical, metricasDiscord };
