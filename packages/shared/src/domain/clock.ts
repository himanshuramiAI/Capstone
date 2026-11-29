// One injectable clock for every component (constitution VI).

export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class FixedClock implements Clock {
  #ms: number;

  constructor(anchorIso: string) {
    const ms = Date.parse(anchorIso);
    if (Number.isNaN(ms)) throw new RangeError('invalid clock anchor');
    this.#ms = ms;
  }

  now(): Date {
    return new Date(this.#ms);
  }

  advanceMs(ms: number): void {
    this.#ms += ms;
  }
}
