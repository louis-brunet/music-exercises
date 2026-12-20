import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PITCH_ANALYSIS_INTERVAL_MS, detectPitch, hzToPitch } from './audio';
import { AudioEngine } from './audioEngine';
import type { MicState } from './audioEngine';
import { C_MAJOR_SCALE, midiToSpelling, spellingLabel } from './domain';
import { evaluateTake } from './evaluation';
import type { TakeEvaluation } from './evaluation';
import { Metronome } from './metronome';
import { Score } from './notation';
import { performedNotes, sliceCaptureForExercise } from './pyin';
import type { PerformedNote } from './pyin';
import { PyinClient } from './pyinClient';
import { roundedMeanAbsolute } from './rhythm';
import { buildRunnerPlan, runnerStateAt } from './runner';
import type { RunnerPhase, RunnerPlan } from './runner';
import { summarizeTake } from './results';
import { clearData, getBest, getResults, saveResult } from './storage';
import type { Result, SaveOutcome } from './storage';
import { TunerTracker, UNRELIABLE_READING, tunerDisplay } from './tuner';
import type { TunerDisplay, TunerReading } from './tuner';

const RUN_LEAD_SEC = 0.06;
const events = C_MAJOR_SCALE.events;
type AppPhase = RunnerPhase | 'evaluating';

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const MIC_STATUS_LABEL: Record<MicState, string> = {
  off: '○ OFF',
  requesting: '◌ REQUESTING…',
  on: '● LIVE',
  denied: '● DENIED',
  unavailable: '● UNAVAILABLE',
  error: '● ERROR',
};

const micHelpText = (mic: MicState, message: string) => {
  if (mic === 'denied') {
    return 'Microphone access is blocked. Allow the microphone for this site in your browser (padlock icon in the address bar), then try again.';
  }
  if (mic === 'unavailable') {
    return 'No microphone was found. Connect a microphone and try again.';
  }
  if (mic === 'error') {
    return message || 'The microphone could not be started. Check your audio device and try again.';
  }
  return '';
};

const tunerCaption = (display: TunerDisplay, mic: MicState) => {
  if (display.status === 'reliable') {
    return display.indicator === 'in-tune'
      ? '● IN TUNE'
      : display.indicator === 'sharp'
        ? '▲ SHARP'
        : '▼ FLAT';
  }
  if (mic === 'on') return 'WAITING FOR SIGNAL';
  if (mic === 'denied') return 'MIC DENIED';
  if (mic === 'unavailable') return 'MIC UNAVAILABLE';
  if (mic === 'error') return 'MIC ERROR';
  if (mic === 'requesting') return 'REQUESTING MIC…';
  return 'MIC OFF';
};

interface LiveDebug {
  frequencyHz: number;
  midi: number;
  clarity: number;
}

const formatSignedMs = (ms: number) => `${ms > 0 ? '+' : ''}${String(Math.round(ms))} ms`;

export default function App() {
  const [tempo, setTempo] = useState(C_MAJOR_SCALE.tempoBpm);
  const [written, setWritten] = useState(true);
  const [phase, setPhase] = useState<AppPhase>('idle');
  const [count, setCount] = useState(C_MAJOR_SCALE.timeSignature.beats);
  const [active, setActive] = useState(-1);
  const [debugIndex, setDebugIndex] = useState(-1);
  const [tuner, setTuner] = useState<TunerReading>(UNRELIABLE_READING);
  const [mic, setMic] = useState<MicState>('off');
  const [micMessage, setMicMessage] = useState('');
  const [error, setError] = useState('');
  const [best, setBest] = useState<number | null>(null);
  const [history, setHistory] = useState<Result[]>([]);
  const [last, setLast] = useState<Result | null>(null);
  const [lastEvaluation, setLastEvaluation] = useState<TakeEvaluation | null>(null);
  const [saveOutcome, setSaveOutcome] = useState<SaveOutcome | null>(null);
  const [detailNote, setDetailNote] = useState<number | null>(null);
  const [metronomeOn, setMetronomeOn] = useState(true);
  const [debugOn, setDebugOn] = useState(false);
  const [liveDebug, setLiveDebug] = useState<LiveDebug | null>(null);

  const engineRef = useRef<AudioEngine | null>(null);
  const trackerRef = useRef<TunerTracker | null>(null);
  const pyinClientRef = useRef<PyinClient | null>(null);
  const raf = useRef<number>(0);
  const originSecRef = useRef(0);
  const planRef = useRef<RunnerPlan | null>(null);
  const phaseRef = useRef<RunnerPhase>('idle');
  const metronomeRef = useRef<Metronome | null>(null);
  const lastAnalysis = useRef(0);
  const doneRef = useRef(false);
  const startPendingRef = useRef(false);
  const debugRef = useRef(false);
  const mountedRef = useRef(true);

  const getEngine = useCallback(() => {
    engineRef.current ??= new AudioEngine();
    return engineRef.current;
  }, []);

  const getTracker = useCallback(() => {
    trackerRef.current ??= new TunerTracker();
    return trackerRef.current;
  }, []);

  const getPyinClient = useCallback(() => {
    pyinClientRef.current ??= new PyinClient();
    return pyinClientRef.current;
  }, []);

  const isMounted = useCallback(() => mountedRef.current, []);

  const running = phase === 'countin' || phase === 'playing';
  const controlsLocked = running || phase === 'evaluating';
  const effectiveActive = debugIndex >= 0 ? debugIndex : active;

  useEffect(() => {
    debugRef.current = debugOn;
  }, [debugOn]);

  const marks = useMemo(
    () =>
      last?.notes.map((n) =>
        n.pitchStatus === 'green' && n.rhythmStatus === 'green'
          ? 'green'
          : n.pitchStatus === 'red' || n.rhythmStatus === 'red' || n.rhythmStatus === 'missing'
            ? 'red'
            : 'orange',
      ) ?? [],
    [last],
  );

  const lastSummary = useMemo(() => (last ? summarizeTake(last.notes, last.tempo) : null), [last]);

  const load = useCallback(async () => {
    const [storedBest, storedHistory] = await Promise.all([getBest(), getResults()]);
    if (!isMounted()) return;
    setBest(storedBest);
    setHistory(storedHistory.slice(0, 8));
  }, [isMounted]);

  const clearAllData = useCallback(async () => {
    if (!window.confirm('Clear all practice results and the personal best stored on this device?'))
      return;
    try {
      await clearData();
      await load();
    } catch (error) {
      setError(errorMessage(error, 'Local data could not be cleared. Try again.'));
    }
  }, [load]);

  const handleNotePick = useCallback((index: number) => {
    setDetailNote(index);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(raf.current);
      metronomeRef.current?.stop();
      metronomeRef.current = null;
      pyinClientRef.current?.dispose();
      pyinClientRef.current = null;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [load]);

  const requestMic = useCallback(async (): Promise<MicState> => {
    const engine = getEngine();
    setMic('requesting');
    setMicMessage('');
    getTracker().reset();
    setTuner(UNRELIABLE_READING);
    setLiveDebug(null);
    const state = await engine.requestMic();
    if (!isMounted()) return state;
    setMic(state);
    setMicMessage(engine.message);
    if (state !== 'on') {
      getTracker().reset();
      setTuner(UNRELIABLE_READING);
    }
    return state;
  }, [getEngine, getTracker, isMounted]);

  const sampleTuner = useCallback(
    (
      analyser: AnalyserNode,
      sampleRate: number,
      tracker: TunerTracker,
      now: number,
      buffer: Float32Array<ArrayBuffer>,
    ) => {
      analyser.getFloatTimeDomainData(buffer);
      const found = detectPitch(buffer, sampleRate);
      if (found) {
        const pitch = hzToPitch(found.frequency);
        setTuner(
          tracker.update(
            {
              frequency: found.frequency,
              midi: pitch.midi,
              clarity: found.clarity,
              time: now,
            },
            now,
          ),
        );
        if (debugRef.current) {
          setLiveDebug({
            frequencyHz: found.frequency,
            midi: pitch.midi,
            clarity: found.clarity,
          });
        }
      } else {
        setTuner(tracker.update(null, now));
        if (debugRef.current) setLiveDebug(null);
      }
    },
    [],
  );

  const finish = useCallback(async () => {
    if (doneRef.current) return;
    doneRef.current = true;
    cancelAnimationFrame(raf.current);
    metronomeRef.current?.stop();
    metronomeRef.current = null;
    setPhase('evaluating');
    setError('');

    const engine = engineRef.current;
    try {
      const [capture, audio] = await Promise.all([
        engine?.stopCapture() ?? Promise.resolve(null),
        engine?.stopRecording() ?? Promise.resolve(null),
      ]);
      if (!isMounted()) return;

      let performed: PerformedNote[] = [];
      const plan = planRef.current;
      if (capture && plan) {
        const exerciseStartSec = originSecRef.current + plan.exerciseStartMs / 1000;
        const slice = sliceCaptureForExercise(capture, { exerciseStartSec });
        if (slice.samples.length > 0) {
          const { notes: pYinNotes, frames } = await getPyinClient().analyze(
            slice.samples,
            capture.sampleRate,
          );
          if (!isMounted()) return;
          performed = performedNotes(pYinNotes, frames, slice.startSec, exerciseStartSec);
        }
      }

      const evaluation = evaluateTake(C_MAJOR_SCALE, performed, tempo);
      const rows = evaluation.notes.map((note, i) => {
        const event = events[i];
        return {
          target: spellingLabel(event.concert),
          played:
            note.cents === null
              ? null
              : spellingLabel(midiToSpelling(Math.round(event.concertMidi + note.cents / 100))),
          cents: note.cents,
          onsetMs: note.onsetMs,
          pitchStatus: note.pitchStatus,
          rhythmStatus: note.rhythmStatus,
        };
      });
      const noteCount = events.length;
      const summary = summarizeTake(rows, tempo);
      const result: Result = {
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        tempo,
        pitchGreen: summary.pitch.green,
        rhythmGreen: summary.rhythm.green,
        pitchAvg: roundedMeanAbsolute(rows.map((row) => row.cents)),
        rhythmAvg: roundedMeanAbsolute(rows.map((row) => row.onsetMs)),
        allGreen: summary.allGreen,
        notes: rows,
        extraOnsetsMs: evaluation.extras.map((extra) => Math.round(extra.adjustedTimeMs)),
        audio: audio ?? undefined,
      };
      const outcome = await saveResult(result);
      if (!isMounted()) return;
      setSaveOutcome(outcome);
      setLastEvaluation(evaluation);
      setLast(result);
      setPhase('done');
      phaseRef.current = 'done';
      setActive(noteCount - 1);
      setCount(0);
      await load();
    } catch (error) {
      if (!isMounted()) return;
      setError(errorMessage(error, 'The take could not be analysed. Try again.'));
      phaseRef.current = 'done';
      setPhase('done');
      setCount(0);
    }
  }, [getPyinClient, isMounted, load, tempo]);

  useEffect(() => {
    if (!running) return;
    const engine = engineRef.current;
    const ctx = engine?.context;
    const analyser = engine?.analyser;
    if (!ctx || !analyser) return;
    const buffer = new Float32Array(analyser.fftSize);
    const tracker = getTracker();

    const tick = () => {
      if (doneRef.current) return;
      const plan = planRef.current;
      if (!plan) return;

      const rawElapsedMs = (ctx.currentTime - originSecRef.current) * 1000;
      const elapsedMs = Math.max(0, rawElapsedMs);
      const runner = runnerStateAt(plan, elapsedMs);
      const now = ctx.currentTime * 1000;

      if (runner.phase === 'done') {
        void finish();
        return;
      }

      if (runner.phase !== phaseRef.current) {
        phaseRef.current = runner.phase;
        setPhase(runner.phase);
      }

      if (now - lastAnalysis.current > PITCH_ANALYSIS_INTERVAL_MS) {
        lastAnalysis.current = now;
        sampleTuner(analyser, ctx.sampleRate, tracker, now, buffer);
      }

      if (runner.phase === 'playing') {
        setActive(runner.activeIndex);
        setCount(0);
      } else {
        setCount(runner.countInRemaining);
      }
      raf.current = requestAnimationFrame(tick);
    };

    raf.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf.current);
    };
  }, [finish, getTracker, running, sampleTuner]);

  useEffect(() => {
    if (mic !== 'on' || running || phase === 'evaluating') return;
    const engine = engineRef.current;
    const ctx = engine?.context;
    const analyser = engine?.analyser;
    if (!ctx || !analyser) return;
    const buffer = new Float32Array(analyser.fftSize);
    const tracker = getTracker();
    let last = 0;
    const tick = () => {
      const now = ctx.currentTime * 1000;
      if (now - last > PITCH_ANALYSIS_INTERVAL_MS) {
        last = now;
        sampleTuner(analyser, ctx.sampleRate, tracker, now, buffer);
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf.current);
    };
  }, [getTracker, mic, phase, running, sampleTuner]);

  const start = async () => {
    if (startPendingRef.current) return;
    startPendingRef.current = true;
    try {
      const engine = getEngine();
      if (engine.state !== 'on') {
        const state = await requestMic();
        if (state !== 'on' || !isMounted()) return;
      }
      const ctx = engine.context;
      if (!ctx || !isMounted()) return;

      try {
        await engine.startCapture();
      } catch (error) {
        if (isMounted()) {
          setError(errorMessage(error, 'Audio capture could not be started. Try again.'));
        }
        return;
      }
      if (!isMounted()) return;

      doneRef.current = false;
      lastAnalysis.current = 0;
      setLiveDebug(null);
      setLastEvaluation(null);

      const plan = buildRunnerPlan(C_MAJOR_SCALE, tempo);
      const originSec = ctx.currentTime + RUN_LEAD_SEC;
      planRef.current = plan;
      originSecRef.current = originSec;

      metronomeRef.current?.stop();
      const metronome = new Metronome({
        ctx,
        clicks: plan.clicks,
        beatMs: plan.beatMs,
        originSec,
        enabled: metronomeOn,
      });
      metronomeRef.current = metronome;
      metronome.start();

      getTracker().reset();
      setTuner(UNRELIABLE_READING);
      setLast(null);
      setDetailNote(null);
      setError('');
      setActive(-1);
      setDebugIndex(-1);
      setCount(plan.countInBeats);
      phaseRef.current = 'countin';
      setPhase('countin');

      engine.startRecording();
    } finally {
      startPendingRef.current = false;
    }
  };

  const stop = () => {
    void finish();
  };

  const toggleMetronome = (on: boolean) => {
    setMetronomeOn(on);
    metronomeRef.current?.setEnabled(on);
  };

  const display = tunerDisplay(tuner, written ? 'written' : 'concert');
  const micHelp = micHelpText(mic, micMessage);
  const caption = tunerCaption(display, mic);
  const extraOnsets = last?.extraOnsetsMs ?? [];
  const detail =
    detailNote !== null && last ? { index: detailNote, note: last.notes[detailNote] } : null;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">♬</div>
          <div>
            <div className="brand-name">
              BRASS<span>LAB</span>
            </div>
            <div className="brand-sub">PERSONAL PRACTICE STUDIO</div>
          </div>
        </div>
        <div className="local-pill">
          <i /> LOCAL SESSION
        </div>
      </header>

      <section className="intro">
        <div>
          <div className="eyebrow">TRUMPET · DAILY PRACTICE</div>
          <h1>
            Build your sound.
            <br />
            <em>One note at a time.</em>
          </h1>
          <p>A focused practice space for intonation, timing and consistency.</p>
        </div>
        <div className="intro-stat">
          <span>PERSONAL BEST</span>
          <strong>{best ? `${String(best)} BPM` : '—'}</strong>
          <small>{best ? 'All notes green' : 'Complete a perfect take to set'}</small>
        </div>
      </section>

      <section className="practice-grid">
        <div className="main-panel panel">
          <div className="panel-head">
            <div>
              <div className="eyebrow">EXERCISE 01</div>
              <h2>C major scale</h2>
              <p>One octave · Ascending &amp; descending · Quarter notes</p>
            </div>
            <span className="level-tag">FOUNDATION</span>
          </div>

          <div className="controls">
            <div className="tempo-control">
              <div className="control-label">
                <span>TEMPO</span>
                <strong>
                  {tempo} <small>BPM</small>
                </strong>
              </div>
              <input
                aria-label="Tempo"
                type="range"
                min="50"
                max="180"
                step="1"
                value={tempo}
                disabled={controlsLocked}
                onChange={(event) => {
                  setTempo(Number(event.target.value));
                }}
              />
              <div className="range-labels">
                <span>50</span>
                <span>180 BPM</span>
              </div>
            </div>
            <div className="pitch-toggle">
              <span className="control-caption">SCORE DISPLAY</span>
              <div className="segmented">
                <button
                  className={written ? 'selected' : ''}
                  onClick={() => {
                    setWritten(true);
                  }}
                  disabled={controlsLocked}
                >
                  Written
                </button>
                <button
                  className={!written ? 'selected' : ''}
                  onClick={() => {
                    setWritten(false);
                  }}
                  disabled={controlsLocked}
                >
                  Concert
                </button>
              </div>
              <small>
                {written ? 'B♭ trumpet · sounds a whole step lower' : 'Actual sounding pitch'}
              </small>
            </div>
            <div className="metronome-control">
              <span className="control-caption">CLICK TRACK</span>
              <label className="metronome-option">
                <input
                  type="checkbox"
                  checked={metronomeOn}
                  onChange={(event) => {
                    toggleMetronome(event.target.checked);
                  }}
                />
                Metronome
              </label>
              <small>{metronomeOn ? 'On · accent beat 1' : 'Off'}</small>
            </div>
          </div>

          <div className="score-head">
            <span>NOTATION</span>
            <span>
              {written ? 'C MAJOR · WRITTEN' : 'B♭ MAJOR · CONCERT'} <b>·</b> 4/4
            </span>
          </div>
          <Score
            exercise={C_MAJOR_SCALE}
            mode={written ? 'written' : 'concert'}
            activeIndex={effectiveActive}
            marks={marks}
            onNotePick={handleNotePick}
          />
          <div className="debug-note">
            <label>
              Current note (debug) <b>{debugIndex < 0 ? '—' : debugIndex + 1}</b>
            </label>
            <input
              aria-label="Current note (debug)"
              type="range"
              min="-1"
              max={events.length - 1}
              step="1"
              value={debugIndex}
              onChange={(event) => {
                setDebugIndex(Number(event.target.value));
              }}
            />
            <button
              onClick={() => {
                setDebugIndex(-1);
              }}
            >
              Clear
            </button>
          </div>
          <div className="debug-note">
            <label>
              Debug readout <b>{debugOn ? 'ON' : 'OFF'}</b>
            </label>
            <button
              aria-pressed={debugOn}
              onClick={() => {
                setDebugOn((on) => !on);
              }}
            >
              {debugOn ? 'Hide' : 'Show'}
            </button>
          </div>
          {debugOn && !last && phase !== 'evaluating' && (
            <div className="debug-readout">
              <span>
                Tuner pYIN:{' '}
                {liveDebug
                  ? `${spellingLabel(midiToSpelling(Math.round(liveDebug.midi)))} · ${liveDebug.midi.toFixed(2)} MIDI · ${liveDebug.frequencyHz.toFixed(1)} Hz · clarity ${liveDebug.clarity.toFixed(2)}`
                  : '—'}
              </span>
            </div>
          )}
          {debugOn && phase === 'evaluating' && (
            <div className="debug-readout">Analysing pYIN notes…</div>
          )}
          {debugOn && last && lastEvaluation && phase !== 'evaluating' && (
            <div className="debug-readout">
              <span>pYIN note assignments</span>
              <div className="debug-onsets">
                {lastEvaluation.notes.map((note, i) =>
                  note.detection && note.onsetMs !== null && note.cents !== null ? (
                    <span key={`note-${String(i)}`}>
                      note {i + 1}: {formatSignedMs(note.onsetMs)} · {note.cents > 0 ? '+' : ''}
                      {String(note.cents)}¢ · clarity {note.detection.clarity.toFixed(2)}
                    </span>
                  ) : (
                    <span key={`note-${String(i)}`}>note {i + 1}: missing</span>
                  ),
                )}
                {lastEvaluation.extras.map((extra, i) => (
                  <span key={`extra-${String(i)}`}>
                    extra @ {formatSignedMs(Math.round(extra.adjustedTimeMs))} ·{' '}
                    {extra.detection.frequencyHz.toFixed(1)} Hz · clarity{' '}
                    {extra.detection.clarity.toFixed(2)}
                  </span>
                ))}
                {lastEvaluation.notes.every((note) => !note.detection) &&
                  lastEvaluation.extras.length === 0 && <span>none</span>}
              </div>
            </div>
          )}
          <div className="score-footer">
            <span>
              <i className="dot gold" /> CURRENT NOTE
            </span>
            {marks.length > 0 && (
              <span className="note-detail">
                {detail ? (
                  <>
                    note {detail.index + 1} ·{' '}
                    {written ? spellingLabel(events[detail.index].written) : detail.note.target} →{' '}
                    {detail.note.played ?? '—'} ·{' '}
                    <span className={`status-text ${detail.note.pitchStatus}`}>
                      {detail.note.cents === null
                        ? '—'
                        : `${detail.note.cents > 0 ? '+' : ''}${String(detail.note.cents)}¢`}{' '}
                      {detail.note.pitchStatus}
                    </span>{' '}
                    ·{' '}
                    <span className={`status-text ${detail.note.rhythmStatus}`}>
                      {detail.note.onsetMs === null
                        ? '—'
                        : `${detail.note.onsetMs > 0 ? '+' : ''}${String(detail.note.onsetMs)} ms`}{' '}
                      {detail.note.rhythmStatus}
                    </span>
                  </>
                ) : (
                  'Hover or click a note to see its pitch and rhythm.'
                )}
              </span>
            )}
            <span>
              {phase === 'playing'
                ? `${String(active + 1)} / ${String(events.length)}`
                : phase === 'countin'
                  ? `COUNT-IN · ${String(count)}`
                  : phase === 'evaluating'
                    ? 'EVALUATING…'
                    : `${String(events.length)} NOTES`}
            </span>
          </div>

          <div className="action-row">
            {phase === 'evaluating' ? (
              <button className="primary-btn" disabled>
                EVALUATING…
              </button>
            ) : phase === 'idle' || phase === 'done' ? (
              <button
                className="primary-btn"
                onClick={() => {
                  void start();
                }}
                disabled={mic === 'requesting'}
              >
                {mic === 'requesting' ? (
                  'REQUESTING MIC…'
                ) : (
                  <>▶ &nbsp; {phase === 'done' ? 'PRACTISE AGAIN' : 'START EXERCISE'}</>
                )}
              </button>
            ) : (
              <button className="primary-btn active-btn" onClick={stop}>
                ■ &nbsp; FINISH SESSION
              </button>
            )}
            <span className="start-hint">
              {phase === 'idle'
                ? '1-bar count-in · Microphone required'
                : phase === 'countin'
                  ? `Get ready · ${String(count)} beats`
                  : phase === 'evaluating'
                    ? 'Analysing pitch and timing…'
                    : 'Listening · play the scale steadily'}
            </span>
          </div>
          {error && <div className="error-msg">{error}</div>}
        </div>

        <aside className="side-column">
          <div className="tuner-panel panel">
            <div className="side-head">
              <div>
                <div className="eyebrow">LIVE INPUT</div>
                <h3>Precision tuner</h3>
              </div>
              <span className={`mic-status ${mic}`}>{MIC_STATUS_LABEL[mic]}</span>
            </div>
            <div className={`tuner-note ${display.status}`}>
              <strong>{display.note}</strong>
              <span>
                {display.status === 'reliable'
                  ? `${display.cents > 0 ? '+' : ''}${String(display.cents)} cents`
                  : '—'}
              </span>
            </div>
            <div
              className={`tuner-indicator ${display.status === 'reliable' ? display.indicator : 'unreliable'}`}
            >
              {caption}
            </div>
            <div className={`needle-wrap ${display.status}`}>
              <div className="needle-track">
                <span className="tick t1" />
                <span className="tick t2" />
                <span className="tick center" />
                <span className="tick t4" />
                <span className="tick t5" />
                {display.status === 'reliable' && (
                  <div
                    className="needle"
                    style={{
                      left: `${String(Math.max(3, Math.min(97, 50 + (display.cents / 50) * 45)))}%`,
                    }}
                  />
                )}
              </div>
              <div className="needle-labels">
                <span>−50</span>
                <span>IN TUNE</span>
                <span>+50</span>
              </div>
            </div>
            <div className={`frequency ${display.status}`}>
              <span>FREQUENCY</span>
              <strong>
                {display.status === 'reliable' ? `${display.frequencyHz.toFixed(1)} Hz` : '— Hz'}
              </strong>
            </div>
            <div className="tuner-foot">
              A4 = {String(C_MAJOR_SCALE.tuningHz)} Hz <span>·</span>{' '}
              {written ? 'Written pitch view' : 'Concert pitch view'}
            </div>
            {micHelp && (
              <div className={`mic-help ${mic}`} role="alert">
                <p>{micHelp}</p>
              </div>
            )}
            {mic !== 'on' && (
              <button
                className="mic-btn"
                onClick={() => {
                  void requestMic();
                }}
                disabled={mic === 'requesting'}
              >
                {mic === 'requesting'
                  ? 'REQUESTING…'
                  : mic === 'off'
                    ? 'ENABLE MICROPHONE'
                    : 'TRY AGAIN'}
              </button>
            )}
          </div>

          <div className="guide-panel panel">
            <div className="eyebrow">SCORING GUIDE</div>
            <h3>What we measure</h3>
            <div className="guide-row">
              <i className="dot green" />
              <div>
                <b>Pitch accuracy</b>
                <small>±15¢ green · ±35¢ amber</small>
              </div>
            </div>
            <div className="guide-row">
              <i className="dot blue" />
              <div>
                <b>Rhythm accuracy</b>
                <small>±40 ms green · ±100 ms amber</small>
              </div>
            </div>
            <div className="guide-note">
              A personal best is saved only when every note is green in both measures.
            </div>
          </div>
        </aside>
      </section>

      {last && lastSummary && (
        <section className="results panel">
          <div className="panel-head">
            <div>
              <div className="eyebrow">SESSION COMPLETE</div>
              <h2>{last.allGreen ? 'Excellent performance' : 'Practice results'}</h2>
              <p>
                {new Date(last.date).toLocaleString()} · {last.tempo} BPM
                {last.allGreen && !saveOutcome?.isPersonalBest && best !== null
                  ? ` · BEST ${String(best)} BPM`
                  : ''}
              </p>
            </div>
            <span className={`result-badge ${last.allGreen ? 'perfect' : ''}`}>
              {saveOutcome?.isPersonalBest
                ? 'NEW PERSONAL BEST'
                : last.allGreen
                  ? 'ALL GREEN'
                  : 'KEEP PRACTISING'}
            </span>
          </div>
          <div className="kpi-grid">
            <div className="kpi">
              <span>PITCH GREEN / ORANGE / RED</span>
              <strong className="kpi-counts">
                <em className="chip green">{String(lastSummary.pitch.green)}</em>
                <em className="chip orange">{String(lastSummary.pitch.orange)}</em>
                <em className="chip red">{String(lastSummary.pitch.red)}</em>
              </strong>
            </div>
            <div className="kpi">
              <span>RHYTHM GREEN / ORANGE / RED / MISSING</span>
              <strong className="kpi-counts">
                <em className="chip green">{String(lastSummary.rhythm.green)}</em>
                <em className="chip orange">{String(lastSummary.rhythm.orange)}</em>
                <em className="chip red">{String(lastSummary.rhythm.red)}</em>
                <em className="chip missing">{String(lastSummary.rhythm.missing)}</em>
              </strong>
            </div>
            <div className="kpi">
              <span>NOTES EVALUATED</span>
              <strong>{String(lastSummary.totalEvaluated)}</strong>
            </div>
            <div className="kpi">
              <span>TEMPO</span>
              <strong>
                {lastSummary.tempoBpm} <small>BPM</small>
              </strong>
            </div>
            <div className="kpi">
              <span>AVG. PITCH DEVIATION</span>
              <strong>
                {last.pitchAvg === null ? (
                  '—'
                ) : (
                  <>
                    {last.pitchAvg}
                    <small>¢</small>
                  </>
                )}
              </strong>
            </div>
            <div className="kpi">
              <span>AVG. ONSET DEVIATION</span>
              <strong>
                {last.rhythmAvg === null ? (
                  '—'
                ) : (
                  <>
                    {last.rhythmAvg}
                    <small>ms</small>
                  </>
                )}
              </strong>
            </div>
          </div>
          {saveOutcome?.audioDropped && (
            <div className="storage-note">
              Recording not saved — browser storage limit. Result saved.
            </div>
          )}
          <div className="extra-summary">
            Extra notes: {String(extraOnsets.length)}
            {extraOnsets.length > 0 && (
              <span> · {extraOnsets.map((ms) => formatSignedMs(ms)).join(', ')}</span>
            )}
          </div>
          <div className="note-results">
            <div className="table-head">
              <span>NOTE</span>
              <span>PLAYED</span>
              <span>CENTS</span>
              <span>ONSET</span>
              <span>PITCH</span>
              <span>RHYTHM</span>
            </div>
            {last.notes.map((n, i) => (
              <div className="note-row" key={i}>
                <b>
                  {i + 1}. {written ? spellingLabel(events[i].written) : n.target}
                </b>
                <span>{n.played ?? '—'}</span>
                <span className={`status-text ${n.pitchStatus}`}>
                  {n.cents === null ? '—' : `${n.cents > 0 ? '+' : ''}${String(n.cents)}¢`}
                </span>
                <span className={`status-text ${n.rhythmStatus}`}>
                  {n.onsetMs === null ? '—' : `${n.onsetMs > 0 ? '+' : ''}${String(n.onsetMs)} ms`}
                </span>
                <span className={`status-text ${n.pitchStatus}`}>{n.pitchStatus}</span>
                <span className={`status-text ${n.rhythmStatus}`}>{n.rhythmStatus}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="history panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">YOUR PRACTICE LOG</div>
            <h2>Recent sessions</h2>
          </div>
          <div className="history-actions">
            <span className="private-tag">PRIVATE · STORED ON THIS DEVICE</span>
            <button
              className="clear-btn"
              onClick={() => {
                void clearAllData();
              }}
            >
              CLEAR DATA
            </button>
          </div>
        </div>
        {history.length === 0 ? (
          <p className="empty-history">
            Your completed sessions will appear here. Record a take to start tracking progress.
          </p>
        ) : (
          <div className="history-list">
            {history.map((h) => (
              <div className="history-row" key={h.id}>
                <span>{new Date(h.date).toLocaleDateString()}</span>
                <b>{h.tempo} BPM</b>
                <span>
                  Pitch {h.pitchGreen}/{events.length}
                </span>
                <span>
                  Rhythm {h.rhythmGreen}/{events.length}
                </span>
                <span className={h.allGreen ? 'status-text green' : 'status-text orange'}>
                  {h.isPersonalBest && <b className="pb-tag">★ PB</b>}
                  {h.allGreen ? 'Perfect' : 'In progress'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <footer>
        BRASSLAB <span>·</span> LOCAL-FIRST PRACTICE TOOL <span>·</span> RECORDINGS AND RESULTS STAY
        IN YOUR BROWSER
      </footer>
    </main>
  );
}
