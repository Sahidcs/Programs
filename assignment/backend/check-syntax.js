// Check syntax
try {
  const server = require('./server.js');
  console.log('Server module loaded successfully');
} catch (e) {
  console.error('Syntax error:', e.message);
  console.error(e.stack);
}
