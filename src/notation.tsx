import { useEffect, useRef } from 'react';
import { Accidental, BarlineType, Formatter, Renderer, Stave, StaveNote, Voice } from 'vexflow';
import { displaySpelling, spellingToVexKey } from './domain';
import type { Exercise, NotationMode } from './domain';

const WIDTH = 920,
  HEIGHT = 170,
  MARGIN = 10,
  FIRST = 270,
  REST = 210;
const GOLD = '#d7a64b',
  DIMMED = '#7f8c88',
  NORMAL = '#e3e7e2',
  STAFF_INK = '#c9d2ce';
const STATUS: Record<string, string> = { green: '#278b70', orange: '#d18a32', red: '#c94e4e' };

export function Score({
  exercise,
  mode,
  activeIndex,
  marks = [],
  onNotePick,
}: {
  exercise: Exercise;
  mode: NotationMode;
  activeIndex: number;
  marks?: (string | undefined)[];
  onNotePick?: (index: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    el.innerHTML = '';
    const renderer = new Renderer(el, Renderer.Backends.SVG);
    renderer.resize(WIDTH, HEIGHT);
    const ctx = renderer.getContext();
    ctx.setFillStyle(STAFF_INK);
    ctx.setStrokeStyle(STAFF_INK);
    const key = mode === 'written' ? 'C' : 'Bb';
    const beats = exercise.timeSignature.beats;
    const measureCount = Math.ceil(
      (exercise.events[exercise.events.length - 1].onsetBeats + 1 + exercise.trailingRestBeats) /
        beats,
    );
    const staves: Stave[] = [];
    let x = MARGIN;
    for (let m = 0; m < measureCount; m++) {
      const width = m === 0 ? FIRST : REST;
      const stave = new Stave(x, 24, width);
      x += width;
      if (m === 0)
        stave
          .addClef('treble')
          .addKeySignature(key)
          .addTimeSignature(`${String(beats)}/${String(exercise.timeSignature.beatValue)}`);
      else stave.setBegBarType(BarlineType.NONE);
      if (m === measureCount - 1) stave.setEndBarType(BarlineType.END);
      stave.setContext(ctx).draw();
      staves.push(stave);
    }
    const grouped: StaveNote[][] = staves.map(() => []);
    const eventNotes: StaveNote[] = [];
    exercise.events.forEach((event, i) => {
      const note = new StaveNote({
        keys: [spellingToVexKey(displaySpelling(event, mode))],
        duration: event.duration,
        clef: 'treble',
      });
      const current = i === activeIndex;
      note.setAttribute(
        'class',
        current ? 'vf-note--current' : i < activeIndex ? 'vf-note--played' : 'vf-note--upcoming',
      );
      const mark: string | undefined = marks[i];
      const status = mark === undefined ? undefined : STATUS[mark];
      const colour = current ? GOLD : (status ?? (i < activeIndex ? DIMMED : NORMAL));
      note.setStyle({ fillStyle: colour, strokeStyle: colour });
      grouped[Math.floor(event.onsetBeats / beats)].push(note);
      eventNotes.push(note);
    });
    const lastEvents = exercise.events.filter(
      (e) => Math.floor(e.onsetBeats / beats) === measureCount - 1,
    ).length;
    for (let r = lastEvents; r < beats; r++) {
      const rest = new StaveNote({ keys: ['b/4'], duration: 'qr', clef: 'treble' });
      rest.setStyle({ fillStyle: NORMAL, strokeStyle: NORMAL });
      grouped[measureCount - 1].push(rest);
    }
    staves.forEach((stave, m) => {
      const voice = new Voice({
        numBeats: beats,
        beatValue: exercise.timeSignature.beatValue,
      }).addTickables(grouped[m]);
      Accidental.applyAccidentals([voice], key);
      new Formatter()
        .joinVoices([voice])
        .format([voice], stave.getNoteEndX() - stave.getNoteStartX() - 8);
      voice.draw(ctx, stave);
    });
    if (onNotePick) {
      const pick = onNotePick;
      // The 15 event-note groups carry exactly one state class; the final rest carries none.
      // Old listeners die with the cleared DOM on each effect re-run, so there is no teardown.
      el.querySelectorAll('.vf-note--current, .vf-note--played, .vf-note--upcoming').forEach(
        (group, i) => {
          group.addEventListener('mouseenter', () => {
            pick(i);
          });
          group.addEventListener('click', () => {
            pick(i);
          });
        },
      );
    }
    el.style.minWidth = `${String(WIDTH)}px`;
    const svg = el.querySelector('svg');
    if (svg) {
      svg.style.display = 'block';
      svg.style.width = '100%';
      svg.style.height = 'auto';
      svg.style.maxWidth = 'none';
    }
    const viewport = el.parentElement;
    if (viewport) {
      const note = activeIndex >= 0 ? eventNotes[activeIndex] : undefined;
      if (note && svg) {
        const left = Math.max(
          0,
          note.getAbsoluteX() * (svg.getBoundingClientRect().width / WIDTH) -
            viewport.clientWidth * 0.45,
        );
        viewport.scrollTo({ left, behavior: 'smooth' });
      } else {
        viewport.scrollTo({ left: 0, behavior: 'auto' });
      }
    }
  }, [exercise, mode, activeIndex, marks, onNotePick]);
  return (
    <div className="score-viewport">
      <div ref={host} />
    </div>
  );
}
