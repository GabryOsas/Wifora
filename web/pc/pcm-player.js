/* global AudioWorkletProcessor, registerProcessor */
import { PcmBuffer } from './pcm-buffer.js'

registerProcessor(
  'pcm-player',
  class extends AudioWorkletProcessor {
    buffer = new PcmBuffer()
    constructor() {
      super()
      this.port.onmessage = ({ data }) => this.buffer.push(new Float32Array(data))
    }
    process(_inputs, [[left, right]]) {
      this.buffer.read(left, right)
      return true
    }
  }
)
