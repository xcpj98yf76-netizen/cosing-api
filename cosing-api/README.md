# cosing-api

API minimale pour récupérer les fonctions CosIng d’un ingrédient via scraping (Cheerio) avec cache mémoire.

## Endpoints
- `GET /health`
- `GET /ingredient?name=GLYCERIN`
- `POST /batch` avec body: `{ "ingredients": ["GLYCERIN", "AQUA"] }`

## Auth
Si `API_KEY` est défini, envoyer `x-api-key: <API_KEY>`.

## Variables d’environnement
- `API_KEY` (optionnel)
- `COSING_BASE_URL` (optionnel) — défaut: `https://ec.europa.eu/growth/tools-databases/cosing`
- `COSING_SEARCH_URL` (optionnel) — défaut: `${BASE}/index.cfm?fuseaction=search.simple`
- `COSING_DETAIL_URL` (optionnel) — défaut: `${BASE}/index.cfm?fuseaction=detail`

## Render
- Build command: `npm install`
- Start command: `npm start`

## Exemple
```
curl -H "x-api-key: YOUR_KEY" "https://<render-url>/ingredient?name=GLYCERIN"
```
