const { createClient } = require('@supabase/supabase-js');

// SUPABASE_SERVICE_ROLE_KEY must NEVER be prefixed with VITE_/PUBLIC_/REACT_APP_
// or referenced from any browser-side file. It only exists as a Netlify
// environment variable and is only read here, inside a serverless function.
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

module.exports = supabase;
