const names = (list) => Object.fromEntries(list.split(' ').map((name) => [name, 'readonly']))

const shared = 'console URL WebSocket setTimeout clearTimeout setInterval clearInterval fetch AbortSignal'
const node = `${shared} process Buffer`
const browser =
  `${shared} window document navigator location localStorage sessionStorage crypto devicePixelRatio performance requestAnimationFrame
  addEventListener RTCPeerConnection RTCRtpReceiver AudioContext AudioWorkletNode BiquadFilterNode DynamicsCompressorNode
  MediaStream MediaRecorder MediaMetadata Blob Option Worker RTCRtpScriptTransform TransformStream`.replace(/\s+/g, ' ')

const rules = {
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-undef': 'error',
}

export default [
  { ignores: ['dist/'] },
  { files: ['server/**', 'test/**', 'tools/**'], languageOptions: { globals: names(node) }, rules },
  { files: ['web/**/*.js'], languageOptions: { globals: names(browser) }, rules },
  {
    files: ['web/pc/red-worker.js'],
    languageOptions: { globals: { onmessage: 'writable', onrtctransform: 'writable' } },
    rules,
  },
  // This function is sent to the page and runs there.
  { files: ['tools/loss-test/harness.mjs'], languageOptions: { globals: names('window') }, rules },
]
