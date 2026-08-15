const supabase = require('./_supabase');
const { getSession, json } = require('./_auth');

function flatten(row) {
  return {
    id: row.id,
    resourcePersonId: row.resource_person_id,
    resourcePerson: row.resource_persons ? row.resource_persons.name : null,
    date: row.date,
    allDay: row.all_day,
    startTime: row.start_time ? row.start_time.slice(0, 5) : null,
    endTime: row.end_time ? row.end_time.slice(0, 5) : null,
    reason: row.reason
  };
}
const SELECT = '*, resource_persons(name)';

// GET    /api/blocks                     -> own blocks (resource) or all blocks (admin)
// POST   /api/blocks  { resourcePersonId?, date, allDay, startTime?, endTime?, reason? }
// DELETE /api/blocks  { id }
exports.handler = async (event) => {
  const session = getSession(event);
  if (!session || (session.role !== 'resource' && session.role !== 'admin')) {
    return json(403, { error: 'Only resource persons and admins can manage availability' });
  }

  const method = event.httpMethod;

  if (method === 'GET') {
    let q = supabase.from('blocks').select(SELECT);
    if (session.role === 'resource') q = q.eq('resource_person_id', session.personId);
    const { data, error } = await q.order('date');
    if (error) return json(500, { error: error.message });
    return json(200, data.map(flatten));
  }

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Invalid request' }); }

  if (method === 'POST') {
    const resourcePersonId = session.role === 'resource' ? session.personId : body.resourcePersonId;
    const { date, allDay, startTime, endTime, reason } = body;
    if (!resourcePersonId || !date) return json(400, { error: 'Resource person and date are required' });
    if (!allDay && (!startTime || !endTime || startTime >= endTime)) {
      return json(400, { error: 'A valid time range is required for a partial-day block' });
    }
    const row = {
      resource_person_id: resourcePersonId, date,
      all_day: !!allDay, start_time: allDay ? null : startTime, end_time: allDay ? null : endTime,
      reason: reason || null
    };
    const { data, error } = await supabase.from('blocks').insert(row).select(SELECT).single();
    if (error) return json(500, { error: error.message });
    return json(200, flatten(data));
  }

  if (method === 'DELETE') {
    const { id } = body;
    if (!id) return json(400, { error: 'id is required' });
    let q = supabase.from('blocks').delete().eq('id', id);
    if (session.role === 'resource') q = q.eq('resource_person_id', session.personId);
    const { error } = await q;
    if (error) return json(500, { error: error.message });
    return json(200, { ok: true });
  }

  return json(405, { error: 'Method not allowed' });
};
