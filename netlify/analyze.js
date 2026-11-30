// Groq-powered CV analysis. The API key stays on the server (Netlify env var GROQ_API_KEY).
const MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const json = (code, body) => ({ statusCode: code, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const hits = new Map(); // best-effort rate limit per IP (resets when the function cold-starts)

const clamp = n => (Number.isFinite(+n) ? Math.max(0, Math.min(100, Math.round(+n))) : 0);
const arr = a => (Array.isArray(a) ? a.map(String).slice(0, 12) : []);

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!process.env.GROQ_API_KEY) return json(500, { error: 'GROQ_API_KEY is missing. Add it in Netlify > Environment variables, then redeploy.' });

  const ip = event.headers['x-nf-client-connection-ip'] || event.headers['x-forwarded-for'] || 'x';
  const now = Date.now(), recent = (hits.get(ip) || []).filter(t => now - t < 600000);
  if (recent.length >= 8) return json(429, { error: 'Too many analyses. Please wait a few minutes and try again.' });
  hits.set(ip, [...recent, now]);

  try {
    const b = JSON.parse(event.body || '{}');
    const cv = String(b.cv_text || '').trim().slice(0, 15000);
    const jobTitle = String(b.job_title || '').trim().slice(0, 150);
    const jobDesc = String(b.job_description || '').trim().slice(0, 6000);
    if (cv.length < 80) return json(400, { error: 'The CV text is too short or unreadable. Upload a text-based PDF/DOCX or paste your CV.' });

    const prompt = `You are a senior recruiter and ATS specialist. Analyze the CV${jobDesc ? ' against the job description' : ''}. Be honest, specific, and never invent facts that are not in the CV.
Return ONLY valid JSON with exactly these keys:
{"candidate_name": string, "overall_score": int 0-100, "ats_score": int 0-100 (ATS parse-ability and keyword coverage),
"match_score": int 0-100 or null (null when no job description),
"sections": {"formatting": int, "content": int, "impact": int, "keywords": int} (each 0-100),
"summary": string (2-3 sentences), "skills": string[], "strengths": string[], "weaknesses": string[],
"missing_keywords": string[] (from the job description, absent in the CV; empty if none),
"rewrites": [{"before": string (exact weak line from the CV), "after": string (stronger version, no fabricated numbers)}] (max 3),
"suggestions": string[] (specific, actionable, max 6)}
Job title: ${jobTitle || 'Not provided'}
Job description: ${jobDesc || 'Not provided'}
CV:
"""${cv}"""`;

    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.GROQ_API_KEY },
      body: JSON.stringify({ model: MODEL, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] })
    });
    if (!res.ok) {
      console.error('Groq error', res.status, await res.text());
      return json(502, { error: res.status === 429 ? 'The AI service is busy. Try again in a minute.' : 'AI service error (' + res.status + '). Check your Groq API key.' });
    }
    const data = await res.json();
    const r = JSON.parse(data.choices[0].message.content);
    const s = r.sections || {};
    return json(200, {
      candidate_name: String(r.candidate_name || ''), summary: String(r.summary || ''), job_title: jobTitle,
      overall_score: clamp(r.overall_score), ats_score: clamp(r.ats_score),
      match_score: jobDesc && r.match_score != null ? clamp(r.match_score) : null,
      sections: { formatting: clamp(s.formatting), content: clamp(s.content), impact: clamp(s.impact), keywords: clamp(s.keywords) },
      skills: arr(r.skills), strengths: arr(r.strengths), weaknesses: arr(r.weaknesses), missing_keywords: arr(r.missing_keywords),
      suggestions: arr(r.suggestions),
      rewrites: (Array.isArray(r.rewrites) ? r.rewrites : []).slice(0, 3).map(x => ({ before: String(x.before || ''), after: String(x.after || '') }))
    });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'Could not analyze this CV. Please try again.' });
  }
};
