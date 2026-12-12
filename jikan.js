/* jikan.js — affiches et portraits de personnages pour Kotae.
   Source principale : AniList (API officielle, gratuite pour un usage non commercial).
   Secours : Jikan (MyAnimeList, non officielle).
   Usage : Jikan.cover("op") -> Promise<url|null> ; Jikan.character("nar","Kakashi Hatake") -> Promise<url|null>
*/
window.Jikan = (() => {
  const SEARCH = {
    op:"One Piece", nar:"Naruto", db:"Dragon Ball", aot:"Shingeki no Kyojin", ds:"Kimetsu no Yaiba",
    jjk:"Jujutsu Kaisen", mha:"Boku no Hero Academia", dn:"Death Note", fma:"Fullmetal Alchemist: Brotherhood",
    hxh:"Hunter x Hunter (2011)", bl:"Bleach", opm:"One Punch Man", sxf:"Spy x Family", csm:"Chainsaw Man",
    fr:"Sousou no Frieren", eva:"Neon Genesis Evangelion", tg:"Tokyo Ghoul", hq:"Haikyuu!!",
    sl:"Ore dake Level Up na Ken", jojo:"JoJo no Kimyou na Bouken", pkm:"Pokemon", sm:"Bishoujo Senshi Sailor Moon",
    cb:"Cowboy Bebop", gh:"Sen to Chihiro no Kamikakushi", cg:"Code Geass: Hangyaku no Lelouch", sg:"Steins;Gate",
    blk:"Blue Lock", bc:"Black Clover", ft:"Fairy Tail", dst:"Dr. Stone", vs:"Vinland Saga", mob:"Mob Psycho 100",
    sao:"Sword Art Online", rz:"Re:Zero kara Hajimeru Isekai Seikatsu", onk:"Oshi no Ko", ss:"Saint Seiya",
    ct:"Captain Tsubasa", dan:"Dandadan", shk:"Kimi no Na wa", ygo:"Yu-Gi-Oh! Duel Monsters", dc:"Detective Conan",
    ac:"Ansatsu Kyoushitsu", tr:"Tokyo Revengers", tpn:"Yakusoku no Neverland", bk:"Berserk", gen:null
  };

  // --- mémoire dans le navigateur ---
  const KEY = "kotae.img.v2";
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) {} };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // --- file d'attente : les requêtes partent une par une, espacées ---
  let last = 0, chain = Promise.resolve();
  function queue(fn, gap) {
    const p = chain.then(async () => {
      const w = Math.max(0, last + gap - Date.now());
      if (w) await sleep(w);
      last = Date.now();
      try { return await fn(); } catch (e) { return null; }
    });
    chain = p.catch(() => null);
    return p;
  }

  async function anilist(query, variables) {
    for (let i = 0; i < 3; i++) {
      const r = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ query, variables })
      });
      if (r.status === 429) { await sleep(3000); continue; }
      let j = null;
      try { j = await r.json(); } catch (e) {}
      return (j && j.data) || null; // AniList renvoie des données partielles même si un titre est introuvable
    }
    return null;
  }

  async function jikan(path) {
    for (let i = 0; i < 3; i++) {
      const r = await fetch("https://api.jikan.moe/v4" + path);
      if (r.status === 429) { await sleep(1500); continue; }
      if (!r.ok) return null;
      return r.json();
    }
    return null;
  }

  // Toutes les affiches en une seule requête AniList
  let batch = null;
  function loadCovers() {
    if (batch) return batch;
    const ids = Object.keys(SEARCH).filter(k => SEARCH[k] && !cache[k]);
    if (!ids.length) return (batch = Promise.resolve());
    const query = "query{" + ids.map((k, i) =>
      `a${i}:Media(search:${JSON.stringify(SEARCH[k])},type:ANIME,sort:POPULARITY_DESC){id idMal coverImage{extraLarge large}}`
    ).join(" ") + "}";
    batch = queue(() => anilist(query), 700).then(d => {
      ids.forEach((k, i) => {
        const m = d && d["a" + i];
        if (m && m.coverImage) cache[k] = { al: m.id, mal: m.idMal, cover: m.coverImage.extraLarge || m.coverImage.large };
      });
      save();
    });
    return batch;
  }

  const pending = {};
  async function info(id) {
    if (cache[id]) return cache[id];
    if (!SEARCH[id]) return null;
    await loadCovers();
    if (cache[id]) return cache[id];
    // secours : Jikan
    if (!pending[id]) pending[id] = queue(() =>
      jikan(`/anime?q=${encodeURIComponent(SEARCH[id])}&order_by=members&sort=desc&limit=1`), 400
    ).then(j => {
      const a = j && j.data && j.data[0];
      if (a) { cache[id] = { mal: a.mal_id, cover: a.images.webp.large_image_url || a.images.jpg.large_image_url }; save(); }
      return cache[id] || null;
    });
    return pending[id];
  }

  async function cover(id) {
    const i = await info(id);
    return i ? i.cover : null;
  }

  // Personnages : [nom, image], un nom par entrée (nom complet + noms alternatifs)
  async function chars(id) {
    const i = await info(id);
    if (!i) return [];
    if (i.chars) return i.chars;
    let list = null;
    if (i.al) {
      const d = await queue(() => anilist(
        "query($id:Int){Media(id:$id){characters(perPage:50,sort:[ROLE,RELEVANCE,ID]){nodes{name{full alternative}image{large}}}}}",
        { id: i.al }), 700);
      if (d && d.Media) {
        list = [];
        for (const n of d.Media.characters.nodes) {
          const img = n.image && n.image.large;
          if (!img) continue;
          [n.name.full, ...(n.name.alternative || [])].filter(Boolean).forEach(nm => list.push([nm, img]));
        }
      }
    }
    if (!list && i.mal) {
      const j = await queue(() => jikan(`/anime/${i.mal}/characters`), 400);
      if (j && j.data) list = j.data.map(c => [c.character.name, c.character.images.webp.image_url || c.character.images.jpg.image_url]);
    }
    if (list) { i.chars = list; save(); }
    return list || [];
  }

  // Comparaison des noms : mots communs, sans accents ni ordre
  const words = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length > 1);
  async function character(id, name) {
    const want = words(name);
    if (!want.length) return null;
    const list = await chars(id);
    let best = null, score = 0;
    for (const [n, url] of list) {
      const have = words(n);
      if (!have.length) continue;
      const hit = have.filter(w => want.includes(w)).length;
      // 2 mots communs exigés quand les deux noms en ont au moins 2 (évite « Monkey D. Dragon » = Luffy)
      if (hit < Math.min(2, want.length, have.length)) continue;
      const s = hit / Math.max(have.length, want.length);
      if (s > score) { score = s; best = url; }
    }
    return best;
  }

  return { cover, character };
})();
