// Pure per-take summary and personal-best rule — the single source for results KPIs and storage.

export interface DimensionCounts {
  green: number;
  orange: number;
  red: number;
}

// Structural: App's evaluated rows and stored Result.notes both fit without conversion.
export interface TakeRow {
  pitchStatus: string;
  rhythmStatus: string;
}

export interface TakeSummary {
  pitch: DimensionCounts;
  rhythm: DimensionCounts & { missing: number };
  totalEvaluated: number;
  allGreen: boolean;
  tempoBpm: number;
}

// Unrecognised statuses (corrupt old records) count as pitch red / rhythm missing so the
// per-dimension counts always total rows.length.
export const summarizeTake = (rows: readonly TakeRow[], tempoBpm: number): TakeSummary => {
  const pitch: DimensionCounts = { green: 0, orange: 0, red: 0 };
  const rhythm: DimensionCounts & { missing: number } = { green: 0, orange: 0, red: 0, missing: 0 };
  for (const row of rows) {
    if (row.pitchStatus === 'green') pitch.green += 1;
    else if (row.pitchStatus === 'orange') pitch.orange += 1;
    else pitch.red += 1;
    if (row.rhythmStatus === 'green') rhythm.green += 1;
    else if (row.rhythmStatus === 'orange') rhythm.orange += 1;
    else if (row.rhythmStatus === 'red') rhythm.red += 1;
    else rhythm.missing += 1;
  }
  return {
    pitch,
    rhythm,
    totalEvaluated: rows.length,
    // An empty take is never all-green: every() on [] is vacuously true without the length guard.
    allGreen:
      rows.length > 0 &&
      rows.every((row) => row.pitchStatus === 'green' && row.rhythmStatus === 'green'),
    tempoBpm,
  };
};

export const qualifiesForPersonalBest = (
  summary: TakeSummary,
  existingBestBpm: number | null,
): boolean => summary.allGreen && (existingBestBpm === null || summary.tempoBpm > existingBestBpm);
