const supabase = require('./_supabase');
const { getSession, json } = require('./_auth');

// PUT /api/feedback  { bookingId, suggestions, interested:{CA,CMA,CS,ACCA} }
exports.handler = async (event) => {
  if (event.httpMethod !== 'PUT') return json(405, { error: 'Method not allowed' });

  const session = getSession(event);
  if (!session || session.role !== 'resource') return json(403, { error: 'Only resource persons can submit feedback' });

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Invalid request' }); }
  const { bookingId, suggestions, interested } = body;
  if (!bookingId) return json(400, { error: 'bookingId is required' });

  const { data: existing, error: exErr } = await supabase.from('bookings').select('resource_person_id').eq('id', bookingId).single();
  if (exErr || !existing) return json(404, { error: 'Booking not found' });
  if (existing.resource_person_id !== session.personId) return json(403, { error: 'You can only add feedback for your own sessions' });

  const feedback = {
    suggestions: (suggestions || '').trim(),
    interested: {
      CA: Number(interested?.CA) || 0,
      CMA: Number(interested?.CMA) || 0,
      CS: Number(interested?.CS) || 0,
      ACCA: Number(interested?.ACCA) || 0
    },
    submittedAt: new Date().toISOString(),
    submittedBy: session.name
  };

  const { error } = await supabase.from('bookings').update({ feedback }).eq('id', bookingId);
  if (error) return json(500, { error: error.message });
  return json(200, { ok: true, feedback });
};
