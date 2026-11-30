const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const col = n => n >= 75 ? 'var(--good)' : n >= 50 ? 'var(--mid)' : 'var(--bad)';
const MAX_MB = 4;
let current = null;
$('yr').textContent = new Date().getFullYear();
if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// hero demo: one orchestrated moment
requestAnimationFrame(() => setTimeout(() => {
  $('demo-ring').style.setProperty('--p', 82);
  let n = 0; const t = setInterval(() => { $('demo-n').textContent = n; if (n++ >= 82) clearInterval(t); }, 16);
}, 250));

// file picker + drag and drop
const fileInput = $('cv'), drop = $('drop');
const showFile = f => { if (!f) return; $('drop-title').textContent = f.name; $('drop-sub').textContent = (f.size / 1024).toFixed(0) + ' KB · click to change'; };
fileInput.addEventListener('change', () => showFile(fileInput.files[0]));
['dragover', 'dragenter'].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', ev => { fileInput.files = ev.dataTransfer.files; showFile(fileInput.files[0]); });

// extract text in the browser (keeps requests small, no server parsing)
async function extractText(f) {
  const name = f.name.toLowerCase();
  if (name.endsWith('.pdf')) {
    const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
    let out = '';
    for (let i = 1; i <= Math.min(pdf.numPages, 8); i++) {
      const tc = await (await pdf.getPage(i)).getTextContent();
      out += tc.items.map(x => x.str).join(' ') + '\n';
    }
    return out;
  }
  if (name.endsWith('.docx')) return (await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() })).value;
  if (name.endsWith('.txt')) return f.text();
  throw new Error('Unsupported file type. Please upload a PDF, DOCX or TXT file.');
}

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('error'); err.hidden = true;
  const fail = m => { err.textContent = m; err.hidden = false; };
  const file = fileInput.files[0];
  if (file && file.size > MAX_MB * 1048576) return fail(`File is too large. The maximum is ${MAX_MB} MB.`);
  $('submit').disabled = true; $('loading').hidden = false; $('result').hidden = true;
  try {
    let text = file ? await extractText(file) : $('cv_text').value;
    text = text.trim();
    if (text.length < 80) throw new Error('We could not read enough text. Scanned or image-only PDFs do not work: upload a text-based file or paste your CV.');
    const res = await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cv_text: text, job_title: $('job_title').value, job_description: $('job_description').value }) });
    const data = await res.json().catch(() => ({ error: 'The server took too long. Please try again.' }));
    if (!res.ok) throw new Error(data.error || 'Analysis failed');
    data.date = new Date().toISOString(); save(data); render(data);
  } catch (ex) { fail(ex.message); }
  finally { $('submit').disabled = false; $('loading').hidden = true; }
});

const li = a => (a || []).map(x => `<li>${esc(x)}</li>`).join('');
const chips = (a, c = '') => (a || []).map(x => `<span class="chip ${c}">${esc(x)}</span>`).join('');
const ring = (n, l) => `<div class="rw"><div class="ring" style="--p:0;--c:${col(n)}" data-p="${n}"><b>${n}</b></div>${l}</div>`;
const bar = (n, l) => `<div class="bar"><div><span>${l}</span><span>${n}</span></div><i><u style="width:${n}%;background:${col(n)}"></u></i></div>`;

function render(r) {
  current = r;
  const s = r.sections || {};
  const el = $('result');
  el.innerHTML = `
    <div class="r-head">
      <div class="rings">${ring(r.overall_score, 'CV score')}${ring(r.ats_score, 'ATS score')}${r.match_score != null ? ring(r.match_score, 'Job match') : ''}</div>
      <div class="info"><h3>${esc(r.candidate_name || 'Your CV')}${r.job_title ? ' · ' + esc(r.job_title) : ''}</h3><p>${esc(r.summary)}</p></div>
    </div>
    <div class="bars">${bar(s.formatting, 'Formatting')}${bar(s.content, 'Content')}${bar(s.impact, 'Impact')}${bar(s.keywords, 'Keywords')}</div>
    <div class="r-grid">
      <div class="full"><h4>Skills found</h4><div class="chips">${chips(r.skills)}</div></div>
      <div><h4>Strengths</h4><ul>${li(r.strengths)}</ul></div>
      <div><h4>Weaknesses</h4><ul>${li(r.weaknesses)}</ul></div>
      ${(r.missing_keywords || []).length ? `<div class="full"><h4>Missing keywords</h4><div class="chips">${chips(r.missing_keywords, 'miss')}</div></div>` : ''}
      ${(r.rewrites || []).length ? `<div class="full"><h4>Stronger wording</h4><div style="display:grid;gap:12px">${r.rewrites.map(w => `<div class="rw-box"><s>${esc(w.before)}</s><p>${esc(w.after)}</p></div>`).join('')}</div></div>` : ''}
      <div class="full"><h4>How to improve</h4><ul>${li(r.suggestions)}</ul></div>
    </div>
    <div class="actions"><button class="btn" id="print">Download report (PDF)</button><button class="btn outline" id="copy">Copy summary</button></div>`;
  el.hidden = false;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  requestAnimationFrame(() => setTimeout(() => el.querySelectorAll('.ring').forEach(x => x.style.setProperty('--p', x.dataset.p)), 80));
  $('print').onclick = () => window.print();
  $('copy').onclick = async ev => {
    const t = `CV score ${r.overall_score}/100 · ATS ${r.ats_score}/100${r.match_score != null ? ' · Match ' + r.match_score + '/100' : ''}\n${r.summary}\n\nImprove:\n- ${(r.suggestions || []).join('\n- ')}`;
    try { await navigator.clipboard.writeText(t); ev.target.textContent = 'Copied'; } catch { ev.target.textContent = 'Copy failed'; }
    setTimeout(() => ev.target.textContent = 'Copy summary', 2000);
  };
}

// history stays in this browser only
const KEY = 'cv-history';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
function save(d) { try { localStorage.setItem(KEY, JSON.stringify([d, ...read()].slice(0, 8))); } catch {} history(); }
function history() {
  const h = read(); $('history-box').hidden = !h.length;
  $('history').innerHTML = h.map((x, i) => `<div class="hrow"><span><b>${esc(x.candidate_name || 'Your CV')}</b> · ${esc(x.job_title || 'No job title')} · ${x.overall_score}/100 · ${new Date(x.date).toLocaleDateString()}</span><button data-i="${i}">View</button></div>`).join('');
}
$('history').addEventListener('click', e => { const i = e.target.dataset.i; if (i != null) render(read()[i]); });
history();
