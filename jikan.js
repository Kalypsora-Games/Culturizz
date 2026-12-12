/* jikan.js — récupère affiches et images de personnages via l'API Jikan (MyAnimeList).
   À charger AVANT le script principal de Kotae : <script src="jikan.js"></script>
   Usage :
     Jikan.cover("op")                   -> Promise<url | null>  (affiche de l'anime)
     Jikan.character("nar","Kakashi Hatake") -> Promise<url | null>  (image du personnage)
*/
window.Jikan = (() => {
  const API = "https://api.jikan.moe/v4";

  // Titre à chercher sur MyAnimeList pour chaque anime de Kotae (null = pas d'image).
  const SEARCH = {
    op:"One Piece", nar:"Naruto", db:"Dragon Ball", aot:"Shingeki no Kyojin", ds:"Kimetsu no Yaiba",
    jjk:"Jujutsu Kaisen", mha:"Boku no Hero Academia", dn:"Death Note", fma:"Fullmetal Alchemist Brotherhood",
    hxh:"Hunter x Hunter 2011", bl:"Bleach", opm:"One Punch Man", sxf:"Spy x Family", csm:"Chainsaw Man",
    fr:"Sousou no Frieren", eva:"Neon Genesis Evangelion", tg:"Tokyo Ghoul", hq:"Haikyuu!!",
    sl:"Ore dake Level Up na Ken", jojo:"JoJo no Kimyou na Bouken", pkm:"Pokemon", sm:"Bishoujo Senshi Sailor Moon",
    cb:"Cowboy Bebop", gh:"Sen to Chihiro no Kamikakushi", cg:"Code Geass Hangyaku no Lelouch", sg:"Steins;Gate",
    blk:"Blue Lock", bc:"Black Clover", ft:"Fairy Tail", dst:"Dr. Stone", vs:"Vinland Saga", mob:"Mob Psycho 100",
    sao:"Sword Art Online", rz:"Re:Zero kara Hajimeru Isekai Seikatsu", onk:"Oshi no Ko", ss:"Saint Seiya",
    ct:"Captain Tsubasa", dan:"Dandadan", shk:"Kimi no Na wa", ygo:"Yu-Gi-Oh! Duel Monsters", dc:"Detective Conan",
    ac:"Ansatsu Kyoushitsu", tr:"Tokyo Revengers", tpn:"Yakusoku no Neverland", bk:"Berserk", gen:null
  };

  // --- cache dans le navigateur (évite de rappeler l'API à chaque partie) ---
  const KEY = "kotae.jikan.v1";
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) {} };

  // --- file d'attente : une requête toutes les 400 ms, pour rester sous la limite de débit ---
  let last = 0, chain = Promise.resolve();
  function get(path) {
    const p = chain.then(async () => {
      const wait = Math.max(0, last + 400 - Date.now());
      if (wait) await new Promise(r => setTimeout(r, wait));
      last = Date.now();
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await fetch(API + path);
        if (r.status === 429) { await new Promise(res => setTimeout(res, 1500)); continue; } // trop de requêtes : on patiente
        if (!r.ok) return null;
        return r.json();
      }
      return null;
    }).catch(() => null);
    chain = p;
    return p;
  }

  // Identifiant MyAnimeList + affiche de l'anime
  const pending = {};
  function info(id) {
    if (cache[id]) return Promise.resolve(cache[id]);
    if (!SEARCH[id]) return Promise.resolve(null);
    if (pending[id]) return pending[id];
    pending[id] = get(`/anime?q=${encodeURIComponent(SEARCH[id])}&order_by=members&sort=desc&limit=1`).then(j => {
      const a = j && j.data && j.data[0];
      if (!a) return null;
      cache[id] = { mal: a.mal_id, cover: a.images.webp.large_image_url || a.images.jpg.large_image_url, chars: null };
      save();
      return cache[id];
    });
    return pending[id];
  }

  async function cover(id) {
    const i = await info(id);
    return i ? i.cover : null;
  }

  // Liste des personnages (nom + image), chargée une seule fois par anime
  async function chars(id) {
    const i = await info(id);
    if (!i) return [];
    if (i.chars) return i.chars;
    const j = await get(`/anime/${i.mal}/characters`);
    i.chars = (j && j.data || []).map(c => [c.character.name, c.character.images.webp.image_url || c.character.images.jpg.image_url]);
    save();
    return i.chars;
  }

  // MyAnimeList écrit "Nom, Prénom" : on compare les mots, sans accents ni ordre
  const words = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length > 1);
  async function character(id, name) {
    const want = words(name);
    if (!want.length) return null;
    const list = await chars(id);
    let best = null, score = 0;
    for (const [n, url] of list) {
      const have = words(n);
      const hit = have.filter(w => want.includes(w)).length;
      // il faut 2 mots communs quand les deux noms en ont au moins 2 (évite « Monkey D. Dragon » = Luffy)
      if (hit < Math.min(2, want.length, have.length)) continue;
      const s = hit / Math.max(have.length, want.length);
      if (s > score) { score = s; best = url; }
    }
    return best;
  }

  return { cover, character };
})();
