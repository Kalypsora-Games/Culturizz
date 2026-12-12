/* jikan.js — affiches et portraits de personnages pour Kotae.
   Sources, dans l'ordre : Kitsu (kitsu.io), puis AniList, puis Jikan (MyAnimeList).
   Chaque requête est limitée à 6 secondes : une API en panne ne bloque pas les autres.
   Usage : Jikan.cover("op") -> Promise<url|null> ; Jikan.character("nar","Kakashi Hatake") -> Promise<url|null>
*/
window.Jikan = (() => {
  const SEARCH = {
    op:"One Piece", nar:"Naruto", db:"Dragon Ball", aot:"Attack on Titan", ds:"Demon Slayer: Kimetsu no Yaiba",
    jjk:"Jujutsu Kaisen", mha:"My Hero Academia", dn:"Death Note", fma:"Fullmetal Alchemist: Brotherhood",
    hxh:"Hunter x Hunter (2011)", bl:"Bleach", opm:"One Punch Man", sxf:"Spy x Family", csm:"Chainsaw Man",
    fr:"Frieren: Beyond Journey's End", eva:"Neon Genesis Evangelion", tg:"Tokyo Ghoul", hq:"Haikyuu!!",
    sl:"Solo Leveling", jojo:"JoJo's Bizarre Adventure", pkm:"Pokemon", sm:"Sailor Moon",
    cb:"Cowboy Bebop", gh:"Spirited Away", cg:"Code Geass: Lelouch of the Rebellion", sg:"Steins;Gate",
    blk:"Blue Lock", bc:"Black Clover", ft:"Fairy Tail", dst:"Dr. Stone", vs:"Vinland Saga", mob:"Mob Psycho 100",
    sao:"Sword Art Online", rz:"Re:Zero - Starting Life in Another World", onk:"Oshi no Ko", ss:"Saint Seiya",
    ct:"Captain Tsubasa", dan:"Dandadan", shk:"Your Name", ygo:"Yu-Gi-Oh! Duel Monsters", dc:"Detective Conan",
    ac:"Assassination Classroom", tr:"Tokyo Revengers", tpn:"The Promised Neverland", bk:"Berserk",
    gin:"Gintama", yyh:"Yu Yu Hakusho", iny:"Inuyasha", se:"Soul Eater", ff:"Fire Force", akira:"Akira",
    gits:"Ghost in the Shell", ttgl:"Tengen Toppa Gurren Lagann", klk:"Kill la Kill", cpe:"Cyberpunk: Edgerunners",
    mia:"Made in Abyss", kono:"KonoSuba: God's Blessing on This Wonderful World!", mt:"Mushoku Tensei: Jobless Reincarnation",
    slime:"That Time I Got Reincarnated as a Slime", ovl:"Overlord", sd:"Slam Dunk", knb:"Kuroko's Basketball",
    ylia:"Your Lie in April", veg:"Violet Evergarden", asv:"A Silent Voice", trg:"Trigun", rk:"Rurouni Kenshin",
    ch:"City Hunter", hnk:"Fist of the North Star", ranma:"Ranma 1/2", kgy:"Kaguya-sama: Love Is War",
    apo:"The Apothecary Diaries", btr:"Bocchi the Rock!", k8:"Kaiju No. 8", gen:null
  };

  const KEY = "kotae.img.v4";
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) {} };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Requête avec délai maximal ; renvoie le JSON ou null
  async function getJSON(url, opts) {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const t = ctl && setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(url, Object.assign({}, opts, ctl ? { signal: ctl.signal } : {}));
      if (r.status === 429) { await sleep(1500); return null; }
      return await r.json();
    } catch (e) { return null; } finally { if (t) clearTimeout(t); }
  }

  // File d'attente : une requête à la fois, espacées de 250 ms
  let last = 0, chain = Promise.resolve();
  function queue(fn) {
    const p = chain.then(async () => {
      const w = Math.max(0, last + 250 - Date.now());
      if (w) await sleep(w);
      last = Date.now();
      try { return await fn(); } catch (e) { return null; }
    });
    chain = p.catch(() => null);
    return p;
  }

  // --- les trois sources ---
  async function kitsuCover(title) {
    const j = await getJSON(`https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(title)}&page[limit]=1&fields[anime]=posterImage`);
    const a = j && j.data && j.data[0];
    const p = a && a.attributes && a.attributes.posterImage;
    return p ? (p.large || p.medium || p.original) : null;
  }
  async function anilistCover(title) {
    const j = await getJSON("https://graphql.anilist.co", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "query($s:String){Media(search:$s,type:ANIME,sort:POPULARITY_DESC){coverImage{extraLarge large}}}", variables: { s: title } })
    });
    const m = j && j.data && j.data.Media;
    return m ? (m.coverImage.extraLarge || m.coverImage.large) : null;
  }
  async function jikanCover(title) {
    const j = await getJSON(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(title)}&order_by=members&sort=desc&limit=1`);
    const a = j && j.data && j.data[0];
    return a ? (a.images.webp.large_image_url || a.images.jpg.large_image_url) : null;
  }

  // --- affiche d'un anime ---
  const pendingCover = {};
  function cover(id) {
    if (cache["c:" + id]) return Promise.resolve(cache["c:" + id]);
    const title = SEARCH[id];
    if (!title) return Promise.resolve(null);
    if (!pendingCover[id]) pendingCover[id] = queue(async () =>
      (await kitsuCover(title)) || (await anilistCover(title)) || (await jikanCover(title))
    ).then(u => { if (u) { cache["c:" + id] = u; save(); } return u || null; });
    return pendingCover[id];
  }

  // --- comparaison des noms : mots communs, sans accents ni ordre ---
  const words = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length > 1);
  function bestMatch(name, list) {
    const want = words(name);
    if (!want.length) return null;
    let best = null, score = 0;
    for (const [n, url] of list) {
      const have = words(n);
      if (!have.length || !url) continue;
      const hit = have.filter(w => want.includes(w)).length;
      // 2 mots communs exigés quand les deux noms en ont au moins 2 (évite « Monkey D. Dragon » = Luffy)
      if (hit < Math.min(2, want.length, have.length)) continue;
      const s = hit / Math.max(have.length, want.length);
      if (s > score) { score = s; best = url; }
    }
    return best;
  }

  async function kitsuChar(name) {
    const j = await getJSON(`https://kitsu.io/api/edge/characters?filter[name]=${encodeURIComponent(name)}&page[limit]=5&fields[characters]=canonicalName,names,image`);
    if (!j || !j.data) return null;
    const list = [];
    for (const c of j.data) {
      const at = c.attributes || {}, img = at.image && (at.image.large || at.image.medium || at.image.original);
      [at.canonicalName, ...Object.values(at.names || {})].forEach(n => list.push([n, img]));
    }
    return bestMatch(name, list);
  }
  async function anilistChar(name) {
    const j = await getJSON("https://graphql.anilist.co", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "query($s:String){Page(perPage:5){characters(search:$s){name{full alternative}image{large}}}}", variables: { s: name } })
    });
    const cs = j && j.data && j.data.Page && j.data.Page.characters;
    if (!cs) return null;
    const list = [];
    cs.forEach(c => [c.name.full, ...(c.name.alternative || [])].forEach(n => list.push([n, c.image && c.image.large])));
    return bestMatch(name, list);
  }
  async function jikanChar(name) {
    const j = await getJSON(`https://api.jikan.moe/v4/characters?q=${encodeURIComponent(name)}&limit=5`);
    if (!j || !j.data) return null;
    return bestMatch(name, j.data.map(c => [c.name, c.images.webp.image_url || c.images.jpg.image_url]));
  }

  // --- portrait d'un personnage ---
  const pendingChar = {};
  function character(id, name) {
    const k = "p:" + name;
    if (cache[k]) return Promise.resolve(cache[k]);
    if (!pendingChar[k]) pendingChar[k] = queue(async () =>
      (await kitsuChar(name)) || (await anilistChar(name)) || (await jikanChar(name))
    ).then(u => { if (u) { cache[k] = u; save(); } return u || null; });
    return pendingChar[k];
  }

  return { cover, character };
})();
