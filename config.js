// Flygtrim – which Supabase environment the app talks to.
// The public (anon/publishable) key is safe to commit: row level security in the database protects the data.
// NEVER put the service_role/secret key or any Claude key in this file.
window.FLYGTRIM_ENVS = {
  dev: {
    supabaseUrl: 'https://qbqmngwvqkqbgwuyfety.supabase.co',
    supabaseKey: 'sb_publishable_f3WWgo1hNuZLeGxoiuMc6w_G6CzhAtw',
  },
  prod: {
    supabaseUrl: 'https://bowxuwoifektohkttsvh.supabase.co',
    supabaseKey: 'sb_publishable_4-yWERf1Bp41CgRksMUdUA_eE7UeIJb',
  },
};

// Prod when served from GitHub Pages, otherwise dev (localhost etc.).
// ?env=dev or ?env=prod in the URL forces an environment.
window.FLYGTRIM_ENV = (() => {
  const forced = new URLSearchParams(location.search).get('env');
  if (forced === 'dev' || forced === 'prod') return forced;
  return location.hostname.endsWith('github.io') ? 'prod' : 'dev';
})();
