const AMOSTRAS = 960;

class Mixer {
  fontes = new Map();
  destinos = new Map();

  configurar(canais, volume, musica) {
    this.destinos.clear();
    for (const { chave, usuarios } of canais) {
      const ganhos = new Map();
      for (const { id, bot } of usuarios) ganhos.set(id, (bot ? musica : volume) / 100);
      this.destinos.set(chave, ganhos);
    }
    for (const [id, fonte] of this.fontes) {
      if (!this.permite(fonte.origem, fonte.usuario)) this.fontes.delete(id);
    }
  }

  permite(origem, usuario) {
    return this.destinos.get(origem)?.has(usuario) || false;
  }

  receber(origem, usuario, pcm) {
    if (!this.permite(origem, usuario)) return;
    const id = origem + '/' + usuario;
    let fonte = this.fontes.get(id);
    if (!fonte) {
      fonte = { origem, usuario, fila: [], parcial: new Int16Array(AMOSTRAS), pos: 0, ultimo: 0 };
      this.fontes.set(id, fonte);
    }
    let i = 0;
    while (i < pcm.length) {
      const n = Math.min(AMOSTRAS - fonte.pos, pcm.length - i);
      fonte.parcial.set(pcm.subarray(i, i + n), fonte.pos);
      i += n;
      fonte.pos += n;
      if (fonte.pos === AMOSTRAS) {
        if (fonte.fila.length === 6) fonte.fila.shift();
        fonte.fila.push(fonte.parcial);
        fonte.parcial = new Int16Array(AMOSTRAS);
        fonte.pos = 0;
      }
    }
  }

  ciclo(agora, enviar) {
    const entradas = [];
    const falando = [];
    for (const [id, f] of this.fontes) {
      const pcm = f.fila.shift();
      if (pcm && pcm.some(x => Math.abs(x) > 110)) {
        f.ultimo = agora;
        entradas.push({ origem: f.origem, ganho: this.destinos.get(f.origem).get(f.usuario), pcm });
      }
      if (f.ultimo && agora - f.ultimo < 450) falando.push(id);
    }
    for (const destino of this.destinos.keys()) {
      const outras = entradas.filter(e => e.origem !== destino);
      if (!outras.length) continue;
      const saida = new Int16Array(AMOSTRAS);
      const escala = 1 / Math.sqrt(outras.length);
      for (let i = 0; i < AMOSTRAS; i++) {
        let soma = 0;
        for (const e of outras) soma += e.pcm[i] * e.ganho;
        saida[i] = Math.max(-32768, Math.min(32767, Math.round(soma * escala)));
      }
      enviar(destino, saida);
    }
    return falando;
  }
}

module.exports = { Mixer, AMOSTRAS };
