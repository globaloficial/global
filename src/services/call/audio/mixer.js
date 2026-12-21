const AMOSTRAS = 960;

class Mixer {
  fontes = new Map();
  destinos = new Map();
  ultimasSaidas = new Map();

  constructor(espera = 4) {
    this.espera = espera;
    this.limite = Math.max(6, espera * 3);
  }

  configurar(canais, volume, musica) {
    this.destinos.clear();
    if (!canais.length) this.ultimasSaidas.clear();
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
      fonte = { origem, usuario, fila: [], parcial: new Int16Array(AMOSTRAS), pos: 0, ultimo: 0, espera: this.espera, faltas: 0, cauda: 0 };
      this.fontes.set(id, fonte);
    }
    let i = 0;
    while (i < pcm.length) {
      const n = Math.min(AMOSTRAS - fonte.pos, pcm.length - i);
      fonte.parcial.set(pcm.subarray(i, i + n), fonte.pos);
      i += n;
      fonte.pos += n;
      if (fonte.pos === AMOSTRAS) {
        if (fonte.fila.length >= this.limite) fonte.fila.shift();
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
      const ganho = this.destinos.get(f.origem).get(f.usuario);
      if (!f.fila.length) {
        f.faltas++;
        if (f.faltas === 1 && f.cauda && this.espera) {
          const pcm = new Int16Array(AMOSTRAS);
          for (let i = 0; i < 240; i++) pcm[i] = f.cauda * (1 - i / 240);
          entradas.push({ origem: f.origem, ganho, pcm, audivel: false });
        }
        if (f.faltas >= 5) f.espera = this.espera;
      } else if (f.espera > 0) f.espera--;
      else {
        const pcm = f.fila.shift();
        const audivel = pcm.some(x => Math.abs(x) > 110);
        if (audivel) f.ultimo = agora;
        if (f.faltas && this.espera) {
          for (let i = 0; i < 120; i++) pcm[i] *= i / 120;
        }
        f.faltas = 0;
        f.cauda = pcm[AMOSTRAS - 1];
        entradas.push({ origem: f.origem, ganho, pcm, audivel });
      }
      if (f.ultimo && agora - f.ultimo < 450) falando.push(id);
    }
    for (const destino of this.destinos.keys()) {
      const outras = entradas.filter(e => e.origem !== destino);
      if (outras.length) this.ultimasSaidas.set(destino, agora);
      else if (!this.ultimasSaidas.has(destino) || agora - this.ultimasSaidas.get(destino) > 200) continue;
      const saida = new Int16Array(AMOSTRAS);
      const escala = 1 / Math.sqrt(Math.max(1, outras.filter(e => e.audivel).length));
      for (const e of outras) e.ganhoFinal = e.ganho * escala;
      for (let i = 0; i < AMOSTRAS; i++) {
        let soma = 0;
        for (const e of outras) soma += e.pcm[i] * e.ganhoFinal;
        saida[i] = Math.max(-32768, Math.min(32767, Math.round(soma)));
      }
      enviar(destino, saida);
    }
    return falando;
  }
}

module.exports = { Mixer, AMOSTRAS };
