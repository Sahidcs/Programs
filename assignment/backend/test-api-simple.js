// Test /api/process with simple text input
const axios = require('axios');

const testCases = [
  {
    name: 'Book dentist next Friday at 3pm',
    payload: { raw_text: 'Book dentist next Friday at 3pm' }
  },
  {
    name: 'I need a cardiology appointment tomorrow at 10am',
    payload: { raw_text: 'I need a cardiology appointment tomorrow at 10am' }
  },
  {
    name: 'Schedule eye checkup for December 25 at 2pm',
    payload: { raw_text: 'Schedule eye checkup for December 25 at 2pm' }
  },
  {
    name: 'General medicine visit in 3 days at 9am',
    payload: { raw_text: 'General medicine visit in 3 days at 9am' }
  }
];

async function runTests() {
  console.log('Testing /api/process endpoint with text input\n');
  
  for (const test of testCases) {
    try {
      console.log(`\n📋 Test: "${test.name}"`);
      const response = await axios.post('http://localhost:4000/api/process', test.payload, { timeout: 10000 });
      const data = response.data;
      
      console.log(`✓ Step 1 (OCR/Text): "${data.step1?.raw_text}"`);
      console.log(`  Confidence: ${data.step1?.confidence}`);
      
      console.log(`✓ Step 2 (Extraction):`);
      console.log(`  - Date: ${data.step2?.entities?.date_phrase}`);
      console.log(`  - Time: ${data.step2?.entities?.time_phrase}`);
      console.log(`  - Department: ${data.step2?.entities?.department}`);
      console.log(`  Confidence: ${data.step2?.entities_confidence}`);
      
      console.log(`✓ Step 3 (Normalization):`);
      console.log(`  - Date: ${data.step3?.normalized?.date}`);
      console.log(`  - Time: ${data.step3?.normalized?.time}`);
      console.log(`  - TZ: ${data.step3?.normalized?.tz}`);
      console.log(`  Confidence: ${data.step3?.normalization_confidence}`);
      
      console.log(`✓ Step 4 (Final):`);
      if (data.step4?.appointment) {
        console.log(`  - ID: ${data.step4.appointment.id}`);
        console.log(`  - Department: ${data.step4.appointment.department}`);
        console.log(`  - Date/Time: ${data.step4.appointment.date} @ ${data.step4.appointment.time}`);
        console.log(`  - Location: ${data.step4.appointment.location}`);
        console.log(`  - Status: ${data.step4.appointment.status}`);
      } else {
        console.log(`  - Status: ${data.step4?.status}`);
        console.log(`  - Message: ${data.step4?.message}`);
      }
    } catch (error) {
      console.error(`✗ Test failed: ${error.message}`);
      if (error.response?.data) {
        console.error(`  Response: ${JSON.stringify(error.response.data)}`);
      }
    }
  }
  
  process.exit(0);
}

runTests();
