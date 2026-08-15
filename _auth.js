const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET;

function sign(payload) {
  return jwt.sign(payload, SECRET, { expiresIn: '12h' });
}

function verify(token) {
  try {
    return jwt.verify(token, SECRET);
  } catch (e) {
    return null;
  }
}

// Reads the "Authorization: Bearer <token>" header from a Netlify function
// event and returns the decoded session, or null if missing/invalid/expired.
function getSession(event) {
  const header = event.headers.authorization || event.headers.Authorization;
  if (!header) return null;
  const token = header.replace(/^Bearer\s+/i, '');
  return verify(token);
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
}

module.exports = { sign, verify, getSession, json };
