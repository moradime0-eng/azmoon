'use strict';

/**
 * All exam time calculations live here.
 * The server is the single source of truth — client time is NEVER trusted.
 */

/**
 * Current server time.
 * Always use this instead of new Date() in route handlers
 * so all time logic flows through one place.
 */
function serverNow() {
  return new Date();
}

/**
 * Actual test start = scheduledStart + delayMinutes.
 * @param {object} test
 * @returns {Date}
 */
function getActualStartTime(test) {
  const base  = new Date(test.startTime);
  const delay = Number(test.delayMinutes || 0) * 60_000;
  return new Date(base.getTime() + delay);
}

/**
 * Global hard end time = actualStart + duration.
 * No participant can submit after this.
 * @param {object} test
 * @returns {Date}
 */
function getGlobalEndTime(test) {
  const actualStart = getActualStartTime(test);
  return new Date(actualStart.getTime() + Number(test.duration) * 60_000);
}

/**
 * Participant's personal deadline.
 * = min(participantStartTime + duration, globalEndTime)
 *
 * Late joiners get full duration where possible,
 * but never past the global end.
 * @param {Date|string} participantStartTime
 * @param {object}      test
 * @returns {Date}
 */
function calcParticipantEndTime(participantStartTime, test) {
  const globalEnd   = getGlobalEndTime(test);
  const personalEnd = new Date(
    new Date(participantStartTime).getTime() + Number(test.duration) * 60_000
  );
  return personalEnd < globalEnd ? personalEnd : globalEnd;
}

/**
 * Is the exam currently running (between actualStart and globalEnd)?
 * @param {object} test
 * @param {Date}   now
 * @returns {boolean}
 */
function isExamRunning(test, now = serverNow()) {
  const actualStart = getActualStartTime(test);
  const globalEnd   = getGlobalEndTime(test);
  return now >= actualStart && now <= globalEnd;
}

/**
 * Has the exam started?
 * @param {object} test
 * @param {Date}   now
 * @returns {boolean}
 */
function hasExamStarted(test, now = serverNow()) {
  return now >= getActualStartTime(test);
}

/**
 * Has the exam fully finished?
 * @param {object} test
 * @param {Date}   now
 * @returns {boolean}
 */
function hasExamFinished(test, now = serverNow()) {
  return now > getGlobalEndTime(test);
}

/**
 * Exam status string.
 * @param {object} test
 * @param {Date}   now
 * @returns {'upcoming'|'in_progress'|'finished'}
 */
function getExamStatus(test, now = serverNow()) {
  const actualStart = getActualStartTime(test);
  const globalEnd   = getGlobalEndTime(test);
  if (now < actualStart)                      return 'upcoming';
  if (now >= actualStart && now <= globalEnd) return 'in_progress';
  return 'finished';
}

/**
 * Is a participant's personal session still within time?
 * Uses stored session.endTime (server-set) for accuracy.
 * @param {object} session
 * @param {Date}   now
 * @returns {boolean}
 */
function isSessionTimeValid(session, now = serverNow()) {
  if (!session.endTime) return false;
  return now <= new Date(session.endTime);
}

/**
 * Compute remaining capacity for a test.
 * Returns null if unlimited.
 * @param {object} test
 * @returns {number|null}
 */
function getRemainingCapacity(test) {
  if (test.maxCapacity === null || test.maxCapacity === undefined) return null;
  return Math.max(0, Number(test.maxCapacity) - Number(test.currentEnrolled || 0));
}

/**
 * Check whether registration is currently open.
 * @param {object} test
 * @param {Date}   now
 * @returns {boolean}
 */
function isRegistrationOpen(test, now = serverNow()) {
  const start      = test.registrationStartDate ? new Date(test.registrationStartDate) : null;
  const end        = test.registrationEndDate   ? new Date(test.registrationEndDate)   : null;
  const afterStart = !start || now >= start;
  const beforeEnd  = !end   || now <= end;
  return afterStart && beforeEnd;
}

/**
 * Determine whether a user can register for a test right now.
 * All temporal logic is computed server-side.
 * @param {object}  test
 * @param {boolean} isRegistered
 * @param {Date}    now
 * @returns {boolean}
 */
function computeCanRegister(test, isRegistered, now = serverNow()) {
  if (!test.allowSelfRegistration)                    return false;
  if (isRegistered)                                   return false;
  const remaining = getRemainingCapacity(test);
  if (remaining !== null && remaining <= 0)           return false;
  if (!isRegistrationOpen(test, now))                 return false;
  if (hasExamStarted(test, now))                      return false;
  return true;
}

module.exports = {
  serverNow,
  getActualStartTime,
  getGlobalEndTime,
  calcParticipantEndTime,
  isExamRunning,
  hasExamStarted,
  hasExamFinished,
  getExamStatus,
  isSessionTimeValid,
  getRemainingCapacity,
  isRegistrationOpen,
  computeCanRegister,
};