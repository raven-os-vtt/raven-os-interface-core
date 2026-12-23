/**
 * tests/sim/clock.mjs — the simulated world's own clock.
 *
 * Time stands still while anything can still happen, then jumps to the next thing that is due. So the order of events
 * follows from the test alone: not from the computer's speed, its load, or how coarse its timers are (Windows wakes
 * timers on ticks of about 15.6 ms; with real timers that alone decided who won a race with a 60 ms takeover delay).
 */
export class SimClock {
  #due = []; #seq = 0; #running = false; #held = 0; #free = null;
  time = 1_800_000_000_000;
  now() { return this.time; }
  /** Resolves `ms` of simulated time from now. Things due at the same moment happen in the order they were asked for. */
  sleep(ms = 0) { return new Promise((done) => { this.#due.push({ at: this.time + Math.max(0, ms), seq: this.#seq++, done }); this.#run(); }); }
  /** Keep time from moving during real work (loading the module's files). */
  async hold(work) {
    if (!this.#held++) { let open; this.#free = new Promise((r) => { open = r; }); this.#free.open = open; }
    try { return await work(); } finally { if (!--this.#held) this.#free.open(); }
  }
  async #run() {
    if (this.#running) return; this.#running = true;
    while (this.#due.length) {
      await new Promise((r) => setImmediate(r)); // every promise that can continue has continued
      if (this.#held) { await this.#free; continue; }
      const next = this.#due.reduce((a, b) => (b.at < a.at || (b.at === a.at && b.seq < a.seq) ? b : a));
      this.#due.splice(this.#due.indexOf(next), 1); this.time = Math.max(this.time, next.at); next.done();
    }
    this.#running = false;
  }
}
