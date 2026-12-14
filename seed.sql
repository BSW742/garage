-- Two invented sites, so a fresh local database has something in it and the
-- homepage gallery is not empty. Both are exactly what an agent would have
-- produced: one page written with no CSS at all, leaning on the baseline, and
-- one that brought its own design and ignores the baseline entirely.
--
-- The edit keys are deliberately in the clear here — these are demo sites on
-- your own machine. Real keys are only ever stored as the hash below.
--   totara-street-bakery : "cheese scone friday"
--   kahu-surf            : "offshore at raglan"

DELETE FROM pages;
DELETE FROM sites;

INSERT INTO sites (slug, title, description, edit_key_hash, status, built_by, created_at, updated_at)
VALUES ('totara-street-bakery', 'Totara Street Bakery', 'Sourdough, pies and a very good cheese scone. Hamilton East.', '90bf3be5b91b4e8e5aa9de6a7f12f82ebe4f7d9282f587248e1f22a590d8645c', 'live', 'claude', '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');

INSERT INTO sites (slug, title, description, edit_key_hash, status, built_by, created_at, updated_at)
VALUES ('kahu-surf', 'Kahu Surf Co', 'Hand-shaped surfboards from Raglan, Aotearoa.', 'd482b16e91af3712754ca2d848260bbe05314d0381ccd83745ce5607afd0a6f1', 'live', 'claude', '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');

INSERT INTO pages (id, site_slug, path, title, description, html, created_at, updated_at)
VALUES ('seedpage0000', 'totara-street-bakery', '/', 'Totara Street Bakery', 'Sourdough and cheese scones in Hamilton East. Open from six.',
'<h1>Totara Street Bakery</h1>
<p>Sourdough, pies, and a very good cheese scone. Open from six.</p>
<h2>Hours</h2>
<ul><li>Tue to Fri, 6am til 2pm</li><li>Saturday, 7am til noon</li><li>Closed Sun &amp; Mon</li></ul>
<h2>Where</h2>
<p>14 Totara Street, Hamilton East.</p>
<h2>Prices</h2>
<table><tr><th>Thing</th><th>Price</th></tr><tr><td>Cheese scone</td><td>$4.50</td></tr><tr><td>Mince &amp; cheese pie</td><td>$6.00</td></tr><tr><td>Sourdough loaf</td><td>$9.00</td></tr></table>',
'2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');

INSERT INTO pages (id, site_slug, path, title, description, html, created_at, updated_at)
VALUES ('seedpage0001', 'totara-street-bakery', '/about', 'About', 'Two ovens, one mixer, and a proving room that used to be a garage.',
'<h1>About</h1>
<p>Two ovens, one mixer and a proving room that used to be a garage. We have
been on Totara Street since 2019.</p>
<p>Everything is made the morning you buy it. When it is gone, it is gone —
which is why the pies run out by eleven on a Saturday.</p>',
'2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');

INSERT INTO pages (id, site_slug, path, title, description, html, created_at, updated_at)
VALUES ('seedpage0002', 'kahu-surf', '/', 'Kahu Surf Co', 'Hand-shaped surfboards from Raglan.',
'<style>
  body { background:#0d1b1e; color:#e8f1ef; max-width:none; margin:0; padding:0;
         font-family:ui-serif,Georgia,serif; }
  .hero { min-height:60vh; display:grid; place-content:center; text-align:center;
          padding:4rem 1.5rem; background:linear-gradient(160deg,#0d1b1e,#17373b 60%,#1f5a52); }
  .hero h1 { font-size:clamp(2.2rem,8vw,5rem); margin:0; letter-spacing:-.03em; font-weight:600; }
  .hero p { font-size:1.1rem; color:#8fb8b0; margin:.75rem 0 0; font-family:ui-sans-serif,system-ui; }
  main { max-width:50rem; margin:0 auto; padding:4rem 1.5rem; }
  h2 { font-size:.8rem; text-transform:uppercase; letter-spacing:.18em; color:#6fa89d;
       font-family:ui-sans-serif,system-ui; margin:3rem 0 1rem; }
  .grid { display:grid; gap:1.25rem; grid-template-columns:repeat(auto-fit,minmax(13rem,1fr)); }
  .card { border:1px solid #27444a; border-radius:10px; padding:1.25rem; background:#112528; }
  .card strong { display:block; font-size:1.4rem; margin-bottom:.2rem; }
  .card span { color:#8fb8b0; font-size:.9rem; font-family:ui-sans-serif,system-ui; }
  footer { border-top:1px solid #27444a; margin-top:3rem; padding-top:1.5rem;
           color:#6fa89d; font-size:.9rem; font-family:ui-sans-serif,system-ui; }
</style>
<div class="hero">
  <h1>Kahu Surf Co</h1>
  <p>Hand-shaped boards. Raglan, Aotearoa.</p>
</div>
<main>
  <h2>What we shape</h2>
  <div class="grid">
    <div class="card"><strong>Logs</strong><span>9''2&quot; to 9''8&quot;, glassed heavy, for the point on a small day.</span></div>
    <div class="card"><strong>Mid-lengths</strong><span>7''0&quot; eggs. The board you will actually ride most weekends.</span></div>
    <div class="card"><strong>Shortboards</strong><span>Made to your weight, not off a rack.</span></div>
  </div>
  <h2>How it works</h2>
  <p>Come in, talk about where you surf and how often. We shape it over six to
     eight weeks and ring you when the glass is cured.</p>
  <footer>12 Wainui Road, Raglan &middot; Thursday to Sunday &middot; 07 825 0000</footer>
</main>',
'2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');
