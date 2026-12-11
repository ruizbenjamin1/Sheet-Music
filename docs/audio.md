# Audio y reproducción

Todo en el navegador con Tone.js (`tone` 15).

## Piano

- `Tone.Sampler` con los samples **Salamander Grand Piano** (CC-BY 3.0, Alexander Holm) desde `https://tonejs.github.io/audio/salamander/`. Archivos `A0.mp3`, `C1.mp3`, `Ds1.mp3`, `Fs1.mp3`, `A1.mp3` … `C8.mp3` (el `#` va como `s` en el nombre del archivo).
- `Tone.start()` tiene que llamarse desde un clic del usuario (política de audio de los navegadores), sin `await` antes: ver "Arrancar el audio".
- Créditos de los samples: se muestran en chico abajo de la partitura (`PianoCredits` de `Player.tsx`: "Sonido de piano: Salamander Grand Piano, de Alexander Holm (CC BY 3.0)", con link a la licencia). Si después hay pantalla "Acerca de", repetirlos ahí.
- Los samples se bajan recién al primer "Reproducir" o al primer toque de una nota en Corregir (mientras tanto se ve "Cargando el piano…"; si fallan, un error que pide revisar la conexión).
- **Piano compartido** (`src/lib/piano.ts`): Tone.js (`loadTone()`, `toneIfLoaded()`), `ensureRunning()`, un único `Sampler` (`loadPiano()`, `loadedSampler()`, estado con `onSamplesState()`), `stopAudio()` y `playNotesNow()`. Lo usan el reproductor y el sonido del editor, así los samples se bajan una sola vez aunque se entre y salga de Corregir. `App` llama `disposePiano()` al salir de la pantalla de la partitura (frena el Transport, cancela lo programado y hace `dispose()` del `Sampler`; si estaba cargando, la carga vieja se descarta).

## De OSMD a notas

Recorrer la partitura con el cursor de OSMD, un paso por posición:

- `cursor.Iterator.currentTimeStamp.RealValue`: momento del paso, en redondas (1 = una redonda).
- `cursor.Iterator.CurrentVoiceEntries` → cada `VoiceEntry.Notes` → `Note`.
- Saltar `VoiceEntry.IsGrace` y `note.isRest()`.
- Altura MIDI = `note.halfTone + 12`.
- Duración = `note.Length.RealValue` redondas. Ligaduras: si `note.NoteTie` existe y la nota no es `NoteTie.StartNote`, saltarla; si es la primera, sumar el largo de todas las de `NoteTie.Notes`.
- Tempo: `osmd.Sheet.DefaultStartTempoInBpm` (si no hay, 100). Segundos por redonda = `240 / bpm`.

- **Mano de cada nota** (E3-01): según el pentagrama de la nota (`note.ParentStaff`). Si su parte (`Instrument.Staves`) tiene dos o más pentagramas, el de arriba es la **derecha** y los demás la **izquierda**. Si la parte tiene un solo pentagrama, por su **primera clave** (`FirstInstructionsStaffEntries` del primer compás que tenga `ClefInstruction`): fa = izquierda; sol, do, otra o ninguna = derecha. Un cambio de clave en el medio no cambia la mano. Lógica pura en `handForStaff` (`src/lib/activeKeys.ts`).
- Dos voces que tocan la misma altura a la vez: si son de la **misma mano** queda una sola (la más larga); si son de **manos distintas** quedan las dos (`addNote`).

Implementado en `src/lib/playback.ts` (`extractScore(osmd)` → pasos `{ time, notes: [{ midi, length, hand }], measure }`, `totalLength`, `bpm`; `measure` = `Iterator.CurrentMeasureIndex`, desde 0, el mismo número que `measureListIndex` y que `NoteInfo.measure`). Recorre con el mismo cursor (`cursor.next()`), escondido para que no se dibuje ni mueva la pantalla, y lo deja al principio: el paso N del reproductor es la posición N del cursor. Se calcula una vez por partitura, al primer "Reproducir" o al tocar un compás (y en Corregir, en cada "Tocar desde…"), y otra vez después de cada corrección (`ScoreView` avisa `null` y vuelve a pasar la instancia al redibujar; mientras se corrige el reproductor no está montado).

## Reproducir

Componente `src/components/Player.tsx` (`<Player osmd={osmd} />`, dentro de la barra fija de abajo `<section className="player-bar">`). Un solo botón grande hace Reproducir / Seguir (`handlePlay`) o Pausa (`handlePause`) según el estado; al lado, Detener y Velocidad (desplegable).

- Tone.js se carga con `import('tone')` cuando se monta el reproductor (pantalla de la partitura), no en la inicial. Así, al hacer clic, `Tone.start()` se llama directo en el clic, antes de cualquier espera. Si se toca "Reproducir" antes de que Tone termine de bajar, no se arranca nada: se ve "Cargando… En un momento tocá Reproducir otra vez" y, cuando está, "Listo. Tocá Reproducir otra vez" (arrancar el audio después de un `await` no anda en iOS).
- La programación está en `schedulePlayback(tone, sampler, score, osmd, { fromStep, speed, isCurrent, onEnd })` de `playback.ts` (la usan el reproductor y "Tocar desde acá" del editor). Cada paso se programa con `transport.schedule(cb, "<ticks>i")` (redondas × `PPQ` × 4, restando el momento del primer paso) y el cursor se mueve con `Tone.getDraw().schedule(() => cursor.next(), time)` en el mismo tiempo, así lo que se ve coincide con lo que suena.
- `Draw.expiration` se sube a 3600 s: por defecto Tone descarta los dibujos atrasados más de 0,25 s (pestaña en segundo plano, celular lento) y el cursor quedaría corrido.
- Tone 15 a veces dispara dos veces el mismo evento del Transport (redondeo de ticks): cada paso guarda el último índice tocado y no repite.
- Al final de la pieza hay un evento que frena todo y vuelve el cursor al principio.
- Pausa (`pauseAudio`): `transport.pause()` + `sampler.releaseAll()` + apagar las teclas. Detener: `transport.stop()`, `transport.cancel()`, `Draw.cancel()`, `releaseAll()`, `cursor.reset()`.
- **Nunca `transport.stop()` sobre un Transport ya frenado** (E3-11): en Tone 15, `TickSource.stop` borra el stop anterior ("cancel the previous stop") y pone uno nuevo ahora, así que para Tone el reloj siguió andando desde el último arranque. Al volver a arrancar, la primera vuelta del reloj recorre ese pedazo con los ticks viejos y dispara el paso que caiga ahí; como cada paso se toca una sola vez y en orden, se salteaban todos los anteriores ("Reproducir" después de Detener arrancaba a veces en el compás 3). Pasaba porque `schedulePlayback` y `stopAudio` frenaban de nuevo lo que Detener o el final de la pieza ya habían frenado. Por eso se frena siempre con `stopTransport(transport)` de `playback.ts`, que solo llama `stop()` si `transport.state !== 'stopped'`. Prueba: `tests/transport.test.ts`.
- **Velocidad** (E3-05: 25 % a 150 %): se maneja con el tempo del Transport (`transport.bpm.value = bpm × velocidad`). Como los pasos están en ticks, se puede cambiar mientras suena; la duración de cada nota se calcula con el tempo del momento en que se toca. Slider de a 5; los botones − / + van por paradas: de a 5 hasta 50 % y de a 10 desde ahí (`nudgeSpeed`, `SPEED_STEPS` de `lib/scorePrefs.ts`). El botón de Velocidad muestra arriba el **tempo que suena** ("♩ = 25": `realTempo(bpm, velocidad)` = tempo de la partitura × velocidad, redondeado; `sheetBpm(osmd)` de `playback.ts` lee el tempo sin mover el cursor) y abajo el %; el panel desplegado dice "Velocidad 25 % · ♩ = 25 (original: ♩ = 100)". "Tocar desde el compás N" del editor sigue siempre a 100 %.
- **Se recuerdan por partitura** la velocidad y la mano (ver `docs/frontend.md`, "Lo que se recuerda de cada partitura"): `App` los lee con `useScorePrefs` y se los pasa al `Player` (`speed`, `onSpeedChange`, `hands`).
- Si la partitura cambia (`osmd` pasa a `null` u otra instancia) o se sale de la pantalla: Transport stop/cancel, `Draw.cancel()`, y los eventos ya programados no tocan el cursor viejo.
- Al cambiar el ancho o el zoom, `ScoreView` redibuja (`render()`) y el cursor queda donde estaba (probado: sigue avanzando en el dibujo nuevo).
- En desarrollo, cada paso con notas se loguea con `console.debug('[player] paso', …)` (nivel "Verbose" en la consola); en el build no está.
- **Empezar desde un compás** (fuera de Corregir): tocar un compás de la partitura (`ScoreView` → `onMeasureTap`, con `measureAt()` de `lib/noteMap.ts`: el ancho del compás y todos los pentagramas del sistema, con 5 unidades de aire arriba y abajo) lleva el cursor al **primer paso de ese compás** (`firstStepOfMeasure`; con repeticiones, la primera vez que pasa) y en la barra se ve "Empieza en el compás N · Desde el principio". "Reproducir" arranca desde ahí. Si está sonando, salta y sigue desde ese compás; si estaba en pausa, queda frenado ahí. Detener, el final de la pieza o "Desde el principio" vuelven al compás 1. Abajo de la partitura dice "Tocá un compás para que el reproductor empiece desde ahí." Para llevar el cursor (escondido, así no mueve la pantalla en cada salto) se usa `moveCursorToStep` (`reset()` + `next()` N veces + `show()`).
- **Manos separadas** (E3-04): selector "Las dos / Derecha / Izquierda" en la barra (ver `docs/frontend.md`, "Manos separadas"). La mano elegida suena y se ilumina; la otra no suena ni prende teclas, y el cursor avanza igual. `Player` recibe `hands: HandChoice` (`'both' | 'right' | 'left'`; `handsFor(choice)` de `lib/activeKeys.ts` da las manos) y le pasa a `schedulePlayback` una **función** `hands: () => handsRef.current`, que cada paso consulta en el momento en que el Transport lo dispara. Así **cambiar de mano mientras suena** vale desde la nota siguiente, sin reprogramar ni cortar nada: lo que ya estaba sonando de la mano que se saca termina solo y su tecla se apaga cuando termina (no quedan teclas prendidas). `hands` también acepta un arreglo fijo (por defecto `['right', 'left']`). "Tocar desde el compás N" del editor toca siempre las dos manos.
- Todavía no: repeticiones / saltos más allá de lo que haga el iterador de OSMD, cambios de tempo en el medio, dinámicas (todas las notas con la misma fuerza).

## Teclas que suenan (E3-01)

Para el teclado animado. `src/lib/activeKeys.ts` es un store chico y global (como el piano compartido), sin Tone ni OSMD:

```ts
type Hand = 'right' | 'left'
type ActiveKey = { midi: number; hand: Hand; finger?: number }   // la misma altura puede estar dos veces, una por mano; finger: dedo 1–5 si la nota lo tiene (E5-05)
type SoundingKey = ActiveKey & { attack: number } // número del último ataque de esa tecla (E3-02)

useActiveKeys(): readonly SoundingKey[]          // hook de React (useSyncExternalStore)
getActiveKeys(): readonly SoundingKey[]          // las de ahora; el mismo arreglo mientras no cambie
subscribeActiveKeys(fn: (keys) => void): () => void   // fuera de React; devuelve "dejar de escuchar"
```

Vienen ordenadas por altura (en la misma altura, izquierda primero). Las llena `schedulePlayback`, así que andan igual con el reproductor y con "Tocar desde el compás N" del editor.

- **Prender**: en cada paso, por cada nota, `Draw.schedule(pressKeys, time)` con el mismo `time` con el que se manda a sonar.
- **Apagar**: `Draw.schedule(releaseKeys, time + duración)`, con la duración en segundos calculada con el tempo de ese momento (la misma que se le pasa a `triggerAttackRelease`). Si se cambia la velocidad mientras suena una nota, esa nota se apaga cuando termina de sonar (con el tempo con que empezó); las siguientes ya van con el nuevo.
- Cada tecla lleva una cuenta: si la misma altura y mano vuelve a empezar antes de que termine la anterior, queda prendida hasta que terminen todas. Una nota repetida (Mi Mi) se apaga y se prende en el mismo cuadro, así que la lista queda igual; por eso cada tecla lleva `attack`, un número que cambia con cada `pressKeys` de esa altura y mano (nunca se repite; se borra al apagarse del todo). El teclado lo usa para volver a arrancar la animación de la tecla (ver `docs/frontend.md`, "Teclado animado").
- **Todo se apaga** con `clearActiveKeys()`: lo llaman `stopAudio()` (detener, final de la pieza, cambio de partitura, salir de Corregir, editar), `pauseAudio()` (Pausa, o el `AudioContext` que se corta), `schedulePlayback()` al empezar (también al saltar de compás mientras suena) y `disposePiano()` (salir de la pantalla). Además sube un contador (`keysGeneration()`): los encendidos y apagados que ya estaban programados con el contador viejo no hacen nada, así nada queda prendido. Al seguir después de una pausa, las notas que sonaban no vuelven a sonar ni a prenderse; se prenden las siguientes.

Pruebas: `tests/activeKeys.test.ts` (mano por pentagrama y clave, juntar notas, el store, y `extractScore` con un OSMD de mentira de dos pentagramas y de partes de un pentagrama) y `tests/hands.test.ts` (`handsFor`, y `schedulePlayback` con un Tone de mentira: solo suena y se prende la mano elegida; cambiar de mano en el medio vale desde la nota siguiente y no deja teclas prendidas).

Probado en Chromium sin ventana (Playwright) con el ejemplo y un espía en el `Sampler`: cada tecla se prende en el mismo cuadro en que sale la nota (`currentTime` 4,811 contra nota programada a 4,812) y se apaga cuando termina (Do3 redonda 4,812 → 7,212: apagada a 7,211); a 50 % las nuevas notas duran el doble y las teclas igual; Pausa, Detener, saltar de compás mientras suena y volver al inicio dejan la lista vacía; Seguir vuelve a prender desde la nota siguiente.

Manos separadas (E3-04), probado igual con el ejemplo: con "Derecha" el `Sampler` recibe solo Mi4, Fa4, Sol4… y se prenden solo teclas de la derecha; al pasar a "Izquierda" mientras suena, la nota de la derecha que sonaba se apaga al terminar y la siguiente que suena y se prende es Do3 (izquierda); "Las dos" vuelve a tocar las dos; con el teclado oculto el selector sigue y anda; Detener deja la lista vacía.

Velocidad (E3-05), probado igual a 360 y 1280 px: a 100 % las negras salen cada 0,60 s (♩ = 100); bajando con − hasta 25 % el botón dice "♩ = 25 / 25 %", el Transport queda en 25 bpm, y al volver a abrir el ejemplo (y después de recargar la página) sigue en 25 % con la mano elegida; tocando desde ahí las negras salen cada 2,40 s y duran 2,40 s (un cuarto de la velocidad). "Normal" + "Las dos" borran lo guardado de esa partitura.

## Arrancar el audio (y el iPhone)

Todo esto pasa en el mismo toque de "Reproducir" / "Seguir", sin ningún `await` antes:

1. `unlockAppleAudio()` (`src/lib/audioUnlock.ts`), solo en iPhone / iPad (el iPad moderno se detecta como "Macintosh" con pantalla táctil) y solo la primera vez:
   - si existe `navigator.audioSession` (Safari 17+), `type = 'playback'`;
   - reproduce un `<audio playsinline>` de 0,1 s de silencio (WAV armado en el momento como data URI). Eso pasa la sesión de audio de la página a "playback": **con el interruptor de silencio del iPhone activado, Web Audio no suena** si no se hace esto.
   En los demás navegadores no hace nada.
2. `ensureRunning(tone)`: si el `AudioContext` no está en `running` (`suspended`, o `interrupted` en iOS después de bloquear la pantalla o cambiar de app), llama `Tone.start()` (`context.resume()`). Si a los 3 s no quedó en `running`, error: "No pude activar el sonido. Si tenés el iPhone en silencio, sacalo y probá de nuevo." (en la compu: "…Revisá que el volumen esté alto…").
3. Recién después se bajan los samples. Si falla alguno: "No pude cargar el sonido del piano. Revisá tu conexión a internet…".

Si el contexto deja de estar en `running` mientras suena (evento `statechange` del contexto de Tone), el Transport se pausa y aparece "Seguir"; al tocarlo se retoma el contexto en ese toque.

En dev por la red local (`http://192.168.x.x:5173`) el service worker no corre: los samples se bajan directo de `tonejs.github.io` cada vez.

### Diagnóstico (solo en desarrollo)

Con `import.meta.env.DEV`, arriba a la derecha de la barra del reproductor hay una pestañita "dev" (un `<details>` plegado) que al tocarla muestra: si Tone cargó, estado del `AudioContext`, estado de los samples (`sin pedir` / `cargando` / `cargados` / `error`), `navigator.audioSession.type` (o "no hay"), si se detectó iPhone/iPad y el último error. En el build no está.

Probado en Chromium sin ventana (Playwright, `--autoplay-policy=user-gesture-required`, con un iPhone simulado por user agent): `resume()` y el `<audio>` salen con `navigator.userActivation.isActive` verdadero, `audioSession.type` pasa a `playback`, samples bloqueados y `resume()` colgado muestran su mensaje, suspender el contexto mientras suena deja "Seguir" y lo retoma. WebKit de Playwright no está instalado: en iPhone real falta probar.

## Sonido al corregir (E2-04)

Hook `useEditAudio(osmd)` (`src/lib/useEditAudio.ts`), usado por `App` con la instancia solo mientras se corrige (`editing ? osmd : null`).

- **Elegir una nota** (tocarla o ← →) la hace sonar 0,6 s (`triggerAttackRelease` con todas las alturas a la vez); si es un acorde, suena entero (`chordOf`). Los silencios no suenan. Las alturas salen del MusicXML (`NoteInfo.midi`), no del dibujo.
- **Cambiar la altura** (grado, ½ tono, ♯ ♭ ♮) o **+ Acorde**: suena solo la nota nueva, apenas se leen las notas nuevas (antes de que OSMD termine de redibujar). Figura, puntillo, silencio, borrar, deshacer y rehacer no suenan. Ir a un compás dudoso (‹ › / Revisar) tampoco.
- **Primer toque**: `handleSelect` / `handleEdit` llaman `prime()` dentro del gesto: `unlockAppleAudio()` + `ensureRunning()` (sin `await` antes) y después baja los samples. Si el piano todavía no cargó, esa nota no suena (no queda sonando tarde) y la barra muestra "Cargando el sonido del piano…"; la siguiente ya suena. Si Tone.js todavía no bajó, ese toque solo lo pide. Si fallan los samples: "No pude cargar el sonido del piano. Revisá tu conexión." en chico, sin cortar la corrección; el próximo toque reintenta.
- **Interruptor** "sonido / sin sonido" (parlante) a la derecha de "Tocar desde…": encendido por defecto, se guarda en `localStorage` (`partituras.sonidoAlCorregir` = `1` / `0`). Apaga solo el sonido al elegir y cambiar notas.
- **"Tocar desde el compás N"** (fila arriba de las alturas): toca desde el primer paso del compás de la nota elegida (si está en un compás dudoso, es ese) o, sin nota elegida, desde el compás 1, hasta el final o hasta **Detener** (el mismo botón). El cursor de OSMD se muestra y sigue lo que suena (mismo `schedulePlayback`), a velocidad normal (100 %). Al terminar o detener, el cursor se vuelve a esconder. `playFrom(compás, { to, speed, hands })` acepta además hasta qué compás, la velocidad y las manos: lo usa "Escuchar esta parte" de Entender (E5-04; `toStep` de `schedulePlayback`, ver `docs/frontend.md`, "Entender (E5-04)").
- **Sin fugas**: elegir otra nota, editar (la partitura se redibuja: `osmd` pasa a `null`), ir a un dudoso, "Listo", volver al inicio o abrir otra partitura frenan lo que suena (`transport.stop()` + `cancel()`, `Draw.cancel()`, `releaseAll()`). Una carga en curso que termina tarde no arranca nada (contador de corridas). Si el `AudioContext` deja de estar en `running` mientras toca, se frena.
- En desarrollo se loguea `[editor] suena [midi…]`, `[editor] sin sonar (el piano no cargó todavía)` y `[editor] paso N compás M …`.

Probado en Chromium sin ventana (Playwright, `--autoplay-policy=user-gesture-required`, 390 × 844 con iPhone emulado y 1280 × 800) con el ejemplo y un espía en `Sampler.prototype.triggerAttackRelease`: cada toque dispara una sola vez la altura MIDI de la nota que dice la barra (Mi4 = 64, Fa4 = 65), 0,6 s; subir un grado / ½ tono y + Acorde disparan la nota nueva; tocar el acorde dispara las dos; un silencio y el interruptor apagado no disparan nada; "Tocar desde el compás 5" y el reproductor desde el compás 5 empiezan en un paso del compás 5; después de Detener, Listo y volver al inicio el Transport queda `stopped` con 0 eventos y 0 dibujos pendientes.

## Entrada de notas (E4-01)

`src/lib/noteInput.ts`: una sola interfaz de "nota apretada / soltada" para practicar, con cuatro fuentes: `'midi'` (teclado MIDI), `'screen'` (teclado en pantalla), `'computer'` (teclado de la compu, para probar sin el Casio) y `'mic'` (el micrófono, E4-06: `lib/micInput.ts`, ver "Micrófono (E4-06)"). Store global chico, sin Tone ni OSMD, como `activeKeys.ts`.

**Esta capa no hace sonar nada.** La pantalla de práctica (E4-03) hace sonar el piano (`playNotesNow` / el `Sampler` de `piano.ts`) **solo** para las notas de `'screen'` y `'computer'`; con `'midi'` suena el teclado de verdad (el Casio) y la app no lo duplica; con `'mic'` tampoco (ya sonó afuera, y lo que suene por el parlante el micrófono lo volvería a escuchar).

```ts
type NoteSource = 'midi' | 'screen' | 'computer' | 'mic'
type NoteEvent = { type: 'on' | 'off'; midi: number; velocity: number; time: number; source: NoteSource }
//   velocity: 1–127 al apretar (pantalla y compu: DEFAULT_VELOCITY = 100); al soltar 0 o la del note-off
//   time: ms en la escala de performance.now() (con MIDI, el timeStamp del mensaje, más preciso)

subscribeNoteInput(fn: (e: NoteEvent) => void): () => void   // cada nota apretada / soltada
getHeldNotes(): readonly number[]          // alturas apretadas ahora (cualquier fuente), ordenadas; mismo arreglo mientras no cambie
subscribeHeldNotes(fn: () => void): () => void
useHeldNotes(): readonly number[]          // hook de React (useSyncExternalStore)
pressNote(midi, source, velocity = 100, time = performance.now()) / releaseNote(midi, source, velocity = 0, time)
releaseAllNotes(source?: NoteSource)       // suelta todo (de una fuente o de todas), con un 'off' por nota

// Teclado en pantalla (E4-03)
pressScreenNote(midi: number) / releaseScreenNote(midi: number)

// Teclado de la compu
startComputerKeyboard(target: EventTarget = window): () => void   // activar; devuelve "desactivar"
getComputerBaseNote(): number / useComputerBaseNote() / subscribeComputerOctave(fn)   // el Do de la tecla A
computerKeyToMidi(code, baseC): number | null;  isTypingTarget(target): boolean      // lógica pura

// Teclado MIDI
connectMidi(): Promise<MidiState>          // pide permiso y escucha
selectMidiInput(id: string | null)         // elegir teclado (null = todos); se recuerda
stopMidi()                                 // dejar de escuchar y soltar todo
getMidiState() / subscribeMidiState(fn) / useMidiState(): MidiState
midiSupport(): 'ok' | 'insecure' | 'unsupported';  parseMidiMessage(data)          // lógica pura
type MidiState = { status: MidiStatus; devices: { id; name }[]; selectedId: string | null; listeningIds: string[]; message: string | null }
type MidiStatus = 'idle' | 'unsupported' | 'insecure' | 'asking' | 'denied' | 'error' | 'no-devices' | 'ready'
```

**Notas apretadas.** Cada altura guarda qué fuentes la tienen apretada: sigue en `getHeldNotes()` hasta que la sueltan todas. Un `'off'` de una nota que esa fuente no tenía apretada no se avisa (por ejemplo, un note-off de algo apretado antes de conectar). Un `'on'` de una nota que ya estaba apretada por esa fuente se avisa igual (un ataque nuevo). Si un oyente tira un error, se loguea y los demás reciben el evento igual.

**Teclado de la compu.** Solo anda cuando la pantalla de práctica lo activa (`startComputerKeyboard()` al montarse, la función que devuelve al desmontarse). Mapeo tipo DAW por tecla física (`KeyboardEvent.code`, así anda igual con cualquier distribución): A W S E D F T G Y H U J K = Do a Do (A = Do, W = Do♯, … K = Do de arriba). Z / X bajan / suben una octava (la A va de Do1 = 24 a Do7 = 96; de fábrica Do4 = 60; la octava se recuerda mientras la app está abierta, no se guarda). No toca si el foco está en un input, textarea, select o contentEditable, ni con Ctrl / Cmd / Alt (así no pisa atajos); el auto-repeat de dejar la tecla apretada no repite la nota. Si se cambia de octava con una tecla apretada, al soltarla se suelta la altura con que sonó. Al perder el foco la ventana (`blur`: no llegan los keyup) y al desactivar, se suelta todo lo de `'computer'`.

**Teclado MIDI (Web MIDI).**
- `connectMidi()` mira primero si se puede: sin contexto seguro (`isSecureContext === false`, la página abierta por la IP de la red con http) → `'insecure'` (Chrome ni siquiera expone `requestMIDIAccess` ahí, así que se mira antes); sin `navigator.requestMIDIAccess` (iPhone, Safari) → `'unsupported'`. Si se puede, `requestMIDIAccess({ sysex: false })` (estado `'asking'` mientras se espera el permiso). Rechazo con `SecurityError` / `NotAllowedError` → `'denied'`; otro error → `'error'`. Dos llamadas seguidas comparten el mismo pedido; si se llama `stopMidi()` antes de que llegue el permiso, cuando llega no arranca nada.
- **A quién se escucha**: al elegido (por id, `selectMidiInput`) si está enchufado; si no hay elegido o no está enchufado, a **todos** los enchufados (con uno solo, ese). Cuando el elegido vuelve a enchufarse, se pasa a escuchar solo ese. Las entradas con `state === 'disconnected'` no cuentan (Chrome las deja en `access.inputs`).
- **Enchufar y desenchufar sin recargar**: oyente de `statechange` del `MIDIAccess`, que vuelve a mirar las entradas. Si se desenchufa (o se deja de escuchar) un teclado, se sueltan todas las notas de `'midi'` (si no, quedarían apretadas para siempre). Se escucha con `addEventListener('midimessage')` + `open()` y al dejar de escuchar `close()`.
- **Mensajes** (`parseMidiMessage`): solo note-on (`0x9n`) y note-off (`0x8n`); note-on con velocity 0 = soltar; el **canal 10** (batería, `n = 9`) se ignora; todo lo demás (pedal, control change, reloj, sysex) también, por ahora.
- El último elegido se guarda en `localStorage` (`partituras.entradaMidi`, el id de Web MIDI; vacío = todos) con `readPref` / `setPref` de `lib/prefs.ts` (tolerante si no hay localStorage).
- `stopMidi()` (al salir de la pantalla de práctica): saca los oyentes, cierra las entradas, suelta las notas de `'midi'` y vuelve a `'idle'`.

**Mensajes** (`MIDI_MESSAGES`, en `state.message`; `null` en `'idle'` y `'ready'`):

| Estado | Mensaje |
| --- | --- |
| `unsupported` | Este navegador no puede usar un teclado MIDI. Probá con Chrome o Edge (en la compu o en Android). En el iPhone y en Safari no anda: ahí usá el micrófono o el teclado en pantalla. |
| `insecure` | Para usar el teclado MIDI la página tiene que estar abierta con HTTPS o desde localhost. Abierta por la IP de la red (http://192.168…) el navegador no lo permite. |
| `asking` | Aceptá el permiso que pide el navegador para usar dispositivos MIDI. |
| `denied` | No hay permiso para usar el teclado MIDI. Tocá el candado al lado de la dirección, permití "Dispositivos MIDI" y probá de nuevo. |
| `error` | No pude conectar con el teclado MIDI. Probá de nuevo. |
| `no-devices` | No encontré ningún teclado MIDI. Enchufalo (el Casio necesita el adaptador USB-MIDI) y prendelo: aparece solo, sin recargar la página. |

Pruebas: `tests/noteInput.test.ts` (eventos y notas apretadas con dos fuentes, teclado en pantalla, teclado de la compu con un `EventTarget` y eventos de mentira: mapeo, auto-repeat, Ctrl, campos de texto, octavas y sus límites, `blur`; MIDI con un `MIDIAccess` de mentira: sin Web MIDI, sin contexto seguro, permiso negado, error, nada enchufado, enchufar / desenchufar sin recargar, velocity 0, canal 10, varios teclados y elegir uno, que se recuerde, `stopMidi` y un permiso que llega tarde). Falta probar con el Casio de verdad (E4-10).

## Modo Esperar (E4-02)

La app espera que toques las notas del paso actual; recién ahí avanza el cursor. Dos capas:

- `src/lib/practice.ts`: **lógica pura** (sin Tone ni OSMD), estado inmutable. Pruebas: `tests/practice.test.ts`.
- `src/lib/waitPractice.ts`: **capa delgada** (`WaitPractice`) que la conecta con `subscribeNoteInput`, el cursor de OSMD y el acompañamiento con el piano compartido. Pruebas: `tests/waitPractice.test.ts` (cursor, entrada y Tone de mentira).

```ts
// practice.ts — compases desde 0 (como PlayStep.measure y onMeasureTap)
type WaitOptions = { hands?: HandChoice /* 'both' */; fromMeasure?: number /* 0 */; toMeasure?: number | null /* hasta el final */;
                     loop?: boolean /* false */; chordMode?: 'all' | 'any' /* 'all' */ }
createWaitSession(score: PlayScore, options?: WaitOptions): WaitState
waitNoteEvent(state: WaitState, e: { type: 'on' | 'off'; midi: number; source?: string }): WaitState   // un NoteEvent sirve tal cual
expectedNotes(score, step, hands): ExpectedNote[]   // todas las notas del paso de esas manos
// El porcentaje de notas bien es `resultPercent` de practiceResult.ts (el mismo que muestra la pantalla).

WaitState = {
  step: number | null          // paso actual = posición del cursor de OSMD; null si terminó o no había nada
  measure: number | null
  expected: { midi, hand }[]   // lo que hay que tocar ahora (para pintar en el teclado animado)
  hit: number[]                // alturas esperadas ya tocadas en este paso (y apretadas)
  pressed: { midi, ok }[]      // teclas apretadas ahora: ok = su último ataque estuvo bien (verde / rojo)
  lastWrong: { midi, step, measure, seq } | null   // seq cambia con cada equivocada
  measures: { measure, correct, wrong }[]          // uno por compás con notas para tocar en el rango
  correct, wrong, round /* 1, 2… al repetir */, finished, moves /* sube con cada avance */
  practiceSteps, position, startStep, endStep, hands, options
  accompaniment: { midi, hand, length, at, step }[] // notas de la otra mano que pasaron en esta transición
}

// waitPractice.ts
new WaitPractice(osmd, score, options?: WaitOptions & { accompaniment?: boolean; speed?: number /* % */ }, deps?)
  .start()            // escucha las notas, lleva el cursor al paso actual, toca la introducción
  .getState() / .subscribe(fn)    // para useSyncExternalStore (usePracticeState de tempoPractice.ts)
  .restart(cambios?)  // sesión nueva (otra mano, rango, repetir, acompañamiento…), contadores a cero; retoma el AudioContext
  .getAudio(): 'ok' | 'waking' | 'blocked'   // ver "Volver a empezar con el audio frenado"
  .dispose()          // deja de escuchar, descarta el acompañamiento, apaga sus teclas

// practiceSession.ts — base común de WaitPractice y TempoPractice (E4-12)
PracticeSession<S>: getState / subscribe / getAudio, notify, moveCursor (con try/catch: la partitura pudo liberarse), wakeAudio
```

**Cómo se cumple un paso.**
- Las notas esperadas son las del paso de las manos practicadas. Con `chordMode: 'any'` (micrófono, E4-11) **alcanza con el primer ataque de cualquier altura del paso** (de cualquier mano practicada, también con "Las dos") y el paso suma **1** a `correct` (un acierto por momento, no por nota); ver "Con el micrófono: una nota por momento (E4-11)".
- El paso se cumple cuando **todas** las alturas esperadas están apretadas **a la vez** y cada una fue **atacada después de que el paso pasó a ser el actual**. Orden libre. Si se suelta una antes de completar, hay que volver a apretarla.
- Una nota que sigue apretada del paso anterior **no vale** para el siguiente aunque sea la misma altura (Mi Mi): hay que soltarla y volver a tocarla. Tocar legato (apretar la siguiente sin soltar la anterior) sí vale.
- Ligaduras: `extractScore` ya las une (la nota ligada no aparece en el paso siguiente), así que no se vuelve a pedir y mantenerla apretada no es error.
- La misma altura en las dos manos (con "Las dos") se toca una sola vez.
- Un `'on'` nuevo cuenta como ataque aunque la altura ya estuviera apretada (así lo avisa `noteInput`). Cada altura guarda qué fuentes la tienen apretada: sigue apretada hasta que la sueltan todas.
- Al cumplirse, `correct` suma las notas del paso (un acorde de 3 = 3) en el compás del paso.

**Notas equivocadas.** Cualquier ataque de una altura que no es del paso actual (también una nota de la mano que no se practica, o la del paso siguiente tocada antes de tiempo) suma 1 a `wrong` en el compás del paso actual, se marca en `lastWrong` y en `pressed` (`ok: false`), y **no frena**. Dejarla apretada no suma más; volver a tocarla, sí. Después de terminar no se cuenta nada.

**Pasos que se saltan.** Los pasos sin notas de la mano practicada (solo la otra mano, silencios, notas ligadas) se saltan solos. Sus notas de la otra mano van a `accompaniment`, con `at` = cuándo (en redondas desde el avance, sumando lo que dura cada paso hasta el siguiente): primero las de la otra mano del paso que se acaba de tocar (`at: 0`, suenan con lo que tocaste) y después las de los saltados. En el estado inicial, `accompaniment` trae lo de antes del primer paso del rango (introducción). Con "Las dos" siempre está vacío.

**Rango y repetir.** `fromMeasure` empieza en el primer paso de ese compás (`firstStepOfMeasure`; con repeticiones, la primera vez que pasa). Con `toMeasure`, se recorren los pasos desde ahí **mientras el compás esté dentro del rango** (una repetición dentro del rango se toca; una que salta afuera corta). Sin `toMeasure`, hasta el final de la pieza. Si no hay notas de esa mano en el rango (o el compás no existe), la sesión nace `finished` con `practiceSteps` vacío: la pantalla tiene que decirlo. Con `loop`, al terminar el rango vuelve al primero: `round` sube y los contadores **siguen sumando** (`restart()` los pone en cero). Al dar la vuelta, `accompaniment` trae lo que queda hasta el final del rango y la introducción del rango.

**Capa `WaitPractice`.**
- **Cursor**: va **derecho al paso que hay que tocar** apenas se cumple el anterior (hacia adelante con `cursor.next()` + `show()`; para atrás, al dar la vuelta o al `restart`, con `moveCursorToStep`). En este modo el cursor marca lo que hay que tocar, no lo que suena.
- **Acompañamiento** (si `accompaniment: true` y el piano ya cargó: usa `toneIfLoaded()` y `loadedSampler()`; si no, no suena y en desarrollo se loguea): en cada avance se programan las notas de `accompaniment` en el **Transport** (`position = 0`, tempo = el de la partitura × `speed`, ticks como en `schedulePlayback`) y se arranca. Cada nota suena con `triggerAttackRelease` en el `time` del Transport y prende / apaga su tecla en `activeKeys` con `Draw.schedule` en ese mismo `time` y en `time + duración` (lo que se ve coincide con lo que suena). Cada grupo suena una sola vez (Tone 15 puede disparar dos veces un evento).
- **El que avanza es el que toca**: cada avance descarta lo que quedaba programado del anterior y todavía no sonó (`transport.cancel()`, sin cortar lo que ya suena). Si tocás más rápido que el tempo, esas notas del acompañamiento no suenan. Apagar el acompañamiento también descarta lo programado. Se frena con `stopTransport` (nunca `stop()` sobre un Transport frenado, E3-11) y solo si hubo algo programado.
- **No hace sonar lo que toca el usuario**: eso lo hace la pantalla, solo con `'screen'` y `'computer'` (ver "Entrada de notas").
- Usa el mismo Transport que el reproductor: **mientras se practica, el reproductor no tiene que estar sonando** (la pantalla lo frena antes con `stopAudio`).
- `dispose()`: deja de escuchar, descarta lo programado, `Draw.cancel()`, `releaseAll()` y `clearActiveKeys()`. Llamarlo al salir de la pantalla, al cambiar la partitura (`osmd` nuevo o `null`) o antes de crear otra.

**Lo que tiene que hacer la pantalla (E4-03).** Hecho en `components/PracticeBar.tsx` (ver `docs/frontend.md`, "Práctica (E4-03)"); el sonido de las notas de pantalla y compu está en `lib/practiceSound.ts`.
1. `score = extractScore(osmd)` (deja el cursor al principio) y `new WaitPractice(osmd, score, { hands, fromMeasure, toMeasure, loop, chordMode, accompaniment, speed })`; `start()`; `usePracticeState(practice)` para el estado. `dispose()` en el cleanup del efecto.
2. Si el acompañamiento está prendido, preparar el piano **en un clic** ("Empezar"): `unlockAppleAudio()` + `ensureRunning(tone)` sin `await` antes, y después `loadPiano(tone)` (como `prime()` de `useEditAudio`). Hasta que carga, el acompañamiento no suena (la introducción se pierde: mejor llamar `start()` / `restart()` cuando ya cargó).
3. Teclado animado: pintar `expected` (con su mano) como "próximas teclas"; `pressed` en verde (`ok`) o rojo; `activeKeys` sigue mostrando lo que suena del acompañamiento. `lastWrong.seq` sirve para animar de nuevo la misma tecla.
4. Partitura: marcar las equivocadas por compás con `measures` (o `lastWrong.measure`). Progreso: `position` / `practiceSteps.length`, `round`.
5. Cambiar mano, rango, repetir, acompañamiento o velocidad: `restart({ ... })`.
6. `finished` con `practiceSteps.length === 0`: avisar que no hay notas de esa mano en esos compases.
7. Hacer sonar las notas del teclado en pantalla y de la compu (no las del MIDI).

Decisiones tomadas por defecto (a confirmar con Benjamin): la introducción de la otra mano suena al empezar; el acompañamiento pendiente se descarta si se avanza antes de que suene; una nota de la mano que no se practica cuenta como equivocada; los contadores suman entre vueltas.

## Modo Con tempo (E4-04)

El cursor avanza solo, a la velocidad elegida, después de una **cuenta de entrada de un compás**; cada nota se califica **a tiempo / temprano / tarde / faltó**, y lo que no se espera es **equivocada**. Mide el tempo al que tocaste. Dos capas, como el modo Esperar:

- `src/lib/tempo.ts`: **lógica pura** (sin Tone ni OSMD), estado inmutable. Pruebas: `tests/tempo.test.ts`.
- `src/lib/tempoPractice.ts`: **capa** (`TempoPractice`) con el reloj de Tone, el cursor, la entrada, el metrónomo y el acompañamiento. Pruebas: `tests/tempoPractice.test.ts` (Tone, cursor y entrada de mentira).

```ts
// tempo.ts — tiempos en segundos de la sesión: 0 = primer clic de la cuenta de la vuelta 1
type TempoOptions = WaitOptions & { speed?: number /* % 25–150, 100 */; latencyMs?: number /* 0–300, 0 */;
                                    meter?: { beats: number; beatLength: number /* redondas */ } /* 4/4 */ }
createTempoSession(score, options?): TempoState            // el reloj en 0 (empieza la cuenta)
tempoNoteEvent(state, { type, midi, time /* s, SIN restar latencia */, source? }): TempoState
tempoTick(state, now): TempoState                           // cursor, cuenta, faltó, vueltas, fin
roundPlan(state, round): { clicks: { at, accent, countIn }[]; accompaniment: { midi, hand, at, seconds, step }[]; ticks: number[] }
tempoTiming(scoreBpm, options, rangeWholes) / gradeOf(offset, timing) / measuredTempo(fits, timing)
GRADE_TEXT  // 'a tiempo' | 'temprano' | 'tarde' | 'faltó' | 'equivocada'

TempoState = {   // lo que usa la pantalla tiene los mismos nombres que WaitState
  mode: 'tempo'
  step, measure, position, practiceSteps, expected, pressed, lastWrong, measures, correct, wrong, round, finished, moves
  phase: 'count-in' | 'playing' | 'finished';  countdown: 4 | 3 | 2 | 1 | null
  onTime, early, late, missed                // correct = onTime + early + late; wrong = equivocadas
  measures: { measure, correct, wrong, onTime, early, late, missed }[]
  lastGrade: { grade: Grade | 'wrong', midi, seq, offsetMs } | null   // offsetMs = tocada − ideal
  tempo: number | null      // ♩ medido (redondeado)
  targetTempo: number       // ♩ pedido = partitura × velocidad
  timing: { bpm, quarter, onTime, window, beat, countIn, rangeLength, period, latency, secondsPerWhole }
  notes: { id, round, step, measure, midi, hand, at, grade, offset }[]  // vuelta actual y anterior
}

// tempoPractice.ts
new TempoPractice(osmd, score, options?: TempoOptions & { accompaniment?: boolean; metronome?: boolean /* true */ }, deps?)
  .start() / .restart(cambios?) / .dispose()    // metrónomo y acompañamiento: en las opciones (o restart({ ... }))
  .getState() / .subscribe(fn) / .getAudio()
usePracticeState(practice | null)       // hook para cualquier sesión (Esperar o Con tempo)
meterAt(osmd, compás): Meter            // ActiveTimeSignature del compás (o 4/4)
defaultContextTime(tone, perfMs): number   // performance.now() → tiempo del AudioContext de lo que se oía
```

**Momento ideal de cada nota.** Pasos del rango (como en Esperar: `fromMeasure`, `toMeasure`, repeticiones adentro) con su momento acumulando lo que dura cada paso (`stepDuration`), en segundos con el tempo de la partitura × velocidad. La vuelta N empieza en `(N − 1) × period` (`period` = cuenta + rango); la nota está en `inicio de la vuelta + cuenta + su momento`.

**Ventanas** (se agrandan a velocidades lentas, porque dependen de la negra que suena):
- **A tiempo**: ± max(120 ms, 12 % de una negra). A 100 % con ♩ = 100: ± 120 ms; a 25 %: ± 288 ms.
- **Cuenta para la nota**: ± max(250 ms, 30 % de una negra). A ♩ = 100: ± 250 ms; a ♩ = 60: ± 300 ms; a 25 % de ♩ = 100: ± 720 ms. Fuera de eso, temprano / tarde ya no; es otra cosa.

**Cómo se califica un ataque** (`time − latencia`):
1. Se aparea con la nota esperada **de esa altura** más cercana que no se tocó todavía y está dentro de la ventana. Diferencia ≤ "a tiempo" → **a tiempo**; si no, **temprano** (antes) o **tarde** (después). Suma a `correct`, al compás de la nota y a la regresión del tempo.
2. Si una nota ya se dio por **faltante** pero el ataque cae en su ventana (pasa si el evento se procesa tarde), se aparea igual y deja de faltar.
3. Si no hay con qué aparearlo: con `chordMode: 'any'` (micrófono, E4-11), otra altura de un paso cuya ventana incluye el ataque (la segunda nota de un acorde ya dado por tocado) no es error; si cae **entre la ventana de la primera y la de la última nota** de alguna vuelta, es **equivocada** (en el compás de la nota esperada más cercana; `lastWrong`, `pressed` en rojo); si no (durante la cuenta de entrada antes de la ventana de la primera nota, o después de la última), **no cuenta** (para probar el teclado antes de empezar).
4. Con "Las dos", la misma altura en las dos manos a la vez (unísono) es **una** nota esperada (una tecla no se aprieta dos veces a la vez; como en Esperar). Antes de E4-12 salía siempre "faltó".
5. Una nota de la mano que no se practica es equivocada (como en Esperar). Tocar dos veces la misma nota: el segundo ataque va a la siguiente de esa altura si está en la ventana; si no, equivocada.

**Faltó**: `tempoTick` marca como faltante la nota sin tocar cuando el reloj pasa `momento + ventana + latencia` (la latencia corre también ese límite, así un evento que llega tarde todavía cuenta). Los compases con equivocadas **o** faltantes se pintan en rojo (`measureHeat` de `lib/practiceResult.ts`, más fuerte cuantos más errores).

**Tempo medido**: regresión lineal de los momentos tocados (ya sin latencia) contra los ideales, **dentro de cada vuelta** (cada vuelta arranca de nuevo con la cuenta: se juntan las sumas centradas de cada vuelta; con Repetir, de la vuelta actual y la anterior). Pendiente `p` = segundos tocados por segundo ideal → ♩ medido = ♩ pedido / p. Hace falta al menos 3 aciertos repartidos en el tiempo (Σ(x − x̄)² ≥ negra² / 4); si `p` sale fuera de 0,5–2, `null`. La pantalla lo muestra como "♩ = N" (o "♩ = –"). Como solo cuentan los ataques dentro de la ventana, mide pequeñas diferencias (apurarse o atrasarse dentro de la ventana), no un tempo totalmente distinto.

**Cursor y `expected`**: `step` = el último paso del rango cuyo momento ya llegó (durante la cuenta, el primero); `position` = cuántos pasos con notas quedaron antes. `expected` = las notas sin tocar del **primer paso que todavía se puede tocar** (durante la cuenta, las del primero), así el teclado muestra lo próximo.

**Cuenta de entrada y metrónomo**: `meter` = el compás de la partitura en `fromMeasure` (`meterAt`: `SourceMeasure.ActiveTimeSignature`; 3/4 cuenta 3, 6/8 cuenta 6 corcheas). Clics en cada tiempo (`1 / denominador`): el primero de cada compás acentuado. Si el primer compás del rango es más corto (anacrusa), el acento se corre para caer en el primer tiempo del compás siguiente. No sigue cambios de compás en el medio (el metrónomo sigue con el del principio).

**Repetir**: al terminar el rango, otra cuenta de entrada y el rango de nuevo; `round` sube, los contadores siguen sumando y las notas de dos vueltas atrás se descartan. Sin Repetir, `finished` cuando pasó el rango y la ventana de la última nota.

**Capa `TempoPractice` (un solo reloj).**
- `start()`: lleva el cursor al primer paso, frena y limpia el Transport (`stopTransport` + `cancel`), `bpm` = ♩ pedido, `Draw.expiration = 3600`, y arranca con `transport.start(t0)` con `t0 = Tone.now() + 0,1 s`. El 0 de la sesión = `t0` = segundo 0 del Transport. Programa la vuelta 1 (y la 2 con Repetir; cada vuelta nueva programa la siguiente).
- Cada vuelta (`roundPlan`) se programa en el **Transport en segundos**: los **clics** (`MembraneSynth` corto, G5 acentuado / C5, sin archivos: la cuenta suena siempre, el resto solo con metrónomo), el **acompañamiento** (la mano que no se practica, con el `Sampler` y sus teclas en `activeKeys` con `Draw` en ese mismo `time`; sin acompañamiento no suena) y los **ticks**: en cada tiempo de la cuenta, en cada paso del rango, al final de la ventana de cada paso con notas y al final de la vuelta. Cada tick hace `Draw.schedule(() => tempoTick(state, momento), time)`: el cursor (`cursor.next()` o `moveCursorToStep` al volver) y la cuenta cambian **en el mismo cuadro en que suena el clic**. Cada evento corre una sola vez (Tone 15 a veces dispara dos veces) y **solo si su `time` es `t0 + at` de la corrida actual** (± 2 ticks, mínimo 30 ms): al frenar, volver a 0 y arrancar enseguida (volver a empezar, tocar un compás), Tone a veces dispara un evento de la corrida nueva fuera de hora (medido en E4-08: un tick con `at` = 4,46 s con el Transport en 0, que salteaba la cuenta y marcaba faltantes falsos en 6 de 16 corridas). Ese callback se ignora (en desarrollo, `console.debug`) y el evento corre cuando de verdad le toca (E4-12: 0 fallas en 24 corridas).
- **Eventos de entrada → reloj de la sesión.** `NoteEvent.time` está en la escala de `performance.now()` (los del MIDI, con el `timeStamp` del mensaje). Se pasa a tiempo del AudioContext en el momento de cada evento con `getOutputTimestamp()` del AudioContext **nativo** (`{ contextTime, performanceTime }` de lo que está saliendo por el parlante ahora: ya trae la latencia de salida, y pedirlo en cada evento evita la deriva entre los dos relojes). El `rawContext` de Tone es de standardized-audio-context, que no lo expone: se usa su `_nativeAudioContext` si está (`nativeAudioContext()` de `piano.ts`, lo usa también el micrófono; si no está, el mismo `rawContext`; probado). `tone` está fijado a la versión exacta en `package.json` porque `_nativeAudioContext` es interno. Si no hay, o todavía da ceros, `currentTime − (baseLatency + outputLatency)` con el `performance.now()` del momento. Después se resta `t0`. La latencia de entrada (adaptador, teclado, pantalla) la resta la lógica pura con `latencyMs`.
- Al terminar (sin Repetir) frena el Transport y cancela lo que quedaba (sin cortar lo que suena: las teclas del acompañamiento se apagan solas). `restart()` y `dispose()` frenan todo: `stopTransport` + `cancel`, `Draw.cancel()`, `releaseAll()`, `clearActiveKeys()`; `dispose()` además deja de escuchar y libera el sinte del clic. La pantalla llama `dispose()` al salir, al cambiar la partitura, en "Opciones" y antes de crear otra sesión; tocar un compás de la partitura practicando hace `restart({ fromMeasure, meter })`.

**Volver a empezar con el audio frenado (E4-12).** Si el celular se bloqueó o se cambió de app, el AudioContext queda `suspended` / `interrupted` y el Transport no avanza (la cuenta queda congelada). `restart()` (de las dos sesiones) llama `ensureRunning(tone)` en el momento: si lo llamó un toque ("Otra vez", tocar un compás), el contexto vuelve y la cuenta arranca. `getAudio()` dice cómo quedó: `'ok'`, `'waking'` (retomándolo) o `'blocked'` (no arrancó a los 3 s); cambia avisando por `subscribe`. El reloj queda armado: arranca solo cuando el contexto vuelve (por ejemplo, al tocar el teclado en pantalla). **Pendiente `[ui]`**: que `PracticeBar` muestre un aviso con `'blocked'` (por ejemplo "El sonido se frenó. Tocá «Otra vez» para seguir.").
- **Hace falta el audio andando** (el reloj es el del AudioContext): la pantalla espera `ensureRunning` antes de `start()` y, si no arranca, no empieza (ver `docs/frontend.md`).
- No hace sonar lo que toca el usuario (como en Esperar: la pantalla, solo con `'screen'` y `'computer'`).
- En desarrollo, sin Tone.js se loguea `[tempo] sin Tone.js…` y no arranca.

**Probado** en Chromium sin ventana (Playwright) con el ejemplo (♩ = 100), "Derecha", un teclado MIDI de mentira (`navigator.requestMIDIAccess` con `addInitScript`) y un "pianista" que manda cada nota de la derecha con el `timeStamp` de su momento ideal (calculado desde el primer clic, con `defaultContextTime`), y espías en `MembraneSynth` / `Sampler` y en el cursor de OSMD:
- 1280 × 800 y 360 × 780, 100 %, metrónomo y acompañamiento: dos notas 200 ms tarde, una 180 ms temprano, dos sin tocar y una equivocada → "¡Terminaste! 27 de 30 notas bien: 24 a tiempo, 1 temprano, 2 tarde. Faltaron 3 notas y tocaste 1 equivocada. Tocaste a ♩ = 100 (pedido: 100).", compases 3, 4 y 7 en rojo. Clics cada 0,600 s (G5 en el 1 de cada compás), la cuenta "4 3 2 1" cambia 11 ms después de cada clic, y 27 movimientos del cursor caen 0–11 ms después del tiempo (un cuadro del `Draw`). El acompañamiento suena solo la izquierda (Do3 a los 2,40 s = después de la cuenta, Sol2 a 4,80…).
- 360 × 780, 50 % (♩ = 50), metrónomo apagado, latencia 100 ms y Repetir, con todas las notas 100 ms tarde (el "adaptador"): 30 a tiempo, 0 mal, ♩ = 50; suenan solo los 4 clics de la cuenta; al final del rango vuelve "Vuelta 2: preparate 4" con el cursor al principio.
- "Listo" deja el Transport en `stopped` y no suenan más clics.
- Esperar sigue andando igual (5 teclas de la compu con "Derecha": 4 bien · 1 mal).

Falta probar con el Casio de verdad (E4-10: ajustar la latencia del adaptador) y en un iPhone. Si el `AudioContext` se corta mientras se practica (iPhone al bloquear), el reloj se frena y la sesión queda esperando: hay que tocar "Opciones" y "Empezar" otra vez (no se detecta todavía).

Decisiones tomadas por defecto (a confirmar con Benjamin): las ventanas de arriba; la cuenta de entrada suena siempre (el metrónomo apagado apaga solo los clics de mientras tocás); lo que se toca antes de la primera ventana (durante la cuenta) no cuenta; "mal" en la barra = equivocadas + faltaron; una nota de la otra mano es equivocada; la velocidad de la práctica no se guarda (empieza en la del reproductor); con un cambio de compás en el medio el metrónomo sigue con el del principio.

## Micrófono (E4-06)

Practicar con el micrófono: la app escucha lo que suena (un piano acústico, el Casio sin cable, otro instrumento), detecta **una nota por vez** y la manda por `noteInput` con la fuente `'mic'`. Es la entrada del iPhone (no tiene Web MIDI). Dos capas, con algoritmo propio (sin librerías):

- `src/lib/micPitch.ts`: **lógica pura** (sin DOM ni Web Audio). Pruebas: `tests/micPitch.test.ts` con audio sintético tipo piano (`tests/helpers/pianoSynth.ts`: fundamental + armónicos que decaen, inarmonicidad leve, golpe de martillo, apagador y ruido).
- `src/lib/micInput.ts`: el micrófono de verdad (`getUserMedia` + AudioWorklet), permisos, mensajes, el medidor y el paso a `noteInput`. Pruebas: `tests/micInput.test.ts` (con un `getUserMedia` y un worklet de mentira).

```ts
// micPitch.ts
analyzeFrame(frame, sampleRate, { minFreq?, maxFreq?, k? }): { freq: number | null; clarity: number; rms: number; db: number }
createMicDetector(sampleRate, options?): MicDetector
  .process(samples, endTime /* s del último valor */): MicNoteEvent[]   // { type: 'on' | 'off', midi, velocity, time /* s, el del ataque */ }
  .flush(time) / .reading(): { db, note /* la que suena */, heard /* la del último bloque */ }
DETECTOR_DEFAULTS = { frameSize: 2048, hopSize: 512, stableFrames: 3, minClarity: 0.8, minDb: -60,
                      floorMarginDb: 12, onsetDb: 6, decayDb: 32, minMidi: 21, maxMidi: 108 }

// micInput.ts
connectMic(deps?): Promise<MicState>   // pide permiso y escucha (desde un clic); dos llamadas comparten el pedido
stopMic()                              // deja de escuchar, suelta la nota y libera el micrófono
getMicState() / subscribeMicState(fn) / useMicState(): MicState   // { status, label, message }
getMicLevel() / subscribeMicLevel(fn) / useMicLevel(): { level /* 0–1 */, note /* MIDI o null */ }
micSupport(): 'ok' | 'insecure' | 'unsupported'
MicAnalyzer (audio → notas 'mic', con el tiempo en la escala de performance.now()), ClockOffset, MIC_CONSTRAINTS, MIC_MESSAGES
type MicStatus = 'idle' | 'unsupported' | 'insecure' | 'asking' | 'denied' | 'no-device' | 'busy' | 'error' | 'lost' | 'ready'
```

**Altura de un bloque (McLeod Pitch Method, MPM).** Bloques de **2048 muestras** (~43 ms a 48 kHz) cada **512** (se superponen). Para cada uno:
1. Se le saca la continua y se calcula la NSDF `n(τ) = 2·r(τ) / m(τ)`: `r` es la autocorrelación, por FFT (radix 2 escrita acá, O(N log N), ~0,4 ms por bloque); `m(τ)` = suma de x² de las dos partes que se comparan (sumas acumuladas). `n(τ)` vale 1 si el bloque se repite justo cada τ muestras.
2. "Picos clave": el máximo de cada tramo positivo de `n(τ)` después del primer cruce por cero; cada uno se afina con una parábola por tres puntos.
3. Se elige el **primer** pico que llega a `k = 0,9` × el más alto. Tomar el primero (y no el más alto) evita el error de octava típico de la autocorrelación (el doble del período, una octava abajo). La altura del pico elegido es la **claridad** (0–1).
4. El período más largo que se busca es el 45 % del bloque (con menos de ~2,2 períodos adentro la nota aparece y desaparece).

**De bloques a notas** (`createMicDetector`):
- **Volumen**: hace falta ≥ −60 dBFS y ≥ 12 dB sobre el **ruido de fondo**, que es el bloque más bajo de los últimos 2 s ("estadística de mínimos"); ese umbral no sube de −35 dBFS (un cuarto ruidoso no deja sordo al detector). **Claridad** ≥ 0,8. Un bloque vacío o con valores que no son números (NaN, ±∞) cuenta como silencio: no envenena el volumen ni el ruido de fondo (E4-12).
- **Estabilidad**: una nota sale recién con **3 análisis seguidos** con la misma nota (redondeada al semitono). Así no salen notas falsas del golpe del martillo ni de una transición.
- **Ataques (onset)**: cada bloque de 512 muestras se compara con el más bajo de los 3 anteriores; una subida de **6 dB** es un ataque. Se mira de dos formas: la energía de la **diferencia entre muestras** (realza el golpe y los agudos, no oscila con el período de las graves) y la de la **señal tal cual** (sirve con ruido de fondo, que tapa la diferencia; con una nota de período más largo que un bloque, de a dos bloques). El momento del ataque se ubica adentro del bloque en pedacitos de 64 muestras (~1,3 ms). Después de un ataque no se busca otro por 4 bloques (~43 ms) y la nota se vuelve a confirmar desde cero.
- **Nota nueva**: si no sonaba nada, la confirmada. Si sonaba **la misma** y hubo un ataque (≥ 60 ms después), se suelta y se vuelve a tocar (Mi Mi de la Oda). Si es **otra**, se suelta la anterior y empieza la nueva; pero un salto de **octava, octava + quinta o dos octavas sin ataque** se toma como error del detector (los armónicos del piano) y se ignora.
- **Soltar**: cuando el volumen baja 6 dB del umbral, cuando 4 análisis seguidos no tienen altura clara, o cuando la nota bajó 32 dB desde su pico. Una nota que terminó sola no vuelve a empezar sin un ataque nuevo.
- **Momento** de cada `'on'`: el del **ataque** (no el de cuando se confirmó); si no hubo ataque (legato muy suave), el primer bloque que la oyó menos medio bloque. Fuerza: −60 dBFS = 1 a −6 dBFS = 127.

**Captura** (`connectMic`):
- `getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })`: los tres arruinan las notas de un piano (la cancelación de eco y el control de ganancia "aplastan" el ataque y el final).
- **AudioWorklet** (elegido sobre un `AnalyserNode` con `setInterval`: da todas las muestras, sin huecos ni repetidas, y el número de muestra exacto de cada pedazo, que es lo que permite ubicar el ataque). Es chico: se arma desde un Blob (sin archivo aparte, anda igual en desarrollo, en el build y sin conexión), con **0 salidas** (no suena nada), y solo junta pedazos de 512 muestras del primer canal y los pasa al hilo principal con `currentFrame`. El análisis se hace en el **hilo principal**, así no compite con el audio del acompañamiento: ~0,37 ms por análisis en la compu (~3,4 % de un núcleo; en un celular, varias veces más). Sin AudioWorklet (navegadores muy viejos) → `unsupported`.
- Usa **el AudioContext de Tone** (el nativo que está adentro del de standardized-audio-context). Tiene que estar andando para que lleguen pedazos: la pantalla llama `ensureRunning` en el mismo clic.
- **Tiempo**: el número de muestra pasa a segundos del AudioContext y de ahí a la escala de `performance.now()` con la diferencia entre `performance.now()` y `currentTime` medida en cada pedazo (la más chica de las últimas 64, porque `currentTime` avanza a saltos), menos la latencia de entrada que informa el navegador (`track.getSettings().latency`, Chrome). Con tempo, `TempoPractice` lo pasa de vuelta al reloj de lo que se oye (`getOutputTimestamp`): queda bien sin restar la latencia de salida. La latencia que quede (la del micrófono / la placa) se ajusta con el deslizador "Latencia" de siempre.
- **iPhone** (Safari 17+): `navigator.audioSession.type = 'play-and-record'` mientras se escucha (para grabar y reproducir a la vez) y al dejar se vuelve al que estaba (`'playback'` si se tocó "Reproducir"). La de antes se guarda **una sola vez** aunque haya varios pedidos seguidos; `stopMic()` la restaura aunque el pedido siga pendiente, y un pedido cancelado no restaura nada (puede haber otro más nuevo escuchando). `unlockAppleAudio()` no pisa `'play-and-record'` mientras el micrófono escucha; si se desbloqueó en ese rato, al dejar de escuchar queda `'playback'` (E4-12, probado en node). Sin probar en un iPhone de verdad.
- **Liberar**: `stopMic()` frena el worklet, desconecta, **detiene las pistas** (se apaga el aviso de "usando el micrófono" del navegador) y suelta la nota de `'mic'`. Lo llama la pantalla al salir de practicar y al elegir otra entrada. Si la pista termina sola (se desenchufó) → `'lost'`, se libera todo y se puede volver a conectar. Un permiso que llega después de `stopMic()` no arranca nada y libera el micrófono.

**Mensajes** (`MIC_MESSAGES`, en `state.message`):

| Estado | Mensaje |
| --- | --- |
| `unsupported` | Este navegador no puede usar el micrófono para practicar. Probá con Chrome, Edge o Safari actualizados. |
| `insecure` | Para usar el micrófono la página tiene que estar abierta con HTTPS o desde localhost. Abierta por la IP de la red (http://192.168…) el navegador no lo permite (en desarrollo, además: ": usá la dirección https de «npm run dev:https».") |
| `asking` | Aceptá el permiso que pide el navegador para usar el micrófono. |
| `denied` (`NotAllowedError`, `SecurityError`) | No hay permiso para usar el micrófono. Tocá el candado al lado de la dirección, permití el micrófono y probá de nuevo (en el iPhone: Ajustes › Safari › Micrófono). |
| `no-device` (`NotFoundError`, `OverconstrainedError`) | No encontré ningún micrófono. Enchufá uno (o revisá que esté prendido) y probá de nuevo. |
| `busy` (`NotReadableError`, `AbortError`) | No pude abrir el micrófono: puede que otra app lo esté usando. Cerrala y probá de nuevo. |
| `error` | No pude abrir el micrófono. Probá de nuevo. |
| `lost` | Se cortó el micrófono (¿se desenchufó?). Tocá «Probar de nuevo». |

**Con el micrófono, en la práctica** (ver `docs/frontend.md`, "Práctica"):
- Las sesiones van con `chordMode: 'any'` (`chordModeFor('mic')`, E4-11): alcanza con **una nota cualquiera** de cada paso (ver abajo). Aviso: "El micrófono escucha una nota por vez: en los acordes alcanza con una."
- **La app no hace sonar las notas detectadas** (`practiceSound` solo hace sonar `'screen'` y `'computer'`).
- El acompañamiento y el metrónomo salen por el parlante y **el micrófono los escucha** (sin cancelación de eco): el **acompañamiento con micrófono es una preferencia aparte, apagada de fábrica** (`partituras.acompanamientoMic`; se puede prender), y si va a sonar algo (acompañamiento, o la cuenta y el metrónomo con tempo) se avisa "Usá auriculares: si no, el micrófono también escucha el acompañamiento y el metrónomo."

**Límites medidos** (con 2048 muestras):
- **Grave**: lo más grave que detecta es **La1** a 48 kHz (~52 Hz) y **Sol1** a 44,1 kHz (~48 Hz). Más abajo (La0–Sol♯1) no sale ninguna nota (no una equivocada). Para llegar a La0 haría falta un bloque de ~4096 (más demora).
- **Agudo**: hasta **Re7** anda; de **Re♯7 a Do8** con los samples Salamander sale la mitad (la primera nota fuerte sí, la repetida suave no; Fa♯7 en adelante, casi nada): en esas notas el sonido dura muy poco y en los primeros bloques pesa más un componente una o dos octavas abajo. Ahí, además, el piano está afinado ~30 cents alto (afinación estirada): igual redondea bien.
- **Acordes**: no da la más aguda. Do–Mi–Sol (C4) da **Do2** (el "fundamental común" de las tres, dos octavas abajo); Mi–Sol da Do2; La–Do–Mi da Do2; Do3–Mi3–Sol3–Do4 no da nada; Do4 + Do5 da Do4. Por eso se pide una sola nota del acorde (cualquiera, E4-11).
- **Demora** desde que suena hasta que llega la nota (3 análisis + el bloque): **~45–75 ms** según la altura (más en el grave). No corre el momento de la nota (se usa el del ataque), solo cuándo se entera la pantalla.

**Probado**:
- `node --test` (audio sintético, 48 kHz salvo que se diga): de Do2 a Do7 cada nota da la justa (61 de 61, sin errores de octava); la Oda (15 notas, 4 pares repetidos) en Do2, Do3, Do4, Do5 y Do6: 15 de 15, ninguna de más, ataque a ±1 ms (máx. ±15) del real, demora promedio 33–64 ms (más en el grave); corcheas pegadas a ♩ = 100 y con ruido de −40 dB: todas; ruido solo y silencio: nada; un salto de octava sin ataque no es nota nueva (una quinta sí); a 44,1 kHz igual.
- **Samples Salamander de verdad** (Chromium sin ventana, `OfflineAudioContext` con los mp3 de `tonejs.github.io` cambiados de altura como el `Sampler`, ruido de −55 dBFS; cada nota de La0 a Do8 dos veces: fuerte y 0,45 s después suave, −7 dB): **Do2–Do7: 119 de 122 (97,5 %), 0 de más**; las 3 que faltan son la repetición suave de Fa2, Fa♯2 y Sol2 (la nota anterior, más fuerte, todavía no se apagó y no hay subida de energía). Con las dos a la misma fuerza: **122 de 122**. Do3–Do7: 100 %. Ataque detectado 14 ms después del comienzo del archivo (los mp3 empiezan con un poquito de silencio). Demora: 45–73 ms promedio por octava (máx. 79).
- **La app con un micrófono simulado** (Playwright, Chromium, `getUserMedia` reemplazado con `addInitScript` por un `MediaStream` de otro AudioContext donde un "pianista" toca la mano derecha de la Oda con los samples Salamander y ruido de fondo; 360 × 780 claro y oscuro, 1280 × 800):
  - **Esperar**, "Derecha", notas cada 0,55 s sin mirar la pantalla: **30 de 30 detectadas, 0 de más**; "100 % · 30 bien · 0 equivocadas". Momento del evento − momento en que se tocó: +6 a +15 ms promedio (el paso de un AudioContext a otro); demora hasta que llega a la app: **61–70 ms promedio** (máx. 79).
  - **Con tempo**, "Derecha", el pianista toca cada nota en su momento ideal (calculado desde el primer clic): **30 de 30 a tiempo, ♩ = 100** (pedido: 100), evento +11 a +15 ms del ideal.
  - El `Sampler` de la app **no sonó nunca** (las notas del micrófono no se hacen sonar; acompañamiento apagado). `getUserMedia` recibió `echoCancellation`, `noiseSuppression` y `autoGainControl` en `false`. Al elegir "Micrófono" el acompañamiento pasa de prendido (el de la pantalla) a apagado. Después de "Listo", la pista del micrófono queda `ended`.

Falta probar con un micrófono y un piano de verdad (E4-10: un piano acústico o el Casio por el parlante, en la compu y en el iPhone), sobre todo cuánto se lo come el ruido de la casa, el eco de la sala y qué latencia de entrada hay que compensar.

Decisiones tomadas por defecto (a confirmar con Benjamin): con el micrófono el acompañamiento es una preferencia aparte apagada de fábrica; el aviso de auriculares solo aparece si va a sonar algo; 3 análisis coincidentes (~11 ms más de demora que 2, a cambio de no tener notas falsas en las pruebas); lo más grave es La1 / Sol1 (no se agrandó el bloque).

### Con el micrófono: una nota por momento (E4-11)

El detector oye una nota por vez y en un acorde no da la más aguda (da otra o el "fundamental común"), y con "Las dos" el modo Esperar se trababa (pedía la más aguda de cada mano a la vez). Por eso `chordMode: 'top'` se **reemplazó** por `'any'` (solo lo usaba el micrófono; `ChordMode = 'all' | 'any'`, `expectedNotes` ya no recibe el modo):

- **Esperar** (`practice.ts`): `expected` muestra todas las notas del paso (de las manos practicadas); el paso se cumple con el **primer ataque de cualquiera de esas alturas** (atacada después de que el paso pasó a ser el actual, como siempre) y suma **1** a `correct` y al compás. Las demás notas del paso no son error.
- **Con tempo** (`tempo.ts`): cada paso con notas de las manos practicadas es **una** nota esperada (`TempoNote` con `alts` = todas las alturas del paso; `midi` / `hand` = la más aguda). Un ataque de cualquiera de las alturas dentro de la ventana la califica (a tiempo / temprano / tarde); si no se toca ninguna, **falta una** (no una por nota del acorde). Otra altura del mismo paso dentro de su ventana, después, no es error.
- **Equivocada** = una altura que **no está en el paso** (también la octava de una nota del paso, que es el error típico del detector: solo cuenta como acierto si esa altura está escrita en el paso). Una nota de la mano que no se practica sigue siendo equivocada.
- **Resultado** (`practiceResult`): la fórmula no cambia, pero con `'any'` los números son **momentos**: Esperar `bien / (bien + equivocadas)` con bien = pasos cumplidos; Con tempo `(a tiempo + temprano + tarde) / (momentos esperados + equivocadas)`, con momentos esperados = tocados + faltaron. Así un acorde de 4 notas tocado con una no baja el porcentaje (antes contaba 1 de 4). Con MIDI y en pantalla (`'all'`) se sigue contando por nota.
- Se sacó el aviso de "Las dos" (ya no hace falta).

**Probado**: `tests/practice.test.ts` y `tests/tempo.test.ts` (acorde de la derecha + izquierda con "Derecha" y con "Las dos", la octava de una nota del paso es equivocada, la otra mano es equivocada, una nota que sigue sonando del paso anterior no vale, un acorde sin tocar falta una vez, porcentaje por momento 2 de 3 = 66 %, y con `'all'` todo igual que antes). En el navegador con el micrófono simulado (Salamander) y una Oda con acordes (una tercera abajo de la primera nota de la derecha de cada compás y una quinta arriba de cada nota de la izquierda: 30 momentos, 9 con 2 a 4 notas), "Las dos", el "pianista" toca **una** nota por momento (alterna la más grave y la más aguda): **Esperar 30 de 30, 100 %** (360 px claro); **Con tempo 30 a tiempo, 0 faltaron, ♩ = 100** (360 px oscuro); 0 notas de más, el piano de la app no sonó, el micrófono queda liberado al salir.
