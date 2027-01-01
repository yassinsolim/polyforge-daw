import { Engine, type EngineEvent, type EngineParams } from './engine';
import { Limiter } from './limiter';

// The AudioWorkletGlobalScope, which TypeScript's DOM library does not describe.
declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new (options: { processorOptions: EngineOptions }) => AudioWorkletProcessor): void;

/** An offline render passes its events here: messages are not guaranteed to arrive before rendering starts. */
export type EngineOptions = { params: EngineParams; events: EngineEvent[] };
export type EngineMessage =
  | { type: 'events'; events: EngineEvent[] }
  | { type: 'params'; params: EngineParams }
  | { type: 'flush' }
  | { type: 'bend'; part: number; semitones: number };

class EngineProcessor extends AudioWorkletProcessor {
  private readonly engine: Engine;
  private blocks = 0;
  private reported = 1;
  constructor({ processorOptions }: { processorOptions: EngineOptions }) {
    super();
    this.engine = new Engine(sampleRate, processorOptions.params);
    this.engine.schedule(processorOptions.events);
    this.port.onmessage = ({ data }: MessageEvent<EngineMessage>) => {
      switch (data.type) {
        case 'events': return this.engine.schedule(data.events);
        case 'params': return this.engine.setParams(data.params);
        case 'flush': return this.engine.flush();
        case 'bend': return this.engine.bend(data.part, data.semitones);
      }
    };
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    this.engine.process(outputs, currentFrame, outputs[0]![0]!.length);
    if (++this.blocks % 8 === 0) {
      const { pumped } = this.engine;
      if (pumped !== this.reported) this.port.postMessage(pumped);
      this.reported = pumped;
      this.engine.pumped = 1;
    }
    return true;
  }
}

class LimiterProcessor extends AudioWorkletProcessor {
  private readonly limiter = new Limiter(sampleRate);
  private blocks = 0;
  process([input]: Float32Array[][], [output]: Float32Array[][]) {
    const silence = output![0]!;
    const l = input![0] ?? silence;
    this.limiter.process(l, input![1] ?? l, output![0]!, output![1]!);
    if (++this.blocks % 16 === 0) {
      this.port.postMessage(this.limiter.reduction);
      this.limiter.reduction = 1;
    }
    return true;
  }
}

registerProcessor('polyforge-engine', EngineProcessor);
registerProcessor('polyforge-limiter', LimiterProcessor);
