const supabase = require('./_supabase');
const { getSession, json } = require('./_auth');

function overlaps(aStart, aEnd, bStart, bEnd) { return aStart < bEnd && bStart < aEnd; }

function normalizeSchool(s) {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/\b(school|college|matriculation|higher|secondary|hr|sec|hss|the)\b/g, '')
    .replace(/\s+/g, ' ').trim();
}
function isSimilarSchool(a, b) {
  const na = normalizeSchool(a), nb = normalizeSchool(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const wa = new Set(na.split(' ').filter(Boolean));
  const wb = new Set(nb.split(' ').filter(Boolean));
  if (wa.size === 0 || wb.size === 0) return false;
  let common = 0;
  wa.forEach(w => { if (wb.has(w)) common++; });
  return (common / Math.min(wa.size, wb.size)) >= 0.6;
}

function flatten(row) {
  return {
    id: row.id,
    resourcePersonId: row.resource_person_id,
    resourcePerson: row.resource_persons ? row.resource_persons.name : null,
    bdeId: row.bde_id,
    bde: row.bdes ? row.bdes.name : null,
    date: row.date,
    startTime: (row.start_time || '').slice(0, 5),
    endTime: (row.end_time || '').slice(0, 5),
    schoolName: row.school_name,
    contact: row.contact,
    address: row.address,
    topic: row.topic,
    feedback: row.feedback,
    createdAt: row.created_at
  };
}

const SELECT = '*, resource_persons(name), bdes(name)';

exports.handler = async (event) => {
  const session = getSession(event);
  if (!session) return json(401, { error: 'Please log in again' });

  const method = event.httpMethod;

  if (method === 'GET') {
    let q = supabase.from('bookings').select(SELECT);
    if (session.role === 'bde') q = q.eq('bde_id', session.personId);
    if (session.role === 'resource') q = q.eq('resource_person_id', session.personId);
    const { data, error } = await q.order('date').order('start_time');
    if (error) return json(500, { error: error.message });
    return json(200, data.map(flatten));
  }

  if (method === 'POST' || method === 'PUT') {
    if (session.role === 'resource') return json(403, { error: 'Resource persons cannot create or edit bookings' });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Invalid request' }); }
    const {
      id, resourcePersonId, date, startTime, endTime,
      schoolName, contact, address, topic, force
    } = body;
    let bdeId = body.bdeId;

    if (!resourcePersonId || !date || !startTime || !endTime) {
      return json(400, { error: 'Resource person, date and time are required' });
    }
    if (startTime >= endTime) return json(400, { error: 'End time must be after start time' });

    // A BDE can only ever book/edit as themselves — never on behalf of another BDE.
    if (session.role === 'bde') bdeId = session.personId;
    if (!bdeId) return json(400, { error: 'BDE is required' });

    if (method === 'PUT') {
      if (!id) return json(400, { error: 'Booking id is required' });
      const { data: existing, error: exErr } = await supabase.from('bookings').select('bde_id').eq('id', id).single();
      if (exErr || !existing) return json(404, { error: 'Booking not found' });
      if (session.role === 'bde' && existing.bde_id !== session.personId) {
        return json(403, { error: 'You can only edit your own bookings' });
      }
    }

    // --- hard conflict check: same resource person, overlapping time, same day ---
    const { data: sameDay, error: sdErr } = await supabase
      .from('bookings').select(SELECT)
      .eq('resource_person_id', resourcePersonId).eq('date', date);
    if (sdErr) return json(500, { error: sdErr.message });
    const conflict = sameDay
      .filter(r => r.id !== id)
      .find(r => overlaps(startTime, endTime, r.start_time.slice(0, 5), r.end_time.slice(0, 5)));
    if (conflict) {
      const c = flatten(conflict);
      return json(409, {
        error: 'conflict',
        message: `${c.resourcePerson} is already booked ${c.startTime}\u2013${c.endTime} on ${c.date} for ${c.schoolName || 'a school'}, booked by ${c.bde}.`
      });
    }

    // --- hard block check: resource person marked unavailable ---
    const { data: dayBlocks, error: blErr } = await supabase
      .from('blocks').select('*')
      .eq('resource_person_id', resourcePersonId).eq('date', date);
    if (blErr) return json(500, { error: blErr.message });
    const blockHit = dayBlocks.find(bl => bl.all_day || overlaps(startTime, endTime, (bl.start_time || '').slice(0, 5), (bl.end_time || '').slice(0, 5)));
    if (blockHit) {
      return json(409, {
        error: 'blocked',
        message: `This resource person has marked themselves unavailable on ${date}${blockHit.all_day ? '' : ` from ${blockHit.start_time.slice(0,5)} to ${blockHit.end_time.slice(0,5)}`}${blockHit.reason ? ` (${blockHit.reason})` : ''}.`
      });
    }

    // --- soft duplicate-school warning (not blocking unless force=false and a match exists) ---
    if (schoolName && !force) {
      const { data: allBookings, error: abErr } = await supabase.from('bookings').select(SELECT);
      if (!abErr) {
        const dupe = allBookings.filter(r => r.id !== id).find(r => isSimilarSchool(r.school_name, schoolName));
        if (dupe) {
          const d = flatten(dupe);
          return json(409, {
            error: 'duplicate_school',
            message: `A similar school ("${d.schoolName}") was already booked on ${d.date} with ${d.resourcePerson} by ${d.bde}. This could be a duplicate outreach.`
          });
        }
      }
    }

    const row = {
      resource_person_id: resourcePersonId,
      bde_id: bdeId,
      date, start_time: startTime, end_time: endTime,
      school_name: schoolName || null, contact: contact || null,
      address: address || null, topic: topic || null,
      updated_at: new Date().toISOString()
    };

    if (schoolName) {
      await supabase.from('schools').upsert({ name: schoolName }, { onConflict: 'name', ignoreDuplicates: true });
    }

    if (method === 'POST') {
      const { data, error } = await supabase.from('bookings').insert(row).select(SELECT).single();
      if (error) return json(500, { error: error.message });
      return json(200, flatten(data));
    } else {
      const { data, error } = await supabase.from('bookings').update(row).eq('id', id).select(SELECT).single();
      if (error) return json(500, { error: error.message });
      return json(200, flatten(data));
    }
  }

  if (method === 'DELETE') {
    if (session.role === 'resource') return json(403, { error: 'Resource persons cannot cancel bookings' });
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Invalid request' }); }
    const { id } = body;
    if (!id) return json(400, { error: 'Booking id is required' });

    if (session.role === 'bde') {
      const { data: existing, error: exErr } = await supabase.from('bookings').select('bde_id').eq('id', id).single();
      if (exErr || !existing) return json(404, { error: 'Booking not found' });
      if (existing.bde_id !== session.personId) return json(403, { error: 'You can only cancel your own bookings' });
    }

    const { error } = await supabase.from('bookings').delete().eq('id', id);
    if (error) return json(500, { error: error.message });
    return json(200, { ok: true });
  }

  return json(405, { error: 'Method not allowed' });
};
