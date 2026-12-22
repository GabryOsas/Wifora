const LOUD_WINDOW = 4_096

/** What can be done to the sound on its way out. Each one is a chain of nodes. */
const STYLES = {
  normal: () => [],
  voices: (context) => [
    new BiquadFilterNode(context, { type: 'highpass', frequency: 80 }),
    new BiquadFilterNode(context, { type: 'peaking', frequency: 3_200, gain: 4 }),
    new DynamicsCompressorNode(context, { threshold: -2, ratio: 12, attack: 0.001, release: 0.05 }),
  ],
  // Whispers come up and explosions go down.
  night: (context) => [
    new DynamicsCompressorNode(context, { threshold: -40, knee: 10, ratio: 4, attack: 0.004, release: 0.3 }),
    new DynamicsCompressorNode(context, { threshold: -6, knee: 0, ratio: 20, attack: 0.001, release: 0.08 }),
  ],
}

/** Takes the sound of the PC and prepares the stream sent to the phones. */
export class Sound {
  volume = 1
  style = 'normal'

  constructor({ onEnded }) {
    this.onEnded = onEnded
  }

  /** `source` is 'windows' (all the sound, no questions) or 'browser' (Chrome asks what to share). */
  async start(source) {
    const context = new AudioContext({ latencyHint: 0, sampleRate: 48_000 })
    this.context = context
    await context.resume()
    const input = source === 'windows' ? await this.#fromWindows() : await this.#fromBrowser()

    const output = context.createMediaStreamDestination()
    this.master = context.createGain()
    this.meter = context.createAnalyser()
    this.meter.fftSize = LOUD_WINDOW
    this.styles = {}
    for (const [name, nodes] of Object.entries(STYLES)) {
      this.styles[name] = context.createGain()
      const chain = [input, ...nodes(context), this.styles[name], this.master]
      chain.reduce((from, to) => from.connect(to))
    }
    this.master.connect(output)
    this.master.connect(this.meter)

    this.stream = output.stream
    this.setVolume(this.volume)
    this.setStyle(this.style)
    return this.stream
  }

  async #fromWindows() {
    await this.context.audioWorklet.addModule('/pc/pcm-player.js')
    const player = new AudioWorkletNode(this.context, 'pcm-player', { outputChannelCount: [2] })
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/capture`)
    socket.binaryType = 'arraybuffer'
    socket.onmessage = ({ data }) => player.port.postMessage(data, [data])
    socket.onclose = ({ code }) => {
      if (this.socket === socket) this.onEnded(code === 4000 ? 'captureFailed' : 'captureLost')
    }
    this.socket = socket
    return player
  }

  async #fromBrowser() {
    const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 }
    const capture = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: plain,
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
    })
    this.capture = capture
    // The browser only shares sound together with a picture: the picture is dropped right away.
    capture.getVideoTracks().forEach((track) => track.stop())
    const [track] = capture.getAudioTracks()
    if (!track) throw new Error('noSharedSound')
    track.onended = () => this.onEnded('shareEnded')
    return this.context.createMediaStreamSource(new MediaStream([track]))
  }

  setVolume(volume) {
    this.volume = volume
    // Squared, because the ear does not hear volume in a straight line.
    this.master?.gain.setTargetAtTime(volume ** 2, this.context.currentTime, 0.02)
  }

  setStyle(style) {
    this.style = style
    if (!this.master) return
    for (const [name, { gain }] of Object.entries(this.styles)) {
      gain.setTargetAtTime(name === style ? 1 : 0, this.context.currentTime, 0.02)
    }
  }

  /** Average loudness of the last tenth of a second, in decibels: 0 is the loudest, -100 is silence. */
  loudness() {
    if (!this.meter) return -100
    const samples = new Float32Array(LOUD_WINDOW)
    this.meter.getFloatTimeDomainData(samples)
    const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length
    return Math.max(-100, 10 * Math.log10(power))
  }

  get recording() {
    return this.recorder?.state === 'recording'
  }

  record() {
    const chunks = []
    const recorder = new MediaRecorder(this.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192_000 })
    recorder.ondataavailable = ({ data }) => chunks.push(data)
    recorder.onstop = () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob(chunks, { type: 'audio/webm' }))
      link.download = `Wifora ${new Date().toLocaleString('sv').replaceAll(':', '.')}.webm`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    }
    recorder.start(1_000)
    this.recorder = recorder
  }

  stopRecording() {
    if (this.recording) this.recorder.stop()
  }

  stop() {
    this.stopRecording()
    const { socket } = this
    this.socket = null
    socket?.close()
    this.capture?.getTracks().forEach((track) => track.stop())
    this.stream?.getTracks().forEach((track) => track.stop())
    this.context?.close()
    this.capture = this.stream = this.context = this.master = this.meter = null
  }
}
