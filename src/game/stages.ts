/** A part of the game that is loaded together. */
export interface Stage {
  load(): Promise<unknown>;
  /** Fetched afterwards, without anything waiting for it. */
  after?(): void;
}

/**
 * Loads stages one at a time, in the order the player needs them. Each one is
 * prepared for the graphics card, so that showing it doesn't freeze the game.
 */
export class Stages<Name extends string> {
  private readonly ready: Map<Name, Promise<void>>;

  constructor(
    stages: [Name, Stage][],
    warmUp: (gentle: boolean) => Promise<void>,
  ) {
    this.ready = new Map();
    let previous: Promise<void> | null = null;
    for (const [name, stage] of stages) {
      const isFirst = previous === null;
      previous = (previous ?? Promise.resolve()).then(async () => {
        try {
          await stage.load();
          // The first stage loads behind the loading screen, where doing
          // everything at once is fine
          await warmUp(!isFirst);
          stage.after?.();
        } catch (error) {
          console.error(`stages: "${name}" is incomplete`, error);
        }
      });
      this.ready.set(name, previous);
    }
  }

  /** Resolves when the stage can be shown. */
  whenReady(name: Name): Promise<void> {
    return this.ready.get(name)!;
  }
}
