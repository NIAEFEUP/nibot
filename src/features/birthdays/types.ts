/** One member included in the daily birthday snapshot. */
export interface BirthdayPerson {
	/** Stable, non-sensitive identifier used only for idempotent delivery. */
	key: string;
	name: string;
	/** Numeric Google Workspace user ID, when Directory lookup succeeds. */
	chatUserId: string | null;
}

/** Daily snapshot prepared by the existing Apps Script automation. */
export interface BirthdaySnapshot {
	dateIso: string;
	people: BirthdayPerson[];
	phrases: string[];
}

export interface BirthdaySnapshotInput {
	dateIso?: unknown;
	people?: unknown;
	phrases?: unknown;
}
