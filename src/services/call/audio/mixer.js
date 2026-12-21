const AMOSTRAS = 960;
const PICO = 31000;

class Fonte {
  fila = [];
  parcial = new Int16Array(AMOSTRAS);
  pos = 0;
  ultimo = 0;
  faltas = 0;
  cauda = 0;

  constructor(origem, usuario, bot, espera) {
    this.origem = origem;
    this.usuario = usuario;
    this.bot = bot;
    this.reserva = bot ? espera * 5 : espera;
    this.espera = this.reserva;
    this.limite = Math.max(6, espera * 3, this.reserva * 2 + 2);
  }

  receber(pcm) {
    let i = 0;
    while (i < pcm.length) {
      const n = Math.min(AMOSTRAS - this.pos, pcm.length - i);
      this.parcial.set(pcm.subarray(i, i + n), this.pos);
      i += n;
      this.pos += n;
      if (this.pos === AMOSTRAS) {
        if (this.fila.length >= this.limite) this.fila.shift();
        this.fila.push(this.parcial);
        this.parcial = new Int16Array(AMOSTRAS);
        this.pos = 0;
      }
    }
  }

  ler(agora) {
    if (!this.fila.length) {
      this.faltas++;
      if (this.faltas === 5) {
        this.espera = this.reserva;
        this.pos = 0;
      }
      if (this.faltas !== 1 || !this.cauda || !this.reserva) return null;
      const fim = new Int16Array(AMOSTRAS);
      for (let i = 0; i < 240; i++) fim[i] = this.cauda * (1 - i / 240);
      return fim;
    }
    if (this.espera > 0) {
      this.espera--;
      return null;
    }
    const pcm = this.fila.shift();
    if (this.faltas && this.reserva) {
      for (let i = 0; i < 120; i++) pcm[i] *= i / 120;
    }
    this.faltas = 0;
    this.cauda = pcm[AMOSTRAS - 1];
    let pico = 0;
    for (let i = 0; i < pcm.length && pico <= 110; i++) pico = Math.max(pico, Math.abs(pcm[i]));
    if (pico > 110) this.ultimo = agora;
    return pico ? pcm : null;
  }
}

class Saida {
  soma = new Float32Array(AMOSTRAS);
  ganho = 1;
  ultima = 0;
  musica = false;

  misturar(entradas, destino, agora) {
    const soma = this.soma;
    soma.fill(0);
    this.musica = false;
    let recebeu = false;
    for (const e of entradas) {
      if (e.origem === destino) continue;
      recebeu = true;
      if (e.bot && e.ganho > 0) this.musica = true;
      for (let i = 0; i < AMOSTRAS; i++) soma[i] += e.pcm[i] * e.ganho;
    }
    if (recebeu) this.ultima = agora;
    else if (!this.ultima || agora - this.ultima > 200) return null;

    let pico = 0;
    for (let i = 0; i < AMOSTRAS; i++) pico = Math.max(pico, Math.abs(soma[i]));
    const alvo = pico > PICO ? PICO / pico : 1;
    const inicio = Math.min(this.ganho, alvo);
    this.ganho = inicio + (alvo - inicio) * 0.12;
    const passo = (this.ganho - inicio) / AMOSTRAS;
    const pcm = new Int16Array(AMOSTRAS);
    for (let i = 0; i < AMOSTRAS; i++) pcm[i] = Math.round(soma[i] * (inicio + passo * i));
    return pcm;
  }
}

class Mixer {
  fontes = new Map();
  destinos = new Map();
  saidas = new Map();

  constructor(espera = 4) {
    this.espera = espera;
  }

  configurar(canais, volume, musica) {
    this.destinos.clear();
    for (const { chave, usuarios } of canais) {
      const entradas = new Map();
      for (const { id, bot } of usuarios) entradas.set(id, { bot: !!bot, ganho: (bot ? musica : volume) / 100 });
      this.destinos.set(chave, entradas);
    }
    for (const [id, fonte] of this.fontes) {
      const entrada = this.destinos.get(fonte.origem)?.get(fonte.usuario);
      if (!entrada || entrada.bot !== fonte.bot) this.fontes.delete(id);
    }
    for (const chave of this.saidas.keys()) if (!this.destinos.has(chave)) this.saidas.delete(chave);
  }

  permite(origem, usuario) {
    return this.destinos.get(origem)?.has(usuario) || false;
  }

  receber(origem, usuario, pcm) {
    const entrada = this.destinos.get(origem)?.get(usuario);
    if (!entrada) return;
    const id = origem + '/' + usuario;
    let fonte = this.fontes.get(id);
    if (!fonte) {
      fonte = new Fonte(origem, usuario, entrada.bot, this.espera);
      this.fontes.set(id, fonte);
    }
    fonte.receber(pcm);
  }

  ciclo(agora, enviar, silenciar = null) {
    const entradas = [];
    const falando = [];
    for (const [id, f] of this.fontes) {
      const pcm = f.ler(agora);
      if (pcm) entradas.push({ origem: f.origem, bot: f.bot, ganho: this.destinos.get(f.origem).get(f.usuario).ganho, pcm });
      if (f.ultimo && agora - f.ultimo < 450) falando.push(id);
    }
    for (const destino of this.destinos.keys()) {
      let saida = this.saidas.get(destino);
      if (!saida) {
        if (!entradas.some(e => e.origem !== destino)) continue;
        saida = new Saida();
        this.saidas.set(destino, saida);
      }
      const pcm = saida.misturar(entradas, destino, agora);
      if (pcm) enviar(destino, pcm, saida.musica);
      else {
        this.saidas.delete(destino);
        silenciar?.(destino);
      }
    }
    return falando;
  }
}

module.exports = { Mixer, AMOSTRAS };
