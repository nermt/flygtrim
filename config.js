// Flygtrim – vilken Supabase-miljö appen pratar med.
// Den publika nyckeln (anon/publishable key) får ligga här: det är radreglerna i databasen som skyddar datan.
// Lägg ALDRIG service_role-nyckeln eller någon Claude-nyckel i den här filen.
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

// Prod när appen körs från GitHub Pages, annars dev (localhost m.m.).
// ?env=dev eller ?env=prod i adressen tvingar en miljö.
window.FLYGTRIM_ENV = (() => {
  const forced = new URLSearchParams(location.search).get('env');
  if (forced === 'dev' || forced === 'prod') return forced;
  return location.hostname.endsWith('github.io') ? 'prod' : 'dev';
})();
