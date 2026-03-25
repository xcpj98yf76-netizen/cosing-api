const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const cors = require('cors');
const morgan = require('morgan');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(morgan('tiny'));

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || '';
const BASE = process.env.COSING_BASE_URL || 'https://ec.europa.eu/growth/tools-databases/cosing';
const SEARCH_URL = process.env.COSING_SEARCH_URL || `${BASE}/index.cfm?fuseaction=search.simple`;
const DETAIL_URL = process.env.COSING_DETAIL_URL || `${BASE}/index.cfm?fuseaction=detail`;

const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const cache = new Map(); // key -> { functions: string[], name: string, ts: number }

const LEGAL_NOTICE = 'Sauf indication contraire (par exemple, dans des déclarations spécifiques concernant les droits d’auteur), les contenus détenus par l’UE sur ce site web font l’objet d’une licence sous Creative Commons Attribution 4.0 International (CC BY 4.0). Cela signifie que la réutilisation est autorisée moyennant citation appropriée et indication de toute modification.';

function normalize(name) {
  return name.trim().toUpperCase();
}

function checkApiKey(req, res, next) {
  if (!API_KEY) return next();
  const key = req.header('x-api-key') || '';
  if (key !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/ingredient', checkApiKey, async (req, res) => {
  const name = (req.query.name || '').toString().trim();
  if (!name) return res.status(400).json({ error: 'Missing name' });

  try {
    const result = await resolveIngredient(name);
    res.json({ ...result, legal_notice: LEGAL_NOTICE });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error' });
  }
});

app.post('/batch', checkApiKey, async (req, res) => {
  const ingredients = Array.isArray(req.body.ingredients) ? req.body.ingredients : [];
  if (ingredients.length === 0) return res.status(400).json({ error: 'Missing ingredients' });

  try {
    const results = [];
    for (const name of ingredients) {
      if (!name || typeof name !== 'string') continue;
      const result = await resolveIngredient(name);
      results.push(result);
    }
    res.json({ results, legal_notice: LEGAL_NOTICE });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error' });
  }
});

async function resolveIngredient(name) {
  const key = normalize(name);
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now - cached.ts < CACHE_TTL_MS) {
    return { name: cached.name, functions: cached.functions, cached: true };
  }

  const scraped = await scrapeIngredient(name);
  const payload = {
    name: scraped.name || name,
    functions: scraped.functions || [],
    cached: false
  };
  cache.set(key, { name: payload.name, functions: payload.functions, ts: now });
  return payload;
}

async function scrapeIngredient(name) {
  const attempts = [
    { INCIName: name, search: 1 },
    { inciName: name, search: 1 },
    { keyword: name, search: 1 },
    { q: name }
  ];

  for (const params of attempts) {
    const searchHtml = await fetchHtml(SEARCH_URL, params);
    if (!searchHtml) continue;

    const detailHref = extractDetailLink(searchHtml);
    if (detailHref) {
      const detailUrl = absoluteUrl(detailHref);
      const detailHtml = await fetchHtml(detailUrl);
      if (detailHtml) {
        const parsed = parseDetail(detailHtml);
        if (parsed) return parsed;
      }
    }

    const parsedFromSearch = parseDetail(searchHtml);
    if (parsedFromSearch) return parsedFromSearch;
  }

  return { name, functions: [] };
}

function absoluteUrl(href) {
  if (href.startsWith('http')) return href;
  if (href.startsWith('/')) return `${BASE}${href}`;
  return `${BASE}/${href}`;
}

async function fetchHtml(url, params = null) {
  try {
    const response = await axios.get(url, {
      params: params || undefined,
      headers: {
        'user-agent': 'cosing-api/1.0',
        'accept': 'text/html'
      },
      timeout: 15000
    });
    return response.data;
  } catch (err) {
    return null;
  }
}

function extractDetailLink(html) {
  const $ = cheerio.load(html);
  const link = $('a[href*="fuseaction=detail"]').first().attr('href')
    || $('a[href*="fuseaction=detail_v2"]').first().attr('href');
  return link || null;
}

function parseDetail(html) {
  const $ = cheerio.load(html);

  const getValueByLabel = (label) => {
    let value = '';
    $('tr').each((_, tr) => {
      const tds = $(tr).find('td');
      if (tds.length < 2) return;
      const key = $(tds[0]).text().trim().toLowerCase();
      if (key.includes(label.toLowerCase())) {
        value = $(tds[1]).text().trim();
      }
    });
    return value;
  };

  const inciName = getValueByLabel('inci') || getValueByLabel('name');
  const functionsRaw = getValueByLabel('function') || getValueByLabel('functions');
  if (!inciName && !functionsRaw) return null;

  const functions = functionsRaw
    ? functionsRaw.split(',').map(s => s.trim()).filter(Boolean)
    : [];

  return { name: inciName || '', functions };
}

app.listen(PORT, () => {
  console.log(`cosing-api running on :${PORT}`);
});
