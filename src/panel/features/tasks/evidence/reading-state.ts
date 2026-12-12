export type ReadingPosition = {
  top: number;
  pinned: boolean;
  anchor?: { id: string; top: number };
};

export type ReadingState = { position?: ReadingPosition };

/** A request to bring a specific timeline row into view. */
export type ReadingFocus = {
  id: string;
  request: number;
  /** Leave the row in place if it is already in view. */
  reveal?: boolean;
};
