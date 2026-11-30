// Turns a step's block list into a standalone HTML page. Used both for the
// public funnel pages and the live preview inside the page builder.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const { payOf, payLabel, money: payMoney } = require('./paidbookings'); // paid Booking blocks
const sections = require('./sections'); // cover banner, features, FAQ, guarantee and other rich sections
const { offerState } = require('./offer');
const { cardIcon } = require('./cardicons'); // icons on cards, matched to their words
// *Words between stars* in a headline are highlighted.
const starHl = (html) => html.replace(/\*([^*<\n]+)\*/g, '<em class="hl">$1</em>');

const color = (c, fallback) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : fallback);
const align = (a) => (['left', 'center', 'right'].includes(a) ? a : 'center');
const safeUrl = (u) => (/^(https?:\/\/|\/|#)/i.test(u || '') ? u : '#');
const multiline = (s) => esc(s).replace(/\n/g, '<br>');

const BILLING_TEXT = { one_time: 'one-time payment', monthly: 'per month', yearly: 'per year' };

// Splits a price into symbol and amount so the card can style them apart:
// (4700, 'usd') → { symbol: '$', amount: '47' }.
function moneyParts(cents, currency = 'usd') {
  const fmt = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 ? 2 : 0,
  });
  const parts = fmt.formatToParts(cents / 100);
  return {
    symbol: parts.filter((p) => p.type === 'currency').map((p) => p.value).join(''),
    amount: parts.filter((p) => !['currency', 'literal'].includes(p.type)).map((p) => p.value).join(''),
  };
}
const formatMoney = (cents, currency) => { const m = moneyParts(cents, currency); return m.symbol + m.amount; };

// Checks a typed code on the server and says what it does; a ?coupon= link
// (from a checkout reminder) fills it in. Runs once per page.
const COUPON_JS = `<script>if(!window.__pcode){window.__pcode=1;addEventListener('DOMContentLoaded',function(){
var pre=new URLSearchParams(location.search).get('coupon');
document.querySelectorAll('.pcode').forEach(function(d){var f=d.closest('form'),i=d.querySelector('input'),m=d.querySelector('.pcode-msg');
function go(){if(!i.value.trim()){m.textContent='';return}var pl=f.querySelector('input[name=plan]:checked');
fetch(d.dataset.check+'?block='+encodeURIComponent(f.block.value)+'&code='+encodeURIComponent(i.value)+(pl&&pl.value?'&plan=1':'')).then(function(r){return r.json()}).then(function(j){m.textContent=j.message;m.className='pcode-msg '+(j.ok?'ok':'bad')}).catch(function(){})}
d.querySelector('.pcode-go').onclick=go;i.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();go()}});
f.querySelectorAll('input[name=plan]').forEach(function(r){r.addEventListener('change',go)});
if(pre){i.value=pre;d.open=true;go()}})})}</script>`;

const pricingAnchor = (ctx) => { if (ctx.formAnchored) return ''; ctx.formAnchored = true; return ' id="form"'; };
// "Founder price · 125 of 150 claimed", with a bar; or the plain truth once it's over.
const offerBar = (o, p) => (!o.on ? '' : o.live
  ? `<div class="offer-bar"><div class="ob-row"><b>${esc(o.label)}</b><span>${o.claimed.toLocaleString('en-US')} of ${o.limit.toLocaleString('en-US')} claimed</span></div>
    <div class="ob-track" role="progressbar" aria-valuemin="0" aria-valuemax="${o.limit}" aria-valuenow="${o.claimed}" aria-label="${o.claimed} of ${o.limit} claimed"><i style="width:${Math.min(100, Math.round((o.claimed * 100) / o.limit))}%"></i></div>
    ${o.after_cents ? `<small>Then ${esc(formatMoney(o.after_cents, p.currency))}. ${o.left.toLocaleString('en-US')} left at this price.</small>` : `<small>${o.left.toLocaleString('en-US')} left. When they’re gone, they’re gone.</small>`}</div>`
  : o.soldOut ? `<div class="offer-bar over"><b>Sold out</b><small>All ${o.limit.toLocaleString('en-US')} were claimed.</small></div>` : '');

function renderPricing(b, ctx) {
  const listed = ctx.products?.[b.productId];
  const offer = offerState(listed);
  const product = listed && { ...listed, price_cents: offer.price_cents };
  const price = product ? moneyParts(product.price_cents, product.currency) : null;
  // A free trial says so plainly: "14 days free, then $29/month".
  const trial = product && product.billing !== 'one_time' && product.trial_days > 0
    ? `${product.trial_days} days free, then ${formatMoney(product.price_cents, product.currency)}/${product.billing === 'yearly' ? 'year' : 'month'}` : '';
  const billing = trial || b.billingText || (product ? BILLING_TEXT[product.billing] : '');
  const features = String(b.features || '').split('\n').map((f) => f.trim()).filter(Boolean);
  const btnStyle = `background:${color(b.buttonColor, ctx.accent)}`;
  const label = `${esc(b.buttonLabel || 'Buy now')}&nbsp;&rarr;${b.buttonSubtext ? `<small>${esc(b.buttonSubtext)}</small>` : ''}`;
  let cta;
  // One-click upsell: the buyer just paid, so "Yes" charges the same card.
  if (product && ctx.oneClick && product.billing === 'one_time') {
    return `<div class="pricing"${pricingAnchor(ctx)}>
    ${product.image_url && !b.hidePhoto ? `<img class="pimg" src="${esc(product.image_url)}" alt="${esc(product.name)}" loading="lazy">` : ''}
    ${b.badge ? `<span class="badge">${esc(b.badge)}</span>` : ''}
    <div class="price">${price ? `<sup>${esc(price.symbol)}</sup>${esc(price.amount)}` : ''}</div>
    ${b.featuresTitle ? `<h3>${esc(b.featuresTitle)}</h3>` : ''}
    ${features.length ? `<ul class="features">${features.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <form method="post" action="${esc(ctx.oneClick)}"><input type="hidden" name="block" value="${esc(b.id)}">
      <button class="btn cta" style="${btnStyle}">${label}</button></form>
    <p class="oneclick">One click: added to the card you just used. No need to enter it again.</p></div>`;
  }
  if (product && offer.soldOut) {
    cta = `<button class="btn cta" type="button" disabled style="${btnStyle};opacity:.5;cursor:not-allowed">Sold out</button>`;
  } else if (product) {
    const blocked = ctx.preview ? ' onsubmit="event.preventDefault();alert(\'Checkout is disabled in preview\')"' : '';
    // Order bump: one checkbox that adds a second item to the same payment.
    const bump = b.bumpProductId && ctx.products?.[b.bumpProductId];
    const bumpHtml = bump ? `<label class="bump"><input type="checkbox" name="bump" value="1">
      <span><b>${esc(b.bumpLabel || `Yes, add ${bump.name}`)}</b> for ${esc(formatMoney(bump.price_cents, bump.currency))}${bump.description ? `<br><small>${esc(bump.description)}</small>` : ''}</span></label>` : '';
    // Email first: it pre-fills checkout and lets us send one reminder if they don't finish.
    const emailHtml = b.askEmail === false ? '' : '<input class="pemail" type="email" name="email" required autocomplete="email" placeholder="Your email (for your receipt)" aria-label="Your email">';
    // Pay in parts: pick "in full" or "3 × $33".
    const parts = product.billing === 'one_time' && product.plan_parts >= 2 ? product.plan_parts : 0;
    const planHtml = parts ? `<div class="plans" role="radiogroup" aria-label="How to pay">
      <label><input type="radio" name="plan" value="" checked><span>Pay in full <b>${esc(formatMoney(product.price_cents, product.currency))}</b></span></label>
      <label><input type="radio" name="plan" value="1"><span>${parts} monthly payments of <b>${esc(formatMoney(product.plan_part_cents || Math.ceil(product.price_cents / parts), product.currency))}</b></span></label></div>` : '';
    // "Have a code?" only shows when the business has made at least one code.
    const check = String(ctx.buyAction).replace(/\/buy$/, '/coupon');
    const codeHtml = ctx.coupons ? `<details class="pcode" data-check="${esc(check)}"><summary>Have a code?</summary>
      <div class="pcode-row"><input name="coupon" maxlength="30" autocomplete="off" placeholder="Enter code" aria-label="Discount code"><button type="button" class="pcode-go">Apply</button></div>
      <div class="pcode-msg" role="status"></div></details>${COUPON_JS}` : '';
    cta = `<form method="post" action="${esc(ctx.buyAction)}"${blocked}><input type="hidden" name="block" value="${esc(b.id)}">
      ${emailHtml}${planHtml}${bumpHtml}${codeHtml}<button class="btn cta" style="${btnStyle}">${label}</button></form>`;
  } else {
    cta = `<a class="btn cta" style="${btnStyle}" href="${esc(ctx.nextUrl)}">${label}</a>`
      + (ctx.preview ? '<p class="warn">Choose a product for this pricing card so the button takes payment.</p>' : '');
  }
  return `<div class="pricing"${pricingAnchor(ctx)}>
    ${product?.image_url && !b.hidePhoto ? `<img class="pimg" src="${esc(product.image_url)}" alt="${esc(product.name)}" loading="lazy">` : ''}
    ${b.badge ? `<span class="badge"${ctx.preview ? ' data-f="badge"' : ''}>${esc(b.badge)}</span>` : ''}
    ${b.compareText ? `<div class="was">${esc(b.compareText)}</div>` : offer.live && offer.after_cents ? `<div class="was">${esc(formatMoney(offer.after_cents, product.currency))}</div>` : ''}
    <div class="price">${price ? `<sup>${esc(price.symbol)}</sup>${esc(price.amount)}` : esc(b.priceText || '$0')}</div>
    ${billing ? `<div class="billing">${esc(billing)}</div>` : ''}
    ${offerBar(offer, product)}
    ${b.note ? `<div class="note">${esc(b.note)}</div>` : ''}
    ${b.featuresTitle ? `<h3${ctx.preview ? ' data-f="featuresTitle"' : ''}>${esc(b.featuresTitle)}</h3>` : ''}
    ${features.length ? `<ul class="features">${features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    ${cta}</div>`;
}

const TICK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
// Vimeo: vimeo.com/123456, vimeo.com/123456/abcdef (unlisted), player.vimeo.com/video/123456?h=abcdef.
const vimeoOf = (url) => {
  const m = String(url || '').match(/vimeo\.com\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{5,12})(?:\/([0-9a-f]{6,20}))?/i);
  if (!m) return null;
  const h = m[2] || (String(url).match(/[?&]h=([0-9a-f]{6,20})/i) || [])[1] || '';
  return `https://player.vimeo.com/video/${m[1]}?dnt=1&title=0&byline=0&portrait=0${h ? `&h=${h}` : ''}`;
};
// "Show from" times: 12:30, 1:05:00, or a plain number of minutes. 0 or blank: always shown.
const atSeconds = (v) => {
  const t = String(v ?? '').trim();
  if (!t) return 0;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 60);
  const p = t.split(':').map(Number);
  if (p.some((n) => !Number.isFinite(n) || n < 0) || p.length > 3) return 0;
  return p.reduce((s, n) => s * 60 + n, 0);
};
const youtubeId = (url) => String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([\w-]{11})/)?.[1] || null;
function youtubeEmbed(url) {
  const id = youtubeId(url);
  return id ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&iv_load_policy=3&playsinline=1` : null;
}

const initialsOf = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
const testimonialHtml = (t) => `<figure class="testimonial tcard"><blockquote>${esc(t.quote)}</blockquote>
  <figcaption>${t.photo ? `<img class="tc-ph" src="${esc(safeUrl(t.photo))}" alt="" loading="lazy">` : `<span class="tc-ph tc-ini" aria-hidden="true">${esc(initialsOf(t.name))}</span>`}
    <span class="tc-who"><b>${esc(t.name)}</b>${t.detail ? `<span>${esc(t.detail)}</span>` : ''}</span></figcaption></figure>`;

function renderBlock(b, ctx, index) {
  const a = align(b.align);
  // In the editor preview, text marked with data-f can be clicked and typed into.
  const f = (field) => (ctx.preview ? ` data-f="${field}"` : '');
  // One part of one line of a list field ("Title | words" lines), for typing on the page.
  const lf = (row, col, field = 'items') => (ctx.preview ? ` data-f="${field}" data-row="${row}" data-col="${col}"` : '');
  const linkOf = (u) => (u === '#form' ? '#form' : String(u || '').startsWith('page:') ? ctx.pageHref(String(u).slice(5))
    : u === '#next' || !u ? ctx.nextUrl : u === '#no' ? ctx.noUrl : safeUrl(u));
  switch (b.type) {
    case 'hero': {
      if (b.style === 'cover') return sections.renderCover(b, ctx, index, { href: linkOf, formHtml: ctx.coverForm || '' });
      const bg = color(b.background, '#0f766e');
      const fg = color(b.textColor, '#ffffff');
      const style = ['flat', 'minimal', 'split', 'photo'].includes(b.style) ? b.style : 'wave';
      // An optional button right in the hero.
      const href = !b.button ? '' : String(b.url || '').startsWith('page:') ? ctx.pageHref(String(b.url).slice(5))
        : b.url === '#next' || !b.url ? ctx.nextUrl : b.url === '#no' ? ctx.noUrl : safeUrl(b.url);
      const cta = b.button ? `<div class="hero-cta"><a class="btn hero-btn" href="${esc(href)}"${f('button')}>${esc(b.button)}</a></div>` : '';
      const words = `${b.eyebrow ? `<div class="eyebrow"${f('eyebrow')}>${esc(b.eyebrow)}</div>` : ''}
        <h1${f('text')}>${starHl(multiline(b.text))}</h1>${b.subtext ? `<p${f('subtext')}>${multiline(b.subtext)}</p>` : ''}${cta}`;
      if (style === 'minimal') return `<section class="hero-min${index === 0 ? ' first' : ''}">${words}</section>`;
      // Full photo: the picture fills the band, the words sit on the dark side, a signature over it.
      if (style === 'photo') {
        const pic = b.image ? `<img class="hp-img" src="${esc(safeUrl(b.image))}" alt="${esc(b.imageAlt || '')}">`
          : ctx.preview ? '<div class="hp-ph sec-ph ph-image" data-pickphoto role="button" tabindex="0"><b>Drop a photo of you here</b><small>A wide photo works best, with you on the right</small></div>' : '';
        return `<section class="hphoto${index === 0 ? ' first' : ''}${b.image ? '' : ' no-img'}" style="--hp-bg:${bg};color:${fg}">${pic}<div class="hp-shade" aria-hidden="true"></div>
          <div class="hp-in"><div class="hp-words">${b.eyebrow ? `<div class="hp-eye"${f('eyebrow')}>${esc(b.eyebrow)}</div>` : ''}<h1${f('text')}>${starHl(multiline(b.text))}</h1>${b.subtext ? `<p${f('subtext')}>${multiline(b.subtext)}</p>` : ''}${cta}</div></div>
          ${b.signature ? `<div class="hp-sig" aria-hidden="true"${f('signature')}>${esc(b.signature)}</div>` : ''}</section>`;
      }
      if (style === 'split') {
        const img = b.image ? `<img src="${esc(safeUrl(b.image))}" alt="${esc(b.imageAlt || '')}">` : '<div class="hero-ph" aria-hidden="true"></div>';
        return `<section class="hero-split${index === 0 ? ' first' : ''}"><div class="hs-words">${words}</div><div class="hs-img">${img}</div></section>`;
      }
      if (style === 'flat') return `<section class="hero flat${index === 0 ? ' first' : ''}" style="background:${bg};color:${fg};--hero-fg:${fg};--hero-bg:${bg}">${words}</section>`;
      // The wave is filled with the page background so the band blends into the page below it.
      return `<section class="hero${index === 0 ? ' first' : ''}" style="background:linear-gradient(180deg,color-mix(in srgb,${bg} 75%,#000) 0%,${bg} 100%);color:${fg};--hero-fg:${fg};--hero-bg:${bg}">
        ${b.eyebrow ? `<div class="eyebrow"${f('eyebrow')}>${esc(b.eyebrow)}</div>` : ''}
        <h1${f('text')}>${starHl(multiline(b.text))}</h1>${b.subtext ? `<p${f('subtext')}>${multiline(b.subtext)}</p>` : ''}${cta}
        <svg class="wave" viewBox="0 0 1440 90" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 40 C 300 0 500 70 800 45 S 1200 10 1440 40 V90 H0Z" fill="${ctx.background}" opacity=".45"/>
          <path d="M0 60 C 350 25 600 85 900 60 S 1250 40 1440 55 V90 H0Z" fill="${ctx.background}"/></svg></section>`;
    }
    case 'pricing':
      return renderPricing(b, ctx);
    case 'letter': {
      const name = b.name || ctx.business || '';
      const stamp = b.stamp ? `<svg class="lt-stamp" viewBox="0 0 120 120" aria-hidden="true"><defs><path id="lt-ring-${esc(b.id)}" d="M60,60 m-41,0 a41,41 0 1,1 82,0 a41,41 0 1,1 -82,0"/></defs>
        <circle cx="60" cy="60" r="56" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="60" cy="60" r="32" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 4"/>
        <text font-size="12.5" font-weight="700" letter-spacing="3" fill="currentColor"><textPath href="#lt-ring-${esc(b.id)}">${esc(String(b.stampText || 'CERTIFIED · ').toUpperCase())}${esc(name.toUpperCase().slice(0, 22))} ·</textPath></text>
        <text x="60" y="66" text-anchor="middle" font-size="18" fill="currentColor">★</text></svg>` : '';
      return `<div class="letter">${stamp}<div class="lt-head">${b.from ? `<em>From:</em><br><span${f('from')}>${esc(b.from)}</span>` : ''}${b.place ? `<br><span${f('place')}>${esc(b.place)}</span>` : ''}${b.when ? `<br><span${f('when')}>${esc(b.when)}</span>` : ''}</div>
        ${b.greeting ? `<p class="lt-greet"${f('greeting')}>${esc(b.greeting)}</p>` : ''}<div class="lt-body"${f('text')}>${String(b.text || '').split(/\n{2,}/).map((pg) => `<p>${starHl(esc(pg)).replace(/\n/g, '<br>')}</p>`).join('')}</div>
        <div class="lt-sign">${b.signoff ? `<p${f('signoff')}>${esc(b.signoff)}</p>` : ''}<p class="lt-name"${f('name')}>${esc(name)}</p>${b.title ? `<p class="lt-title"${f('title')}>${esc(b.title)}</p>` : ''}</div>
        ${b.ps ? `<p class="lt-ps"${f('ps')}><b>P.S.</b> ${esc(b.ps)}</p>` : ''}</div>`;
    }
    // A shop shelf: the products chosen (or all of them, newest first) as cards, each with its own buy button.
    case 'products': {
      const all = Object.values(ctx.products || {});
      const chosen = Array.isArray(b.pick) && b.pick.length ? b.pick.map((x) => ctx.products?.[x]).filter(Boolean) : all.sort((x, y) => y.id - x.id);
      if (!chosen.length) return ctx.preview ? '<div class="ph"><b>Your products show here</b><small>Add them in Products (a photo, a name and a price), then tick which ones in this block.</small></div>' : '';
      // A product with its own live page links to it from the photo and the name.
      const page = (p) => (p.page_slug ? `/f/${encodeURIComponent(p.page_slug)}` : '');
      const card = (raw) => { const o = offerState(raw), p = { ...raw, price_cents: o.price_cents }; return `<article class="pcard">${page(p) ? `<a class="pc-link" href="${esc(page(p))}">` : ''}${p.image_url ? `<div class="pc-img"><img src="${esc(safeUrl(p.image_url))}" alt="${esc(p.name)}" loading="lazy"></div>` : `<div class="pc-img pc-none" aria-hidden="true">${esc(p.name.slice(0, 1).toUpperCase())}</div>`}${page(p) ? '</a>' : ''}
        <div class="pc-body"><h3>${page(p) ? `<a href="${esc(page(p))}">${esc(p.name)}</a>` : esc(p.name)}</h3>${p.description ? `<p>${esc(p.description.length > 140 ? `${p.description.slice(0, 137)}…` : p.description)}</p>` : ''}
        <div class="pc-price">${o.live && o.after_cents ? `<s class="pc-was">${esc(formatMoney(o.after_cents, p.currency))}</s> ` : ''}${esc(formatMoney(p.price_cents, p.currency))}${p.billing !== 'one_time' ? ` <small>${esc(BILLING_TEXT[p.billing] || '')}</small>` : ''}${p.ships ? `<small class="pc-ship">${p.shipping_cents ? `+ ${esc(formatMoney(p.shipping_cents, p.currency))} shipping` : 'Free shipping'}</small>` : ''}</div>
        ${offerBar(o, p)}${o.soldOut ? '<button class="btn pc-buy" type="button" disabled style="opacity:.5">Sold out</button>' : `<form method="post" action="${esc(ctx.buyAction)}"><input type="hidden" name="block" value="${esc(b.id)}"><input type="hidden" name="product" value="${p.id}">
        <button class="btn pc-buy" type="submit">${esc(b.button || 'Buy now')}</button></form>`}${page(p) ? `<a class="pc-more" href="${esc(page(p))}">See details →</a>` : ''}</div></article>`; };
      return `${b.title ? `<h2 class="pc-title"${f('title')}>${starHl(esc(b.title))}</h2>` : ''}<div class="pcards n${Math.min(chosen.length, 3)}">${chosen.map(card).join('')}</div>`;
    }
    case 'heading': {
      const tag = b.size === 'small' ? 'h3' : b.size === 'medium' ? 'h2' : 'h1';
      return `<${tag} style="text-align:${a}"${f('text')}>${starHl(multiline(b.text))}</${tag}>`;
    }
    case 'text':
      return `<p class="txt" style="text-align:${a}"${f('text')}>${multiline(b.text)}</p>`;
    case 'image':
      return b.url ? `<div style="text-align:${a}"><img src="${esc(safeUrl(b.url))}" alt="${esc(b.alt)}"></div>` : (ctx.preview ? `<div class="ph ph-image"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="m4 17.5 4.8-4.6a1.2 1.2 0 0 1 1.6 0l3.1 2.9 2.3-2.1a1.2 1.2 0 0 1 1.6 0l3.1 2.8"/></svg><div>Drop a photo here</div><small>or choose one in the panel on the left</small></div>` : '');
    // Benefits or what's included, with ticks, dots or numbers.
    case 'bullets': {
      const items = String(b.items || '').split('\n').map((x) => x.trim()).filter(Boolean);
      if (!items.length) return '';
      const style = ['dot', 'number'].includes(b.style) ? b.style : 'check';
      const tag = style === 'number' ? 'ol' : 'ul';
      return `<div class="bul-wrap" style="text-align:${a}">${b.title ? `<h3 class="bul-t">${esc(b.title)}</h3>` : ''}<${tag} class="bul ${style}">${items.map((x) => `<li>${style === 'check' ? `<span class="tick" aria-hidden="true">${TICK}</span>` : ''}<span>${esc(x)}</span></li>`).join('')}</${tag}></div>`;
    }
    // The offer stack: everything they get, what each is worth, the total, today's price.
    case 'offer': {
      const rows = String(b.items || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter(([t]) => t);
      if (!rows.length) return '';
      const nums = rows.map(([, v]) => Number(String(v || '').replace(/[^0-9.]/g, '')));
      const sym = (rows.find(([, v]) => v)?.[1] || '$').replace(/[0-9.,\s]/g, '').slice(0, 3) || '$';
      const total = rows.every(([, v]) => v) && nums.every((n) => n > 0) ? nums.reduce((x, y) => x + y, 0) : null;
      const href = String(b.url || '').startsWith('page:') ? ctx.pageHref(String(b.url).slice(5))
        : b.url === '#next' || !b.url ? ctx.nextUrl : b.url === '#no' ? ctx.noUrl : safeUrl(b.url);
      return `<div class="offer">${b.title ? `<h3 class="offer-t">${esc(b.title)}</h3>` : ''}
        <ul class="offer-rows">${rows.map(([t, v]) => `<li><span class="tick" aria-hidden="true">${TICK}</span><span class="o-name">${esc(t)}</span>${v ? `<span class="o-val">${esc(v)}</span>` : ''}</li>`).join('')}</ul>
        ${total !== null && b.showTotal !== false ? `<div class="offer-total"><span>Total value</span><s>${esc(sym)}${total.toLocaleString('en-US', { maximumFractionDigits: 2 })}</s></div>` : ''}
        ${b.price ? `<div class="offer-price"><span>${esc(b.priceLabel || 'Today')}</span><b>${esc(b.price)}</b></div>` : ''}
        ${b.buttonLabel ? `<a class="btn offer-btn" href="${esc(href)}">${esc(b.buttonLabel)}</a>` : ''}
        ${b.note ? `<p class="offer-note">${esc(b.note)}</p>` : ''}</div>`;
    }
    case 'button': {
      // "page:<slug>" links to another page of the same website or funnel.
      const href = String(b.url || '').startsWith('page:') ? ctx.pageHref(String(b.url).slice(5))
        : b.url === '#next' || !b.url ? ctx.nextUrl : b.url === '#no' ? ctx.noUrl : safeUrl(b.url);
      if (b.sub || b.big) return `<div style="text-align:${a}"><a class="btn big" href="${esc(linkOf(b.url))}"><span${f('label')}>${esc(b.label || 'Continue')}</span><svg class="arr" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>${b.sub ? `<small${f('sub')}>${esc(b.sub)}</small>` : ''}</a></div>`;
      return `<div style="text-align:${a}"><a class="btn" href="${esc(href)}"${f('label')}>${esc(b.label || 'Continue')}</a></div>`;
    }
    case 'video': {
      const vid = youtubeId(b.url);
      // Vimeo plays in its own player, with its title, byline and portrait hidden.
      const vimeo = !vid && vimeoOf(b.url);
      if (vimeo) return `<div class="video"><iframe src="${esc(vimeo)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy" title="Video"></iframe></div>`;
      if (!vid) return ctx.preview ? `<div class="ph">Video: paste a YouTube or Vimeo link in the panel on the left</div>` : '';
      // Standard YouTube player, only when asked for (long videos people need to skip around in).
      if (b.controls) return `<div class="video"><iframe src="${youtubeEmbed(b.url)}" allowfullscreen loading="lazy" title="Video"></iframe></div>`;
      // Clean player: the thumbnail and our own play button; once playing, YouTube's title, logo,
      // "More videos" and control bar stay hidden. Click to pause or resume, double-click for full screen.
      return `<div class="video clean" data-yt="${vid}"><img class="vposter" src="https://i.ytimg.com/vi/${vid}/hqdefault.jpg" alt="" loading="lazy" onerror="this.style.display='none'">
        <button type="button" class="vshield" aria-label="Play video"><span class="vplay"><svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg></span></button></div>`;
    }
    case 'classtime':
    case 'webinar': {
      // The class's date and time (shown in the visitor's own zone), a countdown and add-to-calendar.
      const w = ctx.webinar;
      if (!w || w.unset) return ctx.preview ? '<div class="ph">Webinar: set the date and time in the panel on the left</div>' : `<div class="wb-card"><p class="wb-t">${esc(b.title || 'Free class')}</p><p class="wb-when">Date to be announced</p></div>`;
      const fmt = (t) => new Intl.DateTimeFormat('en-US', { timeZone: w.tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(t));
      return `<div class="wb-card" data-wb="${esc(JSON.stringify({ start: w.start, end: w.end, replayUntil: w.replayUntil, title: w.title, room: w.room }))}">
        <p class="wb-t">${esc(w.title)}</p><p class="wb-when" data-wbwhen>${esc(fmt(w.start))}</p><p class="wb-len">${w.minutes} minutes · online${w.live ? ' · live' : ''}</p>
        <p class="wb-count" data-wbcount aria-live="polite"></p><p class="wb-cal" data-wbcal></p></div>`;
    }
    case 'room': {
      // The watch room: a countdown, then the class, then the replay until it closes.
      const w = ctx.webinar;
      if (!w || w.unset) return ctx.preview ? '<div class="ph">Watch room: add a Webinar block (with the date) to a page of this flow, usually the sign-up page</div>' : '<p style="text-align:center">This class hasn’t been scheduled yet.</p>';
      const yt = youtubeId(w.video), vm = !yt && vimeoOf(w.video);
      if (!yt && !vm && ctx.preview) return '<div class="ph">Watch room: add the YouTube or Vimeo link to the Webinar block</div>';
      return `<div class="room" data-room="${esc(JSON.stringify({ start: w.start, end: w.end, replayUntil: w.replayUntil, live: w.live, yt, vm, title: w.title }))}">
        <div class="room-screen"><div class="room-msg"></div></div><p class="room-note"></p></div>`;
    }
    case 'booking': {
      // Open times load from the server and show in the visitor's own time zone.
      const live = ctx.formAction && ctx.formAction !== '#';
      const book = live ? ctx.formAction.replace(/\/optin$/, '/book') : '';
      const slots = live ? ctx.formAction.replace(/\/[^/]+\/optin$/, '/slots') : '';
      // Paid: the price shows up front; the button goes to payment (paidbookings.js).
      const pay = payOf(b), due = pay.kind ? payMoney(pay.due, pay.currency) : '';
      const btnLabel = pay.kind ? (/pay|\$|€|£/i.test(b.buttonLabel || '') ? b.buttonLabel : `Continue to pay ${due}`) : b.buttonLabel || 'Confirm booking';
      return `<div class="booking" id="book" data-book="${esc(book)}" data-slots="${esc(slots)}" data-next="${esc(ctx.nextUrl || '#')}" data-phone="${b.collectPhone ? 1 : ''}" data-note="${b.askNote === false ? '' : 1}" data-btn="${esc(btnLabel)}" data-pay="${esc(payLabel(pay))}">
        ${b.heading ? `<h2${f('heading')}>${esc(b.heading)}</h2>` : ''}
        <p class="bk-meta"></p>
        <div class="bk-days" role="tablist" aria-label="Choose a day"></div>
        <div class="bk-times" aria-live="polite"><p class="bk-msg">Loading open times…</p></div>
        <p class="bk-tz"></p>
        <form class="bk-form" hidden><p class="bk-picked"></p>
          <input name="name" placeholder="Your name" required autocomplete="name"><input name="email" type="email" placeholder="Your email" required autocomplete="email">
          ${b.collectPhone ? '<input name="phone" type="tel" placeholder="Phone (optional)" autocomplete="tel">' : ''}
          ${b.askNote === false ? '' : '<textarea name="note" rows="3" placeholder="Anything I should know before we talk? (optional)"></textarea>'}
          <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
          ${pay.kind ? `<input name="code" class="bk-code" placeholder="Discount code (optional)" autocomplete="off" hidden>
          <p class="bk-paynote">You’ll pay <b>${esc(due)}</b> now${pay.kind === 'deposit' ? ` as a deposit, and ${esc(payMoney(pay.balance, pay.currency))} at the appointment` : ''}. We hold this time for 15 minutes while you pay.</p>` : ''}
          <button class="btn" type="submit">${esc(btnLabel)}</button><p class="bk-err" role="alert"></p></form>
        <div class="bk-done" hidden></div></div>`;
    }
    case 'form': {
      const fields = [
        b.collectName ? '<input name="first_name" placeholder="First name" autocomplete="given-name">' : '',
        '<input name="email" type="email" placeholder="Your email address" required autocomplete="email">',
        b.collectPhone && !b.smsOptIn ? '<input name="phone" type="tel" placeholder="Phone number" autocomplete="tel">' : '',
        b.collectBirthday ? '<label class="consent" style="display:block">Birthday (optional)<input name="birthday" type="date" autocomplete="bday" style="display:block;margin-top:4px"></label>' : '',
        b.collectMessage || String(b.purpose || '').toLowerCase() === 'review' ? `<textarea name="message" rows="4" placeholder="${String(b.purpose || '').toLowerCase() === 'review' ? 'What was it like?' : 'How can we help?'}" maxlength="2000"${String(b.purpose || '').toLowerCase() === 'review' ? ' required' : ''}></textarea>` : '',
        String(b.purpose || '').toLowerCase() === 'review' ? `<label class="consent"><input type="checkbox" name="share" value="1"> You may show my words and first name on your website.</label>` : '',
        // SMS compliance wording appears only when the form asks for text messages.
        b.smsOptIn ? `<input name="phone" type="tel" placeholder="Mobile number" autocomplete="tel" required>
          <label class="consent"><input type="checkbox" name="sms_consent" value="1"> Yes, text me updates from ${esc(ctx.business || 'us')}. Msg &amp; data rates may apply. Msg frequency varies. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase.</label>` : '',
      ].join('');
      const disabled = ctx.preview ? ' onsubmit="event.preventDefault();alert(\'Forms are disabled in preview\')"' : '';
      const anchor = ctx.formAnchored ? '' : ' id="form"'; ctx.formAnchored = true;
      return `<form class="optin"${anchor} method="post" action="${esc(ctx.formAction)}"${disabled}>
        <input type="hidden" name="block" value="${esc(b.id)}">
        <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
        ${fields}<button class="btn" type="submit"${ctx.preview ? ' data-f="buttonLabel"' : ''}>${esc(b.buttonLabel || 'Get access')}</button></form>`;
    }
    case 'cards': {
      const items = String(b.items || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter(([t]) => t);
      // Bento: tiles of different sizes in soft colours, the first one dark and wide.
      if (b.style === 'bento') {
        return `<div class="bento n${Math.min(items.length, 7)}">${items.map(([t, d, n], r) => `<div class="bt bt${r % 6}"><span class="bt-num" aria-hidden="true">${String(r + 1).padStart(2, '0')}</span><span class="bt-ic" aria-hidden="true">${cardIcon(t.replace(/\*/g, ''), d, n)}</span><span class="bt-k">${String(r + 1).padStart(2, '0')}</span><h3${t.includes('*') ? '' : lf(r, 0)}>${starHl(esc(t))}</h3>${d ? `<p${lf(r, 1)}>${esc(d)}</p>` : ''}</div>`).join('')}</div>`;
      }
      if (b.style === 'pastel stack') {
        return `<div class="pstack">${items.map(([t, d], r) => `<div class="pcard-s"><span class="ps-n">${r + 1}.</span><h3${t.includes('*') ? '' : lf(r, 0)}>${starHl(esc(t))}</h3>${d ? `<p${lf(r, 1)}>${esc(d)}</p>` : ''}</div>`).join('')}</div>`;
      }
      // Icon style: matched line icons, bold (filled tile) icons, plain dots or none.
      const ic = b.numbered ? '' : ({ 'matched icons': 'line', 'bold icons': 'solid', none: 'none' })[b.icons] || '';
      return `<div class="cards${b.numbered ? ' numbered' : ''}${ic ? ` ic-${ic}` : ''}${items.length === 5 ? ' n5' : ''}">${items.map(([t, d, n], r) => `<div class="card">${ic === 'line' || ic === 'solid' ? `<span class="ci">${cardIcon(t, d, n)}</span>` : ''}<h3${lf(r, 0)}>${esc(t)}</h3>${d ? `<p${lf(r, 1)}>${esc(d)}</p>` : ''}</div>`).join('')}</div>`;
    }
    case 'info': {
      const rows = [['🕘', 'Hours', b.hours], ['📍', 'Address', b.address], ['📞', 'Phone', b.phone && `<a href="tel:${esc(String(b.phone).replace(/[^+\d]/g, ''))}">${esc(b.phone)}</a>`], ['✉️', 'Email', b.email && `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>`]]
        .filter(([, , v]) => v);
      return rows.length ? `<div class="info">${rows.map(([i, l, v]) => `<div><span>${i}</span><b>${l}</b><div>${l === 'Phone' || l === 'Email' ? v : esc(v)}</div></div>`).join('')}</div>` : '';
    }
    // Testimonials come only from the account's approved records.
    case 'testimonial': {
      const t = ctx.testimonials?.[b.testimonialId];
      if (!t) return ctx.preview ? '<p class="warn" style="text-align:center">Pick a testimonial from your records (People → Testimonials).</p>' : '';
      return testimonialHtml(t, ctx);
    }
    case 'reviews': {
      // The ones chosen (in that order), or the newest approved ones.
      const all = ctx.testimonials || {};
      const chosen = (Array.isArray(b.pick) ? b.pick : []).map((x) => all[x]).filter(Boolean);
      const list = (chosen.length ? chosen : Object.values(all).sort((x, y) => y.id - x.id)).slice(0, Math.max(1, Math.min(12, Number(b.limit) || 3)));
      if (!list.length) return ctx.preview ? '<div class="ph"><b>Reviews show here</b><small>Only real ones you approve (People → Testimonials). Visitors don’t see this box until then.</small></div>' : '';
      const note = b.note ? `<p class="rv-note"${f('note')}>${esc(b.note)}</p>` : '';
      // One big quote at a time, with arrows (and swipe on phones).
      if (b.style === 'slider') {
        const slides = list.map((t) => `<figure class="rs-slide"><blockquote>“${esc(t.quote)}”</blockquote><figcaption>${t.photo ? `<img src="${esc(safeUrl(t.photo))}" alt="" loading="lazy">` : ''}<b>${esc(t.name)}</b>${t.detail ? `<span>${esc(t.detail)}</span>` : ''}</figcaption></figure>`).join('');
        const arrows = list.length > 1 ? '<button type="button" class="rs-btn rs-prev" aria-label="Previous"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m15 4-8 8 8 8"/></svg></button><button type="button" class="rs-btn rs-next" aria-label="Next"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m9 4 8 8-8 8"/></svg></button>' : '';
        return `<div class="rslide">${b.title ? `<h2 class="sec-t"${f('title')}>${starHl(esc(b.title))}</h2>` : ''}<div class="rs-wrap">${arrows}<div class="rs-track" tabindex="0">${slides}</div></div>${note}</div>`;
      }
      return `<div class="tcards n${Math.min(list.length, 3)}">${list.map((t) => testimonialHtml(t, ctx)).join('')}</div>${note}`;
    }
    case 'spacer':
      return `<div style="height:${Math.min(Math.max(Number(b.height) || 40, 0), 400)}px"></div>`;
    case 'divider':
      return '<hr>';
    // Your own HTML (embeds, widgets, forms from other tools). It runs in a sealed
    // frame, so it can't reach Rilly or the visitor's sign-in; it grows to fit.
    case 'html': {
      const code = String(b.code || '').slice(0, 60000);
      if (!code.trim()) return ctx.preview ? '<p style="text-align:center;opacity:.5">Custom HTML: paste your code in the panel</p>' : '';
      const doc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_top"><style>body{margin:0;font:17px/1.6 system-ui,sans-serif}</style></head><body>${code}<script>(function(){var s=function(){parent.postMessage({rillyHtml:${index},h:document.documentElement.scrollHeight},'*')};addEventListener('load',s);new ResizeObserver(s).observe(document.body);setTimeout(s,800)})()<\/script></body></html>`;
      return `<div class="custom-html"><iframe title="${esc(b.title || 'Embedded content')}" data-html="${index}" style="width:100%;border:0;height:${Math.max(20, Number(b.height) || 150)}px" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation" srcdoc="${esc(doc)}"></iframe></div>`;
    }
    default:
      return sections.renderSection(b, ctx, index, { href: linkOf }) ?? '';
  }
}

// Ad and analytics tags from the business's IDs (only known snippets, never raw code).
// Tag Manager can run any code, so it only loads on the business's own domain.
function trackingTags(code = {}, ownDomain = false) {
  const id = (v, re) => (re.test(String(v || '').trim()) ? String(v).trim() : '');
  const meta = id(code.meta, /^\d{6,20}$/), ga = id(code.ga4, /^G-[A-Z0-9]{4,15}$/i), tt = id(code.tiktok, /^[A-Z0-9]{10,30}$/i), gtm = ownDomain ? id(code.gtm, /^GTM-[A-Z0-9]{4,12}$/i) : '';
  return [
    ga && `<script async src="https://www.googletagmanager.com/gtag/js?id=${ga}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga}');</script>`,
    meta && `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${meta}');fbq('track','PageView');</script>`,
    tt && `<script>!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e){var n="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{};ttq._i[e]=[];ttq._u=n;var o=d.createElement("script");o.async=!0;o.src=n+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};ttq.load('${tt}');ttq.page()}(window,document,'ttq');</script>`,
    gtm && `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i;f.parentNode.insertBefore(j,f)})(window,document,'script','dataLayer','${gtm}');</script>`,
  ].filter(Boolean).join('\n');
}
// Type styles: system fonts only, so pages stay fast and private.
const TYPE_CSS = {
  elegant: `h1,h2,h3,.hero h1,.offer-t,.bul-t{font-family:"Iowan Old Style","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif;font-weight:600;letter-spacing:-.01em}
.eyebrow{font-family:system-ui,sans-serif;font-size:.78rem;letter-spacing:.24em;border:0;padding:0}body{line-height:1.7}`,
  // Typewriter: Special Elite for headlines and quotes, Oswald capitals for labels and buttons
  // (both open-source fonts, served from /fonts so pages don't call out to anyone).
  typewriter: `@font-face{font-family:"Special Elite";src:url(/fonts/special-elite.woff2) format("woff2");font-display:swap}
@font-face{font-family:Oswald;src:url(/fonts/oswald-500.woff2) format("woff2");font-weight:500;font-display:swap}
@font-face{font-family:Oswald;src:url(/fonts/oswald-600.woff2) format("woff2");font-weight:600;font-display:swap}
h1,h2,h3,.hero h1,.offer-t,.bul-t,.cv-title,.tcard blockquote,.faq summary,.price{font-family:"Special Elite","Courier New",Courier,monospace;font-weight:400;letter-spacing:0}
.eyebrow,.btn,.cta,.stats b,.cv-eyebrow,.tcard .tc-who b,.guar-t{font-family:Oswald,"Arial Narrow",Arial,sans-serif;font-weight:600;text-transform:uppercase;letter-spacing:.07em}
.eyebrow{font-size:.8rem;border-radius:4px}body{line-height:1.7}.tcard blockquote{font-style:normal}
@media(max-width:560px){.btn small{letter-spacing:.04em}.hero h1,.cover h1{letter-spacing:-.01em}}`,
  // Penpal: chunky Space Grotesk headlines, Courier Prime letters, pill buttons, big round cards.
  penpal: `@font-face{font-family:"Space Grotesk";src:url(/fonts/space-grotesk-700.woff2) format("woff2");font-weight:700;font-display:swap}
@font-face{font-family:"Space Grotesk";src:url(/fonts/space-grotesk-500.woff2) format("woff2");font-weight:500;font-display:swap}
@font-face{font-family:"Courier Prime";src:url(/fonts/courier-prime-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Courier Prime";src:url(/fonts/courier-prime-700.woff2) format("woff2");font-weight:700;font-display:swap}
body{font-family:"Courier Prime","Courier New",monospace;font-size:17.5px;line-height:1.75}
h1,h2,h3,.hero h1,.offer-t,.bul-t,.price,.an-v,.pc-body h3,.tcard .tc-who b,.faq summary,.cv-title{font-family:"Space Grotesk",system-ui,sans-serif;font-weight:700;letter-spacing:-.025em}
.btn,.eyebrow,.kick,.pc-price,input,select,textarea,.tick{font-family:"Space Grotesk",system-ui,sans-serif}
.btn{border-radius:999px;font-weight:700;transition:transform .2s ease,box-shadow .2s ease}.btn:hover{transform:translateY(-2px);box-shadow:0 14px 26px -14px var(--accent)}
.eyebrow{letter-spacing:.22em;font-weight:500;font-size:.78rem;border-radius:999px}
.card,.pcard,.tcard,.faq details,.guar,.optin,.pricing{border-radius:28px}
.hl{background:none;padding:0;text-decoration:underline;text-decoration-thickness:.12em;text-underline-offset:.14em;text-decoration-color:var(--hl)}`,
  // Editorial: a light book serif (Newsreader) set large, the second idea in italic colour,
  // small typewriter-style labels (IBM Plex Mono) and soft pill buttons. Cream, ink and one warm colour.
  editorial: `@font-face{font-family:Newsreader;src:url(/fonts/newsreader-300.woff2) format("woff2");font-weight:300;font-display:swap}
@font-face{font-family:Newsreader;src:url(/fonts/newsreader-300i.woff2) format("woff2");font-weight:300;font-style:italic;font-display:swap}
@font-face{font-family:Newsreader;src:url(/fonts/newsreader-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:Newsreader;src:url(/fonts/newsreader-400i.woff2) format("woff2");font-weight:400;font-style:italic;font-display:swap}
@font-face{font-family:"IBM Plex Mono";src:url(/fonts/plex-mono-400.woff2) format("woff2");font-weight:400;font-display:swap}
body{font-family:Newsreader,Georgia,serif;font-size:18.5px;line-height:1.65}
h1,h2,.hero h1,.sec-t,.cta-sec h2,.cv-words h1,.offer-t,.bul-t,.rvl-words h2,.orb h2,.hphoto h1{font-family:Newsreader,Georgia,serif;font-weight:300;letter-spacing:-.025em;line-height:1.04}
main .hero-min h1,main .hero-split h1,main .hero h1{font-size:clamp(2.9rem,7.6vw,5.8rem);line-height:1}main .hero-min{padding:10vh 0 6vh;max-width:980px}main .hero-min p{font-size:1.3rem;max-width:640px}main .hero-min .hero-cta{margin-top:30px}.sec-t,.cta-sec h2{font-size:clamp(2.2rem,5vw,3.6rem)}
h3,.pc-body h3,.faq summary,.tcard .tc-who b,.price{font-family:Newsreader,Georgia,serif;font-weight:400;letter-spacing:-.01em}
.hl{background:none;padding:0;font-style:italic;color:var(--accent)}.band-dark .hl,.cover .hl{color:color-mix(in srgb,var(--accent) 55%,#fff)}
.eyebrow,.kick,.cv-eye,.hp-eye,.stp-n,.bt-k,.logos-t,.ev-where{font-family:"IBM Plex Mono",ui-monospace,monospace;font-size:.74rem;letter-spacing:.02em;text-transform:none;color:var(--accent);background:none;border:0;padding:0;font-weight:400;font-style:normal}
.btn,input,select,textarea{font-family:system-ui,-apple-system,"Segoe UI",sans-serif}.btn{border-radius:999px;font-weight:500}.btn.big{border-radius:999px;box-shadow:none}
.card,.pcard,.tcard,.faq details,.optin,.pricing,.guar{border-radius:14px}.tcard blockquote{font-size:1.1rem}`,
  // Prestige: Montserrat capitals (bold italic headlines, wide tracking), Oswald buttons,
  // square corners and a short rule under section headings. Black, white and one metal.
  prestige: `@font-face{font-family:Montserrat;src:url(/fonts/montserrat-700.woff2) format("woff2");font-weight:700;font-display:swap}
@font-face{font-family:Montserrat;src:url(/fonts/montserrat-700i.woff2) format("woff2");font-weight:700;font-style:italic;font-display:swap}
@font-face{font-family:Montserrat;src:url(/fonts/montserrat-600.woff2) format("woff2");font-weight:600;font-display:swap}
@font-face{font-family:Oswald;src:url(/fonts/oswald-600.woff2) format("woff2");font-weight:600;font-display:swap}
@font-face{font-family:"Great Vibes";src:url(/fonts/great-vibes.woff2) format("woff2");font-display:swap}
body{line-height:1.75;letter-spacing:.01em}
h1,h2,.hero h1,.sec-t,.cta-sec h2,.offer-t,.bul-t,.cv-words h1,.tl-t,.ev-t{font-family:Montserrat,system-ui,sans-serif;font-weight:700;font-style:italic;text-transform:uppercase;letter-spacing:.05em;line-height:1.12}
h3,.pc-body h3,.tcard .tc-who b,.faq summary,.price,.stats b{font-family:Montserrat,system-ui,sans-serif;font-weight:700;letter-spacing:.06em}
h3,.pc-body h3{text-transform:uppercase;font-size:1.02rem}
.eyebrow,.kick,.cv-eye,.hp-eye{font-family:Montserrat,system-ui,sans-serif;font-weight:700;font-style:italic;text-transform:uppercase;letter-spacing:.16em;color:var(--accent);background:none;border:0;padding:0;border-radius:0}
.btn{font-family:Oswald,"Arial Narrow",Arial,sans-serif;font-weight:600;text-transform:uppercase;letter-spacing:.14em;border-radius:0;color:#111;transition:transform .2s,filter .2s}.btn:hover{filter:brightness(1.08);transform:translateY(-1px)}
.btn.big{border-radius:0;box-shadow:none}.band-dark .btn,.band-brand .btn{color:#111}
.card,.pcard,.tcard,.faq details,.guar,.optin,.pricing,.tile,.offer,.sec-img{border-radius:0}
.hl{background:none;padding:0;color:var(--accent)}
.sec-t::after,.cta-sec h2::after,main h2[style*="center"]::after,main h1[style*="center"]:not(.hero h1)::after{content:"";display:block;width:46px;height:3px;background:currentColor;margin:18px auto 0;opacity:.85}
.tcard blockquote{font-style:italic}.band-dark :is(.pcard,.optin,.pricing) .btn{color:#111}.pcard .pc-img,.pcard .pc-img img{border-radius:0}
.pcards.n2{grid-template-columns:repeat(2,minmax(0,340px));justify-content:center}@media(max-width:640px){.pcards.n2{grid-template-columns:1fr}}
header.site{background:#0a0a0a;border-bottom:0}header.site .brand{color:#fff;font-family:Montserrat,system-ui,sans-serif;text-transform:uppercase;letter-spacing:.12em;font-size:1rem}
header.site nav a{color:#fff;font-family:Montserrat,system-ui,sans-serif;font-weight:700;font-size:.78rem;text-transform:uppercase;letter-spacing:.16em;opacity:.9}header.site nav a[aria-current]{color:var(--accent);border-bottom-color:var(--accent)}.burger{color:#fff}`,
  modern: `h1,h2,h3{font-weight:800;letter-spacing:-.035em}.hero h1{font-weight:800;letter-spacing:-.04em}
.eyebrow{font-size:.75rem;font-weight:700;letter-spacing:.2em;border:0;padding:6px 12px;border-radius:99px;background:color-mix(in srgb,currentColor 12%,transparent)}.btn{border-radius:99px}`,
};
// What search engines, AI assistants and link previews read: the page's one true
// address, a social card, and structured data about the page and the business.
function seoHead({ title, description, url, business, blocks, logo, embed }) {
  const seo = require('./seo');
  const image = seo.firstImage(blocks);
  return [
    embed ? '<meta name="robots" content="noindex">' : '',
    url && !embed ? `<link rel="canonical" href="${esc(url)}">` : '',
    `<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}">`,
    description ? `<meta property="og:description" content="${esc(description)}">` : '',
    url ? `<meta property="og:url" content="${esc(url)}">` : '',
    business ? `<meta property="og:site_name" content="${esc(business)}">` : '',
    image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">',
    business ? `<script type="application/ld+json">${seo.jsonLd({ business, url, title, description, blocks, image, logo })}</script>` : '',
  ].filter(Boolean).join('\n');
}
// Custom CSS can't close its <style> tag or pull in other files.
const cleanCss = (css) => String(css || '').slice(0, 40000).replace(/<\/?\s*style/gi, '').replace(/@import[^;]*;?/gi, '');
// Inside another website: tell the host page how tall we are, and open links in the top window.
const EMBED_STYLE = 'main{padding:28px 20px}.hero.first,.hero-min.first,.hero-split.first{margin-top:-28px}body{background:transparent}';
// Click tracking on live pages: each button or link click (its words and block), and the
// deepest block each visit reached. Sent quietly with sendBeacon; also to Google Analytics
// as "rilly_click" when GA is on the page. No cookies; a visit is one page load.
const trackScript = (url) => `<script>(function(){var u=${JSON.stringify(url).replace(/</g, '\\u003c')},v=Math.random().toString(36).slice(2,12),n=0,deep=-1,sentDeep=-1;
function send(o){if(n++>60)return;o.v=v;var b=JSON.stringify(o);try{if(navigator.sendBeacon&&navigator.sendBeacon(u,new Blob([b],{type:'application/json'})))return}catch(e){}fetch(u,{method:'POST',body:b,headers:{'content-type':'application/json'},keepalive:true}).catch(function(){})}
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a,button,input[type=submit],summary');if(!a)return;var bl=a.closest('[data-bi]'),i=bl?+bl.dataset.bi:-1,l=(a.innerText||a.value||a.getAttribute('aria-label')||'').trim().split('\\n')[0].slice(0,80);if(!l)return;send({k:'c',l:l,b:i});if(window.gtag)window.gtag('event','rilly_click',{click_text:l,block:i})},true);
if('IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting){var i=+x.target.dataset.bi;if(i>deep)deep=i;io.unobserve(x.target)}})},{threshold:.3});document.querySelectorAll('[data-bi]').forEach(function(b){io.observe(b)})}
function flush(){if(deep>sentDeep){sentDeep=deep;send({k:'r',b:deep})}}
addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')flush()});addEventListener('pagehide',flush);setTimeout(flush,15000)})()</script>`;
const EMBED_SCRIPT = `<script>(function(){var s=function(){parent.postMessage({rillyEmbed:Math.ceil(document.body.getBoundingClientRect().height)},'*')};addEventListener('load',s);new ResizeObserver(s).observe(document.body);document.querySelectorAll('a[href^="http"]').forEach(function(a){if(a.host!==location.host)a.target='_top'})})()</script>`;
// The quote slider's arrows: slide the track by one quote (wraps round at the ends).
const SLIDER_SCRIPT = `<script>document.querySelectorAll('.rslide').forEach(function(s){var t=s.querySelector('.rs-track');if(!t)return;var go=function(d){var w=t.clientWidth,n=Math.round(t.scrollLeft/w)+d,m=t.children.length;n=(n+m)%m;t.scrollTo({left:n*w,behavior:'smooth'})};
var p=s.querySelector('.rs-prev'),x=s.querySelector('.rs-next');if(p)p.onclick=function(){go(-1)};if(x)x.onclick=function(){go(1)};t.addEventListener('keydown',function(e){if(e.key==='ArrowLeft')go(-1);if(e.key==='ArrowRight')go(1)})})</script>`;
// The letter reveal: as the band scrolls past, the big letter grows until the picture inside fills the screen.
const REVEAL_SCRIPT = `<script>(function(){var still=matchMedia('(prefers-reduced-motion: reduce)').matches;document.querySelectorAll('.rvl').forEach(function(s){if(still){s.classList.add('static');return}
var f=function(){var r=s.getBoundingClientRect(),t=Math.max(1,s.offsetHeight-innerHeight),p=Math.min(1,Math.max(0,-r.top/t));s.style.setProperty('--p',p.toFixed(3))};addEventListener('scroll',f,{passive:true});addEventListener('resize',f);f()})})()</script>`;
// Pinned steps: the picture beside the steps changes to match the step being read.
const STEPS_SCRIPT = `<script>(function(){if(!('IntersectionObserver' in window))return;document.querySelectorAll('.stp').forEach(function(s){s.classList.add('js');var items=s.querySelectorAll('.stp-item'),pics=s.querySelectorAll('.stp-pic');
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(!e.isIntersecting)return;var k=+e.target.dataset.st;items.forEach(function(x,i){x.classList.toggle('on',i===k)});pics.forEach(function(x,i){x.classList.toggle('on',i===k)})})},{rootMargin:'-45% 0px -45% 0px'});items.forEach(function(x){io.observe(x)})})})()</script>`;
// Per-block motion, chosen in the editor's Motion menu.
const ANIM_IN = ['fade', 'rise', 'drop', 'left', 'right', 'zoom', 'pop', 'blur', 'flip', 'wipe'];
const ANIM_OUT = ['fade', 'shrink', 'slide', 'blur'];
const ANIM_LOOP = ['float', 'pulse', 'tilt', 'parallax'];
const ANIM_CSS = `<style>
[data-anim]{--ad:.8s}[data-speed=slow]{--ad:1.3s}[data-speed=quick]{--ad:.45s}
.an,.an-pre{transition:opacity var(--ad) cubic-bezier(.2,.7,.2,1),transform var(--ad) cubic-bezier(.2,.7,.2,1),filter var(--ad) ease,clip-path var(--ad) cubic-bezier(.6,0,.2,1)}
.an-pre[data-anim=fade]{opacity:0}.an-pre[data-anim=rise]{opacity:0;transform:translateY(46px)}.an-pre[data-anim=drop]{opacity:0;transform:translateY(-46px)}
.an-pre[data-anim=left]{opacity:0;transform:translateX(-70px)}.an-pre[data-anim=right]{opacity:0;transform:translateX(70px)}
.an-pre[data-anim=zoom]{opacity:0;transform:scale(.86)}.an-pre[data-anim=pop]{opacity:0;transform:scale(.55)}[data-anim=pop].an{transition-timing-function:cubic-bezier(.34,1.56,.64,1)}
.an-pre[data-anim=blur]{opacity:0;filter:blur(16px)}.an-pre[data-anim=flip]{opacity:0;transform:perspective(900px) rotateX(40deg);transform-origin:50% 0}
[data-anim=wipe]>*{transition:clip-path var(--ad) cubic-bezier(.6,0,.2,1)}.an-pre[data-anim=wipe]>*{clip-path:inset(0 100% 0 0)}[data-anim=wipe].an>*{clip-path:inset(0 0 0 0)}
[data-out]>*{--o:0}[data-out=fade]>*{opacity:calc(1 - var(--o))}[data-out=shrink]>*{opacity:calc(1 - var(--o) * .8);transform:scale(calc(1 - var(--o) * .16))}
[data-out=slide]>*{opacity:calc(1 - var(--o));transform:translateX(calc(var(--o) * -90px))}[data-out=blur]>*{opacity:calc(1 - var(--o) * .9);filter:blur(calc(var(--o) * 10px))}
[data-loop=float]>*{animation:an-float 6s ease-in-out infinite}@keyframes an-float{50%{transform:translateY(-10px)}}
[data-loop=pulse] :is(.btn,button[type=submit]){animation:an-pulse 2.4s ease-out infinite}@keyframes an-pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 55%,transparent)}70%,100%{box-shadow:0 0 0 16px transparent}}
[data-loop=tilt] .an-tilt{transition:transform .25s ease;transform-style:preserve-3d;will-change:transform}
[data-loop=parallax]{overflow:clip}[data-loop=parallax] img{transform:translateY(var(--py,0)) scale(1.12);will-change:transform}
@media(prefers-reduced-motion:reduce){[data-loop]>*,[data-loop] .btn{animation:none!important}}
</style>`;
// Plays it on the live page: in as it scrolls into view (lists one by one), out as it scrolls away, and the loops.
const ANIM_SCRIPT = `${ANIM_CSS}<script>(function(){var still=matchMedia('(prefers-reduced-motion: reduce)').matches;if(still)return;
var LISTS='.cards,.tiles,.pcards,.tcards,.evs,.stats,.bento,.pstack,.logos,.bul,.offer-rows,.stp-list';
var ins=[].slice.call(document.querySelectorAll('[data-anim]'));ins.forEach(function(w){var list=w.querySelector(LISTS),kids=list&&list.children.length>1?[].slice.call(list.children):null;
if(kids){kids.forEach(function(k,i){k.setAttribute('data-anim',w.dataset.anim);k.style.setProperty('--ad',getComputedStyle(w).getPropertyValue('--ad'));k.style.transitionDelay=Math.min(i,8)*110+'ms';k.classList.add('an-pre')});w.removeAttribute('data-anim')}else w.classList.add('an-pre')});
var io='IntersectionObserver' in window&&new IntersectionObserver(function(es){es.forEach(function(e){if(!e.isIntersecting)return;var t=e.target;t.classList.add('an');t.classList.remove('an-pre');io.unobserve(t)})},{threshold:.15,rootMargin:'0px 0px -30px 0px'});
document.querySelectorAll('.an-pre').forEach(function(t){if(io)io.observe(t);else t.classList.remove('an-pre')});
var outs=[].slice.call(document.querySelectorAll('[data-out]')),pars=[].slice.call(document.querySelectorAll('[data-loop=parallax] img'));
var tick=function(){var h=innerHeight;outs.forEach(function(w){var c=w.firstElementChild;if(!c)return;var r=w.getBoundingClientRect(),o=r.bottom<h*.45?Math.min(1,Math.max(0,1-r.bottom/(h*.45))):0;c.style.setProperty('--o',o.toFixed(3))});
pars.forEach(function(im){var r=im.getBoundingClientRect();if(r.bottom<0||r.top>h)return;im.style.setProperty('--py',((r.top+r.height/2-h/2)*-.08).toFixed(1)+'px')})};
if(outs.length||pars.length){addEventListener('scroll',function(){requestAnimationFrame(tick)},{passive:true});tick()}
if(matchMedia('(hover:hover)').matches)document.querySelectorAll('[data-loop=tilt]').forEach(function(w){var ts=w.querySelectorAll('.card,.tile,.pcard,.tcard,.bt,.pcard-s,.pricing,.offer');if(!ts.length)ts=[w.firstElementChild];
[].forEach.call(ts,function(t){if(!t)return;t.classList.add('an-tilt');t.addEventListener('mousemove',function(e){var r=t.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;t.style.transform='perspective(800px) rotateY('+(x*10).toFixed(2)+'deg) rotateX('+(-y*10).toFixed(2)+'deg) translateY(-3px)'});
t.addEventListener('mouseleave',function(){t.style.transform=''})})})})()</script>`;
// In the editor: loops run; a chosen entrance or exit plays when the Motion menu asks (nothing hides while editing).
const PREVIEW_ANIM_SCRIPT = `${ANIM_CSS}<script>addEventListener('message',function(e){var d=e.data;if(!d||d.ff!=='play')return;var w=document.querySelector('[data-bi="'+d.i+'"]');if(!w)return;
w.scrollIntoView({block:'center',behavior:'instant'});var c=w.firstElementChild;
if(d.out&&c){var t0=performance.now();var f=function(n){var p=Math.min(1,(n-t0)/900),o=p<.5?p*2:2-p*2;c.style.setProperty('--o',o.toFixed(3));if(p<1)requestAnimationFrame(f);else c.style.removeProperty('--o')};requestAnimationFrame(f);return}
if(!w.dataset.anim)return;w.classList.remove('an');w.classList.add('an-pre');void w.offsetWidth;setTimeout(function(){w.classList.add('an');w.classList.remove('an-pre')},60)})</script>`;
// Gentle motion: sections rise into place as they scroll into view, and numbers count up.
// Only when the visitor hasn't asked for less motion; without JavaScript everything just shows.
const MOTION_SCRIPT = `<style>.mo [data-mo]{opacity:0;transform:translateY(26px);transition:opacity .7s ease,transform .7s cubic-bezier(.2,.7,.2,1)}.mo [data-mo].in{opacity:1;transform:none}</style>
<script>(function(){if(!('IntersectionObserver' in window)||matchMedia('(prefers-reduced-motion: reduce)').matches)return;document.documentElement.classList.add('mo');
var els=[].slice.call(document.querySelectorAll('main>[data-bi],main>div:not([data-bi]),.band-in>[data-bi],.band-in>div,.cards>.card,.tiles>.tile,.pcards>.pcard,.tcards>.tcard,.evs>.ev,.pstack>.pcard-s,.stats>div,.logos>img'));
els.forEach(function(e,i){if(e.querySelector('.hphoto.first,.cover.first')||e.closest('[data-anim]'))return;e.setAttribute('data-mo','');var sib=e.parentNode.children,k=[].indexOf.call(sib,e);if(k>0&&e.parentNode.matches('.cards,.tiles,.pcards,.tcards,.evs,.stats,.logos,.pstack'))e.style.transitionDelay=Math.min(k,5)*90+'ms'});
var count=function(b){var m=b.textContent.match(/^(\\D*)([\\d,]+(?:\\.\\d+)?)(.*)$/);if(!m)return;var end=parseFloat(m[2].replace(/,/g,'')),dec=(m[2].split('.')[1]||'').length,comma=m[2].indexOf(',')>-1,t0=null;
var fmt=function(v){var s=v.toFixed(dec);return comma?s.replace(/\\B(?=(\\d{3})+(?!\\d))/g,','):s};var step=function(ts){t0=t0||ts;var p=Math.min(1,(ts-t0)/1300);b.textContent=m[1]+fmt(end*(1-Math.pow(1-p,3)))+m[3];if(p<1)requestAnimationFrame(step)};requestAnimationFrame(step)};
var io=new IntersectionObserver(function(es){es.forEach(function(x){if(!x.isIntersecting)return;x.target.classList.add('in');io.unobserve(x.target);x.target.querySelectorAll&&x.target.querySelectorAll('.stats b').forEach(count);if(x.target.matches('.stats>div'))x.target.querySelectorAll('b').forEach(count)})},{threshold:.12,rootMargin:'0px 0px -40px 0px'});
els.forEach(function(e){if(e.hasAttribute('data-mo'))io.observe(e)})})()</script>`;
// On phones: the page's main button stays at the bottom of the screen once its own button has scrolled away.
const STICKY_SCRIPT = `<script>(function(){var a=document.querySelector('main a.btn[href="#form"],main a.btn[href^="/f/"],main a.btn.big,main a.btn');if(!a)return;var bar=document.createElement('div');bar.className='sticky-cta';var c=a.cloneNode(true);c.className='btn';c.querySelectorAll('small,svg').forEach(function(x){x.remove()});bar.appendChild(c);document.body.appendChild(bar);
var target=document.getElementById('form');var show=function(){var r=a.getBoundingClientRect(),past=r.bottom<0,f=target&&target.getBoundingClientRect(),atForm=f&&f.top<innerHeight&&f.bottom>0;bar.classList.toggle('on',past&&!atForm)};addEventListener('scroll',show,{passive:true});show()})()</script>
<style>.sticky-cta{position:fixed;left:0;right:0;bottom:0;z-index:50;padding:10px 14px calc(10px + env(safe-area-inset-bottom));background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(8px);box-shadow:0 -8px 24px -12px rgba(0,0,0,.25);transform:translateY(110%);transition:transform .3s}
.sticky-cta.on{transform:none}.sticky-cta .btn{display:block;width:100%;text-align:center}@media(min-width:761px){.sticky-cta{display:none}}</style>`;
const HTML_RESIZE = `<script>addEventListener('message',function(e){var d=e.data;if(!d||d.rillyHtml===undefined)return;var f=document.querySelector('iframe[data-html="'+d.rillyHtml+'"]');if(f&&e.source===f.contentWindow)f.style.height=Math.min(Math.max(20,d.h),20000)+'px'})</script>`;

function renderPage({ title, blocks, settings = {}, nextUrl = '#', noUrl = '#', formAction = '#', buyAction = '#', trackAction = '', products = {}, preview = false, oneClick = null, site = null, pageHref = (slug) => `#${slug}`, testimonials = {}, business = '', code = {}, ownDomain = false, embed = false, url = '', logo = '', coupons = false, course = null, webinar = null }) {
  const bg = color(settings.background, '#ffffff');
  const fg = color(settings.textColor, '#1f2937');
  const accent = color(settings.accent, '#4f46e5');
  const width = Math.min(Math.max(Number(settings.width) || 720, 360), 1200);
  const ctx = { nextUrl, noUrl, formAction, buyAction, products, preview, accent, background: bg, oneClick, pageHref, testimonials, business, coupons, webinar };
  // Websites get a menu across the top and a footer.
  // A course shows its own menu (lessons and progress) instead of the site menu.
  const logoImg = logo && /^(https?:\/\/|\/u\/)/.test(logo) ? `<img class="site-logo" src="${esc(logo)}" alt="${esc(business || site?.name || '')}">` : '';
  // Pages without a site menu show the logo small at the top.
  const logoBar = logoImg && !site && !embed && !course ? `<div class="logo-bar">${logoImg}</div>` : '';
  const nav = site && !course ? `<header class="site"><div class="in"><a class="brand" href="${esc(site.home)}">${logoImg}<span>${esc(site.name)}</span></a>
    <input type="checkbox" id="mnu" hidden><label for="mnu" class="burger" aria-label="Menu">☰</label>
    <nav>${site.links.map((l) => `<a href="${esc(l.href)}"${l.active ? ' aria-current="page"' : ''}>${esc(l.label)}</a>`).join('')}</nav></div></header>` : '';
  const foot = site ? `<footer class="site"><div class="in"><b>${esc(site.name)}</b><nav>${(course ? [] : site.links).map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join('')}</nav>
    <small>© ${new Date().getFullYear()} ${esc(site.name)}</small></div></footer>` : '';
  const list = blocks || [];
  // The page's deep colour (dark bands, notice bar): the banner's colour when there is one.
  const heroBg = list.find((b) => b.type === 'hero' && /^#[0-9a-f]{6}$/i.test(b.background || ''))?.background;
  const deep = heroBg || `color-mix(in srgb,${accent} 62%,#0a0d12)`;
  // A block's motion (how it comes in, how it leaves, what it does while on screen) rides on its wrapper.
  const motionAttrs = (b) => {
    if (!b) return '';
    const a = ANIM_IN.includes(b.anim) ? ` data-anim="${b.anim}"` : '';
    const o = ANIM_OUT.includes(b.animOut) ? ` data-out="${b.animOut}"` : '';
    const l = ANIM_LOOP.includes(b.animLoop) ? ` data-loop="${b.animLoop}"` : '';
    const s = a && ['slow', 'quick'].includes(b.animSpeed) ? ` data-speed="${b.animSpeed}"` : '';
    return a + o + l + s;
  };
  // Show on phones only or computers only (the editor shows it faded, labelled, at the other size).
  const onlyOn = (b) => (b?.device === 'phone' ? ' class="only-phone"' : b?.device === 'computer' ? ' class="only-desk"' : '');
  const at = (b) => { const s = atSeconds(b?.showAt); return !s ? '' : preview ? ` data-atlabel="Shows at ${esc(String(b.showAt).trim())}"` : ` data-at="${s}"`; };
  const wrap = (i, html) => `<div data-bi="${i}"${onlyOn(list[i])}${motionAttrs(list[i])}${at(list[i])}>${html}</div>`;
  const parts = [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    // Two columns: blocks between "cols" and its "colbreak" sit on the left, the rest up to
    // "colend" on the right. Each side holds any blocks; on phones the sides stack.
    if (b.type === 'colbreak' || b.type === 'colend') continue; // a stray marker
    if (b.type === 'cols') {
      let br = -1, end = -1;
      for (let j = i + 1; j < list.length; j++) {
        if (list[j].type === 'cols') break;
        if (list[j].type === 'colbreak' && br < 0) br = j;
        if (list[j].type === 'colend') { end = j; break; }
      }
      if (end < 0) continue;
      if (br < 0) br = end;
      const col = (from, to, dropAt) => {
        const kids = [];
        for (let j = from; j < to; j++) {
          if (['cols', 'colbreak', 'colend'].includes(list[j].type)) continue;
          const h = renderBlock(list[j], ctx, j);
          if (h || preview) kids.push(wrap(j, h));
        }
        return `<div class="col">${kids.join('\n') || (preview ? `<div class="ph col-ph" data-dropat="${dropAt}">Drop a block here<small>or drag one in from the list</small></div>` : '')}</div>`;
      };
      const ratio = ['wide-left', 'wide-right'].includes(b.ratio) ? b.ratio : 'half';
      const html = `<section class="cols r-${ratio}${b.valign === 'top' ? ' v-top' : ''}">${col(i + 1, br, br)}${col(br + 1, end, end)}</section>`;
      parts.push({ band: ['soft', 'dark', 'brand', 'sunset'].includes(b.band) ? b.band : '', html: preview ? `<div data-bc="${i}">${html}</div>` : html });
      i = end; continue;
    }
    // A cover banner can hold the sign-up form that follows it.
    if (b.type === 'hero' && b.style === 'cover' && b.formHere && list[i + 1]?.type === 'form') {
      ctx.coverForm = renderBlock(list[i + 1], ctx, i + 1);
      parts.push({ band: '', html: wrap(i, renderBlock(b, ctx, i)) + (preview ? `<div data-bi="${i + 1}" hidden></div>` : '') });
      ctx.coverForm = ''; i++; continue;
    }
    const band = ['soft', 'dark', 'brand', 'sunset'].includes(b.band) && !['hero', 'notice'].includes(b.type) ? b.band : '';
    const html = renderBlock(b, ctx, i);
    if (!html && !preview) continue; // nothing to show (e.g. reviews before any are approved): no empty band
    parts.push({ band, html: wrap(i, html) });
  }
  // Neighbouring blocks on the same background share one full-width band.
  const groups = [];
  for (const p of parts) { const g = groups.at(-1); if (p.band && g?.band === p.band) g.html.push(p.html); else groups.push({ band: p.band, html: [p.html] }); }
  const body = groups.map((g, k) => (g.band ? `<section class="band band-${g.band}${k === 0 ? ' first' : ''}${k === groups.length - 1 ? ' last' : ''}"><div class="band-in">${g.html.join('\n')}</div></section>` : g.html.join('\n'))).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(settings.seoTitle || title)}</title>
${settings.seoDescription ? `<meta name="description" content="${esc(settings.seoDescription)}">` : ''}
${preview ? '' : seoHead({ title: settings.seoTitle || title, description: settings.seoDescription || settings.seoSummary || '', url, business, blocks: blocks || [], logo, embed })}
<style>
*{box-sizing:border-box}:root{--bg:${bg};--fg:${fg};--accent:${accent};--deep:${deep};--w:${width}px;--hl:${/^#[0-9a-f]{6}$/i.test(settings.highlight || '') ? settings.highlight : `color-mix(in srgb,${accent} 38%,#fff)`}}body{margin:0;background:${bg};color:${fg};font:17px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:${width}px;margin:0 auto;padding:48px 20px}
h1{font-size:clamp(1.8rem,4.5vw,2.4rem);line-height:1.15;margin:.4em 0}h1,h2,h3,p{overflow-wrap:break-word;text-wrap:balance}
/* Breathing room: every block sits at least 28px from the next. */
main>*+*{margin-top:28px}main>*:last-child{margin-bottom:8px}.hero:not(.first){margin-top:48px}h2{font-size:1.8rem;line-height:1.2;margin:.5em 0}h3{font-size:1.3rem;margin:.5em 0}
.txt{margin:.8em 0}img{max-width:100%;height:auto;border-radius:10px}
.btn{display:inline-block;background:${accent};color:#fff;border:0;padding:15px 30px;border-radius:10px;font:600 1.05rem system-ui,sans-serif;text-decoration:none;cursor:pointer}
.btn:hover{filter:brightness(1.1)}
.optin{display:flex;flex-direction:column;gap:10px;max-width:440px;margin:20px auto}
.optin input{padding:14px 16px;border:1px solid #d1d5db;border-radius:10px;font-size:1rem}
.optin .btn{width:100%}.hp{position:absolute;left:-9999px}
.video{position:relative;padding-top:56.25%;margin:20px 0}.video iframe{position:absolute;inset:0;width:100%;height:100%;border:0;border-radius:10px}
hr{border:0;border-top:1px solid rgba(0,0,0,.12);margin:28px 0}
body{overflow-x:hidden;overscroll-behavior-x:none}
.hero{position:relative;margin:0 calc(50% - 50vw) 40px;padding:64px 24px 110px;text-align:center}
.hero.first{margin-top:-48px}.hero h1{max-width:820px;margin:.2em auto;font-size:clamp(2rem,5vw,3.3rem);font-weight:800}
.hero p{max-width:640px;margin:12px auto 0;font-size:1.15rem;opacity:.92}
.eyebrow{display:inline-block;letter-spacing:.18em;text-transform:uppercase;font-size:.95rem;padding-bottom:4px;border-bottom:2px solid currentColor;margin-bottom:10px}
.wave{position:absolute;left:0;bottom:-1px;width:100%;height:70px}
.pricing{max-width:680px;margin:24px auto;padding:32px 28px;border:1px solid rgba(0,0,0,.14);border-radius:6px;text-align:center;background:#fff;color:#1f2937}
.badge{display:inline-block;background:#fee2e2;color:#ef4444;border-radius:99px;padding:4px 12px;font-size:.85rem;letter-spacing:.03em}
.was{text-decoration:line-through;font-size:1.4rem;margin-top:10px;opacity:.85}
.price{font-size:5.5rem;font-weight:800;line-height:1;margin:14px 0 6px;color:#3f3f46}
.price sup{font-size:1.9rem;vertical-align:top;position:relative;top:.35em;margin-right:2px}
.billing{font-size:1.45rem}.note{font-weight:600;font-size:.95rem;margin-top:4px}
.pricing h3{font-size:1.6rem;margin:28px 0 16px}
.features{list-style:none;padding:0;margin:0 0 28px;display:grid;grid-template-columns:1fr 1fr;gap:10px 28px;text-align:left}
.features li{position:relative;padding-left:40px;line-height:1.35}
.features li::before{content:"✓";position:absolute;left:0;top:-1px;width:22px;height:22px;border:2px solid ${accent};color:${accent};border-radius:4px;display:grid;place-items:center;font-weight:800;font-size:.85rem}
.consent{display:flex;gap:8px;align-items:flex-start;text-align:left;font-size:.8rem;opacity:.85;margin:4px 0 10px}.consent input{width:auto;margin-top:3px}.testimonial{margin:28px auto;max-width:560px;text-align:center}.testimonial img{width:64px;height:64px;border-radius:50%;object-fit:cover}.testimonial blockquote{font-size:1.15rem;font-style:italic;margin:10px 0}.testimonial figcaption{font-weight:600}.testimonial figcaption span{font-weight:400;opacity:.7}.pimg{width:100%;max-height:320px;object-fit:cover;border-radius:10px;margin-bottom:14px}.bump{display:flex;gap:10px;align-items:flex-start;text-align:left;border:2px dashed #f59e0b;background:#fffbeb;border-radius:8px;padding:12px;margin:0 0 14px;cursor:pointer;font-size:.95rem}.bump input{margin-top:4px;width:18px;height:18px}.pemail{display:block;width:100%;margin:0 0 12px;padding:14px 16px;border:1px solid #d1d5db;border-radius:8px;font:inherit}.pricing form{margin:0}.plans{display:grid;gap:8px;margin:0 0 14px;text-align:left}.plans label{display:flex;gap:10px;align-items:center;border:1px solid #d1d5db;border-radius:8px;padding:12px 14px;cursor:pointer}.plans label:has(input:checked){border-color:currentColor;box-shadow:0 0 0 1px currentColor}.plans input{width:18px;height:18px;margin:0}.pcode{text-align:left;margin:0 0 14px;font-size:.95rem}.pcode summary{cursor:pointer;opacity:.8}.pcode-row{display:flex;gap:8px;margin-top:8px}.pcode-row input{flex:1;min-width:0;padding:10px 12px;border:1px solid #d1d5db;border-radius:8px;font:inherit;text-transform:uppercase}.pcode-row input::placeholder{text-transform:none}.pcode-go{padding:10px 16px;border:1px solid #d1d5db;background:#f9fafb;border-radius:8px;font:inherit;cursor:pointer}.pcode-msg{font-size:.88rem;margin-top:6px}.pcode-msg.ok{color:#15803d}.pcode-msg.bad{color:#b91c1c}.cta{display:block;width:100%;font-size:1.6rem;padding:16px 20px;border-radius:6px;font-weight:700}
.cta small{display:block;font-size:.8rem;font-weight:400;margin-top:6px;opacity:.95}
.warn{color:#b45309;font-size:.85rem}.oneclick{font-size:.85rem;opacity:.75;margin:10px 0 0}
@media(max-width:560px){.features{grid-template-columns:1fr}.price{font-size:4.2rem}.cta{font-size:1.25rem}}
header.site{position:sticky;top:0;z-index:5;background:color-mix(in srgb,${bg} 92%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid color-mix(in srgb,${fg} 10%,transparent)}
header.site .in,footer.site .in{max-width:${width}px;margin:0 auto;padding:14px 20px;display:flex;align-items:center;gap:20px;flex-wrap:wrap}
header.site .brand{font-weight:800;font-size:1.15rem;color:${fg};text-decoration:none;margin-right:auto;display:inline-flex;align-items:center;gap:10px}
header.site .site-logo{height:36px;width:auto;max-width:160px;object-fit:contain}
.logo-bar{text-align:center;padding:18px 16px;background:${bg}}.logo-bar .site-logo{height:72px;width:auto;max-width:300px;object-fit:contain}@media(max-width:600px){.logo-bar .site-logo{height:56px}}
header.site nav{display:flex;gap:18px;flex-wrap:wrap}header.site nav a,footer.site nav a{color:${fg};text-decoration:none;opacity:.8;font-weight:500}
header.site nav a[aria-current]{opacity:1;color:${accent};border-bottom:2px solid ${accent}}
.burger{display:none;cursor:pointer;font-size:1.4rem}
footer.site{border-top:1px solid color-mix(in srgb,${fg} 10%,transparent);margin-top:40px;font-size:.9rem}footer.site nav{display:flex;gap:14px;flex-wrap:wrap;margin-right:auto}footer.site small{opacity:.6}
.bul-wrap{margin:22px 0}.bul-t{margin:0 0 10px;font-size:1.15rem}
.bul{list-style:none;padding:0;margin:0 auto;display:inline-grid;gap:10px;text-align:left;max-width:100%}
.bul li{display:flex;gap:10px;align-items:flex-start;line-height:1.5}
.bul .tick,.offer .tick{flex:none;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:color-mix(in srgb,${accent} 14%,${bg});color:${accent};margin-top:1px}
.bul.dot{list-style:disc;padding-left:1.3em;display:block}.bul.dot li{display:list-item}
.bul.number{list-style:decimal;padding-left:1.4em;display:block}.bul.number li{display:list-item;padding-left:4px}
.offer{max-width:560px;margin:28px auto;border:2px solid color-mix(in srgb,${accent} 35%,transparent);border-radius:16px;padding:22px 24px;background:color-mix(in srgb,${accent} 3%,${bg});text-align:left}
.offer-t{margin:0 0 14px;font-size:1.25rem;text-align:center}
.offer-rows{list-style:none;padding:0;margin:0}
.offer-rows li{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px dashed color-mix(in srgb,${fg} 15%,transparent)}
.offer-rows .o-name{flex:1;font-weight:500}.offer-rows .o-val{white-space:nowrap;opacity:.75}
.offer-total{display:flex;justify-content:space-between;padding:12px 0 4px;opacity:.8}
.offer-price{display:flex;justify-content:space-between;align-items:baseline;padding:4px 0 14px;font-size:1.1rem}
.offer-price b{font-size:1.8rem;color:${accent}}
.offer-btn{display:block;text-align:center}
.offer-note{text-align:center;font-size:.85rem;opacity:.7;margin:10px 0 0}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin:28px 0}
.cards .card{border:1px solid color-mix(in srgb,${fg} 12%,transparent);border-radius:12px;padding:18px 20px;background:color-mix(in srgb,${accent} 4%,${bg})}
.cards h3{margin:0 0 6px;font-size:1.1rem}.cards p{margin:0;opacity:.8}
.cards.numbered{counter-reset:step}.cards.numbered .card::before{counter-increment:step;content:counter(step);display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:${accent};color:#fff;font:700 .9rem system-ui,sans-serif;margin-bottom:10px}
/* Forms, booking and offers sit on a clean card. */
.optin,.booking{background:color-mix(in srgb,#fff 92%,${bg});border:1px solid color-mix(in srgb,${fg} 9%,transparent);border-radius:18px;padding:26px 24px;box-shadow:0 18px 40px -22px color-mix(in srgb,${fg} 35%,transparent)}
.optin{max-width:480px}
.optin input,.optin textarea,.bk-form input,.bk-form textarea{width:100%;padding:14px 16px;border:1px solid color-mix(in srgb,${fg} 18%,transparent);border-radius:10px;font:inherit;font-size:1rem;background:#fff;color:#1f2328}
.optin input:focus,.optin textarea:focus,.bk-form input:focus,.bk-form textarea:focus{outline:2px solid color-mix(in srgb,${accent} 45%,transparent);border-color:${accent}}
.optin textarea{resize:vertical;min-height:110px}
.booking{max-width:760px;margin-left:auto;margin-right:auto}
.pricing{border-radius:18px;border:1px solid color-mix(in srgb,${fg} 10%,transparent);box-shadow:0 22px 50px -26px color-mix(in srgb,${fg} 40%,transparent);border-top:5px solid ${accent}}
.info{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:24px 0;padding:18px;border-radius:12px;background:color-mix(in srgb,${accent} 6%,${bg})}
.info>div{display:grid;grid-template-columns:auto 1fr;gap:2px 8px;align-items:start}.info>div>div{grid-column:2}.info a{color:${accent}}
@media(max-width:640px){.burger{display:block}header.site nav{display:none;width:100%;flex-direction:column;gap:10px;padding-top:6px}#mnu:checked~nav{display:flex}}
${sections.SECTION_CSS}${TYPE_CSS[settings.font] || ''}${embed ? EMBED_STYLE : ''}
.hero-cta{margin-top:26px}.hero .btn.hero-btn{background:var(--hero-fg);color:var(--hero-bg)}
.hero.flat{padding:88px 24px 92px}
.hero-min{text-align:center;padding:40px 0 8px;max-width:820px;margin:0 auto}.hero-min h1{font-size:clamp(2.2rem,5.6vw,3.8rem);line-height:1.06;letter-spacing:-.02em;margin:.15em 0}
.hero-min p{font-size:1.2rem;opacity:.78;max-width:620px;margin:14px auto 0}.hero-min .eyebrow{color:${accent};border-color:currentColor}
.hero-split{display:grid;grid-template-columns:1.05fr 1fr;gap:48px;align-items:center;padding:24px 0}.hero-split h1{font-size:clamp(2rem,4.4vw,3.2rem);line-height:1.08;letter-spacing:-.02em;margin:.15em 0}
.hero-split p{font-size:1.15rem;opacity:.8}.hero-split .eyebrow{color:${accent}}.hs-img img,.hero-ph{width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:18px;display:block}
.hero-ph{background:linear-gradient(135deg,color-mix(in srgb,${accent} 22%,${bg}),color-mix(in srgb,${accent} 8%,${bg}))}
.hphoto{position:relative;margin:0 calc(50% - 50vw) 56px;min-height:min(84vh,660px);display:flex;align-items:center;background:var(--hp-bg);overflow:hidden;border-bottom:6px solid ${accent}}
.hphoto.first{margin-top:-48px}.hp-img{position:absolute;inset:0;width:100%;height:100%;border-radius:0;max-width:none;object-fit:cover;object-position:70% 30%}
.hp-shade{position:absolute;inset:0;background:linear-gradient(90deg,var(--hp-bg) 0%,color-mix(in srgb,var(--hp-bg) 82%,transparent) 34%,transparent 68%)}
.hphoto.no-img .hp-shade{display:none}.hp-ph{position:absolute;right:4%;top:10%;bottom:10%;width:42%;aspect-ratio:auto}
.hp-in{position:relative;width:100%;max-width:${width}px;margin:0 auto;padding:80px 20px}.hp-words{max-width:540px}
.hp-eye{font-size:.95rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;margin-bottom:10px}
.hphoto h1{font-size:clamp(2.6rem,6.4vw,4.6rem);line-height:1.02;margin:0 0 20px;color:${accent}}.hphoto h1 .hl{color:inherit}
.hphoto p{font-size:1.12rem;line-height:1.85;letter-spacing:.03em;margin:0;opacity:.92}.hphoto .hero-cta{margin-top:28px;text-align:left}
.hp-sig{position:absolute;right:6%;bottom:6%;font:400 clamp(3rem,8vw,6.4rem)/1 "Great Vibes","Snell Roundhand","Segoe Script",cursive;color:#fff;opacity:.6;transform:rotate(-6deg);pointer-events:none;white-space:nowrap}
@media(max-width:760px){.hphoto{min-height:0;flex-direction:column;align-items:stretch}.hp-img{position:relative;height:56vh;object-position:65% 20%}.hp-shade{background:linear-gradient(180deg,transparent 30%,var(--hp-bg) 56vh)}
.hp-in{padding:0 20px 44px;margin-top:-90px}.hp-words{text-align:center;margin:0 auto}.hphoto .hero-cta{text-align:center}.hp-sig{top:calc(56vh - 160px);bottom:auto;right:4%;font-size:3.4rem}.hp-ph{position:relative;inset:auto;width:auto;margin:20px;height:220px}}
.rslide{max-width:900px;margin:0 auto;text-align:center}.rs-wrap{position:relative}.rs-track{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;outline:0}.rs-track::-webkit-scrollbar{display:none}
.rs-slide{flex:0 0 100%;scroll-snap-align:center;margin:0;padding:10px 64px}.rs-slide blockquote{margin:0 0 26px;font-size:clamp(1.2rem,2.6vw,1.7rem);line-height:1.5;font-style:italic}
.rs-slide figcaption{display:flex;flex-direction:column;align-items:center;gap:4px}.rs-slide figcaption img{width:64px;height:64px;border-radius:50%;object-fit:cover;margin-bottom:6px}
.rs-slide figcaption b{text-transform:uppercase;letter-spacing:.08em;font-size:.95rem}.rs-slide figcaption span{font-size:.85rem;text-transform:uppercase;letter-spacing:.06em;opacity:.7}
.rs-btn{position:absolute;top:40%;z-index:1;background:none;border:0;color:${accent};cursor:pointer;padding:8px}.rs-prev{left:0}.rs-next{right:0}
@media(max-width:600px){.rs-slide{padding:6px 34px}.rs-btn svg{width:22px;height:22px}}
${preview ? `@media(min-width:761px){.only-phone{opacity:.38;outline:2px dashed #94a3b8;outline-offset:4px;position:relative}.only-phone::before{content:"Phones only";position:absolute;z-index:5;top:6px;left:6px;font:600 11px system-ui,sans-serif;background:#334155;color:#fff;padding:3px 8px;border-radius:99px}}
@media(max-width:760px){.only-desk{opacity:.38;outline:2px dashed #94a3b8;outline-offset:4px;position:relative}.only-desk::before{content:"Computers only";position:absolute;z-index:5;top:6px;left:6px;font:600 11px system-ui,sans-serif;background:#334155;color:#fff;padding:3px 8px;border-radius:99px}}`
    : '@media(min-width:761px){.only-phone{display:none!important}}@media(max-width:760px){.only-desk{display:none!important}}'}
@media(max-width:760px){.hero-split{grid-template-columns:1fr;gap:24px}.hs-img{order:-1}.hs-img img,.hero-ph{aspect-ratio:16/10}}
</style>${code.css ? `<style data-site-css>${cleanCss(code.css)}</style>` : ''}${settings.customCss ? `<style data-page-css>${cleanCss(settings.customCss)}</style>` : ''}
${course ? `<style>:root{--crs-accent:${accent};--crs-bg:${bg};--crs-w:${width}px}${course.css}</style>` : ''}
${preview ? '' : trackingTags(code, ownDomain)}</head><body${course ? ' class="has-crs"' : ''}>${course ? course.nav : ''}${nav}${logoBar}<main>
${course ? course.top : ''}${body || '<p style="text-align:center;opacity:.5">This page is empty. Add blocks in the editor.</p>'}
${course ? course.bottom : ''}</main>${foot}${(blocks || []).some((b) => b.type === 'booking') ? BOOKING_SCRIPT : ''}${webinar && !webinar.unset && (blocks || []).some((b) => ['webinar', 'room', 'classtime'].includes(b.type)) ? WEBINAR_SCRIPT : ''}${(blocks || []).some((b) => atSeconds(b.showAt)) ? (preview ? AT_PREVIEW : AT_SCRIPT) : ''}${(blocks || []).some((b) => b.type === 'video' && !b.controls && youtubeId(b.url)) ? VIDEO_SCRIPT : ''}${(blocks || []).some((b) => b.type === 'html') ? HTML_RESIZE : ''}${(blocks || []).some((b) => b.type === 'reviews' && b.style === 'slider') ? SLIDER_SCRIPT : ''}${(blocks || []).some((b) => b.type === 'reveal') ? REVEAL_SCRIPT : ''}${(blocks || []).some((b) => b.type === 'steps') ? STEPS_SCRIPT : ''}${settings.motion && !preview && !embed ? MOTION_SCRIPT : ''}${(blocks || []).some((x) => x.anim || x.animOut || x.animLoop) ? (preview ? PREVIEW_ANIM_SCRIPT : embed ? '' : ANIM_SCRIPT) : ''}${settings.stickyButton && !preview && !embed ? STICKY_SCRIPT : ''}${embed ? EMBED_SCRIPT : ''}${preview ? PREVIEW_EDIT_SCRIPT + PREVIEW_DROP_SCRIPT + PREVIEW_TOOLS_SCRIPT + PREVIEW_STATS_SCRIPT : trackAction ? trackScript(trackAction) : ''}</body></html>`;
}

// Click-to-edit in the editor preview: click any text to type over it; the
// change goes to the editor (postMessage), which saves it to the block.
// Drag and drop from the builder's block list: while something is dragged
// over the preview, a line shows where it will land; dropping tells the
// builder the position. Only drags started in the builder are accepted.
const PREVIEW_DROP_SCRIPT = `<style>.ph{border:2px dashed #a9dcd6;border-radius:14px;padding:34px 16px;text-align:center;color:#1F7F78;background:#f3faf9;font:500 14px/1.4 -apple-system,system-ui,sans-serif;margin:8px 0;transition:background .15s,border-color .15s}.ph small{display:block;color:#5b9e97;font-weight:400;margin-top:2px}.ph.ph-over{background:#dff1ee;border-color:#1F7F78}#ff-drop{position:absolute;left:0;width:100%;height:4px;background:#4f46e5;border-radius:2px;box-shadow:0 0 0 3px rgba(79,70,229,.25);pointer-events:none;z-index:99999;display:none}</style>
<script>(function(){var line=document.createElement('div');line.id='ff-drop';document.body.appendChild(line);
function has(e,t){return Array.prototype.indexOf.call(e.dataTransfer.types,t)>=0;}function ours(e){return has(e,'text/x-fourfold')||has(e,'Files');}
function spot(y,x){x=x==null?innerWidth/2:x;var el=document.elementFromPoint(x,y),z=el&&el.closest&&el.closest('[data-dropat]');
if(z){var zr=z.getBoundingClientRect();return{at:+z.dataset.dropat,top:zr.top+scrollY+zr.height/2,left:zr.left,width:zr.width,box:z};}
var bs=[].slice.call(document.querySelectorAll('[data-bi]')).filter(function(b){return !b.hidden&&b.getBoundingClientRect().height>0;});
var best=null,bd=1e12,max=-1;bs.forEach(function(b){max=Math.max(max,+b.dataset.bi);var r=b.getBoundingClientRect();var dx=x<r.left?r.left-x:x>r.right?x-r.right:0,dy=y<r.top?r.top-y:y>r.bottom?y-r.bottom:0,dd=dx*4+dy;if(dd<bd){bd=dd;best=b;}});
var m=document.querySelector('main')||document.body;if(!best)return{at:0,top:m.getBoundingClientRect().top+scrollY+24};
var r=best.getBoundingClientRect(),after=y>r.top+r.height/2;return{at:+best.dataset.bi+(after?1:0),top:(after?r.bottom:r.top)+scrollY-2,left:r.left,width:r.width};}
function place(s){document.querySelectorAll('.ph-over').forEach(function(x){if(x!==s.box)x.classList.remove('ph-over');});if(s.box){s.box.classList.add('ph-over');line.style.display='none';return;}
line.style.top=s.top+'px';line.style.left=(s.left!=null?s.left:0)+'px';line.style.width=s.width?s.width+'px':'100%';line.style.display='block';}
document.addEventListener('dragover',function(e){if(!ours(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';place(spot(e.clientY,e.clientX));});
document.addEventListener('dragleave',function(e){if(!e.relatedTarget)line.style.display='none';});
document.addEventListener('dragover',function(e){if(!has(e,'Files'))return;var b=e.target.closest&&e.target.closest('[data-bi]'),ph=b&&((e.target.closest&&e.target.closest('[data-pickphoto]'))||b.querySelector('.ph-image'));document.querySelectorAll('.ph-over').forEach(function(x){if(x!==ph)x.classList.remove('ph-over');});if(ph){ph.classList.add('ph-over');line.style.display='none';}});
document.addEventListener('drop',function(e){if(!ours(e))return;e.preventDefault();line.style.display='none';document.querySelectorAll('.ph-over').forEach(function(x){x.classList.remove('ph-over');});var at=spot(e.clientY,e.clientX).at;
if(has(e,'Files')){var f=e.dataTransfer.files[0],b=e.target.closest&&e.target.closest('[data-bi]'),z=e.target.closest&&e.target.closest('[data-pickphoto]');if(f)parent.postMessage({ff:'photo',at:at,i:b?+b.dataset.bi:-1,k:z?z.dataset.pickphoto||'':'',file:f},'*');return;}
parent.postMessage({ff:'drop',at:at,data:e.dataTransfer.getData('text/x-fourfold')},'*');});
function pick(e){var z=e.target.closest&&e.target.closest('[data-pickphoto]');if(!z)return;var b=z.closest('[data-bi]');if(!b)return;e.preventDefault();e.stopPropagation();parent.postMessage({ff:'pickphoto',i:+b.dataset.bi,k:z.dataset.pickphoto||''},'*');}
document.addEventListener('click',pick,true);document.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' ')pick(e);},true);})();<\/script>`;

// The booking widget: days with open times, then times, then name and email.
// Without a server (the editor preview) it shows sample times and doesn't book.
// The clean video player: loads YouTube only when played, keeps a shield over it so
// YouTube's hover title and pause screen never show, and listens to the player's state.
const VIDEO_SCRIPT = `<style>
.video.clean{background:#0b1416;border-radius:10px;overflow:hidden}
.video.clean iframe{pointer-events:none}
.video.clean .vposter{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:opacity .25s}
.video.clean .vshield{position:absolute;inset:0;border:0;padding:0;margin:0;background:rgba(0,0,0,.18);cursor:pointer;display:grid;place-items:center;transition:background .2s}
.video.clean .vplay{width:68px;height:68px;border-radius:50%;background:rgba(255,255,255,.94);color:#14282b;display:grid;place-items:center;box-shadow:0 6px 24px rgba(0,0,0,.25);transition:transform .15s,opacity .2s}
.video.clean .vplay svg{margin-left:4px}
.video.clean .vshield:hover .vplay{transform:scale(1.06)}
.video.clean .vshield:focus-visible{outline:3px solid #7cc8bf;outline-offset:-3px}
.video.clean.playing .vposter{opacity:0}
.video.clean.playing .vshield{background:transparent}
.video.clean.playing .vplay{opacity:0}
.video.clean.paused .vshield{background:rgba(11,20,22,.72)}
.video.clean.ended .vposter{opacity:1}
</style><script>(function(){
var players=[];
function cmd(f,fn){f.contentWindow&&f.contentWindow.postMessage(JSON.stringify({event:'command',func:fn,args:[]}),'*')}
document.querySelectorAll('.video.clean').forEach(function(v){
  var sh=v.querySelector('.vshield'),f=null;
  function state(s){v.classList.remove('playing','paused','ended');if(s)v.classList.add(s);sh.setAttribute('aria-label',s==='playing'?'Pause video':'Play video')}
  sh.addEventListener('click',function(e){
    if(e.detail>1)return;
    if(!f){
      f=document.createElement('iframe');
      f.src='https://www.youtube-nocookie.com/embed/'+v.dataset.yt+'?autoplay=1&controls=0&rel=0&iv_load_policy=3&playsinline=1&disablekb=1&fs=0&enablejsapi=1&origin='+encodeURIComponent(location.origin);
      f.allow='autoplay; encrypted-media; fullscreen';f.title='Video';f.setAttribute('tabindex','-1');
      f.addEventListener('load',function(){f.contentWindow.postMessage(JSON.stringify({event:'listening',id:players.length}),'*')});
      v.insertBefore(f,v.firstChild);players.push({f:f,set:state});state('playing');return;
    }
    if(v.classList.contains('playing')){cmd(f,'pauseVideo');state('paused')}else{if(v.classList.contains('ended'))cmd(f,'seekTo');cmd(f,'playVideo');state('playing')}
  });
  sh.addEventListener('dblclick',function(){var el=v;(el.requestFullscreen||el.webkitRequestFullscreen||function(){}).call(el)});
});
addEventListener('message',function(e){
  if(!/youtube/.test(e.origin))return;var d;try{d=JSON.parse(e.data)}catch(x){return}
  var s=d&&d.info&&d.info.playerState;if(s===undefined)return;
  players.forEach(function(p){if(p.f.contentWindow===e.source){p.set(s===1||s===3?'playing':s===2?'paused':s===0?'ended':null)}});
});
})();</script>`;

// Held-back blocks appear once the video has played that long (YouTube with Rilly's player), the class
// has reached that minute (watch room), or otherwise the visitor has been on the page that long.
// Progress is remembered, so coming back doesn't mean waiting again.
const AT_SCRIPT = `<style>[data-at]:not(.at-on){display:none}.band:not(:has(.band-in>:not([data-at]:not(.at-on)))){display:none}[data-at].at-on{animation:atin .6s ease both}@keyframes atin{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}</style><script>(function(){
var els=[].slice.call(document.querySelectorAll('[data-at]'));if(!els.length)return;
var key='rly-at:'+location.pathname,t=0;try{t=+localStorage.getItem(key)||0}catch(e){}
var clean=document.querySelector('.video.clean');
function show(){els.forEach(function(e){if(+e.dataset.at<=t)e.classList.add('at-on')})}
setInterval(function(){
  if(typeof window.rillyClock==='function'){t=Math.max(0,window.rillyClock())}
  else if(clean){if(document.querySelector('.video.clean.playing'))t+=1;else return}
  else if(!document.hidden)t+=1;
  if(t<1e8)try{localStorage.setItem(key,String(t))}catch(e){}
  show();
},1000);show();
})();</script>`;
const AT_PREVIEW = `<style>[data-atlabel]{position:relative;outline:2px dashed color-mix(in srgb,currentColor 25%,transparent);outline-offset:-2px}[data-atlabel]::before{content:attr(data-atlabel);position:absolute;top:6px;right:6px;z-index:3;font:600 11px/1 system-ui;background:#111827;color:#fff;padding:5px 8px;border-radius:999px}</style>`;

// Webinar: the date in the visitor's own time, a countdown, add to calendar; and the watch room.
const WEBINAR_SCRIPT = `<style>
.wb-card{max-width:520px;margin:0 auto;text-align:center;border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:16px;padding:22px 20px}
.wb-t{font-weight:700;font-size:1.15rem;margin:0 0 6px}.wb-when{font-size:1.05rem;margin:0}.wb-len{opacity:.7;font-size:.9rem;margin:4px 0 0}
.wb-count{font-weight:600;margin:12px 0 0}.wb-count:empty,.wb-cal:empty{display:none}.wb-cal{margin:10px 0 0;font-size:.9rem;display:flex;gap:14px;justify-content:center;flex-wrap:wrap}
.room{max-width:960px;margin:0 auto}.room-screen{position:relative;aspect-ratio:16/9;background:#0b1416;border-radius:12px;overflow:hidden;color:#fff;display:grid;place-items:center}
.room-screen iframe{position:absolute;inset:0;width:100%;height:100%;border:0}.room-msg{text-align:center;padding:24px}.room-msg b{display:block;font-size:1.3rem;margin-bottom:8px}
.room-msg .big{font-size:2rem;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:.02em}.room-msg button{margin-top:16px;font:inherit;font-weight:700;padding:14px 26px;border-radius:999px;border:0;background:#fff;color:#0b1416;cursor:pointer}
.room-note{text-align:center;opacity:.75;font-size:.9rem;margin:10px 0 0}
</style><script>(function(){
function left(ms){var s=Math.max(0,Math.floor(ms/1000)),d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60),x=s%60;return d>0?d+' day'+(d>1?'s':'')+' '+h+' hr':h>0?h+' hr '+m+' min':m+':'+(x<10?'0':'')+x}
function e(s){return String(s).replace(/[&<>"]/g,function(c){return '&#'+c.charCodeAt(0)+';'})}
function local(t){return new Date(t).toLocaleString([],{weekday:'long',month:'long',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})}
var seat=(location.search.match(/[?&]s=([\\w-]+)/)||[])[1]||'';
document.querySelectorAll('[data-wb]').forEach(function(el){
  var w=JSON.parse(el.dataset.wb),when=el.querySelector('[data-wbwhen]'),cnt=el.querySelector('[data-wbcount]'),cal=el.querySelector('[data-wbcal]');
  when.textContent=local(w.start);
  var g=function(t){return new Date(t).toISOString().replace(/[-:]/g,'').replace(/\\.\\d{3}/,'')};
  var link=seat?location.origin+'/w/'+seat:(w.room?location.origin+w.room:location.href);
  var gc='https://calendar.google.com/calendar/render?action=TEMPLATE&text='+encodeURIComponent(w.title)+'&dates='+g(w.start)+'/'+g(w.end)+'&details='+encodeURIComponent('Your link: '+link);
  function tick(){var n=Date.now();
    if(n<w.start){cnt.textContent='Starts in '+left(w.start-n);cal.innerHTML='<a href="'+gc+'" target="_blank" rel="noopener">Add to Google Calendar</a>'+(seat?'<a href="/w/'+seat+'/calendar">Apple or Outlook calendar</a>':'')}
    else if(n<w.end){cnt.innerHTML=w.room?'On now. <a href="'+(seat?'/w/'+seat:w.room)+'">Join the class</a>':'On now';cal.textContent=''}
    else if(n<w.replayUntil){cnt.innerHTML='The replay is up until '+local(w.replayUntil)+(w.room?'. <a href="'+(seat?'/w/'+seat:w.room)+'">Watch it</a>':'');cal.textContent=''}
    else{cnt.textContent='This class has finished.';cal.textContent=''}}
  tick();setInterval(tick,1000);
});
var r=document.querySelector('[data-room]');if(!r)return;
var w=JSON.parse(r.dataset.room),scr=r.querySelector('.room-screen'),msg=r.querySelector('.room-msg'),note=r.querySelector('.room-note'),phase='',playing=false;
window.rillyClock=function(){var n=Date.now();return n<w.start?0:n<w.end?(n-w.start)/1000:1e9};
function src(from,replay){
  if(w.yt)return 'https://www.youtube-nocookie.com/embed/'+w.yt+'?autoplay=1&rel=0&iv_load_policy=3&playsinline=1'+(replay?'':'&controls=0&disablekb=1')+(from>0?'&start='+from:'');
  if(w.vm)return w.vm+'&autoplay=1'+(from>0?'#t='+from+'s':'');return '';
}
function play(replay){
  var from=replay||w.live?0:Math.floor((Date.now()-w.start)/1000);var u=src(from,replay);if(!u){msg.innerHTML='<b>The video isn’t ready yet</b>';return}
  var f=document.createElement('iframe');f.src=u;f.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';f.allowFullscreen=true;f.title=w.title;
  msg.style.display='none';scr.appendChild(f);playing=true;
}
function tick(){var n=Date.now(),p=n<w.start?'soon':n<w.end?'on':n<w.replayUntil?'replay':'closed';
  if(p==='soon'){msg.innerHTML='<b>'+e(w.title)+'</b>Starts in<div class="big">'+left(w.start-n)+'</div>';note.textContent='Starts '+local(w.start)+'. Keep this page open: the class opens here.'}
  if(p!==phase){if(playing&&p==='replay'){phase=p;return}
    var f=scr.querySelector('iframe');if(f&&p!=='replay'){f.remove();playing=false;msg.style.display=''}
    if(p==='on'){msg.innerHTML='<b>'+e(w.title)+'</b>'+(w.live?'We’re live.':'It’s started.')+'<br><button type="button">Join now</button>';msg.querySelector('button').onclick=function(){play(false)};note.textContent=w.live?'':'Everyone watches together, so it starts where the class is up to.'}
    if(p==='replay'){msg.innerHTML='<b>'+e(w.title)+'</b>Watch the replay<br><button type="button">Play</button>';msg.querySelector('button').onclick=function(){play(true)};note.textContent='The replay is up until '+local(w.replayUntil)+'.'}
    if(p==='closed'){msg.innerHTML='<b>The replay has closed</b>Thanks for your interest.';note.textContent=''}
    phase=p}
}
tick();setInterval(tick,1000);
})();</script>`;

const BOOKING_SCRIPT = `<style>
.booking{text-align:center}.bk-meta{opacity:.75;margin:0 0 14px}
.bk-days{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 10px;justify-content:flex-start;scroll-snap-type:x proximity}
.bk-days button,.bk-times button{border:1px solid color-mix(in srgb,currentColor 18%,transparent);background:transparent;color:inherit;border-radius:10px;cursor:pointer;font:inherit}
.bk-days button{flex:none;min-width:64px;padding:8px 10px;display:flex;flex-direction:column;align-items:center;scroll-snap-align:start}
.bk-days button small{opacity:.7;font-size:.75rem;text-transform:uppercase;letter-spacing:.04em}.bk-days button b{font-size:1.2rem}
.bk-times{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;margin:6px 0}
.bk-times button{padding:10px 6px;font-weight:600}
.bk-days button.on,.bk-times button.on,.bk-days button:hover,.bk-times button:hover{border-color:var(--bk-accent);color:var(--bk-accent)}
.bk-days button.on{background:color-mix(in srgb,var(--bk-accent) 10%,transparent)}
.bk-msg,.bk-tz{opacity:.7;font-size:.85rem;grid-column:1/-1}
.bk-form{display:grid;gap:10px;max-width:420px;margin:14px auto 0;text-align:left}.bk-form input,.bk-form textarea{padding:13px 14px;border:1px solid #d1d5db;border-radius:10px;font:inherit}
.bk-form .btn{width:100%}.bk-picked{font-weight:600;text-align:center;margin:0}.bk-err{color:#b91c1c;font-size:.9rem;margin:0}
.bk-done{padding:22px;border-radius:14px;background:color-mix(in srgb,var(--bk-accent) 8%,transparent)}.bk-done h3{margin:0 0 6px}
.bk-price{display:inline-block;margin:0 0 14px;padding:5px 12px;border-radius:99px;font-weight:600;font-size:.9rem;background:color-mix(in srgb,var(--bk-accent) 10%,transparent);color:var(--bk-accent)}
.bk-paynote{font-size:.85rem;opacity:.75;margin:0;text-align:center}
</style><script>(function(){document.querySelectorAll('.booking').forEach(function(el){
var acc=getComputedStyle(document.querySelector('.btn')||el).backgroundColor||'#1F7F78';el.style.setProperty('--bk-accent',acc);
var tz=Intl.DateTimeFormat().resolvedOptions().timeZone,days=el.querySelector('.bk-days'),times=el.querySelector('.bk-times'),form=el.querySelector('.bk-form'),picked=null,byDay={};
var fmtDay=function(d){return d.toLocaleDateString(undefined,{year:'numeric',month:'2-digit',day:'2-digit'})};
var fmtTime=function(d){return d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})};
var fmtLong=function(d){return d.toLocaleString(undefined,{weekday:'long',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'})};
el.querySelector('.bk-tz').textContent='Times are shown in your time zone ('+tz.replace(/_/g,' ')+').';
var demo=function(){var out=[],n=new Date();for(var i=1;out.length<40&&i<20;i++){var d=new Date(n.getFullYear(),n.getMonth(),n.getDate()+i);if(d.getDay()%6===0)continue;for(var h=9;h<17;h++){var s=new Date(d.getFullYear(),d.getMonth(),d.getDate(),h,0);out.push({start:s.toISOString()});}}return{title:'Sample times (preview)',length:30,slots:out};};
var show=function(data){var meta=el.querySelector('.bk-meta');meta.textContent=[data.title,data.length?data.length+' minutes':'',data.location].filter(Boolean).join(' · ');
 if(el.dataset.pay&&!el.querySelector('.bk-price')){var pr=document.createElement('p');pr.className='bk-price';pr.textContent=el.dataset.pay;meta.after(pr);}
 var code=form.querySelector('.bk-code');if(code&&data.codes)code.hidden=false;
 if(!data.slots.length){times.innerHTML='<p class="bk-msg">No open times right now. Please check back soon.</p>';return;}
 data.slots.forEach(function(s){var d=new Date(s.start),k=fmtDay(d);(byDay[k]=byDay[k]||[]).push(d);});
 Object.keys(byDay).forEach(function(k,i){var d=byDay[k][0],b=document.createElement('button');b.type='button';b.setAttribute('role','tab');
  b.innerHTML='<small></small><b></b><small></small>';b.children[0].textContent=d.toLocaleDateString(undefined,{weekday:'short'});b.children[1].textContent=d.getDate();b.children[2].textContent=d.toLocaleDateString(undefined,{month:'short'});
  b.onclick=function(){days.querySelectorAll('button').forEach(function(x){x.classList.toggle('on',x===b)});pick(k)};days.appendChild(b);if(i===0)b.click();});};
var pick=function(k){times.innerHTML='';form.hidden=true;byDay[k].forEach(function(d){var b=document.createElement('button');b.type='button';b.textContent=fmtTime(d);
 b.onclick=function(){times.querySelectorAll('button').forEach(function(x){x.classList.toggle('on',x===b)});picked=d;form.hidden=false;form.querySelector('.bk-picked').textContent=fmtLong(d);form.querySelector('input[name=name]').focus();};times.appendChild(b);});};
if(el.dataset.slots){fetch(el.dataset.slots,{credentials:'same-origin'}).then(function(r){return r.json()}).then(show).catch(function(){times.innerHTML='<p class="bk-msg">Couldn’t load open times. Please refresh.</p>';});}else show(demo());
form.onsubmit=function(e){e.preventDefault();if(!picked)return;var err=form.querySelector('.bk-err');err.textContent='';
 if(!el.dataset.book){alert('Booking is turned off in the preview. Publish the page to take real bookings.');return;}
 var btn=form.querySelector('button[type=submit]');btn.disabled=true;btn.textContent='Booking…';
 var v={start:picked.toISOString()};new FormData(form).forEach(function(val,key){v[key]=val});
 fetch(el.dataset.book,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v),credentials:'same-origin'}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})}).then(function(x){
  if(!x.ok){err.textContent=x.j.error||'Something went wrong. Please try again.';btn.disabled=false;btn.textContent=el.dataset.btn;if(/taken/.test(x.j.error||''))location.reload();return;}
  if(x.j.pay){btn.textContent='Taking you to payment…';location.href=x.j.pay;return;}
  var done=el.querySelector('.bk-done');done.innerHTML='<h3>You’re booked!</h3><p></p><p style="opacity:.75;margin:0">A confirmation is on its way to your inbox.</p>';done.querySelector('p').textContent=fmtLong(new Date(x.j.start));
  done.hidden=false;form.hidden=true;times.hidden=true;days.hidden=true;el.querySelector('.bk-tz').hidden=true;
  if(x.j.next)setTimeout(function(){location.href=x.j.next},2500);}).catch(function(){err.textContent='Couldn’t reach the server. Please try again.';btn.disabled=false;btn.textContent=el.dataset.btn;});};
});})();<\/script>`;

// Block toolbar in the editor preview: on hover (or once selected) each block
// shows Move up, Move down, Duplicate and Delete. Delete/Backspace removes the
// selected block when you're not typing. The builder does the change (and undo).
const PREVIEW_STATS_SCRIPT = `<style>.ff-stat{position:absolute;z-index:9998;font:700 12px/1.2 system-ui,sans-serif;padding:4px 9px;border-radius:99px;pointer-events:none;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,.18)}.ff-reach{background:rgba(20,40,43,.88);color:#fff}.ff-click{background:#ea580c;color:#fff}.ff-click.zero{background:#9ca3af}</style>
<script>(function(){var S=null;function txt(a){return((a.innerText||a.value||a.getAttribute('aria-label')||'').trim().split('\\n')[0]).replace(/\\s+/g,' ').slice(0,80)}
function pct(n,d){return d?Math.round(n*100/d):0}
function tag(cls,text,x,y){var t=document.createElement('div');t.className='ff-stat '+cls;t.textContent=text;t.style.left=x+'px';t.style.top=y+'px';document.body.appendChild(t)}
function draw(){document.querySelectorAll('.ff-stat').forEach(function(x){x.remove()});if(!S)return;var sx=scrollX,sy=scrollY;
document.querySelectorAll('[data-bi]').forEach(function(b){if(b.hidden)return;var i=+b.dataset.bi,r=b.getBoundingClientRect();if(!r.height)return;
if(S.tracked)tag('ff-reach',pct(S.reached[i]||0,S.tracked)+'% got here',r.left+sx+10,r.top+sy+8);
[].slice.call(b.querySelectorAll('a,button,input[type=submit],summary')).forEach(function(a){var l=txt(a);if(!l)return;var c=(S.clicks||[]).filter(function(x){return x.block===i&&x.label===l})[0],n=c?c.people:0,q=a.getBoundingClientRect();if(!q.width)return;
tag('ff-click'+(n?'':' zero'),pct(n,S.views)+'% clicked'+(n?' · '+n:''),q.right+sx-12,q.top+sy-10)})})}
addEventListener('message',function(e){var d=e.data;if(!d||d.ff!=='stats')return;S=d.on?d:null;draw()});addEventListener('resize',function(){if(S)draw()})})()</script>`;
const PREVIEW_TOOLS_SCRIPT = `<style>
[data-bi]{position:relative}
.ff-tools{position:absolute;top:-17px;right:10px;z-index:9999;display:none;gap:2px;padding:3px;background:#14282B;border-radius:9px;box-shadow:0 4px 14px rgba(0,0,0,.18)}
[data-bi]:hover>.ff-tools,[data-bi].ff-sel>.ff-tools{display:flex}
[data-bi].ff-sel{box-shadow:inset 0 0 0 2px #2BA39A}
.ff-tools button{all:unset;cursor:pointer;width:28px;height:28px;display:grid;place-items:center;border-radius:6px;color:#fff}
.ff-tools button:hover{background:rgba(255,255,255,.14)}.ff-tools button.grip{cursor:grab}
#ff-bin{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:99999;display:none;align-items:center;gap:8px;padding:12px 22px;border-radius:99px;background:#fff;color:#b91c1c;border:2px dashed #fca5a5;font:600 14px -apple-system,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.15)}
#ff-bin svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#ff-bin.on{display:flex}#ff-bin.over{background:#dc2626;color:#fff;border-color:#dc2626}
[data-bi].ff-dragging{opacity:.35}.ff-tools button.del:hover{background:#dc2626}
.ff-tools svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
</style>
<script>(function(){
var I={grip:'<circle cx="9" cy="6.5" r="1"/><circle cx="15" cy="6.5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="17.5" r="1"/><circle cx="15" cy="17.5" r="1"/>',up:'<path d="m6 15 6-6 6 6"/>',down:'<path d="m6 9 6 6 6-6"/>',dup:'<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',rm:'<path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l1 12.5h9l1-12.5"/>'};
var L={grip:'Drag to move, or onto the bin to delete',up:'Move up',down:'Move down',dup:'Duplicate',rm:'Delete'};
var sel=-1;
document.querySelectorAll('[data-bi]').forEach(function(b){var t=document.createElement('div');t.className='ff-tools';t.setAttribute('contenteditable','false');
['grip','up','down','dup','rm'].forEach(function(a){var x=document.createElement('button');x.type='button';if(a==='grip'){x.draggable=true;x.className='grip';}x.title=L[a];x.setAttribute('aria-label',L[a]);if(a==='rm')x.className='del';if(a==='grip')x.className='grip';x.dataset.act=a;x.innerHTML='<svg viewBox="0 0 24 24">'+I[a]+'</svg>';t.appendChild(x);});b.appendChild(t);});
document.addEventListener('click',function(e){var x=e.target.closest('.ff-tools button');if(x){e.preventDefault();e.stopPropagation();parent.postMessage({ff:'act',act:x.dataset.act,i:+x.closest('[data-bi]').dataset.bi},'*');return;}
var b=e.target.closest('[data-bi]');document.querySelectorAll('.ff-sel').forEach(function(n){n.classList.remove('ff-sel');});if(b){b.classList.add('ff-sel');sel=+b.dataset.bi;}else sel=-1;},true);
document.addEventListener('keydown',function(e){if(sel<0||e.target.isContentEditable||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();parent.postMessage({ff:'act',act:'rm',i:sel},'*');}
else if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();parent.postMessage({ff:'undo',redo:e.shiftKey},'*');}});
var bin=document.createElement('div');bin.id='ff-bin';bin.innerHTML='<svg viewBox="0 0 24 24">'+I.rm+'</svg>Drop here to delete';document.body.appendChild(bin);
var dragging=-1;
document.addEventListener('dragstart',function(e){var g=e.target.closest&&e.target.closest('.ff-tools .grip');if(!g)return;var b=g.closest('[data-bi]');dragging=+b.dataset.bi;
e.dataTransfer.setData('text/x-fourfold',JSON.stringify({move:dragging}));e.dataTransfer.setData('text/plain','block');e.dataTransfer.effectAllowed='move';
try{e.dataTransfer.setDragImage(b,24,24);}catch(_){}b.classList.add('ff-dragging');bin.classList.add('on');});
document.addEventListener('dragend',function(){dragging=-1;bin.classList.remove('on','over');document.querySelectorAll('.ff-dragging').forEach(function(n){n.classList.remove('ff-dragging');});});
bin.addEventListener('dragover',function(e){if(dragging<0)return;e.preventDefault();e.stopPropagation();bin.classList.add('over');var l=document.getElementById('ff-drop');if(l)l.style.display='none';});
bin.addEventListener('dragleave',function(){bin.classList.remove('over');});
bin.addEventListener('drop',function(e){if(dragging<0)return;e.preventDefault();e.stopPropagation();parent.postMessage({ff:'act',act:'rm',i:dragging},'*');bin.classList.remove('on','over');});
})();<\/script>`;

const PREVIEW_EDIT_SCRIPT = `<style>[data-f]{outline:1px dashed transparent;outline-offset:3px;cursor:text;-webkit-user-select:text;user-select:text}a,a *,button,button *{-webkit-user-drag:none}[data-f]:hover{outline-color:#818cf8}[data-f][contenteditable]{outline:2px solid #4f46e5}[data-bi]:hover{box-shadow:inset 0 0 0 1px #c7d2fe}</style>
<script>document.addEventListener('click',function(e){var blk=e.target.closest('[data-bi]');var el=e.target.closest('[data-f]');if(e.target.closest('a,button'))e.preventDefault();if(blk)parent.postMessage({ff:'open',i:+blk.dataset.bi},'*');if(!el||el.isContentEditable)return;e.preventDefault();el.contentEditable='true';el.focus();var rg=document.caretRangeFromPoint?document.caretRangeFromPoint(e.clientX,e.clientY):null;if(rg&&el.contains(rg.startContainer)){var sl=getSelection();sl.removeAllRanges();sl.addRange(rg);}el.oninput=function(){parent.postMessage({ff:'edit',i:+blk.dataset.bi,f:el.dataset.f,row:el.dataset.row,col:el.dataset.col,v:el.innerText.replace(/^\\u201c|\\u201d$/g,'').replace(/[|\\n]+/g,' ').trim()},'*');};el.onkeydown=function(k){if(k.key==='Escape'||(k.key==='Enter'&&el.dataset.f!=='text'&&el.dataset.f!=='quote'&&el.dataset.f!=='subtext')){k.preventDefault();el.blur();}};el.onblur=function(){el.removeAttribute('contenteditable');};},true);
document.querySelectorAll('a,img').forEach(function(x){x.setAttribute('draggable','false');});
document.addEventListener('dblclick',function(e){var el=e.target.closest('[data-f]');if(!el)return;if(!el.isContentEditable){el.contentEditable='true';el.focus();}var rg=document.caretRangeFromPoint?document.caretRangeFromPoint(e.clientX,e.clientY):null;if(rg&&el.contains(rg.startContainer)){var sl=getSelection();sl.removeAllRanges();sl.addRange(rg);sl.modify&&(sl.modify('move','backward','word'),sl.modify('extend','forward','word'));}},true);<\/script>`;

module.exports = { vimeoOf, renderPage, esc, formatMoney, trackingTags };
