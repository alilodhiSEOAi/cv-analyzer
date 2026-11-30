# Ali Lodhi | SEO & AI Automation – CV Analyzer
Static frontend (public/) + one Netlify Function (netlify/functions/analyze.js) + Groq API. No database needed.
Deploy: upload this folder to GitHub, import it in Netlify (build command empty, publish dir `public`),
add env var GROQ_API_KEY (and optionally GROQ_MODEL), then redeploy.
