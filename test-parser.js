const { parseAnnouncement } = require('./parser');

const refDate = new Date('2026-12-18T12:00:00');

const ct2Existing = {
  id: 1,
  course_id: 1,
  type: 'CT',
  title: 'CT-2',
  date: '27 Dec 2026',
  time: '10:00 AM',
  syllabus: 'Chapter 4 and 5',
  links: '',
  status: 'active'
};

const assignment1Existing = {
  id: 2,
  course_id: 1,
  type: 'Assignment',
  title: 'Assignment 1',
  date: '31 Dec 2026',
  time: '11:59 PM',
  syllabus: '',
  links: '',
  status: 'active'
};

const cases = [
  {
    name: 'Scripted Post 1 (New CT-2)',
    text: 'CT-2 will be held on Sunday, 27 Dec at 10:00 AM. Syllabus: Chapter 4 and 5.',
    existingEvents: [],
    check: (r) =>
      r.type === 'CT' &&
      r.title === 'CT-2' &&
      r.date === '27 Dec 2026' &&
      r.time === '10:00 AM' &&
      r.syllabus === 'Chapter 4 and 5' &&
      r.links === '' &&
      r.action === 'create'
  },
  {
    name: 'Scripted Post 2 (Slides link attaches to CT-2)',
    text: 'Slides for Chapter 4: https://example.com/ch4-slides',
    existingEvents: [ct2Existing],
    check: (r) =>
      r.type === 'Resource' &&
      r.links === 'https://example.com/ch4-slides' &&
      r.action === 'attach_link' &&
      r.matchedEvent &&
      r.matchedEvent.title === 'CT-2'
  },
  {
    name: 'Scripted Post 3 (New Assignment 1)',
    text: 'Assignment 1 due Thursday, 31 Dec, 11:59 PM. Submit on Teams.',
    existingEvents: [ct2Existing],
    check: (r) =>
      r.type === 'Assignment' &&
      r.title === 'Assignment 1' &&
      r.date === '31 Dec 2026' &&
      r.time === '11:59 PM' &&
      r.action === 'create'
  },
  {
    name: 'Scripted Post 4 (CT-2 shifted, same time)',
    text: 'CT-2 is shifted to Tuesday, 29 Dec, same time.',
    existingEvents: [ct2Existing, assignment1Existing],
    check: (r) =>
      r.type === 'CT' &&
      r.title === 'CT-2' &&
      r.date === '29 Dec 2026' &&
      r.time === '10:00 AM' &&
      r.isUpdate === true &&
      r.action === 'update' &&
      r.matchedEvent &&
      r.matchedEvent.title === 'CT-2'
  },
  {
    name: 'Scripted Post 5 (Assignment 1 cancelled)',
    text: 'Assignment 1 is cancelled.',
    existingEvents: [ct2Existing, assignment1Existing],
    check: (r) =>
      r.type === 'Assignment' &&
      r.title === 'Assignment 1' &&
      r.isCancel === true &&
      r.action === 'cancel' &&
      r.matchedEvent &&
      r.matchedEvent.title === 'Assignment 1'
  }
];

let allPassed = true;
for (const c of cases) {
  const result = parseAnnouncement(c.text, {
    existingEvents: c.existingEvents,
    referenceDate: refDate
  });
  const ok = Boolean(c.check(result));
  if (!ok) allPassed = false;
  console.log(`${ok ? 'PASS' : 'FAIL'} - ${c.name}`);
  console.log('  Parsed:', JSON.stringify({
    type: result.type,
    title: result.title,
    date: result.date,
    time: result.time,
    syllabus: result.syllabus,
    links: result.links,
    action: result.action,
    matchedTitle: result.matchedEvent ? result.matchedEvent.title : null
  }));
}

if (!allPassed) {
  process.exit(1);
}
