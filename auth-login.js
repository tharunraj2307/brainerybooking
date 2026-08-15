const bcrypt = require('bcryptjs');
const supabase = require('./_supabase');
const { sign, json } = require('./_auth');

// POST /api/auth-login
// body: { role: 'admin'|'bde'|'resource', id?, pin, email? }
//
// PINs are NEVER sent back to the browser and NEVER compared in client-side
// code. The only place a PIN is ever checked is here, on the server, against
// a bcrypt hash stored in the database (or against the ADMIN_PIN environment
// variable for the admin role, which also never reaches the browser).
exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Invalid request' }); }
  const { role, id, pin, email } = body;

  if (!pin) return json(400, { error: 'PIN is required' });

  if (role === 'admin') {
    if (!email) return json(400, { error: 'Email is required' });
    if (pin !== process.env.ADMIN_PIN) return json(401, { error: 'Incorrect admin PIN' });
    const token = sign({ role: 'admin', name: email });
    return json(200, { token, role: 'admin', name: email });
  }

  if (role !== 'bde' && role !== 'resource') return json(400, { error: 'Invalid role' });
  if (!id) return json(400, { error: 'Please select your name' });

  const table = role === 'bde' ? 'bdes' : 'resource_persons';
  const { data: person, error } = await supabase
    .from(table)
    .select('id, name, pin_hash')
    .eq('id', id)
    .eq('active', true)
    .single();

  if (error || !person) return json(401, { error: 'Account not found' });

  const ok = await bcrypt.compare(pin, person.pin_hash);
  if (!ok) return json(401, { error: 'Incorrect PIN' });

  const token = sign({ role, personId: person.id, name: person.name });
  return json(200, { token, role, name: person.name, personId: person.id });
};
