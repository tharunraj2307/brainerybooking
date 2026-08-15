const bcrypt = require('bcryptjs');
const supabase = require('./_supabase');
const { getSession, json } = require('./_auth');

const PALETTE = ['#85451E', '#C67B44', '#4B2413', '#9C6B12', '#6E6259', '#3E7A4F'];

// GET  /api/people            -> { bdes:[{id,name,email,mobile}], resourcePersons:[{id,name,email,mobile,color}] }
//      (names only — no pin_hash is ever selected here, let alone returned)
// POST /api/people   (admin)  -> { type:'bde'|'resource', name, pin, email, mobile }
// PATCH /api/people  (admin)  -> { type, id, pin }   resets a PIN
// DELETE /api/people (admin)  -> { type, id }        soft-removes (keeps history)
exports.handler = async (event) => {
  const method = event.httpMethod;

  if (method === 'GET') {
    const { data: bdes, error: e1 } = await supabase
      .from('bdes').select('id,name,email,mobile').eq('active', true).order('name');
    const { data: resourcePersons, error: e2 } = await supabase
      .from('resource_persons').select('id,name,email,mobile,color').eq('active', true).order('name');
    if (e1 || e2) return json(500, { error: 'Could not load people' });
    return json(200, { bdes, resourcePersons });
  }

  const session = getSession(event);
  if (!session || session.role !== 'admin') return json(403, { error: 'Admin only' });

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Invalid request' }); }
  const table = body.type === 'bde' ? 'bdes' : body.type === 'resource' ? 'resource_persons' : null;
  if (!table) return json(400, { error: 'type must be "bde" or "resource"' });

  if (method === 'POST') {
    const { name, pin, email, mobile } = body;
    if (!name || !pin) return json(400, { error: 'Name and PIN are required' });
    const pin_hash = await bcrypt.hash(String(pin), 10);
    const row = { name, pin_hash, email: email || null, mobile: mobile || null };
    if (table === 'resource_persons') row.color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    const { data, error } = await supabase.from(table).insert(row).select('id').single();
    if (error) return json(500, { error: error.message });
    return json(200, { id: data.id });
  }

  if (method === 'PATCH') {
    const { id, pin } = body;
    if (!id || !pin) return json(400, { error: 'id and pin are required' });
    const pin_hash = await bcrypt.hash(String(pin), 10);
    const { error } = await supabase.from(table).update({ pin_hash }).eq('id', id);
    if (error) return json(500, { error: error.message });
    return json(200, { ok: true });
  }

  if (method === 'DELETE') {
    const { id } = body;
    if (!id) return json(400, { error: 'id is required' });
    const { error } = await supabase.from(table).update({ active: false }).eq('id', id);
    if (error) return json(500, { error: error.message });
    return json(200, { ok: true });
  }

  return json(405, { error: 'Method not allowed' });
};
