import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';

const dist = '/home/claude/podcast-lane/dist';
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const jsFile = fs.readdirSync(path.join(dist, 'assets')).find((f) => f.endsWith('.js'));
const bundle = fs.readFileSync(path.join(dist, 'assets', jsFile), 'utf8');

async function boot(route) {
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', (e) => errors.push(e.message));
  const dom = new JSDOM(html.replace(/<script type="module"[^>]*><\/script>/, ''), {
    url: `https://www.thepodcastlane.com${route}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: vc,
  });
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  dom.window.scrollTo = () => {};
  dom.window.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  const s = dom.window.document.createElement('script');
  s.textContent = bundle;
  dom.window.document.body.appendChild(s);
  await new Promise((r) => setTimeout(r, 300));
  return { dom, doc: dom.window.document, win: dom.window, errors };
}

const tick = () => new Promise((r) => setTimeout(r, 120));

/** body.textContent includes the injected bundle <script>; strip scripts first. */
const visibleText = (doc) => {
  const clone = doc.body.cloneNode(true);
  clone.querySelectorAll('script').forEach((el) => el.remove());
  return clone.textContent;
};
const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`);
};

// ---- Episodes: search, filter, reset, load more --------------------------
{
  const { doc, win } = await boot('/episodes');
  const count = () => doc.querySelectorAll('article.episode-entry').length;
  const status = () => doc.querySelector('.results-count')?.textContent ?? '';

  check('Episodes: paginates to 9 on load', count() === 9, `${count()} shown`);
  check('Episodes: no count shown before filtering', status() === '');

  // Controls must render after the library in DOM order
  const listEl = doc.querySelector('article.episode-entry');
  const filtersEl = doc.querySelector('.filters');
  const after = listEl.compareDocumentPosition(filtersEl) & 4;
  check('Episodes: filters sit below the library', Boolean(after));
  const subscribe = [...doc.querySelectorAll('.eyebrow')]
    .find((e) => e.textContent.trim() === 'Subscribe or follow');
  check('Episodes: filters sit above Subscribe',
    Boolean(filtersEl.compareDocumentPosition(subscribe) & 4));
  check('Episodes: trailer section removed',
    !/10 in 10 trailer/.test(visibleText(doc)));
  check('Episodes: "Link to this episode" removed',
    !/Link to this episode/.test(visibleText(doc)));

  const loadMore = [...doc.querySelectorAll('button')].find((b) => /Load more/.test(b.textContent));
  loadMore.dispatchEvent(new win.Event('click', { bubbles: true }));
  await tick();
  check('Episodes: Load more adds a page', count() === 18, `${count()} shown`);

  const search = doc.querySelector('#episode-search');
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set;
  setter.call(search, 'dementia-free-nonsense-term');
  search.dispatchEvent(new win.Event('input', { bubbles: true }));
  await tick();
  check('Episodes: empty state on no match', Boolean(doc.querySelector('.empty')));

  const clear = [...doc.querySelectorAll('button')].find((b) => /Clear filters/.test(b.textContent));
  clear.dispatchEvent(new win.Event('click', { bubbles: true }));
  await tick();
  check('Episodes: reset restores results', count() === 9 && !doc.querySelector('.empty'), `${count()} shown`);

  setter.call(search, 'peptide');
  search.dispatchEvent(new win.Event('input', { bubbles: true }));
  await tick();
  check('Episodes: keyword search narrows', count() > 0 && count() < 49 && /of 49/.test(status()), status());
  check('Episodes: intro drops the episode count',
    !/49 episodes of real stories/.test(visibleText(doc)));

  const guestOpts = doc.querySelectorAll('#episode-guest option').length;
  check('Episodes: guest filter is populated from real data', guestOpts === 42, `${guestOpts - 1} unique guests + "All"`);
}

// ---- Home: structure, hero video, deletions -------------------------------
{
  const { doc, win } = await boot('/');
  const text = visibleText(doc);
  const eyebrows = [...doc.querySelectorAll('.eyebrow')].map((e) => e.textContent.trim());

  const expected = ['The Podcast Lane: 10 in 10', 'Featured episodes', 'New here',
                    'Meet the founder', 'Highlights', 'Get started'];
  check('Home: sections in the specified order',
    JSON.stringify(eyebrows) === JSON.stringify(expected), eyebrows.join(' > '));

  // Deletions
  check('Home: packages section removed',
    !/Built to fit where your|Content Podcast Package|Mini Visibility/i.test(text));
  check('Home: six-step process removed',
    !/How it works|A podcast is a production line/i.test(text));
  check('Home: old copy-led opening removed',
    !/Podcasting, simplified/i.test(text));
  check('Home: no leftover card-grid episodes',
    doc.querySelectorAll('.episode-card').length === 0);
  check('Home: no founder image or empty image column',
    doc.querySelectorAll('main img').length ===
      doc.querySelectorAll('main .embed img').length,
    `${doc.querySelectorAll('main img').length} imgs, all video posters`);

  // Hero
  const order = ['.hero__copy', '.hero__video', '.hero__actions', '.platforms--bar']
    .map((sel) => doc.querySelector(sel));
  check('Home: hero order is copy, video, buttons, then platform bar',
    order.every(Boolean) &&
    order.slice(0, -1).every((el, i) => Boolean(el.compareDocumentPosition(order[i + 1]) & 4)));
  check('Home: platform bar order is Apple, Spotify, Instagram, YouTube',
    [...doc.querySelectorAll('.platforms--bar .platform__label span:last-child')]
      .map((e) => e.textContent.trim()).join(', ') ===
      'Apple Podcasts, Spotify, Instagram, YouTube');
  check('Home: exactly one h1, and it is the hero headline',
    doc.querySelectorAll('h1').length === 1 &&
    doc.querySelector('h1').textContent.trim() === 'Ten Stories. Ten Voices. One Season.');
  check('Home: business positioning line retained',
    /launch, produce, and grow their own podcasts/.test(text));
  check('Home: hero CTAs route correctly',
    [...doc.querySelectorAll('.hero__actions a')].map((a) => a.getAttribute('href')).join() ===
      '/episodes,/become-a-guest#application');

  // Platform bar
  const bar = doc.querySelector('.platforms--bar');
  const barLinks = [...bar.querySelectorAll('a')];
  check('Home: platform bar has all four platforms', barLinks.length === 4);
  check('Home: Instagram points at the confirmed URL',
    barLinks.some((a) => a.getAttribute('href') === 'https://www.instagram.com/podcast_lane/'));
  check('Home: platform links open safely with labels',
    barLinks.every((a) => /noopener/.test(a.getAttribute('rel') || '') &&
                          a.getAttribute('aria-label')));
  check('Home: only one platform component on the page',
    doc.querySelectorAll('.platforms').length === 1);

  // Featured episodes
  const rows = [...doc.querySelectorAll('.episode-row')];
  check('Home: four episodes, all as rows', rows.length === 4, `${rows.length} rows`);
  check('Home: first row is the featured one',
    rows[0].classList.contains('episode-row--featured') &&
    !rows.slice(1).some((r) => r.classList.contains('episode-row--featured')));
  check('Home: every row is video then text',
    rows.every((r) => Boolean(r.querySelector('.embed')
      .compareDocumentPosition(r.querySelector('.episode-row__body')) & 4)));
  check('Home: every row has a Watch on YouTube action',
    rows.every((r) => /Watch on YouTube/.test(r.textContent)) &&
    rows.every((r) => r.querySelector('a[href*="youtu"]')));
  check('Home: every row shows title, date and show notes',
    rows.every((r) => r.querySelector('.episode-row__title')?.textContent.trim() &&
                      r.querySelector('.meta')?.textContent.trim() &&
                      r.querySelector('.shownotes')?.textContent.trim()));
  check('Home: long notes are clamped with a read-more control',
    rows.every((r) => {
      const notes = r.querySelector('.shownotes');
      const btn = r.querySelector('.disclosure');
      return notes.textContent.length <= 600
        ? !btn
        : notes.classList.contains('shownotes--clamped') &&
          btn?.textContent.trim() === 'Read the full show notes';
    }));
  check('Home: View All Episodes action present',
    /View All Episodes/.test(text));
  check('Home: episode links all point at YouTube',
    [...doc.querySelectorAll('a[href*="youtu"]')].length >= 4);

  // Duplicate video, two independent instances
  const embeds = [...doc.querySelectorAll('.embed__button')];
  const trailerPosters = embeds.filter((b) =>
    /wYO6uKxuQkM/.test(b.querySelector('img')?.getAttribute('src') || ''));
  check('Home: the trailer appears exactly twice (hero + New Here)',
    trailerPosters.length === 2, `${trailerPosters.length} trailer instances of ${embeds.length} facades`);
  check('Home: no iframes before interaction', doc.querySelectorAll('iframe').length === 0);

  embeds[0].dispatchEvent(new win.Event('click', { bubbles: true }));
  await tick();
  check('Home: playing the hero loads exactly one iframe',
    doc.querySelectorAll('iframe').length === 1);
  check('Home: the New Here instance is unaffected',
    doc.querySelectorAll('.embed__button').length === 5);

  const newHereEmbed = [...doc.querySelectorAll('.embed__button')].pop();
  newHereEmbed.dispatchEvent(new win.Event('click', { bubbles: true }));
  await tick();
  check('Home: both instances can play independently',
    doc.querySelectorAll('iframe').length === 2);
  check('Home: both iframes carry accessible titles',
    [...doc.querySelectorAll('iframe')].every((f) => f.title));

  const firstDisclosure = doc.querySelector('.episode-row .disclosure');
  check('Home: read-more starts collapsed',
    firstDisclosure.getAttribute('aria-expanded') === 'false');
  firstDisclosure.dispatchEvent(new win.Event('click', { bubbles: true }));
  await tick();
  check('Home: read-more expands the notes it controls',
    firstDisclosure.getAttribute('aria-expanded') === 'true' &&
    !doc.querySelector('.episode-row .shownotes').classList.contains('shownotes--clamped') &&
    firstDisclosure.textContent.trim() === 'Show less');
  check('Home: expanding one row leaves the others collapsed',
    [...doc.querySelectorAll('.episode-row .shownotes--clamped')].length ===
      rows.length - 1);

  // New Here CTA + final CTA
  check('Home: New Here has the apply CTA',
    /Join Us for the Next 10 in 10/.test(text) && /Apply Here/.test(text));
  check('Home: final CTA present with both routes',
    /Ready to Share Your Voice/.test(text) &&
    [...doc.querySelectorAll('a[href="/become-a-guest#application"]')].length >= 3);
  // The rule covers authored copy. Episode show notes are verbatim YouTube
  // descriptions and must not be rewritten, so they are excluded.
  const authored = (() => {
    const clone = doc.body.cloneNode(true);
    clone.querySelectorAll('script, .shownotes').forEach((el) => el.remove());
    return clone.textContent;
  })();
  check('Home: no em dashes in authored homepage copy', !authored.includes('\u2014'));
}

// ---- Navigation ----------------------------------------------------------
{
  const { doc } = await boot('/');
  const links = [...doc.querySelectorAll('.nav__list .nav__link')].map((a) => a.textContent.trim());
  check('Nav: five plain links, guest and sponsor consolidated',
    JSON.stringify(links) === JSON.stringify(['Home', 'Episodes', 'Resources',
                                              'Become a Guest', 'Featured Podcasts']),
    links.join(' - '));
  check('Nav: no separate Sponsor item', !links.some((l) => /sponsor/i.test(l)));
  const cta = doc.querySelector('.nav__list .btn--primary');
  check('Nav: Work With Us is the red CTA, last', cta?.textContent.trim() === 'Work With Us');
  check('Nav: "Start Your Podcast" gone', !/Start Your Podcast/.test(visibleText(doc)));
  check('Footer: Instagram added to the shared footer',
    Boolean(doc.querySelector('.footer a[href="https://www.instagram.com/podcast_lane/"]')));
  check('Nav: no separate Contact item',
    !links.some((l) => /contact/i.test(l)));
}

// ---- Mobile menu ---------------------------------------------------------
{
  const { doc, win } = await boot('/');
  const toggle = doc.querySelector('.menu-toggle');
  check('Header: toggle starts collapsed', toggle.getAttribute('aria-expanded') === 'false');
  toggle.dispatchEvent(new win.Event('click', { bubbles: true }));
  await tick();
  const drawer = doc.querySelector('.drawer');
  check('Header: drawer opens as a modal dialog',
    Boolean(drawer) && drawer.getAttribute('aria-modal') === 'true');
  check('Header: body scroll locked while open', win.document.body.style.overflow === 'hidden');
  const esc = new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
  doc.dispatchEvent(esc);
  await tick();
  check('Header: Escape closes drawer', !doc.querySelector('.drawer'));
  check('Header: body scroll restored', win.document.body.style.overflow !== 'hidden');

  toggle.dispatchEvent(new win.Event('click', { bubbles: true }));
  await tick();
  const drawerLinks = [...doc.querySelectorAll('.drawer__link')].map((a) => a.textContent.trim());
  const drawerCta = doc.querySelector('.drawer__cta .btn--primary');
  check('Drawer: mirrors the five plain links', drawerLinks.length === 5, drawerLinks.join(' - '));
  check('Drawer: Work With Us is the red CTA', drawerCta?.textContent.trim() === 'Work With Us');
}

// ---- Work With Us --------------------------------------------------------
{
  const { doc, win } = await boot('/work-with-us');
  const text = visibleText(doc);

  check('WWU: hero heading and eyebrow',
    doc.querySelector('h1')?.textContent.trim() === 'Ready to Work With Us?' &&
    doc.querySelectorAll('h1').length === 1);
  check('WWU: primary CTA targets #inquiry and is the stronger action',
    doc.querySelector('.work-hero .btn--primary')?.getAttribute('href') === '#inquiry');

  // Section order, only sections with verified sources
  const ids = [...doc.querySelectorAll('main section')].map((el) => el.id).filter(Boolean);
  check('WWU: inquiry anchor present and offset for the sticky header',
    ids.includes('inquiry') &&
    doc.getElementById('inquiry').classList.contains('anchor-target'));

  // Form
  const form = doc.querySelector('#inquiry form');
  const names = [...form.querySelectorAll('input, textarea, select')]
    .map((el) => el.name).filter((n) => n && n !== 'form-name' && n !== 'bot-field');
  check('WWU: inquiry form fields',
    ['name', 'email', 'phone', 'business', 'website', 'service', 'details', 'timeline', 'consent']
      .every((f) => names.includes(f)), names.join(', '));
  check('WWU: no budget field (not supported by the source)',
    !names.some((n) => /budget|price|amount/i.test(n)));
  check('WWU: distinct Netlify form name, separate from guest and sponsor',
    form.querySelector('[name="form-name"]').value === 'work-with-us-inquiry');
  check('WWU: submit label is specific',
    form.querySelector('button[type=submit]').textContent.trim() === 'Submit Your Inquiry');
  check('WWU: consent starts unchecked',
    form.querySelector('[name="consent"]').checked === false);
  check('WWU: service options come from the approved package list',
    [...form.querySelectorAll('[name="service"] option')].length === 8);
  check('WWU: honeypot preserved', Boolean(form.querySelector('[name="bot-field"]')));

  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  check('WWU: blocks empty submit and flags fields',
    Boolean(doc.querySelector('#inquiry [role="alert"]')) &&
    doc.querySelectorAll('#inquiry [aria-invalid="true"]').length >= 5);
  check('WWU: focus moves to the first invalid field',
    doc.activeElement?.getAttribute('name') === 'name');

  // Gated sections must not render without verified sources
  check('WWU: no Calendly section without a verified URL',
    !doc.querySelector('#book') && !doc.querySelector('.calendly') &&
    !/calendly/i.test(doc.body.innerHTML));
  check('WWU: no payment section, no disabled Pay button, no empty wrapper',
    !/pay now|deposit|checkout/i.test(text) && !doc.querySelector('.payment'));
  check('WWU: no Learn More link without a real destination',
    !/Learn more first/i.test(text));
  // As Seen On, now supplied
  const asSeen = doc.querySelector('.as-seen-on img');
  check('WWU: As Seen On graphic is present, undistorted and sized',
    asSeen?.getAttribute('src') === '/as-seen-on.png' &&
    asSeen.getAttribute('width') === '1440' && asSeen.getAttribute('height') === '492');
  check('WWU: As Seen On alt text names the outlets, heading not duplicated',
    /azcentral/i.test(asSeen.getAttribute('alt') || '') &&
    doc.querySelector('#as-seen-on')?.classList.contains('visually-hidden'));
  check('WWU: no invented links or claims on the media logos',
    !doc.querySelector('.as-seen-on a') &&
    !/endorse|featured in \d|award/i.test(text));

  // Velvet Table artwork, now supplied
  const velvet = doc.querySelector('.velvet__art');
  check('WWU: Velvet Table artwork present with portrait dimensions reserved',
    velvet?.getAttribute('src') === '/velvet-table.jpg' &&
    velvet.getAttribute('width') === '972' && velvet.getAttribute('height') === '1280');
  check('WWU: Velvet artwork alt text carries the details',
    /8 to 10 women/i.test(velvet.getAttribute('alt') || ''));
  check('WWU: artwork appears after the process section',
    Boolean(doc.querySelector('.steps')
      .compareDocumentPosition(doc.querySelector('.as-seen-on')) & 4) &&
    Boolean(doc.querySelector('.as-seen-on')
      .compareDocumentPosition(doc.querySelector('.velvet')) & 4));
  check('WWU: every image has src, dimensions and alt',
    [...doc.querySelectorAll('main img')].every((i) =>
      i.getAttribute('src') && i.getAttribute('width') && i.getAttribute('height') &&
      i.getAttribute('alt') !== null));

  // Velvet Table: text and phone are confirmed even though art is pending
  check('WWU: Velvet Table named correctly, never "Velvet Rope"',
    /The Velvet Table/.test(text) && !/velvet rope/i.test(text) &&
    !/velvet rope/i.test(doc.querySelector('.velvet__art').getAttribute('alt')));
  check('WWU: Velvet Table details match the supplied copy',
    /8 to 10 women/.test(text) && /three-course meal/.test(text));
  const tel = doc.querySelector('a[href^="tel:"]');
  check('WWU: telephone action uses the confirmed number',
    tel?.getAttribute('href') === 'tel:+16022283316' &&
    /602\.228\.3316/.test(tel.textContent) &&
    Boolean(tel.getAttribute('aria-label')));

  // Process contains no invented promises
  check('WWU: process makes no invented time or outcome promises',
    !/within \d+ (hours|days)|guarantee|guaranteed|\d+% deposit/i.test(text));

  // Final CTA
  const finals = [...doc.querySelectorAll('a[href="#inquiry"]')];
  check('WWU: final CTA returns to the inquiry form', finals.length >= 2);
  check('WWU: no competing guest, sponsor or payment CTA',
    !doc.querySelector('main a[href*="become-a-guest"]'));
  check('WWU: no em dashes in authored copy', !text.includes('\u2014'));
}

// ---- Contact route redirects ---------------------------------------------
{
  const { doc } = await boot('/contact');
  check('/contact redirects to Work With Us',
    doc.querySelector('h1')?.textContent.trim() === 'Ready to Work With Us?',
    doc.querySelector('h1')?.textContent.trim());
  const toml = (await import('node:fs')).readFileSync('netlify.toml', 'utf8');
  check('Netlify 301s /contact at the server',
    /from = "\/contact"[\s\S]*?status = 301/.test(toml));
  check('no redirect loop from the new route',
    !/from = "\/work-with-us"/.test(toml));
}

// ---- Resources -----------------------------------------------------------
{
  const { doc } = await boot('/resources');
  const text = visibleText(doc);
  const eyebrows = [...doc.querySelectorAll('.eyebrow')].map((e) => e.textContent.trim());
  check('Resources: book modules present',
    ['Who it is for', 'Inside the book', 'About the author'].every((e) => eyebrows.includes(e)),
    eyebrows.slice(0, 4).join(' > '));
  check('Resources: session modules present',
    ['Next session', 'Program preview', 'Recordings'].every((e) => eyebrows.includes(e)));
  check('Resources: shows 3 real related episodes',
    doc.querySelectorAll('.episode-card').length === 3);
  check('Resources: every unreleased item is labeled',
    doc.querySelectorAll('.chip').length >= 8, `${doc.querySelectorAll('.chip').length} status labels`);
  // Look for real purchase affordances, not the words used to deny them
  const actions = [...doc.querySelectorAll('a.btn, button, a.textlink')]
    .map((el) => el.textContent.trim());
  check('Resources: no purchase action anywhere',
    !actions.some((a) => /^(buy|preorder|pre-order|order|purchase|add to cart|checkout)/i.test(a)),
    actions.join(' | '));
  check('Resources: no price figure shown', !/[$\u00a3\u20ac]\s?\d/.test(text));
  check('Resources: no invented book title or ISBN',
    /Working title to be confirmed/.test(text) && !/ISBN/i.test(text));
  check('Resources: no invented dates or presenters',
    !/No session scheduled yet/.test(text) === false && !/presented by/i.test(text));
  check('Resources: no Walks With Mom content',
    !/Walks With Mom|Karren|Amada|caregiving|Gen X|Baby Boomer|aging/i.test(text));
}

// ---- Featured Clients ----------------------------------------------------
{
  const { doc } = await boot('/featured-clients');
  check('Clients: page and nav use the Featured Podcasts name',
    doc.querySelector('h1')?.textContent.trim() === 'Featured Podcasts' &&
    doc.title.startsWith('Featured Podcasts') &&
    Boolean([...doc.querySelectorAll('.nav__link')]
      .find((a) => a.textContent.trim() === 'Featured Podcasts')));
  check('Clients: no "Featured Clients" label remains in the chrome',
    ![...doc.querySelectorAll('.nav__link, .footer a, h1')]
      .some((el) => /Featured Clients/i.test(el.textContent)));
  const cards = [...doc.querySelectorAll('.client')];
  const names = cards.map((c) => c.querySelector('.client__name').textContent.trim());

  check('Clients: all nine render', cards.length === 9, `${cards.length} cards`);
  check('Clients: order matches the supplied list',
    names[0] === 'Walks with Mom' && names[8] === 'The Soul Friend Podcast',
    `${names[0]} ... ${names[8]}`);

  const wwm = cards[0];
  check('Clients: name links to the channel',
    wwm.querySelector('.client__name a')?.getAttribute('href') === 'https://www.youtube.com/@walkswithmom');
  check('Clients: external links open safely',
    cards.every((c) => [...c.querySelectorAll('a[target="_blank"]')]
      .every((a) => /noopener/.test(a.getAttribute('rel') || ''))));

  const linkText = (i) => [...cards[i].querySelectorAll('.client__links a')].map((a) => a.textContent.trim());
  check('Clients: full entry shows all three platforms',
    JSON.stringify(linkText(0)) === JSON.stringify(['YouTube', 'Apple Podcasts', 'Spotify']),
    linkText(0).join(', '));
  check('Clients: newly supplied Spotify links now render',
    linkText(3).includes('Spotify') && linkText(4).includes('Spotify'),
    `${linkText(3).join(', ')} | ${linkText(4).join(', ')}`);
  check('Clients: Behind the Thread now shows Spotify', linkText(5).includes('Spotify'));
  check('Clients: Soul Friend Spotify is labelled as an episode',
    JSON.stringify(linkText(8)) === JSON.stringify(['YouTube', 'Spotify episode']),
    linkText(8).join(', '));
  check('Clients: episode link does not claim to open the show',
    /Listen to an episode of The Soul Friend Podcast on Spotify/.test(
      cards[8].querySelector('a[href*="spotify"]')?.getAttribute('aria-label') || ''));
  check('Clients: Spotify URLs are not hardcoded in the card component',
    !(await import('node:fs')).readFileSync('src/components/ClientCard.jsx', 'utf8')
      .includes('open.spotify.com'));

  // Explanatory row and closing CTA removed; page ends at the grid
  const clientsText = visibleText(doc);
  check('Clients: "Why this page exists" row fully removed',
    !/Why this page exists|A client list is usually a wall of logos/i.test(clientsText) &&
    !doc.querySelector('main .lane'));
  check('Clients: no replacement explanatory or CTA section',
    !/Your turn|Every one of these started/i.test(clientsText));
  check('Clients: page order is intro then grid, nothing after',
    doc.querySelectorAll('main > section').length === 1 &&
    doc.querySelector('main > div:last-of-type')?.classList.contains('featured-clients__list'));
  check('Clients: no empty leftover container',
    ![...doc.querySelectorAll('main section, main div')]
      .some((el) => el.children.length === 0 && !el.textContent.trim() &&
                    !el.classList.contains('embed')));

  check('Clients: Dr Micol has no description paragraph',
    !cards[7].querySelector('.client__description'));
  check('Clients: descriptions render where supplied',
    cards.filter((c) => c.querySelector('.client__description')).length === 7);

  // clients-live.js is empty until a real build runs, so this is the fallback path
  check('Clients: falls back to a monogram with no live data',
    doc.querySelectorAll('.client__avatar--fallback').length === 9);
  check('Clients: omits the embed when no episode is known',
    doc.querySelectorAll('.client__latest').length === 0);
  check('Clients: page still reads as complete without live data',
    names.every((n) => n.length > 0));
}

// ---- Episodes: Listen and Follow + guest CTA -----------------------------
{
  const { doc } = await boot('/episodes');
  const text = visibleText(doc);

  check('Episodes: "Listen and Follow" heading present',
    Boolean([...doc.querySelectorAll('h2')].find((h) => h.textContent.trim() === 'Listen and Follow')));

  const bar = doc.querySelector('.platforms');
  const labels = [...bar.querySelectorAll('.platform__label')]
    .map((l) => [...l.querySelectorAll('span')].map((s2) => s2.textContent.trim()));
  check('Episodes: all four platforms listed',
    labels.map((l) => l[1]).join(', ') === 'Apple Podcasts, Spotify, Instagram, YouTube',
    labels.map((l) => l[1]).join(', '));
  check('Episodes: Subscribe used for podcast and YouTube destinations',
    labels.filter((l) => l[0] === 'Subscribe on').length === 3);
  check('Episodes: Follow used for Instagram',
    labels.find((l) => l[1] === 'Instagram')?.[0] === 'Follow on');
  check('Episodes: Instagram URL is the confirmed one',
    Boolean(bar.querySelector('a[href="https://www.instagram.com/podcast_lane/"]')));
  check('Episodes: platform links open safely with accessible labels',
    [...bar.querySelectorAll('a')].every((a) =>
      /noopener/.test(a.getAttribute('rel') || '') && a.getAttribute('aria-label')));
  check('Episodes: only one platform component on the page',
    doc.querySelectorAll('.platforms').length === 1);

  // Guest CTA
  const joinHeading = [...doc.querySelectorAll('h2')]
    .find((h) => h.textContent.trim() === 'Join Us for the Next 10 in 10');
  check('Episodes: join heading is set to stay on one line',
    joinHeading?.classList.contains('h2--one-line') &&
    !joinHeading.getAttribute('style')?.includes('max-width'));
  check('Episodes: guest application section present',
    /Share your story/i.test(text) && /Join Us for the Next 10 in 10/.test(text) &&
    /Bring your experience, perspective and expertise/.test(text));
  const apply = [...doc.querySelectorAll('a')].filter((a) => a.textContent.trim() === 'Apply Here');
  check('Episodes: exactly one Apply Here button',
    apply.length === 1 && apply[0].classList.contains('btn--primary'));
  check('Episodes: Apply Here uses the requested destination',
    apply[0].getAttribute('href') === '/become-a-guest#application');
  check('Episodes: no second application form embedded',
    doc.querySelectorAll('form.form').length === 0);
  check('Episodes: platform section precedes the guest CTA',
    Boolean(bar.compareDocumentPosition(apply[0]) & 4));
  check('Episodes: no Calendly, payment or sponsorship section',
    !/calendly|payment|checkout/i.test(text) &&
    !doc.querySelector('#sponsorship, #sponsor-inquiry'));
}

// ---- Combined Become a Guest page ----------------------------------------
{
  const { doc, win } = await boot('/become-a-guest');
  const text = visibleText(doc);

  // Section order
  const ids = [...doc.querySelectorAll('main section')].map((el) => el.id).filter(Boolean);
  check('Guest page: sections in the required order',
    JSON.stringify(ids) === JSON.stringify(['application', 'sponsorship', 'sponsor-inquiry']),
    ids.join(' > '));
  check('Guest page: exactly one h1, guest focused',
    doc.querySelectorAll('h1').length === 1 &&
    doc.querySelector('h1').textContent.trim() === 'Bring a conversation worth having');

  // Anchors clear the sticky header
  check('Guest page: anchor targets have scroll offset',
    ['application', 'sponsorship', 'sponsor-inquiry']
      .every((id) => doc.getElementById(id)?.classList.contains('anchor-target')));

  // Intro
  const applyCta = [...doc.querySelectorAll('a')]
    .find((a) => a.textContent.trim() === 'Apply to Be a Guest');
  check('Guest page: intro CTA targets #application',
    applyCta?.getAttribute('href') === '#application' &&
    applyCta.classList.contains('btn--primary'));
  check('Guest page: intro is text-led with no image placeholder',
    doc.querySelectorAll('.guest-intro img').length === 0 &&
    !doc.querySelector('.guest-intro__grid'));
  check('Guest page: no broken external images anywhere on the page',
    doc.querySelectorAll('main img').length === 0);

  // Qualifications
  check('Guest page: qualification points present',
    doc.querySelectorAll('.grid .card').length === 6);
  check('Guest page: states there is no follower or revenue threshold',
    /no follower count or revenue threshold/i.test(text));
  check('Guest page: no invented thresholds imposed',
    !/must have|minimum of|at least \d|required audience/i.test(text));
  check('Guest page: selection is not guaranteed',
    /does not guarantee selection/i.test(text));

  // Guest application fields
  const guestForm = doc.querySelector('#application form');
  const names = [...guestForm.querySelectorAll('input, textarea, select')]
    .map((el) => el.name).filter((n) => n && n !== 'form-name' && n !== 'bot-field');
  check('Guest form: all nine required areas present',
    ['name', 'email', 'phone', 'business', 'topics', 'links', 'background', 'motivation', 'consent']
      .every((f) => names.includes(f)), names.join(', '));
  check('Guest form: background and motivation are separate fields',
    names.includes('background') && names.includes('motivation') &&
    guestForm.querySelector('[name="background"]').tagName === 'TEXTAREA' &&
    guestForm.querySelector('[name="motivation"]').tagName === 'TEXTAREA');
  check('Guest form: consent starts unchecked',
    guestForm.querySelector('[name="consent"]').checked === false);
  check('Guest form: every field has a real label, not a placeholder',
    [...guestForm.querySelectorAll('input:not([type=hidden]):not([name=bot-field]), textarea')]
      .every((el) => Boolean(doc.querySelector(`label[for="${el.id}"]`)) || el.name === 'consent'));
  check('Guest form: required and optional are both stated',
    /\(required\)/.test(text) && /\(optional\)/.test(text));
  check('Guest form: submit label is specific',
    guestForm.querySelector('button[type=submit]').textContent.trim() === 'Submit Guest Application');
  check('Guest form: honeypot and Netlify wiring intact',
    guestForm.getAttribute('data-netlify') === 'true' &&
    Boolean(guestForm.querySelector('[name="bot-field"]')) &&
    guestForm.querySelector('[name="form-name"]').value === 'guest-request');

  // Sponsor form is separate and distinguishable
  const sponsorForm = doc.querySelector('#sponsor-inquiry form');
  check('Sponsor form: distinct Netlify form name',
    sponsorForm.querySelector('[name="form-name"]').value === 'sponsor-opportunity' &&
    sponsorForm.getAttribute('name') !== guestForm.getAttribute('name'));
  check('Sponsor form: two independent forms on the page',
    doc.querySelectorAll('form.form').length === 2);
  check('Sponsor form: submit label is specific',
    sponsorForm.querySelector('button[type=submit]').textContent.trim() === 'Submit Sponsor Inquiry');
  check('Sponsor form: consent starts unchecked',
    sponsorForm.querySelector('[name="consent"]').checked === false);
  check('Sponsor form: no payment or contract fields',
    ![...sponsorForm.querySelectorAll('input, textarea')]
      .some((el) => /card|payment|price|contract|invoice/i.test(el.name)));

  // Sponsorship is visually secondary
  check('Sponsorship: uses the quieter heading treatment',
    doc.querySelectorAll('.sponsorship__heading').length === 2 &&
    !doc.querySelector('#sponsorship h2').classList.contains('h2'));
  check('Sponsorship: no competing red primary CTA in the benefits block',
    !doc.querySelector('#sponsorship .btn--primary'));
  check('Sponsorship: no invented figures',
    !/\d+\s*(downloads|listeners|subscribers|impressions)/i.test(text));

  // Validation focuses the first invalid field
  guestForm.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  check('Guest form: blocks empty submit',
    Boolean(doc.querySelector('#application [role="alert"]')));
  check('Guest form: focus moves to the first invalid field',
    doc.activeElement?.getAttribute('name') === 'name',
    doc.activeElement?.getAttribute('name'));
  check('Guest form: submitting the guest form leaves the sponsor form untouched',
    !doc.querySelector('#sponsor-inquiry [role="alert"]'));

  // Data is preserved across a failed validation
  const topics = guestForm.querySelector('[name="topics"]');
  const setter = Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(topics, 'Retail strategy');
  topics.dispatchEvent(new win.Event('input', { bubbles: true }));
  await tick();
  guestForm.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  check('Guest form: entered data survives a failed submit',
    doc.querySelector('#application [name="topics"]').value === 'Retail strategy');

  check('Guest page: no em dashes in authored copy', !text.includes('\u2014'));
}

// ---- Old routes redirect, not compete -------------------------------------
{
  const guest = await boot('/guest-requests');
  check('/guest-requests redirects to the combined page',
    guest.doc.querySelector('h1')?.textContent.trim() === 'Bring a conversation worth having',
    guest.doc.querySelector('h1')?.textContent.trim());

  const sponsor = await boot('/sponsor-opportunities');
  check('/sponsor-opportunities redirects to the combined page',
    sponsor.doc.querySelector('h1')?.textContent.trim() === 'Bring a conversation worth having');
  check('neither old route renders a standalone page',
    !/Sponsor Opportunities\s*\|/.test(sponsor.doc.title));

  const toml = (await import('node:fs')).readFileSync('netlify.toml', 'utf8');
  check('Netlify 301s the old routes at the server',
    /from = "\/guest-requests"[\s\S]*?status = 301/.test(toml) &&
    /from = "\/sponsor-opportunities"[\s\S]*?status = 301/.test(toml));
  check('no redirect loop: targets differ from sources',
    !/from = "\/become-a-guest"/.test(toml));
}

// ---- Home and Episodes CTAs still resolve ---------------------------------
{
  const home = await boot('/');
  check('Home CTAs point at the combined guest page',
    [...home.doc.querySelectorAll('a[href="/become-a-guest#application"]')].length >= 3);
  const eps = await boot('/episodes');
  check('Episodes CTA still points at /become-a-guest#application',
    Boolean(eps.doc.querySelector('a[href="/become-a-guest#application"]')));
  check('no internal links to the retired routes',
    !home.doc.querySelector('a[href^="/guest-requests"], a[href^="/sponsor-opportunities"]') &&
    !eps.doc.querySelector('a[href^="/guest-requests"], a[href^="/sponsor-opportunities"]'));
}

console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed.`);
process.exit(results.every(Boolean) ? 0 : 1);
