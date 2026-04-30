/*! variant-sync-pix-plus.js 
 *  Atualiza: Modal (+formas de pagamento), Card PIX e Linha Inline ("Até Nx ...")
 *  Escuta: "variant:change", "shopify:variant:change", ThemeEvents.variantUpdate (quando existir), e aliases.
 *  Funciona em PDP e quick-add/dialog. Escopo por .shopify-section ou <dialog>.
 */
(() => {
  'use strict';

  // -------- Utils --------
  const $  = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const hostOf = (el) => (el && el.closest && el.closest('.shopify-section, dialog')) || document;

  const parseJSON = (t, fb = {}) => { try { return JSON.parse(t || ''); } catch(_) { return fb; } };
  const parsePct  = (v) => { const n = parseFloat(String(v ?? '0').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

  const moneyFmt = (localeMaybe, currencyMaybe) => {
    let loc = localeMaybe || navigator.language || 'pt-BR';
    let cur = currencyMaybe || 'BRL';
    if (/^[A-Z]{2}$/.test(loc)) loc = (loc === 'BR' ? 'pt-BR' : `${loc.toLowerCase()}-${loc}`);
    try { const fmt = new Intl.NumberFormat(loc, { style: 'currency', currency: cur });
      return (cents) => fmt.format((cents || 0) / 100);
    } catch(_) { return (cents) => ((cents || 0) / 100).toFixed(2); }
  };

  const getVariantFromEvent = (e) => {
    const d = (e && e.detail) || {};
    if (d.variant) return d.variant;
    if (d.product && d.product.selectedVariant) return d.product.selectedVariant;
    const data = d.data || {};
    if (data.variant) return data.variant;
    if (data.newProduct && data.newProduct.selectedVariant) return data.newProduct.selectedVariant;
    return null;
  };

  // -------- Render: Modal --------
  function renderPaymentModal(modalEl, priceCents) {
    if (!modalEl || typeof priceCents !== 'number') return;

    let insMax  = parseInt(modalEl.dataset.insMax  || '12', 10);
    let insFree = parseInt(modalEl.dataset.insFree || '0',  10);
    if (!Number.isFinite(insMax) || insMax < 1) insMax = 12;
    if (!Number.isFinite(insFree) || insFree < 0) insFree = 0;
    if (insFree > insMax) insFree = insMax;

    const interestMap = parseJSON(modalEl.dataset.interestmap, {});
    const pixPct      = parsePct(modalEl.dataset.pixPct || '0');
    const currency    = modalEl.dataset.currency || 'BRL';
    const locale      = modalEl.dataset.locale   || navigator.language || 'pt-BR';
    const money       = moneyFmt(locale, currency);

    const tbody = modalEl.querySelector('.installments-table tbody');
    const pixEl = modalEl.querySelector('.pix-amount');
    const bolEl = modalEl.querySelector('.boleto-amount');

    if (tbody) {
      for (let n = 1; n <= insMax; n++) {
        const row = tbody.querySelector(`tr[data-n="${n}"]`);
        if (!row) continue;
        let pct = parsePct(interestMap[n]);
        if (n <= insFree) pct = 0;
        const surcharge = Math.round(priceCents * pct / 100);
        const financed  = priceCents + surcharge;
        const per       = Math.round(financed / n);
        const parcelaEl = row.querySelector('.parcela');
        const totalEl   = row.querySelector('.tot');
        if (parcelaEl) parcelaEl.textContent = `${n}x ${money(per)} ${n <= insFree ? 'sem juros' : ''}`;
        if (totalEl)   totalEl.textContent   = money(financed);
      }
    }
    if (pixEl) { const off = Math.round(priceCents * pixPct / 100); pixEl.textContent = `${money(priceCents - off)} à vista`; }
    if (bolEl) bolEl.textContent = `${money(priceCents)} à vista`;
  }

  // -------- Render: PIX --------
  function renderPixCard(cardEl, priceCents) {
    if (!cardEl || typeof priceCents !== 'number') return;

    const pct = parsePct(cardEl.dataset.discountPct || '0');
    const host = hostOf(cardEl);
    const buddy = host.querySelector('dialog-component.payment-method-modal');
    const currency = cardEl.dataset.currency || (buddy && buddy.dataset.currency) || 'BRL';
    const locale   = cardEl.dataset.locale   || (buddy && buddy.dataset.locale)   || (navigator.language || 'pt-BR');
    const money    = moneyFmt(locale, currency);

    const priceEl = cardEl.querySelector('.pix-price');
    const saveEl  = cardEl.querySelector('.pix-save');

    const off = Math.round(priceCents * pct / 100);
    const pix = priceCents - off;

    if (priceEl) priceEl.textContent = money(pix);
    if (saveEl)  saveEl.textContent  = money(off);
  }

  // -------- Render: Linha Inline ("Até Nx ...") --------
  function renderInlineLine(el, priceCents) {
    if (!el || typeof priceCents !== 'number') return;

    let insAccepted = parseInt(el.dataset.insAccepted || '12', 10);
    let insFree     = parseInt(el.dataset.insFree     || '0',  10);
    const insFormat = el.dataset.insFormat || 'accepted';
    if (!Number.isFinite(insAccepted) || insAccepted < 1) insAccepted = 1;
    if (!Number.isFinite(insFree) || insFree < 0) insFree = 0;
    if (insFree > insAccepted) insFree = insAccepted;

    const interestMap = parseJSON(el.dataset.interestmap, {});
    const currency    = el.dataset.currency || 'BRL';
    const locale      = el.dataset.locale   || navigator.language || 'pt-BR';
    const money       = moneyFmt(locale, currency);

    const n = (insFormat === 'max_interest_free') ? (insFree > 0 ? insFree : 1) : (insAccepted > 0 ? insAccepted : 1);
    let pct = parsePct(interestMap[n]);
    if (n <= insFree) pct = 0;

    const surcharge = Math.round(priceCents * pct / 100);
    const financed  = priceCents + surcharge;
    const per       = Math.round(financed / n);

    const prefix = (insFree >= insAccepted) ? '' : 'Até\u00A0';
    const suffix = (n <= insFree) ? ' sem juros' : '';
    el.textContent = `${prefix}${n}x ${money(per)}${suffix}`;
  }

  // -------- Atualização por host --------
  function updateHostWithVariant(host, variant) {
    if (!host || !variant) return;
    const cents = (typeof variant.price === 'number') ? variant.price : parseInt(String(variant.price || 0), 10);
    if (!Number.isFinite(cents)) return;

    // Modal
    $$('.payment-method-modal', host).forEach((m) => {
      renderPaymentModal(m, cents);
      const hidden = m.querySelector('form.payment-terms input[name="id"]');
      if (hidden && String(hidden.value) !== String(variant.id)) {
        hidden.value = String(variant.id);
        hidden.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    // PIX
    $$('.pix-card[id^="pix-"]', host).forEach((c) => renderPixCard(c, cents));

    // Linha Inline
    $$('#dm-insline-* , .dm-insline, [id^="dm-insline-"]', host).forEach((el) => renderInlineLine(el, cents));
  }

  function updateHostWithVariantId(host, variantId) {
    if (!host || !variantId) return;

    // tenta pegar cents de algum map no host (modal ou pix ou inline)
    let cents = null;

    const modal = $('.payment-method-modal', host);
    if (modal) {
      const pm = parseJSON(modal.dataset.pricemap, {});
      if (typeof pm[variantId] === 'number') cents = pm[variantId];
    }
    if (cents == null) {
      const inline = $('[id^="dm-insline-"], .dm-insline', host);
      if (inline) {
        const mp = parseJSON(inline.dataset.pricemap || '{}', {});
        if (typeof mp[variantId] === 'number') cents = mp[variantId];
      }
    }
    if (cents == null) {
      const pix = $('.pix-card[id^="pix-"]', host);
      if (pix) {
        const mp = parseJSON(pix.dataset.variantPrices || '{}', {});
        if (typeof mp[variantId] === 'number') cents = mp[variantId];
      }
    }
    if (cents == null) return;

    // aplica
    $$('.payment-method-modal', host).forEach((m) => {
      renderPaymentModal(m, cents);
      const hidden = m.querySelector('form.payment-terms input[name="id"]');
      if (hidden && String(hidden.value) !== String(variantId)) {
        hidden.value = String(variantId);
        hidden.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    $$('.pix-card[id^="pix-"]', host).forEach((c) => renderPixCard(c, cents));
    $$('#[id^="dm-insline-"], .dm-insline', host).forEach((el) => renderInlineLine(el, cents));
  }

  // -------- Binds globais --------
  function bind() {
    if (document.documentElement.dataset.dmSyncPlusBound) return;
    document.documentElement.dataset.dmSyncPlusBound = '1';

    // Eventos principais
    const evtTheme = (window.ThemeEvents && window.ThemeEvents.variantUpdate) || 'variant:update';
    const ALL = ['variant:change','shopify:variant:change', evtTheme, 'theme:variant:update','product:variant-update'];

    ALL.forEach((evt) => {
      document.addEventListener(evt, (e) => {
        const host = hostOf(e.target instanceof Node ? e.target : null);
        const v = getVariantFromEvent(e);
        if (v) updateHostWithVariant(host, v);
        else {
          const id = $('input[name="id"]', host)?.value;
          if (id) updateHostWithVariantId(host, id);
        }
      }, true);
    });

    // Fallback: input[name="id"] por host
    const initHost = (h) => {
      if (!h || h.dataset.dmHostBound) return;
      if (!$('input[name="id"]', h)) return;
      h.dataset.dmHostBound = '1';

      const input = $('input[name="id"]', h);
      let last = input.value || '';
      const check = () => {
        if (input.value !== last) {
          last = input.value;
          updateHostWithVariantId(h, last);
        }
      };
      input.addEventListener('change', check);
      input.addEventListener('input',  check);
      setInterval(check, 350); // polling leve
      // inicial
      if (last) updateHostWithVariantId(h, last);
    };

    const bootstrap = (ctx = document) => {
      $$('.shopify-section, dialog', ctx).forEach((h) => initHost(h));
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => bootstrap());
    } else {
      bootstrap();
    }

    // Section events
    document.addEventListener('shopify:section:load',   (e) => bootstrap(e.target || document));
    document.addEventListener('shopify:section:reorder',(e) => bootstrap(e.target || document));

    // DOM observer (quick-add, etc.)
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes && m.addedNodes.forEach((n) => {
          if (!(n instanceof HTMLElement)) return;
          if (n.matches('.shopify-section, dialog')) initHost(n);
          else {
            const h = n.closest?.('.shopify-section, dialog') || null;
            if (h) initHost(h);
          }
        });
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }

  bind();
})();
