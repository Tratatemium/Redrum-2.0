import gsap from "gsap";

/** What the story can switch off and make flicker, such as a lamp. */
export interface Flickering {
  on(): void;
  off(): void;
  flicker(seconds: number): Promise<void>;
}

/** Any other source of light that fails together with the lamps. */
export class Glow implements Flickering {
  private readonly apply: (level: number) => void;
  private readonly state = { level: 1 };

  /** `apply` receives the brightness, where 1 is normal. */
  constructor(apply: (level: number) => void) {
    this.apply = apply;
  }

  on(): void {
    this.set(1);
  }

  off(): void {
    this.set(0);
  }

  async flicker(seconds: number): Promise<void> {
    gsap.killTweensOf(this.state);
    const steps = Math.max(2, Math.round(seconds / 0.14));
    gsap.to(this.state, {
      keyframes: Array.from({ length: steps }, (_, i) => ({
        level: i === steps - 1 ? 1 : Math.random() * 1.2,
        duration: seconds / steps,
      })),
      onUpdate: () => this.apply(this.state.level),
    });
    // Not awaiting the tween: on() and off() kill it, and that would hang
    await gsap.delayedCall(seconds, () => {});
  }

  private set(level: number): void {
    gsap.killTweensOf(this.state);
    this.state.level = level;
    this.apply(level);
  }
}
