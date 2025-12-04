// Simple test to verify /api/process logic without HTTP
const departmentMap = {
  'dentist': 'Dentistry', 'dental': 'Dentistry', 'tooth': 'Dentistry', 'teeth': 'Dentistry',
  'doctor': 'General Medicine', 'physician': 'General Medicine', 'general': 'General Medicine',
  'cardio': 'Cardiology', 'cardiologist': 'Cardiology', 'heart': 'Cardiology',
  'ortho': 'Orthopedics', 'orthopedic': 'Orthopedics', 'bone': 'Orthopedics',
  'eye': 'Ophthalmology', 'ophthalmologist': 'Ophthalmology', 'vision': 'Ophthalmology',
  'skin': 'Dermatology', 'derma': 'Dermatology', 'dermatologist': 'Dermatology',
  'neuro': 'Neurology', 'neurologist': 'Neurology', 'pediatric': 'Pediatrics', 'child': 'Pediatrics',
  'gyne': 'Gynecology', 'gynecologist': 'Gynecology'
};

const extractEntities = (text) => {
  const entities = { date_phrase: null, time_phrase: null, department: null };
  let confidence = 0.0;

  const datePatterns = [
    /\b(next|this|nxt)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b/i,
    /\b(tomorrow|today|tmrw|2morrow)\b/i,
    /\b(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})\b/,
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(st|nd|rd|th)?\b/i,
    /\b(\d{1,2})(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i
  ];

  for (const pattern of datePatterns) {
    const m = text.match(pattern);
    if (m) { entities.date_phrase = m[0].trim(); confidence += 0.3; break; }
  }

  const timePatterns = [
    /\b(\d{1,2})\s*[:.\-]?\s*(\d{2})\s*(am|pm|AM|PM|a\.m\.|p\.m\.)\b/,
    /\b(\d{1,2})\s*(am|pm|AM|PM|a\.m\.|p\.m\.)\b/,
    /\bat\s+(\d{1,2})\b/,
    /\b(\d{1,2})\s*[@]\s*(\d{2})?\s*(am|pm|AM|PM)?\b/
  ];

  for (const pattern of timePatterns) {
    const m = text.match(pattern);
    if (m) { entities.time_phrase = m[0].trim(); confidence += 0.3; break; }
  }

  const textLower = text.toLowerCase();
  for (const key of Object.keys(departmentMap)) {
    if (textLower.includes(key)) { entities.department = key; confidence += 0.4; break; }
  }

  return { entities, entities_confidence: parseFloat(Math.min(confidence, 0.95).toFixed(2)) };
};

const normalizeDateTime = (datePhrase, timePhrase) => {
  if (!datePhrase) return { normalized: null, normalization_confidence: 0.0, error: 'Missing date information' };

  const now = new Date();
  const kolkataOffset = 5.5 * 60;
  const localOffset = now.getTimezoneOffset();
  const offsetDiff = kolkataOffset + localOffset;
  let targetDate = new Date(now.getTime() + offsetDiff * 60000);
  let confidence = 0.0;

  const dateLower = datePhrase.toLowerCase();
  if (/tomorrow|tmrw|2morrow/i.test(dateLower)) { targetDate.setDate(targetDate.getDate() + 1); confidence += 0.5; }
  else if (/today/i.test(dateLower)) { confidence += 0.5; }
  else if (/next|nxt/i.test(dateLower)) {
    const days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
    const shortDays = ['sun','mon','tue','wed','thu','fri','sat'];
    let targetDay = -1;
    for (let i=0;i<days.length;i++) if (dateLower.includes(days[i]) || dateLower.includes(shortDays[i])) { targetDay = i; break; }
    if (targetDay !== -1) {
      const currentDay = targetDate.getDay();
      let daysToAdd = targetDay - currentDay;
      if (daysToAdd <= 0) daysToAdd += 7;
      targetDate.setDate(targetDate.getDate() + daysToAdd);
      confidence += 0.45;
    }
  } else {
    const dateMatch = datePhrase.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
    if (dateMatch) {
      const day = parseInt(dateMatch[1]);
      const month = parseInt(dateMatch[2]) - 1;
      let year = parseInt(dateMatch[3]); if (year < 100) year += 2000;
      targetDate = new Date(year, month, day);
      confidence += 0.45;
    }
  }

  let hours = 9, minutes = 0;
  if (timePhrase) {
    const cleanTime = timePhrase.replace(/[@\-\.]/g, ':');
    const timeMatch = cleanTime.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|AM|PM|a\.m\.|p\.m\.)?/);
    if (timeMatch) {
      hours = parseInt(timeMatch[1]);
      minutes = timeMatch[2] ? parseInt(timeMatch[2]) : 0;
      const meridiem = timeMatch[3] ? timeMatch[3].toLowerCase().replace(/\./g,'') : null;
      if (meridiem === 'pm' && hours !== 12) hours += 12;
      else if (meridiem === 'am' && hours === 12) hours = 0;
      confidence += 0.45;
    }
  } else { confidence += 0.1; }

  targetDate.setHours(hours);
  targetDate.setMinutes(minutes);
  targetDate.setSeconds(0);

  const isoDate = new Date(targetDate.getTime() - (0)).toISOString().split('T')[0];
  const isoTime = `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}`;

  return { normalized: { date: isoDate, time: isoTime, tz: 'Asia/Kolkata' }, normalization_confidence: parseFloat(confidence.toFixed(2)) };
};

// Test case
const raw_text = "Book dentist next Friday at 3pm";
const step1 = { raw_text, confidence: 0.95 };
const step2 = extractEntities(raw_text);
const step3 = normalizeDateTime(step2.entities.date_phrase, step2.entities.time_phrase);

let step4;
if (!step2.entities.date_phrase || !step2.entities.department || step2.entities_confidence < 0.5) {
  step4 = { status: 'needs_clarification', message: 'Ambiguous date/time or department' };
} else if (!step3.normalized || step3.normalization_confidence < 0.5) {
  step4 = { status: 'needs_clarification', message: 'Could not reliably parse date/time' };
} else {
  // Auto-generate location based on department
  const locationMap = {
    'Dentistry': 'Dental Clinic - Room 101',
    'General Medicine': 'General Medicine Ward - Room 201',
    'Cardiology': 'Cardiology Department - Room 301',
    'Orthopedics': 'Orthopedics Center - Room 401',
    'Ophthalmology': 'Eye Care Center - Room 501',
    'Dermatology': 'Dermatology Clinic - Room 601',
    'Neurology': 'Neurology Department - Room 701',
    'Pediatrics': 'Pediatric Ward - Room 801',
    'Gynecology': 'Gynecology Clinic - Room 901'
  };

  const dept = departmentMap[step2.entities.department] || step2.entities.department;
  const appointmentId = `APT-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  
  step4 = {
    appointment: {
      id: appointmentId,
      department: dept,
      date: step3.normalized.date,
      time: step3.normalized.time,
      tz: step3.normalized.tz,
      location: locationMap[dept] || 'Main Hospital',
      created_at: new Date().toISOString(),
      status: 'scheduled'
    },
    status: 'ok'
  };
}

const result = {
  step1: { raw_text: step1.raw_text, confidence: parseFloat((step1.confidence || 0).toFixed(2)) },
  step2,
  step3,
  step4
};

console.log(JSON.stringify(result, null, 2));
