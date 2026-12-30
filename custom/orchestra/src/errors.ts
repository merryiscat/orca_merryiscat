/** The input is wrong; sending it again unchanged fails the same way. */
export class BadInputError extends Error {}

/** The step is valid but not now: something else has to happen first. */
export class NotNowError extends Error {}

/** A rule refused the step; working around it is not an option. */
export class RefusedError extends Error {}

/** The work itself failed, such as a merge conflict or a failing check. */
export class WorkFailedError extends Error {}
