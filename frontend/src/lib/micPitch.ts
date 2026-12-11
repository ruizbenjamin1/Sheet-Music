/**
 * Detector de altura para el micrófono (E4-06), una nota por vez. Lógica pura, sin DOM ni Web
 * Audio (se prueba con `node --test`, tests/micPitch.test.ts). Algoritmo propio: McLeod Pitch
 * Method (NSDF, "normalized square difference function") con la autocorrelación por FFT.
 *
 * Dos capas:
 * - `analyzeFrame(frame, sampleRate)`: la altura de un bloque (~2048 muestras), con su claridad
 *   (0–1, qué tan periódico es) y su volumen (RMS en dBFS).
 * - `createMicDetector(sampleRate)`: recibe el audio de a pedazos y decide cuándo empieza y
 *   termina cada nota (ataque por subida de energía o por cambio de altura estable, estabilidad
 *   de varios bloques, errores de octava del piano), con el momento del ataque.
 *
 * Ver `docs/audio.md`, "Micrófono (E4-06)".
 */

// ---------------------------------------------------------------------------------------------
// Altura de un bloque (McLeod)
// ---------------------------------------------------------------------------------------------

export type FramePitch = {
  /** Frecuencia fundamental en Hz, o `null` si no hay una altura clara. */
  freq: number | null
  /** Qué tan periódico es el bloque (pico de la NSDF elegido, 0–1). */
  clarity: number
  /** Volumen: RMS (0–1) y en dBFS. */
  rms: number
  db: number
}

export type PitchOptions = {
  /** Frecuencia más grave que se busca (Hz). El largo del bloque pone otro límite: ver `MIN_FREQ`. */
  minFreq?: number
  /** Frecuencia más aguda (Hz). */
  maxFreq?: number
  /** Umbral de McLeod: el primer pico de la NSDF que llegue a `k` × el más alto (0,8–1). */
  k?: number
}

/** La0 = 27,5 Hz y Do8 = 4186 Hz: el piano entero (con 2048 muestras abajo se llega a ~Sol1, ver docs). */
export const MIN_FREQ = 27.5
export const MAX_FREQ = 4300
export const MCLEOD_K = 0.9

const SILENT_RMS = 1e-5
/**
 * El período más largo que se busca, como fracción del bloque. Con menos de ~2,2 períodos en el
 * bloque la comparación es ruidosa y la nota aparece y desaparece. Con 2048 muestras: ~52 Hz
 * (La1) a 48 kHz, ~48 Hz (Sol1) a 44,1 kHz.
 */
const MAX_LAG_FRACTION = 0.45

/** Altura MIDI (con decimales) de una frecuencia: 69 = La4 = 440 Hz. */
export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440)
}

export function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

function toDb(rms: number): number {
  return 20 * Math.log10(Number.isFinite(rms) ? Math.max(rms, 1e-10) : 1e-10)
}

// FFT compleja radix-2 en el lugar (re, im de largo potencia de 2).
const twiddles = new Map<number, { cos: Float64Array; sin: Float64Array }>()

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  let tw = twiddles.get(n)
  if (!tw) {
    tw = { cos: new Float64Array(n / 2), sin: new Float64Array(n / 2) }
    for (let i = 0; i < n / 2; i++) {
      tw.cos[i] = Math.cos((-2 * Math.PI * i) / n)
      tw.sin[i] = Math.sin((-2 * Math.PI * i) / n)
    }
    twiddles.set(n, tw)
  }
  // Orden de bits invertido.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      let t = re[i]
      re[i] = re[j]
      re[j] = t
      t = im[i]
      im[i] = im[j]
      im[j] = t
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const step = n / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = tw.cos[k * step]
        const wi = tw.sin[k * step]
        const a = start + k
        const b = a + half
        const xr = re[b] * wr - im[b] * wi
        const xi = re[b] * wi + im[b] * wr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
      }
    }
  }
}

function nextPow2(n: number): number {
  let p = 1
  while (p < n) p <<= 1
  return p
}

/**
 * La altura de un bloque de audio (McLeod Pitch Method):
 * 1. NSDF n(τ) = 2·r(τ) / m(τ), con r = autocorrelación (por FFT, O(N log N)) y m = Σ x² de las
 *    dos partes que se comparan (con sumas acumuladas). Vale 1 si el bloque se repite justo cada τ.
 * 2. "Picos clave": el máximo de cada tramo positivo de n(τ), después del primer cruce por cero.
 * 3. Se elige el **primer** pico clave (afinado con una parábola) que llega a `k` × el más alto (así no se toma el doble del
 *    período, el error de octava típico de la autocorrelación) y se afina con una parábola.
 * El período más largo que se busca es el 45 % del bloque (`MAX_LAG_FRACTION`).
 */
export function analyzeFrame(frame: ArrayLike<number>, sampleRate: number, options: PitchOptions = {}): FramePitch {
  const n = frame.length
  // Bloque vacío: silencio (sin esto, 0 / 0 = NaN en el volumen y en el ruido de fondo).
  if (n === 0) return { freq: null, clarity: 0, rms: 0, db: toDb(0) }
  // Un valor que no es número (NaN, ±∞) cuenta como silencio.
  const at = (i: number) => (Number.isFinite(frame[i]) ? frame[i] : 0)
  let mean = 0
  for (let i = 0; i < n; i++) mean += at(i)
  mean /= n
  const p = nextPow2(2 * n)
  const re = new Float64Array(p)
  const im = new Float64Array(p)
  let sumSq = 0
  for (let i = 0; i < n; i++) {
    const v = at(i) - mean
    re[i] = v
    sumSq += v * v
  }
  const rms = Math.sqrt(sumSq / n)
  const db = toDb(rms)
  if (rms < SILENT_RMS || n < 64) return { freq: null, clarity: 0, rms, db }

  // Sumas acumuladas de x² para m(τ).
  const cum = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + re[i] * re[i]

  // Autocorrelación: IFFT(|FFT(x)|²). El espectro de potencia es real y par: una FFT directa
  // da lo mismo que la inversa (salvo el factor p).
  fft(re, im)
  for (let i = 0; i < p; i++) {
    re[i] = re[i] * re[i] + im[i] * im[i]
    im[i] = 0
  }
  fft(re, im)

  const minFreq = Math.max(options.minFreq ?? MIN_FREQ, 1)
  const maxFreq = options.maxFreq ?? MAX_FREQ
  const k = options.k ?? MCLEOD_K
  const maxLag = Math.min(Math.floor(n * MAX_LAG_FRACTION), Math.ceil(sampleRate / minFreq) + 1)
  const minLag = Math.max(2, Math.floor(sampleRate / maxFreq))

  const nsdf = new Float64Array(maxLag + 2)
  for (let tau = 0; tau <= maxLag + 1 && tau < n; tau++) {
    const m = cum[n - tau] + (cum[n] - cum[tau])
    nsdf[tau] = m > 0 ? (2 * (re[tau] / p)) / m : 0
  }

  // Picos clave: el máximo de cada tramo positivo, después de que n(τ) baja de cero la primera vez.
  const peaks: number[] = []
  let tau = 1
  while (tau < maxLag && nsdf[tau] > 0) tau++
  let best = -1
  for (; tau <= maxLag; tau++) {
    const v = nsdf[tau]
    if (v > 0) {
      if (best < 0 || v > nsdf[best]) best = tau
    } else if (best >= 0) {
      peaks.push(best)
      best = -1
    }
  }
  // Un tramo que sigue abierto en el límite solo cuenta si su máximo es un pico de verdad.
  if (best >= 0 && best < maxLag) peaks.push(best)

  // Cada pico afinado con una parábola por los tres puntos: en las notas agudas el período cae
  // entre dos muestras y sin esto el pico de verdad parece más bajo que el del doble.
  const refined = peaks
    .filter((t) => t >= minLag)
    .map((t) => {
      const a = nsdf[t - 1]
      const b = nsdf[t]
      const c = nsdf[t + 1]
      const denom = a - 2 * b + c
      const shift = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0
      return { period: t + shift, value: Math.min(1, b - 0.25 * (a - c) * shift) }
    })
  let top = 0
  for (const r of refined) if (r.value > top) top = r.value
  if (top <= 0) return { freq: null, clarity: 0, rms, db }
  const chosen = refined.find((r) => r.value >= k * top)!
  const clarity = chosen.value
  const freq = sampleRate / chosen.period
  if (freq < minFreq || freq > maxFreq || chosen.period > maxLag) return { freq: null, clarity, rms, db }
  return { freq, clarity, rms, db }
}

// ---------------------------------------------------------------------------------------------
// Notas: ataque, estabilidad y final
// ---------------------------------------------------------------------------------------------

export type MicNoteEvent = {
  type: 'on' | 'off'
  midi: number
  /** Fuerza estimada 1–127 al empezar; 0 al terminar. */
  velocity: number
  /** Momento en segundos, en la escala de `endTime` de `process` (el del AudioContext). */
  time: number
}

export type DetectorOptions = PitchOptions & {
  /** Muestras por bloque que se analiza (~43 ms a 48 kHz). */
  frameSize?: number
  /** Cada cuántas muestras se analiza un bloque (los bloques se superponen). */
  hopSize?: number
  /** Cuántos análisis seguidos con la misma nota hacen falta para darla por buena. */
  stableFrames?: number
  /** Claridad mínima (0–1) para creer la altura. */
  minClarity?: number
  /** Volumen mínimo (dBFS) para que algo sea una nota. */
  minDb?: number
  /** Sobre el ruido de fondo medido, cuántos dB tiene que estar una nota. */
  floorMarginDb?: number
  /** Subida de energía (dB) contra lo anterior que cuenta como un ataque nuevo. */
  onsetDb?: number
  /** Una nota termina si baja tantos dB desde su pico (en el piano decae sola). */
  decayDb?: number
  /** Notas más grave y más aguda que se aceptan (MIDI). */
  minMidi?: number
  maxMidi?: number
}

export const DETECTOR_DEFAULTS = {
  frameSize: 2048,
  hopSize: 512,
  stableFrames: 3,
  minClarity: 0.8,
  minDb: -60,
  floorMarginDb: 12,
  onsetDb: 6,
  decayDb: 32,
  minMidi: 21,
  maxMidi: 108,
} as const

/** Lo que dejó el último análisis (para el medidor de nivel y "qué nota escucha"). */
export type DetectorReading = {
  /** dBFS del último bloque. */
  db: number
  /** La nota que se está tocando ahora (la emitida), o `null`. */
  note: number | null
  /** La altura del último bloque (aunque todavía no se haya confirmado), o `null`. */
  heard: number | null
}

export type MicDetector = {
  /**
   * Suma audio (mono) cuyo último valor sonó en `endTime` (segundos). Devuelve las notas que
   * empezaron o terminaron, con el momento del ataque ya corregido (no el de cuando se confirmó).
   */
  process(samples: ArrayLike<number>, endTime: number): MicNoteEvent[]
  /** Termina la nota que suena (al dejar de escuchar). */
  flush(time: number): MicNoteEvent[]
  reading(): DetectorReading
  readonly options: Required<Omit<DetectorOptions, keyof PitchOptions>> & PitchOptions
}

/** Pedacitos para ubicar el ataque: energía de bloques de 512 muestras y, adentro, de 64. */
const ONSET_BLOCK = 512
const ONSET_PIECE = 64
/** Contra cuántos bloques anteriores se compara la energía (el más bajo). */
const ONSET_HISTORY = 3
/** Después de un ataque, no se busca otro en estos bloques (~43 ms a 48 kHz). */
const ONSET_REFRACTORY = 4
/** Un ataque sin nota confirmada se olvida después de esto (s). */
const ONSET_MAX_AGE = 0.25
/** Segundos de historia para medir el ruido de fondo. */
const FLOOR_SECONDS = 2
/** El umbral por el ruido de fondo no sube más que esto (dBFS): un cuarto ruidoso no deja sordo al detector. */
const MAX_GATE_DB = -35
/** La misma nota no se vuelve a atacar antes de esto (s). */
const MIN_RESTRIKE = 0.06
/** Análisis seguidos sin altura clara que terminan la nota. */
const RELEASE_FRAMES = 4

/** Fuerza 1–127 según el volumen (−60 a −6 dBFS). */
export function velocityFromDb(db: number): number {
  return Math.max(1, Math.min(127, Math.round(((db + 60) / 54) * 126 + 1)))
}

/** Saltos que suelen ser errores de octava del piano (armónicos 2, 3 y 4) y no una nota nueva. */
function harmonicJump(a: number, b: number): boolean {
  const d = Math.abs(a - b)
  return d === 12 || d === 19 || d === 24
}

export function createMicDetector(sampleRate: number, options: DetectorOptions = {}): MicDetector {
  const o = { ...DETECTOR_DEFAULTS, ...options }
  const frameSize = o.frameSize
  const hop = Math.max(1, Math.min(o.hopSize, frameSize))
  const pitchOptions: PitchOptions = {
    minFreq: Math.max(o.minFreq ?? MIN_FREQ, midiToFreq(o.minMidi - 0.5)),
    maxFreq: Math.min(o.maxFreq ?? MAX_FREQ, midiToFreq(o.maxMidi + 0.5)),
    k: o.k,
  }

  // Últimas `frameSize` muestras (circular) y cuántas llegaron en total.
  const ring = new Float32Array(frameSize)
  const frame = new Float32Array(frameSize)
  let total = 0
  let sinceAnalysis = 0
  // Para la fecha de cada muestra: tiempo de la muestra `total` (la próxima).
  let clock = 0

  // Ataques.
  const blockPieces = new Float64Array(ONSET_BLOCK / ONSET_PIECE)
  let blockFill = 0
  let blockEnergy = 0
  let rawEnergy = 0
  let prevSample = 0
  const history: number[] = []
  const rawBlocks: number[] = []
  const rawPieces = new Float64Array(ONSET_BLOCK / ONSET_PIECE)
  const lastRawPieces = new Float64Array(ONSET_BLOCK / ONSET_PIECE)
  let refractory = 0
  let pendingOnset: { time: number } | null = null
  let onsetSinceFrame = false

  // Notas.
  let current: { midi: number; since: number; peakDb: number } | null = null
  let candidate: { midi: number; count: number; firstTime: number } | null = null
  let unvoiced = 0
  // Ruido de fondo = el análisis más bajo de los últimos ~2 s ("estadística de mínimos").
  const floorHistory: number[] = []
  const floorLength = Math.max(8, Math.round((FLOOR_SECONDS * sampleRate) / hop))
  let floorDb = -100
  // La nota que terminó sola (decayó): no vuelve a empezar sin un ataque nuevo.
  let released: number | null = null
  let lastDb = -100
  let heard: number | null = null

  const timeOfSample = (index: number) => clock - (total - index) / sampleRate

  /**
   * Al completar un bloque de 512 muestras: ¿hubo un ataque? Se mira la energía de dos formas,
   * contra la más baja de las 3 anteriores (al volver a tocar la misma nota, el apagador deja un
   * pozo justo antes del golpe):
   * - la de la diferencia entre muestras, que realza el golpe del martillo y los armónicos agudos
   *   y casi no oscila con el período de las notas graves;
   * - la de la señal tal cual, que sirve cuando hay ruido de fondo (el ruido es "agudo" y tapa
   *   la diferencia). Con una nota grave sonando (período de más de un bloque) la energía de un
   *   bloque sube y baja sola con cada período: ahí se mide de a dos bloques.
   */
  function onBlockDone(blockStartIndex: number) {
    const diff = blockEnergy / ONSET_BLOCK
    const raw = rawEnergy / ONSET_BLOCK
    const prevDiff = history.length > 0 ? Math.min(...history) : 0
    history.push(diff)
    if (history.length > ONSET_HISTORY) history.shift()
    rawBlocks.push(raw)
    if (rawBlocks.length > ONSET_HISTORY + 2) rawBlocks.shift()
    const span = current && sampleRate / midiToFreq(current.midi) > ONSET_BLOCK ? 2 : 1
    const win = (end: number) => {
      let sum = 0
      for (let j = end - span + 1; j <= end; j++) sum += rawBlocks[j]
      return sum / span
    }
    const last = rawBlocks.length - 1
    let prevRaw = Number.POSITIVE_INFINITY
    if (last - ONSET_HISTORY - span + 1 >= 0) for (let j = last - ONSET_HISTORY; j < last; j++) prevRaw = Math.min(prevRaw, win(j))
    const rawNow = win(last)
    const keepPieces = () => lastRawPieces.set(rawPieces)

    if (refractory > 0 || history.length < ONSET_HISTORY || 10 * Math.log10(Math.max(raw, 1e-20)) < gateDb()) {
      // (El volumen de verdad tiene que pasar el umbral de nota.)
      if (refractory > 0) refractory--
      keepPieces()
      return
    }
    const jump = 10 ** (o.onsetDb / 10)
    // Dónde empieza: el primer pedacito de 64 muestras que ya supera a lo de antes.
    let onsetIndex: number | null = null
    const locate = (pieces: Float64Array, start: number, threshold: number) => {
      for (let i = 0; i < pieces.length; i++) if (pieces[i] / ONSET_PIECE >= threshold) return start + i * ONSET_PIECE
      return null
    }
    if (diff >= prevDiff * jump) {
      onsetIndex = locate(blockPieces, blockStartIndex, Math.max(prevDiff, 1e-20) * jump) ?? blockStartIndex
    } else if (rawNow >= prevRaw * jump) {
      const threshold = Math.max(prevRaw, 1e-20) * jump
      onsetIndex =
        (span === 2 ? locate(lastRawPieces, blockStartIndex - ONSET_BLOCK, threshold) : null) ??
        locate(rawPieces, blockStartIndex, threshold) ??
        blockStartIndex
    }
    keepPieces()
    if (onsetIndex === null) return
    pendingOnset = { time: timeOfSample(onsetIndex) }
    onsetSinceFrame = true
    refractory = ONSET_REFRACTORY
  }

  function gateDb(): number {
    return Math.max(o.minDb, Math.min(floorDb + o.floorMarginDb, MAX_GATE_DB))
  }

  function emitOn(events: MicNoteEvent[], midi: number, time: number, db: number) {
    current = { midi, since: time, peakDb: db }
    released = null
    unvoiced = 0
    events.push({ type: 'on', midi, velocity: velocityFromDb(db), time })
  }

  function emitOff(events: MicNoteEvent[], time: number) {
    if (!current) return
    events.push({ type: 'off', midi: current.midi, velocity: 0, time: Math.max(time, current.since) })
    current = null
  }

  function analyze(events: MicNoteEvent[]) {
    const end = total % frameSize
    frame.set(ring.subarray(end), 0)
    frame.set(ring.subarray(0, end), frameSize - end)
    const f = analyzeFrame(frame, sampleRate, pitchOptions)
    const t = timeOfSample(total - 1)
    lastDb = f.db
    floorHistory.push(f.db)
    if (floorHistory.length > floorLength) floorHistory.shift()
    floorDb = Math.min(...floorHistory)
    const gate = gateDb()
    const midiFloat = f.freq === null ? null : freqToMidi(f.freq)
    const midi = midiFloat === null ? null : Math.round(midiFloat)
    const voiced = midi !== null && f.db >= gate && f.clarity >= o.minClarity && midi >= o.minMidi && midi <= o.maxMidi
    heard = voiced ? midi : null

    if (pendingOnset && t - pendingOnset.time > ONSET_MAX_AGE) pendingOnset = null
    // Después de un ataque, la nota se vuelve a confirmar desde cero (no vale la de antes).
    if (onsetSinceFrame) {
      candidate = null
      onsetSinceFrame = false
    }

    // ¿Terminó la nota?
    if (current) {
      if (voiced) unvoiced = 0
      else unvoiced++
      if (f.db > current.peakDb && voiced && midi === current.midi) current.peakDb = f.db
      if (f.db < gate - 6 || unvoiced >= RELEASE_FRAMES || f.db < current.peakDb - o.decayDb) {
        released = current.midi
        emitOff(events, t - hop / sampleRate)
        candidate = null
      }
    }

    if (!voiced) {
      candidate = null
      return
    }
    if (candidate && candidate.midi === midi) candidate.count++
    else candidate = { midi: midi!, count: 1, firstTime: t }
    if (candidate.count < o.stableFrames) return

    // Momento del ataque: el que se ubicó por la energía o, si no hubo, una estimación (el
    // primer bloque que la oyó tenía la nota más o menos en su segunda mitad).
    const onset = pendingOnset
    const startTime = onset ? onset.time : candidate.firstTime - frameSize / (2 * sampleRate)
    if (!current) {
      if (released === candidate.midi && !onset) return
      emitOn(events, candidate.midi, startTime, f.db)
      pendingOnset = null
    } else if (candidate.midi === current.midi) {
      if (onset && onset.time > current.since + MIN_RESTRIKE) {
        // La misma nota otra vez (Mi Mi): se suelta y se vuelve a tocar.
        emitOff(events, onset.time)
        emitOn(events, candidate.midi, onset.time, f.db)
        pendingOnset = null
      }
    } else if (onset || !harmonicJump(candidate.midi, current.midi)) {
      // Otra nota. Un salto de octava (o de un armónico) sin ataque es un error del detector.
      emitOff(events, startTime)
      emitOn(events, candidate.midi, startTime, f.db)
      pendingOnset = null
    }
  }

  return {
    options: { ...o, ...pitchOptions },
    process(samples, endTime) {
      const events: MicNoteEvent[] = []
      const count = samples.length
      // Fecha de la muestra `total` (la primera de este pedazo).
      clock = endTime - (count - 1) / sampleRate
      for (let i = 0; i < count; i++) {
        // Un valor que no es número (NaN, ±∞) cuenta como silencio: no envenena el volumen ni el ruido de fondo.
        const raw = samples[i]
        const v = Number.isFinite(raw) ? raw : 0
        ring[total % frameSize] = v
        // Energía para los ataques (ver `onBlockDone`).
        const d = v - prevSample
        prevSample = v
        const piece = Math.floor(blockFill / ONSET_PIECE)
        if (blockFill % ONSET_PIECE === 0) {
          blockPieces[piece] = 0
          rawPieces[piece] = 0
        }
        blockPieces[piece] += d * d
        rawPieces[piece] += v * v
        blockEnergy += d * d
        rawEnergy += v * v
        blockFill++
        total++
        clock += 1 / sampleRate
        if (blockFill === ONSET_BLOCK) {
          onBlockDone(total - ONSET_BLOCK)
          blockFill = 0
          blockEnergy = 0
          rawEnergy = 0
        }
        sinceAnalysis++
        if (sinceAnalysis >= hop && total >= frameSize) {
          sinceAnalysis = 0
          analyze(events)
        }
      }
      return events
    },
    flush(time) {
      const events: MicNoteEvent[] = []
      emitOff(events, time)
      candidate = null
      pendingOnset = null
      return events
    },
    reading() {
      return { db: lastDb, note: current?.midi ?? null, heard }
    },
  }
}
