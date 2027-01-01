export interface FixCandidate {
  identifier: string;
  lat: number;
  lon: number;
}

export interface DisplayedFix {
  /** What the user typed, in upper case. Each input is in the list once. */
  input: string;
  /** Empty while loading, and when there is a problem. */
  candidates: FixCandidate[];
  isLoading: boolean;
  problem: string | null;
}
