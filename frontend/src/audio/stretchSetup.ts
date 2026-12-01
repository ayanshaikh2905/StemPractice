// How the stems are handed to the signalsmith-stretch worklet. Kept apart from StretchPlayer
// (which imports the library) so the Node tests use exactly the same setup as the app.
//
// Two hard-won rules, both verified in real Chrome (each one alone makes playback silent):
//  1. numberOfInputs must be 1. With 0, the worklet reads `inputs.length` of an undefined
//     input list while idle and its process() throws on the very first audio callback.
//  2. All audio must go in ONE addBuffers() call. signalsmith-stretch 1.3.2 does not advance
//     its read position across buffers, so a second buffer makes process() throw
//     "offset is out of bounds". Chrome reports neither error; the node just goes silent.

export function stretchNodeOptions(stemCount: number): AudioWorkletNodeOptions {
  return {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [stemCount * 2],
  }
}

// One full-length channel per stem side: [stem0 L, stem0 R, stem1 L, stem1 R, ...].
// A mono stem is played on both sides; a shorter stem is padded with silence.
export function stemsToChannels(stems: Float32Array[][], length: number): Float32Array[] {
  const channels: Float32Array[] = []
  for (const stem of stems) {
    const left = stem[0]
    const right = stem.length > 1 ? stem[1] : stem[0]
    for (const side of [left, right]) {
      const channel = new Float32Array(length)
      channel.set(side.subarray(0, Math.min(length, side.length)))
      channels.push(channel)
    }
  }
  return channels
}
