// Test script for /api/profile
const http = require('http');

const tests = [
  {
    name: 'JSON input full',
    body: { raw_text: JSON.stringify({ age: 42, smoker: true, exercise: 'rarely', diet: 'high sugar' }) }
  },
  {
    name: 'Text input full',
    body: { raw_text: 'Age: 42\nSmoker: yes\nExercise: rarely\nDiet: high sugar' }
  },
  {
    name: 'Missing fields',
    body: { raw_text: 'Age: 30\nExercise: often' }
  }
];

function postRequest(path, data) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(data);
    const options = {
      hostname: 'localhost',
      port: 4000,
      path: path,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': body.length }
    };
    const req = http.request(options, (res) => {
      let d = '';
      res.on('data', chunk => d += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(d)); } catch (e) { resolve(d); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

(async () => {
  for (const t of tests) {
    console.log('\n===', t.name, '===');
    try {
      const r = await postRequest('/api/profile', t.body);
      console.log(JSON.stringify(r, null, 2));
    } catch (e) {
      console.error('Error:', e.message);
    }
  }
  process.exit(0);
})();