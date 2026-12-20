import { beatDurationMs, expectedOnsetMs, totalBeats } from './domain';
import type { Exercise } from './domain';

export type RunnerPhase = 'idle' | 'countin' | 'playing' | 'done';
export type ActiveRunnerPhase = Exclude<RunnerPhase, 'idle'>;

export interface Click {
  beat: number;
  accent: boolean;
}

export interface RunnerPlan {
  beatMs: number;
  countInBeats: number;
  noteCount: number;
  exerciseStartMs: number;
  notesEndMs: number;
  displayOnsetsMs: number[];
  finishMs: number;
  clicks: Click[];
}

export interface RunnerState {
  phase: ActiveRunnerPhase;
  activeIndex: number;
  countInRemaining: number;
}

export function buildRunnerPlan(exercise: Exercise, tempoBpm = exercise.tempoBpm): RunnerPlan {
  const beatMs = beatDurationMs(exercise, tempoBpm);
  const countInBeats = exercise.timeSignature.beats;
  const exerciseStartMs = countInBeats * beatMs;
  const exerciseBeats = totalBeats(exercise);
  const lastEvent = exercise.events[exercise.events.length - 1];
  const notesEndMs = exerciseStartMs + (lastEvent.onsetBeats + 1) * beatMs;
  const finishMs = exerciseStartMs + exerciseBeats * beatMs;
  const displayOnsetsMs = exercise.events.map(
    (event) => exerciseStartMs + expectedOnsetMs(event, exercise, tempoBpm),
  );

  const clicks: Click[] = [];
  for (let beat = 0; beat < countInBeats; beat++) {
    clicks.push({ beat, accent: beat === 0 });
  }
  for (let beat = 0; beat < exerciseBeats; beat++) {
    clicks.push({
      beat: countInBeats + beat,
      accent: beat % exercise.timeSignature.beats === 0,
    });
  }

  return {
    beatMs,
    countInBeats,
    noteCount: exercise.events.length,
    exerciseStartMs,
    notesEndMs,
    displayOnsetsMs,
    finishMs,
    clicks,
  };
}

export function runnerStateAt(plan: RunnerPlan, elapsedMs: number): RunnerState {
  if (elapsedMs < plan.exerciseStartMs) {
    const remaining = Math.ceil((plan.exerciseStartMs - elapsedMs) / plan.beatMs);
    return {
      phase: 'countin',
      activeIndex: -1,
      countInRemaining: Math.min(plan.countInBeats, Math.max(1, remaining)),
    };
  }

  if (elapsedMs < plan.finishMs) {
    return {
      phase: 'playing',
      activeIndex: Math.min(
        plan.noteCount - 1,
        Math.floor((elapsedMs - plan.exerciseStartMs) / plan.beatMs),
      ),
      countInRemaining: 0,
    };
  }

  return {
    phase: 'done',
    activeIndex: plan.noteCount - 1,
    countInRemaining: 0,
  };
}
