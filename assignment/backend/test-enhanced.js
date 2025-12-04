// Test enhanced date/time phrase mapping

const normalizeDateTime = (datePhrase, timePhrase) => {
  if (!datePhrase) return { normalized: null, normalization_confidence: 0.0, error: 'Missing date information' };

  // Get current time in Asia/Kolkata timezone
  const now = new Date();
  const kolkataFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  
  const parts = kolkataFormatter.formatToParts(now);
  const kolkataNow = {};
  parts.forEach(({ type, value }) => {
    kolkataNow[type] = value;
  });

  // Create a date object representing today in Kolkata timezone
  let targetDate = new Date(
    parseInt(kolkataNow.year),
    parseInt(kolkataNow.month) - 1,
    parseInt(kolkataNow.day)
  );
  
  let confidence = 0.0;
  const dateLower = datePhrase.toLowerCase();

  // Handle relative date phrases
  if (/tomorrow|tmrw|2morrow/i.test(dateLower)) {
    targetDate.setDate(targetDate.getDate() + 1);
    confidence += 0.5;
  } else if (/today|today's|this\s+day/i.test(dateLower)) {
    confidence += 0.5;
  } else if (/yesterday|ystrday/i.test(dateLower)) {
    targetDate.setDate(targetDate.getDate() - 1);
    confidence += 0.5;
  } else if (/next\s+week|coming\s+week/i.test(dateLower)) {
    targetDate.setDate(targetDate.getDate() + 7);
    confidence += 0.45;
  } else if (/in\s+(\d+)\s+days?/i.test(dateLower)) {
    const match = dateLower.match(/in\s+(\d+)\s+days?/i);
    if (match) {
      targetDate.setDate(targetDate.getDate() + parseInt(match[1]));
      confidence += 0.45;
    }
  } else if (/this\s+week/i.test(dateLower)) {
    confidence += 0.4;
  } else if (/next|nxt/i.test(dateLower)) {
    const days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
    const shortDays = ['sun','mon','tue','wed','thu','fri','sat'];
    let targetDay = -1;
    
    for (let i = 0; i < days.length; i++) {
      if (dateLower.includes(days[i]) || dateLower.includes(shortDays[i])) {
        targetDay = i;
        break;
      }
    }
    
    if (targetDay !== -1) {
      const currentDay = targetDate.getDay();
      let daysToAdd = targetDay - currentDay;
      if (daysToAdd <= 0) daysToAdd += 7;
      targetDate.setDate(targetDate.getDate() + daysToAdd);
      confidence += 0.45;
    }
  } else if (/this\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)/i.test(dateLower)) {
    const days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
    const shortDays = ['sun','mon','tue','wed','thu','fri','sat'];
    let targetDay = -1;
    
    for (let i = 0; i < days.length; i++) {
      if (dateLower.includes(days[i]) || dateLower.includes(shortDays[i])) {
        targetDay = i;
        break;
      }
    }
    
    if (targetDay !== -1) {
      const currentDay = targetDate.getDay();
      let daysToAdd = targetDay - currentDay;
      if (daysToAdd < 0) daysToAdd += 7;
      if (daysToAdd === 0) daysToAdd = 0; // same day
      targetDate.setDate(targetDate.getDate() + daysToAdd);
      confidence += 0.45;
    }
  } else {
    // Parse absolute date formats: dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy
    const dateMatch = datePhrase.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
    if (dateMatch) {
      const day = parseInt(dateMatch[1]);
      const month = parseInt(dateMatch[2]) - 1;
      let year = parseInt(dateMatch[3]);
      if (year < 100) year += 2000;
      targetDate = new Date(year, month, day);
      confidence += 0.45;
    } else {
      // Try month name format: "25 December 2025" or "December 25, 2025"
      const monthMatch = datePhrase.match(/(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{4})?/i) ||
                        datePhrase.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})?/i);
      
      if (monthMatch) {
        const monthNames = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
        const monthStr = monthMatch[1] || monthMatch[1];
        const monthIndex = monthNames.findIndex(m => m.includes(monthStr.toLowerCase().substr(0, 3)));
        
        if (monthIndex !== -1) {
          const day = parseInt(monthMatch[2] || monthMatch[1]);
          const year = monthMatch[3] ? parseInt(monthMatch[3]) : parseInt(kolkataNow.year);
          targetDate = new Date(year, monthIndex, day);
          confidence += 0.45;
        }
      }
    }
  }

  // Parse time phrase
  let hours = 9, minutes = 0;
  if (timePhrase) {
    const cleanTime = timePhrase.replace(/[@\-\.]/g, ':').replace(/\s+/g, '');
    const timeMatch = cleanTime.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|AM|PM|a\.m\.|p\.m\.)?/);
    
    if (timeMatch) {
      hours = parseInt(timeMatch[1]);
      minutes = timeMatch[2] ? parseInt(timeMatch[2]) : 0;
      const meridiem = timeMatch[3] ? timeMatch[3].toLowerCase().replace(/\./g, '') : null;
      
      // Validate hours (0-23)
      if (meridiem === 'pm' && hours !== 12) hours += 12;
      else if (meridiem === 'am' && hours === 12) hours = 0;
      
      if (hours < 0 || hours > 23) hours = 9;
      if (minutes < 0 || minutes > 59) minutes = 0;
      
      confidence += 0.45;
    }
  } else {
    confidence += 0.1; // default 09:00
  }

  // Set time
  targetDate.setHours(hours, minutes, 0, 0);

  // Convert to ISO format (YYYY-MM-DD)
  const isoDate = targetDate.toISOString().split('T')[0];
  const isoTime = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

  return {
    normalized: {
      date: isoDate,
      time: isoTime,
      tz: 'Asia/Kolkata'
    },
    normalization_confidence: parseFloat(Math.min(confidence, 0.95).toFixed(2))
  };
};

// Test cases
const testCases = [
  { date: 'next Friday', time: '3pm', desc: 'Next Friday at 3pm' },
  { date: 'tomorrow', time: '2:30 pm', desc: 'Tomorrow at 2:30pm' },
  { date: 'in 3 days', time: '10am', desc: 'In 3 days at 10am' },
  { date: '25/12/2025', time: '5pm', desc: '25/12/2025 at 5pm' },
  { date: 'December 25, 2025', time: '4:00pm', desc: 'December 25, 2025 at 4pm' },
  { date: 'this friday', time: '6pm', desc: 'This Friday at 6pm' },
  { date: 'next week', time: '9am', desc: 'Next week at 9am' },
];

console.log('Testing Enhanced Date/Time Phrase Mapping (Asia/Kolkata Timezone)\n');
console.log('Current Kolkata Time:', new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
console.log('---\n');

testCases.forEach(test => {
  const result = normalizeDateTime(test.date, test.time);
  console.log(`✓ ${test.desc}`);
  console.log(`  Input: "${test.date}" + "${test.time}"`);
  console.log(`  Output: ${result.normalized.date} @ ${result.normalized.time} ${result.normalized.tz}`);
  console.log(`  Confidence: ${result.normalization_confidence}\n`);
});
