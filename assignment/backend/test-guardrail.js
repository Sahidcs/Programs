// Test guardrail: >50% missing fields
const http = require('http');

const data = JSON.stringify({ raw_text: '{"age":42}' });

const options = {
  hostname: 'localhost',
  port: 4000,
  path: '/api/profile',
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }
};

const req = http.request(options, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => {
    console.log('Guardrail Test (75% missing):');
    console.log(JSON.stringify(JSON.parse(body), null, 2));
    process.exit(0);
  });
});

req.on('error', (e) => {
  console.error('Request error:', e.message);
  process.exit(1);
});

req.write(data);
req.end();
