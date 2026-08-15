const supabase = require('./_supabase');
const { getSession, json } = require('./_auth');

// GET /api/schools -> ["School A", "School B", ...]  (used for the autosuggest datalist)
exports.handler = async (event) => {
  const session = getSession(event);
  if (!session) return json(401, { error: 'Please log in again' });

  const { data, error } = await supabase.from('schools').select('name').order('name');
  if (error) return json(500, { error: error.message });
  return json(200, data.map(r => r.name));
};
