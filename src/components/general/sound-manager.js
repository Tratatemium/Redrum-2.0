AFRAME.registerComponent("sound-manager", {
  schema: {
    masterVolume: { type: "number", default: 1 },
    sfxVolume: { type: "number", default: 1 },
    musicVolume: { type: "number", default: 1 },
    muted: { type: "boolean", default: false },
  },

  init() {
    window.SoundManager = this;
    this.audioMap = {};
    // Sounds marked preload="none" are fetched later, by preloadSound()
    document
      .querySelectorAll('a-assets audio:not([preload="none"])')
      .forEach((el) => this.preloadSound(el.id));
  },

  /** Fetch a sound and get it ready to play. Safe to call more than once. */
  preloadSound(soundId) {
    if (this.audioMap[soundId]) return this.audioMap[soundId];
    if (!document.getElementById(soundId)) return null;

    const emitterEl = document.createElement("a-entity");
    emitterEl.id = `${soundId}_emitter`;
    emitterEl.setAttribute("sound", { src: `#${soundId}`, positional: false });
    document.querySelector("#audio").appendChild(emitterEl);
    this.audioMap[soundId] = emitterEl;
    return emitterEl;
  },

  playSoundOn(
    soundId,
    targetEl,
    options = {
      volume: 1,
      distanceModel: "linear",
      rolloffFactor: 1.5,
      maxDistance: 20,
    },
  ) {
    const compName = `sound__${soundId}`;
    const volume = this._effectiveVolume(options.volume ?? 1, soundId);
    targetEl.setAttribute(compName, {
      src: `#${soundId}`,
      positional: true,
      ...options,
      volume,
    });
    targetEl.components[compName].playSound();
  },

  isPlayingOn(soundId, targetEl) {
    targetEl.components[`sound__${soundId}`]?.isPlaying;
  },

  stopSoundOn(soundId, targetEl) {
    targetEl.components[`sound__${soundId}`]?.stopSound();
  },

  playSound(soundId, options = { volume: 1 }) {
    const emitterEl = this.preloadSound(soundId);
    if (!emitterEl) return;
    if (!emitterEl.hasLoaded) {
      const play = () => this.playSound(soundId, options);
      emitterEl.addEventListener("loaded", play, { once: true });
      return;
    }
    const volume = this._effectiveVolume(options.volume ?? 1, soundId);
    emitterEl.setAttribute("sound", { ...options, volume });
    emitterEl.components.sound.playSound();
  },

  isPlaying(soundId) {
    const emitterEl = this.audioMap[soundId];
    return emitterEl?.components.sound.isPlaying;
  },

  stopSound(soundId) {
    const emitterEl = this.audioMap[soundId];
    emitterEl?.components.sound.stopSound();
  },

  // --- internals ---

  _effectiveVolume(volume, soundId) {
    if (this.data.muted) return 0;
    return soundId.startsWith("music_")
      ? volume * this.data.masterVolume * this.data.musicVolume
      : volume * this.data.masterVolume * this.data.sfxVolume;
  },
});
