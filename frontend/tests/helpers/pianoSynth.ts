// Audio sintético "tipo piano" para probar el detector del micrófono (E4-06) sin navegador:
// fundamental + armónicos que decaen (los agudos más rápido), inarmonicidad leve, un golpe de
// ruido al principio (el martillo), apagado rápido al soltar (el apagador) y ruido de fondo.
// No es un piano de verdad: las grabaciones con los samples Salamander se prueban en el navegador
// (ver docs/audio.md, "Micrófono (E4-06)").

export type SynthNote = { midi: number; start: number; dur: number; gain?: number }

/** Generador pseudoaleatorio con semilla (mulberry32), para que las pruebas den siempre igual. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type SynthOptions = {
  sampleRate?: number
  /** Ruido de fondo (amplitud RMS aprox.). */
  noise?: number
  /** Inarmonicidad B (f_n = n·f0·√(1 + B n²)). */
  inharmonicity?: number
  seed?: number
}

/** Mezcla las notas en un solo canal de `seconds` segundos. */
export function renderPiano(notes: readonly SynthNote[], seconds: number, opts: SynthOptions = {}): Float32Array {
  const sr = opts.sampleRate ?? 48000
  const out = new Float32Array(Math.ceil(seconds * sr))
  const rand = rng(opts.seed ?? 1)
  for (const note of notes) {
    const f0 = 440 * 2 ** ((note.midi - 69) / 12)
    const gain = note.gain ?? 0.25
    // Más inarmónico en los extremos, como el piano.
    const b = opts.inharmonicity ?? (note.midi < 48 ? 0.0004 : note.midi > 84 ? 0.0008 : 0.0002)
    // Las graves duran más.
    const t0 = Math.max(0.4, 3.5 - (note.midi - 36) * 0.05)
    const partials: { f: number; a: number; tau: number; ph: number }[] = []
    for (let n = 1; n <= 30; n++) {
      const f = n * f0 * Math.sqrt(1 + b * n * n)
      if (f > sr * 0.45) break
      let a = 1 / n ** 1.1
      // En el grave la fundamental suena poco (el oído la "completa").
      if (note.midi < 48 && n === 1) a *= 0.35
      if (note.midi < 48 && n === 2) a *= 0.8
      partials.push({ f, a, tau: t0 / (1 + 0.25 * n), ph: rand() * 2 * Math.PI })
    }
    const norm = partials.reduce((s, p) => s + p.a, 0)
    const first = Math.floor(note.start * sr)
    const releaseAt = note.start + note.dur
    const last = Math.min(out.length, Math.ceil((releaseAt + 0.4) * sr))
    for (let i = first; i < last; i++) {
      const t = (i - first) / sr
      const attack = Math.min(1, t / 0.003)
      const release = i / sr > releaseAt ? Math.exp(-(i / sr - releaseAt) / 0.04) : 1
      let v = 0
      for (const p of partials) v += p.a * Math.exp(-t / p.tau) * Math.sin(2 * Math.PI * p.f * t + p.ph)
      v = (v / norm) * attack * release
      // Golpe del martillo: 8 ms de ruido.
      if (t < 0.008) v += (rand() * 2 - 1) * 0.15 * (1 - t / 0.008)
      out[i] += v * gain
    }
  }
  const noise = opts.noise ?? 0.0005
  if (noise > 0) for (let i = 0; i < out.length; i++) out[i] += (rand() * 2 - 1) * noise * Math.sqrt(3)
  return out
}

/** Una senoidal pura. */
export function sine(freq: number, seconds: number, sampleRate = 48000, amp = 0.3): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * sampleRate))
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / sampleRate)
  return out
}
