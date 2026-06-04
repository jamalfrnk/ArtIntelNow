# AI Operator Framework — Lead Generation Landing Page

A self-contained, mobile-first landing page that converts YouTube viewers into qualified leads for the **AI Operator Framework** artifact. Built for **ArtIntelNow** (Artificial Intelligence Now).

Single-file build: all markup, styles (Tailwind via CDN + custom tokens), and JavaScript live in `index.html`. Brand images live in `assets/`.

---

## File overview

| File | Purpose |
|------|---------|
| `index.html` | The entire landing page (HTML + inline CSS + inline JS). |
| `assets/logo.jpg` | ArtIntelNow brand mark (used in header, founder, footer, favicon). |
| `assets/system-map.png` | Real AI Operator Framework system map (artifact section). |
| `assets/customer-journey.png` | Real customer journey diagram (available for future use). |
| `serve.mjs` | Zero-dependency Node static server. Binds `0.0.0.0` and honors `PORT`. |
| `package.json` | `npm start` → runs the server. |
| `.replit` / `replit.nix` | Replit run + deployment config. |

---

## Run locally

```bash
node serve.mjs
# → http://localhost:3000
```

(or `npm start`). No `npm install` needed — there are no dependencies.

---

## Deploy on Replit

1. Create a new Repl → **Import** (upload this `landing-page` folder, or import the repo and open this folder).
2. Replit reads `.replit` and runs `node serve.mjs` automatically.
3. Click **Run** to preview, then **Deploy** (Autoscale) to publish a public URL.
4. Put that URL in your YouTube video description.

> The server serves `index.html` at `/` and static files from `assets/`. It listens on the `PORT` Replit provides (falls back to `3000` locally).

Other hosts work too — it's a static site. For **Netlify / Vercel / GitHub Pages / Cloudflare Pages**, just deploy this folder; `index.html` is the entry point (the Node server is optional there).

---

## Connect the form (go live)

The form currently **simulates success** so you can test the UX. To capture real leads:

1. Open `index.html` and find:
   ```js
   var FORM_ENDPOINT = 'FORM_ENDPOINT_HERE';
   ```
2. Replace it with your webhook URL. The form POSTs JSON, so it works with:
   - **Zapier** catch hook — `https://hooks.zapier.com/hooks/catch/.../...`
   - **Google Sheets** (Apps Script web app `doPost` → append row)
   - **Formspree** — `https://formspree.io/f/xxxx`
   - **Make.com** webhook, a **custom API route**, or any **CRM webhook**
   - **Netlify Forms** — alternatively add `netlify` + `name` attributes to the `<form>`.

That's the only change required. On success the page swaps the form for the success state.

### Lead payload (sent as JSON)

```js
{
  firstName, lastName, email,
  role, bottleneck,                 // required qualification
  company, website, phone,
  automationGoal, timeline, consent, // optional
  source: 'youtube_ai_operator_framework_video',
  submittedAt: '<ISO timestamp>'
}
```

### Before production
Remove or disable the dev console log inside the submit handler:
```js
console.log('[Lead payload]', payload); // DEV ONLY — remove in production
```

---

## SEO / social
Title, meta description, Open Graph, and Twitter Card tags are set in `<head>`.
Replace the `og:image` (currently `assets/system-map.png`) with a hosted **1200×630** share image, and update the canonical/`og:url` to your real domain when you have one.

---

## Brand & design notes
- **Palette:** deep black base with the ArtIntelNow neon gradient (gold/orange → magenta → violet → cyan). No default Tailwind blue/indigo.
- **Type:** Space Grotesk (display) + Inter (body).
- **Depth:** layered radial gradients, glass panels, data-grid texture, film grain, tinted glow shadows.
- **Motion:** transform/opacity only; respects `prefers-reduced-motion`.
- **A11y:** semantic landmarks, labeled inputs, visible focus states, skip link, keyboard-navigable form, client-side validation with inline errors.
