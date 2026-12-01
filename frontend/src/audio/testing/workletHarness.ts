// Runs the real signalsmith-stretch AudioWorklet processor in Node (tests only).
// We provide the few globals an AudioWorkletGlobalScope has, then call process() ourselves,
// one 128-sample render quantum at a time, exactly like the browser's audio thread.

const QUANTUM = 128

type ProcessorCtor = new (options: unknown) => {
  port: FakePort
  process(inputs: Float32Array[][], outputs: Float32Array[][], params: object): boolean
}

class FakePort {
  onmessage: ((event: { data: unknown[] }) => void) | null = null
  // Messages from the processor to the "main thread".
  sent: unknown[][] = []

  postMessage(data: unknown[]): void {
    this.sent.push(data)
  }
}

export interface HarnessNode {
  sampleRate: number
  channels: number
  readonly currentTime: number
  call(method: string, ...args: unknown[]): Promise<unknown>
  // Render `seconds` of audio; returns one Float32Array per channel.
  render(seconds: number): Float32Array[]
  // Wall-clock milliseconds spent inside process() so far.
  processMs: number
}

let processorClass: ProcessorCtor | null = null

async function loadProcessor(sampleRate: number): Promise<ProcessorCtor> {
  if (processorClass) {
    return processorClass
  }
  const scope = globalThis as Record<string, unknown>
  scope.sampleRate = sampleRate
  scope.currentTime = 0
  scope.AudioWorkletProcessor = class {
    port = new FakePort()
  }
  scope.registerProcessor = (_name: string, ctor: ProcessorCtor) => {
    processorClass = ctor
  }
  // Importing the module registers the processor because the globals above exist.
  await import('signalsmith-stretch')
  if (!processorClass) {
    throw new Error('signalsmith-stretch did not register its processor')
  }
  return processorClass
}

// Pass the same AudioWorkletNodeOptions the app uses: the input list handed to process() is
// built from numberOfInputs exactly like Chrome does (0 inputs -> an empty list).
export async function createHarness(
  channels: number,
  sampleRate = 44100,
  options: AudioWorkletNodeOptions = { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [channels] },
): Promise<HarnessNode> {
  const Ctor = await loadProcessor(sampleRate)
  const scope = globalThis as Record<string, unknown>
  scope.currentTime = 0
  const processor = new Ctor(options)
  // Unconnected inputs arrive as empty arrays.
  const inputs: Float32Array[][] = Array.from({ length: options.numberOfInputs ?? 1 }, () => [])
  const port = processor.port

  // Wait for the WASM module to report ready.
  const started = Date.now()
  while (!port.sent.some((m) => m[0] === 'ready')) {
    if (Date.now() - started > 10000) {
      throw new Error('stretch worklet never became ready')
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }

  let messageId = 0
  let frame = 0
  const harness: HarnessNode = {
    sampleRate,
    channels,
    processMs: 0,
    get currentTime() {
      return frame / sampleRate
    },
    async call(method, ...args) {
      const id = messageId++
      port.onmessage?.({ data: [id, method, ...args] })
      const reply = port.sent.find((m) => m[0] === id)
      return reply ? reply[1] : undefined
    },
    render(seconds) {
      const quanta = Math.ceil((seconds * sampleRate) / QUANTUM)
      const out = Array.from({ length: channels }, () => new Float32Array(quanta * QUANTUM))
      const block = Array.from({ length: channels }, () => new Float32Array(QUANTUM))
      for (let q = 0; q < quanta; q++) {
        scope.currentTime = frame / sampleRate
        const t0 = performance.now()
        processor.process(inputs, [block], {})
        harness.processMs += performance.now() - t0
        for (let c = 0; c < channels; c++) {
          out[c].set(block[c], q * QUANTUM)
        }
        frame += QUANTUM
      }
      return out
    },
  }
  return harness
}
