// Drives a lesson with the same advance rule as the lesson player on the page.
import { LESSONS, type Lesson } from '../../packages/core/lessons.ts';
import { ENGINES } from '../../packages/core/engines.ts';

export class Player {
  st: any; sel: string | null = null; i = 0; picked = -1; playing = false; lesson: Lesson; eng;
  constructor(id: string) { this.lesson = LESSONS.find((l) => l.id === id)!; this.eng = ENGINES[this.lesson.engine ?? 'cluster']; this.st = this.eng.init(this.lesson.preset); this.advance(); }
  advance() { while (!this.finished && this.lesson.steps[this.i].done(this.st, this.ui())) this.i++; }
  /** a click counts for the step it was made in */
  ui() { const s = this.picked === this.i ? this.sel : null; return { selected: s, selectedPod: s }; }
  select(id: string) { this.sel = id; this.picked = this.i; this.advance(); }
  get finished() { return this.i >= this.lesson.steps.length; }
  act(a: any) { this.st = this.eng.act(this.st, a); this.advance(); }
  tick(n = 1) { for (; n > 0 && this.eng.tick; n--) { this.st = this.eng.tick(this.st); this.advance(); } }
  /** one press of "보여 주기" per round: it acts, or starts playback when there is nothing to do — as on the page */
  follow(rounds: number) { for (let k = 0; k < rounds && !this.finished; k++) { const s = this.lesson.steps[this.i].solve?.(this.st); if (s && 'select' in s) this.select(s.select); else if (s) this.act(s); else this.playing = true; if (this.playing) this.tick(); } }
  fork() { return Object.assign(Object.create(Player.prototype), this) as Player; }
}
