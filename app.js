// Biblioteca pe telefon: căutare, Cititor, Biblie și notițe peste setul de cărți din memoria browserului.
// Nimic nu pleacă de pe telefon: cărțile și notițele stau doar aici.
'use strict';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ecran = $('#ecran');
const stocare = {
  get: (k, d) => { try { const v = localStorage.getItem('bt-' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('bt-' + k, JSON.stringify(v)); } catch {} },
};

// ---------- baza de date (în lucrător) ----------
const lucrator = new Worker('db.js', { type: 'module' });
let nrCerere = 0;
const asteapta = new Map();
lucrator.onmessage = (e) => {
  const { id, r, eroare, progres, total } = e.data;
  const a = asteapta.get(id);
  if (!a) return;
  if (progres !== undefined) { a.progres && a.progres(progres, total); return; }
  asteapta.delete(id);
  eroare ? a.nu(new Error(eroare)) : a.da(r);
};
function cere(mesaj, progres) {
  return new Promise((da, nu) => { const id = ++nrCerere; asteapta.set(id, { da, nu, progres }); lucrator.postMessage({ id, ...mesaj }); });
}
const q = (sql, par) => cere({ op: 'sql', sql, par });

// ---------- referințele biblice ----------
const BIB = { alias: new Map(), carti: [], traduceri: [] };
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s.]+/g, '');
const RE_REF = /^\s*((?:[1-3]\s?)?[A-Za-zĂÂÎȘȚăâîșțŞŢşţ][A-Za-zĂÂÎȘȚăâîșțŞŢşţ. ]*?)\s*(\d{1,3})(?::(\d{1,3})(?:\s*[-–]\s*(?:(\d{1,3}):)?(\d{1,3}))?)?\s*$/;
function carteBiblica(nume) {
  const n = norm(nume);
  if (!n) return null;
  if (n === 'jud') return 6;                  // „Jud” = Judecători (ca în panou)
  return BIB.alias.has(n) ? BIB.alias.get(n) : null;
}
function parseaza(text) {
  let t = (text || '').trim().replace(/^Psalmul\b/i, 'Psalmii').replace(/(\d)[.,](\d)/, '$1:$2');
  const m = RE_REF.exec(t);
  if (!m) return null;
  const c = carteBiblica(m[1].trim());
  if (c === null || !BIB.carti[c]) return null;
  const cap = +m[2];
  let v1 = m[3] ? +m[3] : null, v2 = m[5] ? +m[5] : v1;
  if (v1 === null) return BIB.carti[c].capitole === 1 && cap > 1 ? { c, cap: 1, v1: cap, v2: cap } : { c, cap, v1: 1, v2: 999 };
  return { c, cap, v1, v2: Math.max(v1, v2 || v1) };
}
const numeRef = (r) => `${BIB.carti[r.c].ro} ${r.cap}` + (r.v1 === 1 && r.v2 >= 999 ? '' : `:${r.v1}` + (r.v2 !== r.v1 ? `-${r.v2}` : ''));
const trad = () => stocare.get('trad', BIB.traduceri[0]?.cod || 'ro');

// ---------- interogarea ----------
const STOP = new Set('si sau de la in cu pe a al ale ai un o din care ce este sunt fi lui ei lor nu se mai the of and to in a is that for on with as by be are this it or an'.split(' '));
function interogare(text, toate) {
  if (/["*()]|\b(AND|OR|NOT|NEAR)\b/.test(text)) return text;
  const cuv = (text.match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1);
  const bune = toate ? cuv : cuv.filter((w) => !STOP.has(norm(w)));
  return (bune.length ? bune : cuv).map((w) => `"${w.replace(/"/g, '')}"`).join(toate ? ' ' : ' OR ');
}
const fragment = (s) => esc(s).replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>');
function subliniaza(textHtml, cuvinte) {
  const w = (cuvinte || []).filter((x) => x.length > 2).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return w.length ? textHtml.replace(new RegExp(`(${w.join('|')})`, 'gi'), '<mark>$1</mark>') : textHtml;
}
const paragrafe = (t) => String(t || '').split(/\n+/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');

// ---------- ecranele ----------
async function ecranCauta(par) {
  const text = par.get('q') || '';
  $('#q').value = text;
  if (!text) {
    const recente = stocare.get('recente', []);
    ecran.innerHTML = `<div class="gol">Scrie ce cauți: cuvinte, o „expresie exactă” sau un text biblic (ex. <b>Evrei 12:1-3</b>).</div>` +
      (recente.length ? `<h2>Căutări recente</h2><div class="lista">${recente.map((r) => `<a href="#cauta?q=${encodeURIComponent(r)}">${esc(r)}</a>`).join('')}</div>` : '');
    return;
  }
  stocare.set('recente', [text, ...stocare.get('recente', []).filter((x) => x !== text)].slice(0, 12));
  const grup = $('#f-grup').value;
  const ref = parseaza(text);
  let html = '';
  if (ref) {
    const vers = await q('SELECT vers, text FROM biblia WHERE trad = ? AND carte = ? AND cap = ? AND vers BETWEEN ? AND ? ORDER BY vers',
      [trad(), ref.c, ref.cap, ref.v1, Math.min(ref.v2, 999)]);
    html += `<div class="card"><h1>${esc(numeRef(ref))}</h1><div class="versete notranslate">${vers.map((v) => `<p class="v"><sup>${v.vers}</sup>${esc(v.text)}</p>`).join('') || '<p class="hint">Traducerea aleasă nu are acest text.</p>'}</div>
      <a class="btn sec" href="#biblia/${ref.c}/${ref.cap}">Tot capitolul</a></div>`;
    const a = ref.cap * 1000 + ref.v1, b = ref.cap * 1000 + Math.min(ref.v2, 999);
    // ca în panou: întâi pasajele DESPRE text (titlul secțiunii), apoi cele care îl citează; cele mai înguste întâi
    const rows = await q(`SELECT p.id, p.sectiune, substr(p.text, 1, 260) AS frag, c.titlu, c.autor, c.grup,
        min(coalesce(r.sursa, 1)) AS sursa, min(r.sfarsit - r.inceput) AS lat
      FROM referinte r JOIN pasaje p ON p.id = r.pasaj JOIN carti c ON c.id = p.carte
      WHERE r.carte = ? AND r.inceput <= ? AND r.sfarsit >= ? ${grup ? 'AND c.grup = ?' : ''}
      GROUP BY p.id ORDER BY (sursa > 1), sursa, min(lat, 9000), c.titlu LIMIT 150`, [ref.c, b, a, ...(grup ? [grup] : [])]);
    const despre = rows.filter((r) => r.sursa < 2), citeaza = rows.filter((r) => r.sursa >= 2);
    html += (despre.length ? `<h2>Despre text · ${despre.length}</h2>` + lista(despre, [], 2) : '') +
      (citeaza.length ? `<h2>Îl citează · ${citeaza.length}</h2>` + lista(citeaza, [], 2) : '');
  } else {
    const fts = interogare(text, $('#f-toate').checked);
    let rows = [];
    try {
      rows = await q(`SELECT p.id, p.carte, p.sectiune, snippet(cauta, 1, char(1), char(2), '…', 30) AS frag, c.titlu, c.autor, c.grup
        FROM cauta JOIN pasaje p ON p.id = cauta.rowid JOIN carti c ON c.id = p.carte
        WHERE cauta MATCH ? ${grup ? 'AND c.grup = ?' : ''} ORDER BY bm25(cauta, 2.0, 1.0) LIMIT 300`, [fts, ...(grup ? [grup] : [])]);
    } catch (e) {
      ecran.innerHTML = `<div class="card">Nu pot căuta așa: ${esc(e.message)}. Încearcă fără ghilimele sau paranteze.</div>`;
      return;
    }
    html += `<p class="hint">${rows.length >= 300 ? 'Primele 300 de pasaje' : rows.length + ' pasaje'}, cele mai potrivite întâi (cel mult 2 din aceeași carte).</p>` + lista(rows, text.match(/[\p{L}\p{N}]+/gu), 2, true);
  }
  ecran.innerHTML = html || '<div class="gol">Nimic.</div>';
}

function lista(rows, cuvinte, perCarte, frag) {
  const pe = new Map(), alese = [];
  for (const r of rows) {
    const n = pe.get(r.titlu) || 0;
    if (n >= perCarte) continue;
    pe.set(r.titlu, n + 1);
    alese.push(r);
  }
  const qq = cuvinte && cuvinte.length ? '?q=' + encodeURIComponent(cuvinte.join(' ')) : '';
  return alese.map((r) => `<a class="card rez" href="#p/${r.id}${qq}"><div class="t">${esc(r.titlu)}</div>
    <div class="s">${esc(r.autor || '')}${r.grup ? ' · ' + esc(r.grup) : ''}${r.sectiune ? ' · ' + esc(r.sectiune) : ''}</div>
    <div class="f">${frag ? fragment(r.frag) : esc(r.frag) + '…'}</div></a>`).join('') || '<div class="gol">Nimic în setul acesta.</div>';
}

async function ecranPasaj(id, par) {
  const [p] = await q('SELECT p.*, c.titlu, c.autor, c.grup, c.limba FROM pasaje p JOIN carti c ON c.id = p.carte WHERE p.id = ?', [+id]);
  if (!p) { ecran.innerHTML = '<div class="gol">Pasajul nu e în set.</div>'; return; }
  const [ant] = await q('SELECT id FROM pasaje WHERE carte = ? AND nr < ? ORDER BY nr DESC LIMIT 1', [p.carte, p.nr]);
  const [urm] = await q('SELECT id FROM pasaje WHERE carte = ? AND nr > ? ORDER BY nr LIMIT 1', [p.carte, p.nr]);
  const cuv = (par.get('q') || '').split(/\s+/).filter(Boolean);
  const note = stocare.get('notite', []).filter((n) => n.pasaj === p.id);
  const qq = par.get('q') ? '?q=' + encodeURIComponent(par.get('q')) : '';
  ecran.innerHTML = `<div class="card cititor">
    <div class="cap-rand"><div class="cap"><a href="#carte/${p.carte}">${esc(p.titlu)}</a> · ${esc(p.autor || '')}</div>
      <div class="butoane notranslate"><button class="btn sec mic" id="asculta" title="Citește pasajul cu voce tare (vocea telefonului)">🔊 Ascultă</button>
      <button class="btn sec mic${paginaTradusa() ? ' activ' : ''}" id="tradu" title="Traduce pagina în română cu Google Translate (cere internet); a doua apăsare revine la original">${paginaTradusa() ? 'Original' : 'Traducere'}</button></div></div>
    <h1>${esc(p.sectiune || '')}</h1>
    <div class="text" id="text">${subliniaza(paragrafe(p.text), cuv)}</div>
    <div class="rand notranslate">${ant ? `<a class="btn sec" href="#p/${ant.id}${qq}">‹ Înainte</a>` : ''}${urm ? `<a class="btn sec" href="#p/${urm.id}${qq}">După ›</a>` : ''}</div>
    <p class="hint notranslate">Pasajul ${p.id}</p></div>
    <div class="card notranslate"><h2 style="margin-top:0">Notiță</h2>
      ${note.map((n) => `${n.citat ? `<div class="citat">${esc(n.citat)}</div>` : ''}<p>${esc(n.text)}</p><p class="hint">${new Date(n.timp).toLocaleString('ro')}</p>`).join('')}
      <div id="citat-ales" class="citat" style="display:none"></div>
      <textarea id="nota" placeholder="Ce reții din pasaj. Selectează un rând din text ca să-l pui ca citat."></textarea>
      <div class="rand"><button class="btn" id="salveaza">Salvează notița</button></div></div>`;
  $('#tradu').onclick = traduPagina;
  // cititorul vocal: în română dacă pagina e tradusă sau cartea e românească, altfel în engleză
  $('#asculta').onclick = () => asculta($('#asculta'), [$('#ecran h1'), ...document.querySelectorAll('#text p')], () => (paginaTradusa() || p.limba === 'ro' ? 'ro-RO' : 'en-US'));
  const reveniRe = stocare.get('ultim-pasaj') === p.id ? stocare.get('ultim-scroll', 0) : 0;
  stocare.set('ultim-pasaj', p.id); stocare.set('ultim-q', qq);
  let citat = '';
  document.onselectionchange = () => {
    const s = window.getSelection();
    if (s && s.toString().trim() && $('#text') && $('#text').contains(s.anchorNode)) {
      citat = s.toString().trim().slice(0, 600);
      $('#citat-ales').textContent = citat; $('#citat-ales').style.display = '';
    }
  };
  $('#salveaza').onclick = () => {
    const text = $('#nota').value.trim();
    if (!text && !citat) return;
    stocare.set('notite', [{ pasaj: p.id, titlu: p.titlu, autor: p.autor, sectiune: p.sectiune, citat, text, timp: Date.now() }, ...stocare.get('notite', [])]);
    ecranPasaj(id, par);
  };
  window.scrollTo(0, reveniRe);
}

// ---------- „Traducere”: ca în Cititorul de pe Mac, toată pagina în română cu Google Translate; încă o apăsare = originalul ----------
let tradusRO = false;   // starea butonului (clasa translated-ltr rămâne pe <html> și după revenirea la original)
const paginaTradusa = () => tradusRO;
function traduPagina() {
  const b = $('#tradu');
  const seteaza = (spre) => {
    const c = document.querySelector('select.goog-te-combo');
    if (!c) return false;
    c.value = spre; c.dispatchEvent(new Event('change')); tradusRO = spre === 'ro';
    if ($('#tradu')) { $('#tradu').textContent = spre === 'ro' ? 'Original' : 'Traducere'; $('#tradu').classList.toggle('activ', spre === 'ro'); }
    return true;
  };
  const spre = paginaTradusa() ? 'en' : 'ro';
  if (spre === 'en') { location.reload(); return; }   // originalul: pagina reîncărcată (din memorie, merge și fără internet)
  if (seteaza('ro')) return;
  if (!navigator.onLine) { alert('Traducerea cere internet.'); return; }
  b.disabled = true; b.textContent = 'Se traduce…';
  const gata = () => {
    let n = 0;
    const t = setInterval(() => {
      if (seteaza('ro') || ++n > 60) { clearInterval(t); if ($('#tradu')) $('#tradu').disabled = false; if (n > 60 && $('#tradu')) $('#tradu').textContent = 'Traducere'; }
    }, 150);
  };
  if (window.google && google.translate && google.translate.TranslateElement) { window.tradGoogleGata(); return gata(); }
  window.tradGoogleGata = () => {
    if (!document.getElementById('tradu-gazda')) {
      const g = document.createElement('div'); g.id = 'tradu-gazda';
      g.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden';
      document.body.append(g);
    }
    new google.translate.TranslateElement({ pageLanguage: 'en', includedLanguages: 'ro,en', autoDisplay: false }, 'tradu-gazda');
  };
  const sc = document.createElement('script');
  sc.src = 'https://translate.google.com/translate_a/element.js?cb=tradGoogleGata';
  sc.onload = gata;
  sc.onerror = () => { b.disabled = false; b.textContent = 'Traducere'; alert('Nu pot încărca Google Translate (fără internet?).'); };
  document.head.append(sc);
}

async function ecranCarte(id) {
  const [c] = await q('SELECT * FROM carti WHERE id = ?', [+id]);
  if (!c) { ecran.innerHTML = '<div class="gol">Cartea nu e în set.</div>'; return; }
  const sec = await q('SELECT id, sectiune FROM pasaje WHERE carte = ? ORDER BY nr', [+id]);
  const cuprins = [];
  for (const s of sec) if (!cuprins.length || cuprins[cuprins.length - 1].sectiune !== s.sectiune) cuprins.push(s);
  ecran.innerHTML = `<div class="rand"><a class="btn sec" href="#carti">‹ Toate cărțile</a></div><div class="card"><h1>${esc(c.titlu)}</h1><p class="hint">${esc(c.autor || '')}${c.grup ? ' · ' + esc(c.grup) : ''} · ${sec.length} pasaje</p>
    <div class="lista">${cuprins.slice(0, 800).map((s) => `<a href="#p/${s.id}">${esc(s.sectiune || 'fără titlu')}</a>`).join('')}</div></div>`;
}

async function ecranCarti() {
  const rows = await q('SELECT id, titlu, autor, grup FROM carti ORDER BY grup, titlu');
  let html = '', grup = null;
  for (const r of rows) {
    if (r.grup !== grup) { if (grup !== null) html += '</div>'; grup = r.grup; html += `<h2>${esc(grup || 'fără categorie')}</h2><div class="lista card">`; }
    html += `<a href="#carte/${r.id}"><span>${esc(r.titlu)}</span><small>${esc(r.autor || '')}</small></a>`;
  }
  ecran.innerHTML = html + (rows.length ? '</div>' : '<div class="gol">Nicio carte.</div>');
}

async function ecranBiblia(c, cap) {
  c = c === undefined ? stocare.get('bib-carte', 42) : +c;
  cap = cap === undefined ? stocare.get('bib-cap', 1) : +cap;
  stocare.set('bib-carte', c); stocare.set('bib-cap', cap);
  const vers = await q('SELECT vers, text FROM biblia WHERE trad = ? AND carte = ? AND cap = ? ORDER BY vers', [trad(), c, cap]);
  const nrCap = BIB.carti[c]?.capitole || 1;
  ecran.innerHTML = `<div class="card">
    <div class="rand"><select class="mare" id="b-carte">${BIB.carti.map((b) => `<option value="${b.idx}"${b.idx === c ? ' selected' : ''}>${esc(b.ro)}</option>`).join('')}</select>
      <select class="mare" id="b-cap">${Array.from({ length: nrCap }, (_, i) => `<option${i + 1 === cap ? ' selected' : ''}>${i + 1}</option>`).join('')}</select>
      <select class="mare" id="b-trad">${BIB.traduceri.map((t) => `<option value="${t.cod}"${t.cod === trad() ? ' selected' : ''}>${esc(t.nume)}</option>`).join('')}</select></div>
    <div class="cap-rand"><h1>${esc(BIB.carti[c]?.ro || '')} ${cap}</h1><button class="btn sec mic" id="asculta">🔊 Ascultă</button></div>
    <div class="versete notranslate">${vers.map((v) => `<p class="v"><sup>${v.vers}</sup>${esc(v.text)}</p>`).join('') || '<p class="hint">Fără text în traducerea aleasă.</p>'}</div>
    <div class="rand">${cap > 1 ? `<a class="btn sec" href="#biblia/${c}/${cap - 1}">‹ ${cap - 1}</a>` : ''}${cap < nrCap ? `<a class="btn sec" href="#biblia/${c}/${cap + 1}">${cap + 1} ›</a>` : ''}
      <a class="btn sec" href="#cauta?q=${encodeURIComponent(BIB.carti[c]?.ro + ' ' + cap)}">Ce spun cărțile</a></div></div>`;
  $('#b-carte').onchange = (e) => (location.hash = `#biblia/${e.target.value}/1`);
  $('#b-cap').onchange = (e) => (location.hash = `#biblia/${c}/${e.target.value}`);
  $('#b-trad').onchange = (e) => { stocare.set('trad', e.target.value); ecranBiblia(c, cap); };
  $('#asculta').onclick = () => asculta($('#asculta'), [...document.querySelectorAll('.versete .v')], () => (trad() === 'ro' ? 'ro-RO' : 'en-US'),
    (p) => p.textContent.replace(/^\d+/, ''));
  window.scrollTo(0, 0);
}

function ecranNotite() {
  const note = stocare.get('notite', []);
  ecran.innerHTML = `<div class="rand"><button class="btn sec" id="exporta"${note.length ? '' : ' disabled'}>Trimite notițele (fișier)</button></div>` +
    (note.map((n) => `<a class="card rez" href="#p/${n.pasaj}"><div class="t">${esc(n.titlu)}</div><div class="s">${esc(n.sectiune || '')} · ${new Date(n.timp).toLocaleDateString('ro')}</div>
      ${n.citat ? `<div class="citat">${esc(n.citat)}</div>` : ''}<div class="f">${esc(n.text)}</div></a>`).join('') || '<div class="gol">Nicio notiță încă. În Cititor, sub fiecare pasaj, scrii ce reții.</div>');
  $('#exporta').onclick = async () => {
    const f = new File([JSON.stringify({ notite: note }, null, 1)], 'notite-telefon.json', { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: 'Notițele din bibliotecă' }); return; } catch { return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  };
}

async function ecranSet() {
  const s = await cere({ op: 'stare' }).catch((e) => ({ eroare: e.message }));
  let spatiu = '';
  try { const e = await navigator.storage.estimate(); spatiu = `Folosit în browser: ${(e.usage / 1e6).toFixed(0)} MB din ${(e.quota / 1e6).toFixed(0)} MB.`; } catch {}
  ecran.innerHTML = `<div class="card"><h1>Setul de cărți</h1>
    ${s.eroare ? `<p>Browserul acesta nu poate ține setul: ${esc(s.eroare)}. Pe iPhone îți trebuie iOS 17 sau mai nou; pe Android, Chrome la zi.</p>`
      : s.are ? `<p><b>${esc(s.meta.nume)}</b>: ${esc(s.meta.carti)} cărți, făcut pe ${esc(s.meta.creat)}.</p>`
      : `<p>Încă nu ai cărți pe telefon. Pe Mac, în program, faci setul („Pentru telefon”); el apare în OneDrive, în folderul <b>Telefon</b>. Apoi îl alegi aici.</p>`}
    <div class="rand"><label class="btn">${s.are ? 'Înlocuiește setul' : 'Alege fișierul setului'}<input type="file" id="fisier" style="display:none"></label>
      ${s.are ? '<button class="btn sec" id="sterge">Șterge setul</button>' : ''}</div>
    <div id="import" style="display:none"><p id="import-t">Copiez setul în telefon…</p><div class="bara"><i id="import-b"></i></div></div>
    <p class="hint">${spatiu} Cărțile stau doar în acest browser; nu pleacă nicăieri. Pagina merge și fără internet.</p></div>
    <div class="card"><h2 style="margin-top:0">Pe ecranul telefonului</h2><p class="hint">iPhone: în Safari, butonul Partajează › „Adaugă pe ecranul principal”. Android: în Chrome, meniul ⋮ › „Adaugă pe ecranul de pornire”. Se deschide apoi ca o aplicație.</p></div>`;
  $('#fisier').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $('#import').style.display = '';
    try {
      await cere({ op: 'importa', fisier: f }, (facut, total) => {
        $('#import-b').style.width = (100 * facut / total).toFixed(1) + '%';
        $('#import-t').textContent = `Copiez setul în telefon… ${(facut / 1e6).toFixed(0)} din ${(total / 1e6).toFixed(0)} MB`;
      });
      try { await navigator.storage.persist(); } catch {}
      await incarcaBiblia();
      location.hash = '#cauta';
    } catch (err) {
      $('#import-t').textContent = 'Nu a mers: ' + err.message + ' Alege fișierul „Biblioteca-telefon-….sqlite” din folderul Telefon.';
    }
  };
  if ($('#sterge')) $('#sterge').onclick = async () => { if (confirm('Ștergi setul de cărți de pe telefon? Notițele rămân.')) { await cere({ op: 'sterge' }); ecranSet(); } };
}

// ---------- navigarea ----------
async function arata() {
  const [cale, query] = location.hash.slice(1).split('?');
  const par = new URLSearchParams(query || '');
  const [ce, a, b] = (cale || 'cauta').split('/');
  const tab = { p: 'carti', carte: 'carti' }[ce] || ce;
  document.querySelectorAll('#taburi a').forEach((x) => x.classList.toggle('activ', x.dataset.tab === tab));
  opresteAudio();
  if (ce === 'cauta' && par.get('q')) stocare.set('ultima-cautare', '#cauta?' + query);
  // Carte: înapoi la pasajul unde ai rămas (din carte apeși încă o dată = toate cărțile); Caută: la ultima căutare
  const ultim = stocare.get('ultim-pasaj');
  $('#taburi a[data-tab="carti"]').href = tab === 'carti' || !ultim ? '#carti' : `#p/${ultim}${stocare.get('ultim-q', '')}`;
  $('#taburi a[data-tab="cauta"]').href = tab === 'cauta' ? '#cauta' : stocare.get('ultima-cautare', '#cauta');
  $('#filtre').style.display = ce === 'cauta' ? '' : 'none';
  if (ce !== 'set' && ce !== 'notite' && !BIB.gata) { location.hash = '#set'; return; }
  try {
    if (ce === 'p') await ecranPasaj(a, par);
    else if (ce === 'carte') await ecranCarte(a);
    else if (ce === 'carti') await ecranCarti();
    else if (ce === 'biblia') await ecranBiblia(a, b);
    else if (ce === 'notite') ecranNotite();
    else if (ce === 'set') await ecranSet();
    else await ecranCauta(par);
  } catch (e) {
    ecran.innerHTML = `<div class="card">A apărut o eroare: ${esc(e.message)}</div>`;
  }
}

async function incarcaBiblia() {
  const s = await cere({ op: 'stare' }).catch(() => ({}));
  BIB.gata = !!s.are;
  if (!s.are) return;
  BIB.alias = new Map((await q('SELECT n, carte FROM alias')).map((r) => [r.n, r.carte]));
  BIB.carti = await q('SELECT idx, ro, en, capitole FROM carti_biblice ORDER BY idx');
  BIB.traduceri = await q('SELECT cod, nume FROM traduceri');
  const g = $('#f-grup');
  g.length = 1;
  for (const r of await q("SELECT grup, count(*) n FROM carti WHERE grup IS NOT NULL AND grup != '' GROUP BY grup ORDER BY grup")) {
    g.append(new Option(`${r.grup} (${r.n})`, r.grup));
  }
}

$('#f-cauta').onsubmit = (e) => { e.preventDefault(); $('#q').blur(); location.hash = '#cauta?q=' + encodeURIComponent($('#q').value.trim()); };
$('#f-grup').onchange = $('#f-toate').onchange = () => { if (location.hash.startsWith('#cauta')) arata(); };
window.addEventListener('hashchange', arata);
// unde ai rămas în pasaj (ca tabul Carte să te aducă în același loc)
let tScroll;
window.addEventListener('scroll', () => { clearTimeout(tScroll); tScroll = setTimeout(() => { if (location.hash.startsWith('#p/')) stocare.set('ultim-scroll', Math.round(window.scrollY)); }, 250); }, { passive: true });

// ---------- „Ascultă”: citirea cu voce tare (speechSynthesis, vocile telefonului; merge și fără internet) ----------
let AUDIO = null;
function opresteAudio() {
  if (!AUDIO) return;
  AUDIO.oprit = true; speechSynthesis.cancel();
  document.querySelectorAll('.se-citeste').forEach((x) => x.classList.remove('se-citeste'));
  if (AUDIO.buton) AUDIO.buton.textContent = '🔊 Ascultă';
  AUDIO = null;
}
function bucati(text) {   // frazele, în bucăți de cel mult ~220 de caractere (iOS taie uneori textele lungi)
  const fraze = text.replace(/\s+/g, ' ').trim().match(/[^.!?;:]+[.!?;:]*\s*/g) || [];
  const out = [];
  for (const f of fraze) {
    if (out.length && (out[out.length - 1] + f).length < 220) out[out.length - 1] += f; else out.push(f);
  }
  return out.filter((x) => x.trim());
}
function asculta(buton, elemente, limba, textul = (e) => e.textContent) {
  if (!('speechSynthesis' in window)) return alert('Browserul acesta nu poate citi cu voce.');
  if (AUDIO) return opresteAudio();
  const lb = limba();
  const voci = speechSynthesis.getVoices();
  const voce = voci.find((v) => v.lang.replace('_', '-') === lb && /premium|enhanced|natural/i.test(v.name)) ||
    voci.find((v) => v.lang.replace('_', '-') === lb) || voci.find((v) => v.lang.startsWith(lb.slice(0, 2)));
  const coada = [];
  elemente.filter(Boolean).forEach((e) => bucati(textul(e)).forEach((t) => coada.push([e, t])));
  if (!coada.length) return;
  AUDIO = { buton, oprit: false };
  buton.textContent = '■ Oprește';
  const rate = stocare.get('viteza-voce', 1);
  let i = 0;
  const urmatoarea = () => {
    if (!AUDIO || AUDIO.oprit) return;
    if (i >= coada.length) return opresteAudio();
    const [e, t] = coada[i++];
    document.querySelectorAll('.se-citeste').forEach((x) => x !== e && x.classList.remove('se-citeste'));
    if (!e.classList.contains('se-citeste')) { e.classList.add('se-citeste'); e.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    const u = new SpeechSynthesisUtterance(t);
    u.lang = lb; if (voce) u.voice = voce; u.rate = rate;
    u.onend = urmatoarea; u.onerror = (ev) => { if (ev.error !== 'interrupted' && ev.error !== 'canceled') urmatoarea(); };
    speechSynthesis.speak(u);
  };
  speechSynthesis.cancel();
  urmatoarea();
}
if ('speechSynthesis' in window) speechSynthesis.getVoices();
if ('serviceWorker' in navigator) {
  // o versiune nouă a paginii preia controlul: pagina se reîncarcă o dată, ca să se vadă îndată
  const aveaControl = !!navigator.serviceWorker.controller;
  let reincarcat = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (aveaControl && !reincarcat) { reincarcat = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
}
incarcaBiblia().then(arata);
