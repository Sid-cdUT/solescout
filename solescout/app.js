/* ── CONFIG ──────────────────────────────────────────── */
const RETAILERS = [
  'Amazon', 'Zappos', 'New Balance',
  'Foot Locker', 'Running Warehouse',
  'DSW', 'Road Runner Sports', "Dick's Sporting Goods"
];

// NOTE: This key is called from the browser via Claude.ai's API proxy.
// For self-hosting, replace with your own Anthropic API key stored
// in an environment variable and proxied via a serverless function.
// See README.md for instructions.
const API_URL = 'https://api.anthropic.com/v1/messages';

let searchHistory = [];
let currentResults = [];
let progressInterval = null;

/* ── INIT ────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  try {
    searchHistory = JSON.parse(localStorage.getItem('ss_history') || '[]');
  } catch(e) { searchHistory = []; }
});

/* ── LOGGING ─────────────────────────────────────────── */
function log(msg, type = '', delay = 0) {
  setTimeout(() => {
    const el = document.getElementById('logEl');
    el.querySelectorAll('.log-empty').forEach(e => e.remove());
    const t = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const d = document.createElement('div');
    d.className = 'log-line';
    d.innerHTML = `<span class="lt">${t}</span><span class="lm ${type}">${escHtml(msg)}</span>`;
    el.appendChild(d);
    el.scrollTop = el.scrollHeight;
  }, delay);
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

/* ── SEARCH ──────────────────────────────────────────── */
async function runSearch() {
  const email  = document.getElementById('emailInput').value.trim();
  const model  = document.getElementById('modelInput').value.trim() || 'New Balance 880';
  const gender = document.getElementById('genderInput').value;
  const size   = document.getElementById('sizeInput').value.trim() || '11';
  const width  = document.getElementById('widthInput').value;
  const color  = document.getElementById('colorInput').value.trim() || 'Any';
  const budget = document.getElementById('budgetInput').value.trim();

  const query = `${gender} ${model} Size ${size} ${width}${color && color.toLowerCase() !== 'any' ? ' ' + color : ''}${budget ? ' under ' + budget : ''}`;

  // UI → loading mode
  setBtnLoading(true);
  document.getElementById('emptyState').style.display = 'none';
  document.getElementById('resultsWrap').style.display = 'none';
  document.getElementById('emailResultsBtn').style.display = 'none';
  document.getElementById('logEl').innerHTML = '';

  const ls = document.getElementById('loadingState');
  ls.classList.add('show');
  startLoadingAnim();

  log('Starting search: ' + query, 'hi');
  log('Querying AI web search…', 'warn', 400);

  try {
    const payload = {
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1000,
      tools: [{ type: 'web_search_20250305', name: 'web_search' }],
      system: buildSystemPrompt(),
      messages: [{
        role: 'user',
        content: `Search for and find the cheapest available: ${query}. Find real current prices with direct purchase links. Strictly verify size and width availability before including any listing.`
      }]
    };

    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) throw new Error(`API error ${res.status}`);
    const data = await res.json();

    stopLoadingAnim();

    const textBlocks = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    const usedSearch = (data.content || []).some(b => b.type === 'tool_use');
    if (usedSearch) log('Web search complete ✓', 'ok');

    let results = parseJSON(textBlocks);
    if (!results.length) {
      log('Structured parse failed, extracting…', 'warn');
      results = fallbackExtract(textBlocks);
    }

    if (!results.length) {
      log('No confirmed listings found. Try adjusting specs.', 'err');
      showEmpty('No results found. Try different specs or a broader color.');
      setBtnLoading(false);
      return;
    }

    // Filter listings with unconfirmed width
    const confirmed = results.filter(r => r.widthConfirmed !== false);
    const used = confirmed.length ? confirmed : results;
    if (confirmed.length < results.length) {
      log(`Filtered ${results.length - confirmed.length} listing(s) — width unconfirmed`, 'warn', 200);
    }

    used.sort((a, b) => (a.price || 9999) - (b.price || 9999));
    currentResults = used;

    log(`Found ${used.length} listing${used.length !== 1 ? 's' : ''} ✓`, 'ok', 400);

    // Save to history
    const entry = { query, count: used.length, time: Date.now(), results: used, email: email || null };
    searchHistory.unshift(entry);
    searchHistory = searchHistory.slice(0, 20);
    try { localStorage.setItem('ss_history', JSON.stringify(searchHistory)); } catch(e) {}

    renderResults(used);

    // Auto-send email if provided
    if (email) {
      log(`Sending email to ${email}…`, 'warn', 700);
      await doSendEmail(email, query, used);
    }

  } catch (err) {
    stopLoadingAnim();
    log('Error: ' + err.message, 'err');
    showEmpty('Search failed. Check your connection and try again.');
  }

  setBtnLoading(false);
}

function buildSystemPrompt() {
  return `You are SoleScout, an expert shoe price-hunting AI agent.

Your job: search the web RIGHT NOW for exactly the shoe the user specifies and return a JSON array of real, current deals.

STRICT RULES:
1. Only include listings where the EXACT size AND width are confirmed available. If you cannot verify width availability, set widthConfirmed: false.
2. Sort results by total price ascending (cheapest first).
3. Every result must include a real, working URL to the exact product page.
4. If color is specified (not "Any"), only include that color.
5. Search these retailers: Amazon, Zappos, newbalance.com, Foot Locker, Running Warehouse, DSW, Road Runner Sports, Dick's Sporting Goods.

Return ONLY a valid JSON array — no markdown, no preamble, nothing else:
[
  {
    "retailer": "Retailer Name",
    "color": "Color name",
    "price": 119.95,
    "shippingNote": "Free shipping",
    "url": "https://exact-product-page-url",
    "inStock": true,
    "widthConfirmed": true,
    "note": "Promo info or deal note if any"
  }
]`;
}

/* ── PARSE RESULTS ───────────────────────────────────── */
function parseJSON(text) {
  try {
    const clean = text.replace(/```json|```/g, '').trim();
    const match = clean.match(/\[[\s\S]*\]/);
    if (match) return JSON.parse(match[0]);
  } catch(e) {}
  return [];
}

function fallbackExtract(text) {
  const found = [];
  RETAILERS.forEach(r => {
    const idx = text.indexOf(r);
    if (idx === -1) return;
    const snippet = text.slice(idx, idx + 300);
    const priceMatch = snippet.match(/\$(\d+(?:\.\d{2})?)/);
    const urlMatch   = snippet.match(/https?:\/\/[^\s\)\"\,\]]+/);
    if (priceMatch) {
      found.push({
        retailer: r, color: 'varies',
        price: parseFloat(priceMatch[1]),
        url: urlMatch ? urlMatch[0] : null,
        inStock: true, widthConfirmed: null,
        note: '', shippingNote: ''
      });
    }
  });
  return found.sort((a, b) => a.price - b.price);
}

/* ── RENDER RESULTS ──────────────────────────────────── */
function renderResults(results) {
  document.getElementById('loadingState').classList.remove('show');
  document.getElementById('emptyState').style.display = 'none';
  document.getElementById('resultsWrap').style.display = 'block';
  document.getElementById('emailResultsBtn').style.display = 'flex';
  document.getElementById('rhCount').textContent = `${results.length} listing${results.length !== 1 ? 's' : ''} · sorted by price`;

  const grid = document.getElementById('grid');
  grid.innerHTML = '';

  results.forEach((r, i) => {
    const isBest  = i === 0;
    const price   = r.price ? `$${Number(r.price).toFixed(2)}` : 'N/A';
    const hasUrl  = r.url && r.url.startsWith('http');

    const badge = isBest
      ? `<span class="badge b-best">Best Price</span>`
      : r.inStock
        ? `<span class="badge b-ok">In Stock</span>`
        : `<span class="badge b-oos">Check Stock</span>`;

    const widthLine = r.widthConfirmed
      ? `<span class="width-confirmed">✓ Width confirmed</span><br/>`
      : '';

    const card = document.createElement('div');
    card.className = 'card' + (isBest ? ' best' : '');
    card.style.opacity = '0';
    card.style.animation = `fi .3s ${i * 0.08}s forwards`;

    card.innerHTML = `
      <div class="card-top">
        <div class="card-retailer">${escHtml(r.retailer)}</div>
        ${badge}
      </div>
      <div class="card-price${isBest ? ' best-price' : ''}">${price}</div>
      <div class="card-meta">
        ${r.color && r.color !== 'varies' ? escHtml(r.color) + '<br/>' : ''}
        ${r.shippingNote ? escHtml(r.shippingNote) + '<br/>' : ''}
        ${widthLine}
      </div>
      ${r.note ? `<div class="card-note">${escHtml(r.note)}</div>` : ''}
      <a class="buy-link${hasUrl ? '' : ' no-link'}" href="${hasUrl ? escHtml(r.url) : '#'}" target="_blank" rel="noopener noreferrer">
        ${hasUrl ? 'Buy now →' : 'Link unavailable'}
      </a>
    `;
    grid.appendChild(card);
  });
}

function showEmpty(msg) {
  document.getElementById('loadingState').classList.remove('show');
  document.getElementById('resultsWrap').style.display = 'none';
  const e = document.getElementById('emptyState');
  e.style.display = 'flex';
  e.querySelector('.empty-s').textContent = msg;
}

/* ── LOADING ANIMATION ───────────────────────────────── */
function startLoadingAnim() {
  const chips = document.getElementById('retailerChips');
  chips.innerHTML = '';
  RETAILERS.forEach(r => {
    const c = document.createElement('span');
    c.className = 'ret-chip';
    c.textContent = r;
    c.id = 'chip-' + r.replace(/\W/g, '');
    chips.appendChild(c);
  });

  let pct = 0, ri = 0;
  document.getElementById('loadingFill').style.width = '0%';
  document.getElementById('loadingLbl').textContent = 'Searching ' + RETAILERS[0] + '…';

  progressInterval = setInterval(() => {
    pct = Math.min(pct + Math.random() * 4 + 1, 90);
    document.getElementById('loadingFill').style.width = pct + '%';
    const newRi = Math.min(Math.floor((pct / 90) * RETAILERS.length), RETAILERS.length - 1);
    if (newRi > ri) {
      const prev = document.getElementById('chip-' + RETAILERS[ri].replace(/\W/g, ''));
      if (prev) { prev.classList.remove('active'); prev.classList.add('done'); }
      ri = newRi;
      const cur = document.getElementById('chip-' + RETAILERS[ri].replace(/\W/g, ''));
      if (cur) cur.classList.add('active');
      document.getElementById('loadingLbl').textContent = 'Searching ' + RETAILERS[ri] + '…';
    }
  }, 400);
}

function stopLoadingAnim() {
  clearInterval(progressInterval);
  document.getElementById('loadingFill').style.width = '100%';
  document.getElementById('loadingLbl').textContent = 'Processing results…';
  setTimeout(() => document.getElementById('loadingState').classList.remove('show'), 300);
}

/* ── EMAIL ───────────────────────────────────────────── */
function openEmailModal() {
  document.getElementById('modalEmail').value = document.getElementById('emailInput').value;
  document.getElementById('modalBg').classList.add('open');
}
function closeEmailModal() { document.getElementById('modalBg').classList.remove('open'); }

async function sendEmail() {
  const to = document.getElementById('modalEmail').value.trim();
  if (!to || !to.includes('@')) { showToast('Enter a valid email address', true); return; }
  const btn = document.getElementById('sendBtn');
  btn.disabled = true;
  btn.textContent = 'SENDING…';

  const query = [
    document.getElementById('modelInput').value,
    document.getElementById('genderInput').value,
    'Sz' + document.getElementById('sizeInput').value,
    document.getElementById('widthInput').value
  ].join(' ');

  await doSendEmail(to, query, currentResults);
  btn.disabled = false;
  btn.textContent = 'SEND';
  closeEmailModal();
}

async function doSendEmail(to, query, results) {
  const lines = results.map((r, i) => {
    const price = r.price ? `$${Number(r.price).toFixed(2)}` : 'N/A';
    const link  = r.url && r.url.startsWith('http') ? r.url : 'N/A';
    return [
      `${i + 1}. ${r.retailer} — ${price}`,
      `   Color: ${r.color || 'varies'}`,
      r.shippingNote ? `   Shipping: ${r.shippingNote}` : '',
      r.widthConfirmed ? '   ✓ Width confirmed available' : '',
      r.note ? `   Deal: ${r.note}` : '',
      `   Buy here: ${link}`
    ].filter(Boolean).join('\n');
  }).join('\n\n');

  const emailBody = `Hi!\n\nHere are today's best deals for: ${query}\n\nResults are sorted cheapest first. Click a link to go directly to the product and buy with Apple Pay or your preferred payment.\n\n${lines}\n\n---\nSent by SoleScout — your AI shoe finder.\nhttps://solescout.vercel.app`;

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 500,
        mcp_servers: [{ type: 'url', url: 'https://gmailmcp.googleapis.com/mcp/v1', name: 'gmail-mcp' }],
        system: 'You are SoleScout email assistant. Send the email exactly as instructed using Gmail. No questions, no modifications — send immediately.',
        messages: [{
          role: 'user',
          content: `Send an email:\nTo: ${to}\nFrom name: SoleScout\nSubject: 👟 SoleScout Results — ${query}\nBody:\n${emailBody}`
        }]
      })
    });

    const d = await res.json();
    const txt = (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('').toLowerCase();
    const ok  = txt.includes('sent') || txt.includes('success') || txt.includes('email') || txt.includes('delivered');

    if (ok) {
      showToast(`✓ Results sent to ${to}`);
      log(`Email sent → ${to}`, 'ok');
    } else {
      showToast(`Attempted send to ${to} — check inbox`);
      log(`Email attempted → ${to}`, 'warn');
    }
  } catch(e) {
    showToast('Email failed: ' + e.message, true);
    log('Email error: ' + e.message, 'err');
  }
}

/* ── HISTORY ─────────────────────────────────────────── */
function openDrawer() {
  const list = document.getElementById('historyList');
  list.innerHTML = '';

  if (!searchHistory.length) {
    list.innerHTML = '<div class="hist-empty">No searches yet.</div>';
  } else {
    searchHistory.forEach(h => {
      const date = new Date(h.time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const item = document.createElement('div');
      item.className = 'hist-item';
      item.innerHTML = `
        <div class="hist-q">${escHtml(h.query)}</div>
        <div class="hist-m">${h.count} result${h.count !== 1 ? 's' : ''} · ${date}${h.email ? ' · ' + escHtml(h.email) : ''}</div>
      `;
      item.onclick = () => {
        currentResults = h.results;
        renderResults(h.results);
        closeDrawer();
      };
      list.appendChild(item);
    });
  }
  document.getElementById('drawerBg').classList.add('open');
}
function closeDrawer() { document.getElementById('drawerBg').classList.remove('open'); }

/* ── UTILS ───────────────────────────────────────────── */
function showToast(msg, isErr = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.borderColor = isErr ? 'rgba(255,77,109,0.4)' : 'rgba(61,230,142,0.4)';
  t.style.color = isErr ? 'var(--red)' : 'var(--green)';
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 4000);
}

function setBtnLoading(loading) {
  const btn  = document.getElementById('searchBtn');
  const spin = document.getElementById('spin');
  const txt  = document.getElementById('btnTxt');
  btn.disabled = loading;
  spin.style.display = loading ? 'block' : 'none';
  txt.textContent = loading ? 'SEARCHING…' : 'SEARCH';
}
