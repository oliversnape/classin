const { db } = require('./db');

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'
];

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

/**
 * Determine the next occurrence year for a given day and month index (0-11).
 */
function getNextOccurrenceYear(day, monthIndex, referenceDate = new Date()) {
  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const candidateThisYear = new Date(today.getFullYear(), monthIndex, day);
  if (candidateThisYear < today) {
    return today.getFullYear() + 1;
  }
  return today.getFullYear();
}

/**
 * Detect event type from announcement keywords or link-only content.
 */
function extractType(text, links) {
  if (/\b(ct|class\s*test)\b/i.test(text)) {
    return 'CT';
  }
  if (/\bquiz\b/i.test(text)) {
    return 'Quiz';
  }
  if (/\b(assignment|submit)\b/i.test(text)) {
    return 'Assignment';
  }
  if (/\b(slides?|notes?)\b/i.test(text) || (links && text.replace(links, '').trim().length < 40)) {
    return 'Resource';
  }
  return '';
}

/**
 * Extract title as "<Type>-<Num>" for CT or "<Type> <Num>" for Quiz/Assignment.
 */
function extractTitle(text, type) {
  if (!type) return '';

  if (type === 'CT') {
    const m = text.match(/\b(?:ct|class\s*test)\s*[-\s]?(\d+)\b/i);
    return m ? `CT-${m[1]}` : 'CT';
  }
  if (type === 'Quiz') {
    const m = text.match(/\bquiz\s*[-\s]?(\d+)\b/i);
    return m ? `Quiz ${m[1]}` : 'Quiz';
  }
  if (type === 'Assignment') {
    const m = text.match(/\bassignment\s*[-\s]?(\d+)\b/i);
    return m ? `Assignment ${m[1]}` : 'Assignment';
  }
  if (type === 'Resource') {
    return 'Resource';
  }
  return '';
}

/**
 * Extract date like "Sunday, 27 Dec" or "5 January" and resolve next-occurrence year.
 */
function extractDate(text, referenceDate = new Date()) {
  const monthPattern = MONTHS.map((m, i) => `${m}|${SHORT_MONTHS[i].toLowerCase()}`).join('|');
  const regex = new RegExp(
    `(?:(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|rsday|urday)?,?\\s+)?(\\d{1,2})\\s+(${monthPattern})\\b`,
    'i'
  );
  const match = text.match(regex);
  if (!match) return '';

  const day = parseInt(match[1], 10);
  const rawMonth = match[2].toLowerCase();
  const monthIndex = MONTHS.findIndex(
    (m, i) => m === rawMonth || SHORT_MONTHS[i].toLowerCase() === rawMonth
  );
  if (monthIndex === -1 || day < 1 || day > 31) return '';

  const year = getNextOccurrenceYear(day, monthIndex, referenceDate);
  return `${day} ${SHORT_MONTHS[monthIndex]} ${year}`;
}

/**
 * Extract time like "10:00 AM" or "11:59 PM".
 */
function extractTime(text) {
  const match = text.match(/\b(\d{1,2}:\d{2}\s*(?:AM|PM))\b/i);
  if (!match) return '';
  return match[1].replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Extract syllabus text appearing after the word "Syllabus" up to the next full stop.
 */
function extractSyllabus(text) {
  const match = text.match(/\bSyllabus\s*[:\-]?\s*([^.]+)/i);
  return match ? match[1].trim() : '';
}

/**
 * Extract any URLs in the text.
 */
function extractLinks(text) {
  const matches = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/gi);
  if (!matches) return '';
  // Strip trailing sentence punctuation if attached
  return matches.map((u) => u.replace(/[.,;!?]+$/, '')).join(', ');
}

/**
 * Extract chapter number mention (e.g. "Chapter 4") for matching link-only resource posts.
 */
function extractChapterMention(text) {
  const match = text.match(/\bchapter\s+(\d+)\b/i);
  return match ? match[1] : '';
}

/**
 * Find an existing active event in the same course by matching title or chapter mention.
 */
function findMatchingEvent({ title, type, text, existingEvents }) {
  if (!Array.isArray(existingEvents) || existingEvents.length === 0) {
    return null;
  }

  // Direct title match (e.g. CT-2 or Assignment 1)
  if (title && type !== 'Resource') {
    const byTitle = existingEvents.find(
      (ev) => ev.status !== 'cancelled' && ev.title.toLowerCase() === title.toLowerCase()
    );
    if (byTitle) return byTitle;
  }

  // Link-only / Resource post matching an event whose syllabus mentions the same chapter
  if (type === 'Resource') {
    const chapterNum = extractChapterMention(text);
    if (chapterNum) {
      const chapterRegex = new RegExp(`\\bchapter\\b[^.]*\\b${chapterNum}\\b`, 'i');
      const byChapter = existingEvents.find(
        (ev) => ev.status !== 'cancelled' && ev.syllabus && chapterRegex.test(ev.syllabus)
      );
      if (byChapter) return byChapter;
    }
  }

  return null;
}

/**
 * Parse a raw announcement into structured draft event fields and match info.
 */
function parseAnnouncement(rawText, options = {}) {
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  const referenceDate = options.referenceDate || new Date();

  let existingEvents = options.existingEvents;
  if (!existingEvents && options.courseId) {
    existingEvents = db
      .prepare("SELECT * FROM events WHERE course_id = ? AND status = 'active' ORDER BY id DESC")
      .all(options.courseId);
  }
  existingEvents = existingEvents || [];

  const links = extractLinks(text);
  const type = extractType(text, links);
  const title = extractTitle(text, type);
  const date = extractDate(text, referenceDate);
  let time = extractTime(text);
  const syllabus = extractSyllabus(text);

  const hasUpdateKeyword = /\b(shifted|rescheduled|postponed|moved)\b/i.test(text);
  const hasCancelKeyword = /\bcancelled\b/i.test(text);
  const isSameTime = /\bsame\s+time\b/i.test(text);

  const matchedEvent = findMatchingEvent({ title, type, text, existingEvents });

  if (isSameTime && !time && matchedEvent && matchedEvent.time) {
    time = matchedEvent.time;
  }

  const isCancel = hasCancelKeyword;
  const isLinkOnly = type === 'Resource' && Boolean(links);
  const isUpdate = !isCancel && (hasUpdateKeyword || Boolean(matchedEvent));

  let action = 'create';
  if (isCancel) {
    action = 'cancel';
  } else if (isLinkOnly && matchedEvent) {
    action = 'attach_link';
  } else if (isUpdate && matchedEvent) {
    action = 'update';
  }

  return {
    type,
    title,
    date,
    time,
    syllabus,
    links,
    isUpdate,
    isCancel,
    isLinkOnly,
    action,
    matchedEvent
  };
}

module.exports = { parseAnnouncement };
