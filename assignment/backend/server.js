const express = require('express');
const cors = require('cors');
const axios = require('axios');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Debug middleware
app.use((req, res, next) => {
  console.log(`[REQUEST] ${new Date().toISOString()} ${req.method} ${req.path} - Body: ${JSON.stringify(req.body).substring(0, 100)}`);
  next();
});

// POST /api/ocr
// body: { base64: string, mediaType: string }
// Forwards the image to Anthropic (Claude Vision) if ANTHROPIC_API_KEY is set.
app.post('/api/ocr', async (req, res) => {
  const { base64, mediaType } = req.body || {};

  if (!base64) {
    return res.status(400).json({ error: 'Missing base64 image data' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  const ocrSpaceKey = process.env.OCR_SPACE_API_KEY || req.body?.ocr_space_key;

  // If an OCR.space (ocr.space) API key is provided, use that service first
  if (ocrSpaceKey) {
    try {
      // OCR.space accepts form-encoded requests. Provide base64 image prefixed with data URI.
      const base64WithPrefix = (mediaType ? `data:${mediaType};base64,` : 'data:image/jpeg;base64,') + base64;
      const params = new URLSearchParams();
      params.append('apikey', ocrSpaceKey);
      params.append('base64Image', base64WithPrefix);
      params.append('language', 'eng');
      params.append('isTable', 'false');
      params.append('OCREngine', '2');

      const ocrRes = await axios.post('https://api.ocr.space/parse/image', params.toString(), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 60000
      });

      const ocrData = ocrRes.data;
      let parsedText = '';
      if (ocrData && Array.isArray(ocrData.ParsedResults) && ocrData.ParsedResults.length > 0) {
        parsedText = ocrData.ParsedResults.map(r => r.ParsedText || '').join('\n').trim();
      }

      return res.json({ raw_text: parsedText || '', confidence: parsedText.length > 10 ? 0.92 : 0.6, raw: ocrData });
    } catch (ocrErr) {
      console.error('OCR.space error:', ocrErr?.response?.data || ocrErr.message || ocrErr);
      // fall through to other methods (Anthropic) if OCR.space fails
    }
  }

  if (!apiKey) {
    // Return a mocked OCR response so the frontend can be tested without a key
    const mocked = {
      raw_text: 'Mocked OCR result: Book dentist next Friday at 3pm',
      confidence: 0.85
    };
    return res.json(mocked);
  }

  try {
    // Build the Claude Vision request body similar to the frontend example
    const body = {
      model: 'claude-sonnet-4-20250514',
      max_tokens: 2000,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: mediaType || 'image/jpeg',
                data: base64
              }
            },
            {
              type: 'text',
              text: 'Extract all text from this image. Return ONLY the text content, nothing else.'
            }
          ]
        }
      ]
    };

    const anthopicRes = await axios.post('https://api.anthropic.com/v1/messages', body, {
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      timeout: 30000
    });

    // Best-effort parsing of an Anthropic/Claude response.
    const data = anthopicRes.data;

    // Helper: recursively collect string values for likely text fields
    const collected = [];
    const walk = (obj) => {
      if (!obj) return;
      if (typeof obj === 'string') {
        collected.push(obj);
        return;
      }
      if (Array.isArray(obj)) {
        for (const it of obj) walk(it);
        return;
      }
      if (typeof obj === 'object') {
        for (const k of Object.keys(obj)) {
          // prefer obvious text-bearing keys
          if (['text','content','response','output','message','reply','result','output_text'].includes(k) && (typeof obj[k] === 'string' || typeof obj[k] === 'object')) {
            walk(obj[k]);
          } else {
            // still walk nested objects to find text
            walk(obj[k]);
          }
        }
      }
    };

    walk(data);

    // Join collected strings, prefer non-empty ones and dedupe
    const unique = Array.from(new Set(collected.map(s => s.trim()).filter(Boolean)));
    // Heuristic: pick the longest candidate as the extracted text
    let extracted = '';
    if (unique.length > 0) {
      extracted = unique.reduce((a, b) => (b.length > a.length ? b : a), '');
    }

    // Final fallback: if still empty, stringify the response (small) or return empty
    if (!extracted) {
      try {
        extracted = JSON.stringify(data).slice(0, 2000);
      } catch (e) {
        extracted = '';
      }
    }

    const result = {
      raw_text: extracted || '',
      confidence: extracted.length > 10 ? 0.9 : 0.6,
      raw: data
    };

    return res.json(result);
  } catch (err) {
    console.error('OCR proxy error:', err?.response?.data || err.message || err);
    return res.status(500).json({ error: 'OCR proxy failed', details: err?.message });
  }
});

// POST /api/process
// body: { raw_text?: string, base64?: string, mediaType?: string }
// Runs full pipeline: OCR (if needed) -> Entity extraction -> Normalization -> Final JSON
app.post('/api/process', async (req, res) => {
  const { raw_text, base64, mediaType } = req.body || {};

  // helper department map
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

  // Step 1: OCR / Text extraction
  let step1 = { raw_text: '', confidence: 0 };

  try {
    if (raw_text && raw_text.trim().length > 0) {
      step1.raw_text = raw_text.trim();
      step1.confidence = 0.95;
    } else if (base64) {
      // For image input, return error asking for text
      return res.status(400).json({ 
        error: 'Image processing not available in /api/process. Please use /api/ocr for images or provide raw_text for direct processing.',
        hint: 'Send { "raw_text": "your appointment text" } instead'
      });
    }
  } catch (err) {
    console.error('Step1 error:', err?.message || err);
  }

  // Ensure raw_text is present
  const raw = step1.raw_text || '';
  // normalize whitespace and simple fixes: common OCR replacements
  const cleaned = raw.replace(/\s+@\s+/g, ' at ').replace(/nxt/ig, 'next').replace(/\s+@\s+/g, ' at ');
  step1.raw_text = cleaned.trim();

  // Step 2: Entity extraction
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

  const step2 = extractEntities(step1.raw_text || '');

  // Step 3: Normalization (Asia/Kolkata)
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

  const step3 = normalizeDateTime(step2.entities.date_phrase, step2.entities.time_phrase);

  // Step 4: Final appointment JSON or guardrail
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

  // Match output format: return step1..step4 as JSON
  return res.json({
    step1: { raw_text: step1.raw_text, confidence: parseFloat((step1.confidence || 0).toFixed(2)) },
    step2,
    step3,
    step4
  });
});

// POST /api/profile
// body: { raw_text?: string, base64?: string, mediaType?: string }
// Pipeline: OCR/text parsing -> Factor extraction -> Risk classification -> Recommendations
app.post('/api/profile', async (req, res) => {
  console.log('[API] /api/profile called');
  const { raw_text, base64, mediaType } = req.body || {};

  // Helper: parse answers from raw text (JSON or key:value lines)
  const parseAnswersFromText = (text) => {
    if (!text || !text.trim()) return { answers: {}, confidence: 0 };
    // Try JSON first
    try {
      const parsed = JSON.parse(text);
      // normalize keys
      const answers = {};
      for (const k of Object.keys(parsed)) answers[String(k).toLowerCase()] = parsed[k];
      return { answers, confidence: 0.95 };
    } catch (e) {
      // Fallback: parse lines like "Age: 42" or "Smoker: yes"
      const lines = text.split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
      const answers = {};
      for (const line of lines) {
        const m = line.match(/^(\s*([a-zA-Z _-]+)\s*[:=]\s*(.+))$/);
        if (m) {
          const key = m[2].toLowerCase().replace(/\s+/g, '_');
          let val = m[3].trim();
          // normalize booleans and numbers
          if (/^\d+$/.test(val)) val = parseInt(val, 10);
          else if (/^(yes|y|true)$/i.test(val)) val = true;
          else if (/^(no|n|false)$/i.test(val)) val = false;
          answers[key] = val;
        }
      }
      const conf = Object.keys(answers).length > 0 ? 0.85 : 0.5;
      return { answers, confidence: conf };
    }
  };

  // Helper: extract risk factors from answers
  const extractFactors = (answers) => {
    const factors = [];
    let confidence = 0.5;
    const a = (k) => answers[k] !== undefined ? answers[k] : (answers[k.replace('_',' ')]);

    if (a('smoker') === true || /^y(es)?$/i.test(String(a('smoker')))) { factors.push('smoking'); confidence += 0.25; }
    const diet = String(a('diet') || '').toLowerCase();
    if (diet.includes('sugar') || diet.includes('junk') || diet.includes('fried') || diet.includes('unhealthy')) { factors.push('poor diet'); confidence += 0.2; }
    const exercise = String(a('exercise') || '').toLowerCase();
    if (exercise.includes('rare') || exercise.includes('none') || exercise.includes('never') || exercise.includes('little')) { factors.push('low exercise'); confidence += 0.2; }
    const age = parseInt(a('age') || a(' Age') || 0, 10);
    if (!isNaN(age) && age >= 60) { factors.push('age_over_60'); confidence += 0.15; }
    else if (!isNaN(age) && age >= 45) { factors.push('age_over_45'); confidence += 0.08; }

    return { factors: Array.from(new Set(factors)), confidence: parseFloat(Math.min(confidence,0.95).toFixed(2)) };
  };

  // Helper: simple risk scoring
  const classifyRisk = (factors) => {
    let score = 0;
    const rationale = [];
    for (const f of factors) {
      if (f === 'smoking') { score += 40; rationale.push('smoking'); }
      else if (f === 'poor diet') { score += 20; rationale.push('high sugar diet'); }
      else if (f === 'low exercise') { score += 15; rationale.push('low activity'); }
      else if (f === 'age_over_60') { score += 15; rationale.push('age > 60'); }
      else if (f === 'age_over_45') { score += 8; rationale.push('age > 45'); }
      else { score += 5; rationale.push(f); }
    }
    score = Math.min(100, score);
    let level = 'low';
    if (score >= 70) level = 'high';
    else if (score >= 40) level = 'medium';
    return { risk_level: level, score, rationale };
  };

  // Helper: recommendations
  const generateRecommendations = (factors) => {
    const recs = [];
    if (factors.includes('smoking')) recs.push('Quit smoking or seek smoking cessation support');
    if (factors.includes('poor diet')) recs.push('Reduce sugar and processed foods; increase fruits and vegetables');
    if (factors.includes('low exercise')) recs.push('Aim for 30 minutes of moderate activity most days (e.g., brisk walking)');
    if (factors.includes('age_over_60') || factors.includes('age_over_45')) recs.push('Discuss screening and preventive care with your physician');
    return recs;
  };

  try {
    // Step 1: get raw text (OCR if needed)
    let text = raw_text || '';
    let ocrConfidence = 0;
    if (!text && base64) {
      // call internal /api/ocr
      try {
        const proxyRes = await axios.post(`http://localhost:${PORT}/api/ocr`, { base64, mediaType, ocr_space_key: process.env.OCR_SPACE_API_KEY }, { timeout: 60000 });
        text = proxyRes.data?.raw_text || '';
        ocrConfidence = proxyRes.data?.confidence || 0.6;
      } catch (e) {
        console.error('OCR error in /api/profile:', e?.message || e);
        return res.status(500).json({ status: 'error', message: 'OCR failed' });
      }
    }

    const parsed = parseAnswersFromText(text);
    const expectedFields = ['age','smoker','exercise','diet'];
    const missing = expectedFields.filter(f => parsed.answers[f] === undefined);
    const presentCount = expectedFields.length - missing.length;

    const overallConfidence = parseFloat(Math.min(0.95, (parsed.confidence * 0.7) + (ocrConfidence * 0.3)).toFixed(2));

    // Guardrail: >50% fields missing -> incomplete_profile
    if (missing.length > (expectedFields.length / 2)) {
      return res.json({ status: 'incomplete_profile', reason: `>${Math.round((missing.length/expectedFields.length)*100)}% fields missing`, answers: parsed.answers, missing_fields: missing });
    }

    const step1 = { answers: parsed.answers, missing_fields: missing, confidence: overallConfidence };

    // Step 2: Factor extraction
    const f = extractFactors(parsed.answers);
    const step2 = { factors: f.factors, confidence: f.confidence };

    // Step 3: Risk classification
    const risk = classifyRisk(f.factors);
    const step3 = { risk_level: risk.risk_level, score: risk.score, rationale: risk.rationale };

    // Step 4: Recommendations
    const recs = generateRecommendations(f.factors);
    const step4 = { risk_level: risk.risk_level, factors: f.factors, recommendations: recs, status: 'ok' };

    return res.json({ step1, step2, step3, step4 });
  } catch (err) {
    console.error('Profile pipeline error:', err?.message || err);
    return res.status(500).json({ status: 'error', message: 'Profile processing failed' });
  }
});

const server = app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
});

// Global error handler
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
  process.exit(1);
});

// Handle listen errors (EADDRINUSE etc.) so user gets a friendly message
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`Error: Port ${PORT} is already in use.\n` +
      ` - Run \`netstat -ano | findstr :${PORT}\` to find the process using the port.\n` +
      ` - Then run \`taskkill /PID <pid> /F\` (replace <pid>) to kill it, or set a different PORT in .env.`);
    process.exit(1);
  } else {
    console.error('Server error:', err);
    process.exit(1);
  }
});
