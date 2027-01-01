export type MidiEvent =
  | { type: 'on'; note: number; vel: number }
  | { type: 'off'; note: number }
  | { type: 'sustain'; down: boolean }
  | { type: 'bend'; semitones: number };

/** Reads one MIDI channel message; null for those the synth does not use. Bend range is two semitones. */
export function parseMidi(data: ArrayLike<number>): MidiEvent | null {
  const [status = 0, a = 0, b = 0] = Array.from(data);
  switch (status & 0xf0) {
    case 0x90: return b > 0 ? { type: 'on', note: a, vel: b / 127 } : { type: 'off', note: a };
    case 0x80: return { type: 'off', note: a };
    case 0xb0: return a === 64 ? { type: 'sustain', down: b >= 64 } : null;
    case 0xe0: return { type: 'bend', semitones: ((a | (b << 7)) - 8192) / 4096 };
    default: return null;
  }
}

/** Connects every MIDI input, now and as they are plugged in. Reports the connected device names. */
export async function connectMidi(onEvent: (e: MidiEvent) => void, onDevices: (names: string[]) => void) {
  const access = await navigator.requestMIDIAccess();
  const attach = () => {
    const names: string[] = [];
    for (const input of access.inputs.values()) {
      if (input.state === 'disconnected') continue;
      names.push(input.name ?? 'MIDI input');
      input.onmidimessage = ({ data }) => {
        const event = data && parseMidi(data);
        if (event) onEvent(event);
      };
    }
    onDevices(names);
  };
  access.onstatechange = attach;
  attach();
}
