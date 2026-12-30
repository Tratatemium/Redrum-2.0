import {
  Audio,
  AudioListener,
  AudioLoader,
  PositionalAudio,
  type Camera,
  type Object3D,
} from "three";

export interface SoundDefinition {
  url: string;
  volume?: number;
  loop?: boolean;
  /** Fetch this only when preload() or play() asks for it. */
  lazy?: boolean;
  /** How the sound fades with distance, for playAt(). */
  falloff?: { model: "linear" | "inverse"; rolloff: number; maxDistance: number };
}

interface Voice {
  sound: Audio<GainNode | PannerNode>;
  wanted: boolean;
}

/** Plays the sounds in a table of definitions, by id. */
export class Sounds<Id extends string> {
  private readonly definitions: Record<Id, SoundDefinition>;
  private readonly listener = new AudioListener();
  private readonly loader = new AudioLoader();
  private buffers = new Map<Id, Promise<AudioBuffer | null>>();
  private voices = new Map<Id, Voice>();
  private placed = new Map<Object3D, Map<Id, Voice>>();

  constructor(camera: Camera, definitions: Record<Id, SoundDefinition>) {
    this.definitions = definitions;
    camera.add(this.listener);
    for (const id in definitions) {
      if (!definitions[id].lazy) void this.preload(id);
    }
  }

  /** Browsers keep audio silent until the player has clicked something. */
  unlock(): void {
    void this.listener.context.resume();
  }

  preload(id: Id): Promise<AudioBuffer | null> {
    let buffer = this.buffers.get(id);
    if (!buffer) {
      const { url } = this.definitions[id];
      buffer = this.loader.loadAsync(url).catch((error) => {
        console.error(`audio: failed to load ${url}`, error);
        return null;
      });
      this.buffers.set(id, buffer);
    }
    return buffer;
  }

  /** Play everywhere at the same volume. Does nothing if already playing. */
  play(id: Id): void {
    let voice = this.voices.get(id);
    if (!voice) {
      voice = { sound: new Audio(this.listener), wanted: false };
      this.voices.set(id, voice);
    }
    this.startVoice(id, voice);
  }

  /** Play from an object's position. Does nothing if already playing there. */
  playAt(id: Id, object: Object3D): void {
    let voices = this.placed.get(object);
    if (!voices) this.placed.set(object, (voices = new Map()));
    let voice = voices.get(id);
    if (!voice) {
      const sound = new PositionalAudio(this.listener);
      const { falloff } = this.definitions[id];
      if (falloff) {
        sound.setDistanceModel(falloff.model);
        sound.setRolloffFactor(falloff.rolloff);
        sound.setMaxDistance(falloff.maxDistance);
      }
      object.add(sound);
      voice = { sound, wanted: false };
      voices.set(id, voice);
    }
    this.startVoice(id, voice);
  }

  stop(id: Id): void {
    const voice = this.voices.get(id);
    if (voice) this.stopVoice(voice);
  }

  /** Stop every sound that plays from this object or anything inside it. */
  stopAllAt(root: Object3D): void {
    for (const [object, voices] of this.placed) {
      let node: Object3D | null = object;
      while (node && node !== root) node = node.parent;
      if (node) voices.forEach((voice) => this.stopVoice(voice));
    }
  }

  /** Continue or pause a looping sound where it left off. */
  setPlaying(id: Id, playing: boolean): void {
    const voice = this.voices.get(id);
    if (playing) {
      if (!voice?.sound.isPlaying) this.play(id);
    } else if (voice) {
      voice.wanted = false;
      if (voice.sound.isPlaying) voice.sound.pause();
    }
  }

  private startVoice(id: Id, voice: Voice): void {
    voice.wanted = true;
    void this.preload(id).then((buffer) => {
      const { sound } = voice;
      if (!buffer || !voice.wanted || sound.isPlaying) return;
      const { volume = 1, loop = false } = this.definitions[id];
      if (sound.buffer !== buffer) sound.setBuffer(buffer);
      sound.setLoop(loop);
      sound.setVolume(volume);
      sound.play();
    });
  }

  private stopVoice(voice: Voice): void {
    voice.wanted = false;
    if (voice.sound.isPlaying) voice.sound.stop();
  }
}
