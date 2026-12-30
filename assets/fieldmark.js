(() => {
  const parse = async (url, selector, signal) => {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(String(response.status));
    const html = await response.text();
    return new DOMParser().parseFromString(html, 'text/html').querySelector(selector);
  };

  function updateDelivery(toggle) {
    const fields = toggle.form.querySelector('[data-delivery]');
    fields.hidden = !toggle.checked;
    fields.querySelectorAll('input, textarea').forEach(field => field.disabled = !toggle.checked);
    fields.querySelector('[type=email]').required = toggle.checked;
    const now = new Date();
    fields.querySelector('[data-offset]').value = now.getTimezoneOffset();
    const date = fields.querySelector('[type=date]');
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    date.min = local.toISOString().slice(0, 10);
    local.setUTCDate(local.getUTCDate() + 90);
    date.max = local.toISOString().slice(0, 10);
  }

  function updateComparison(toggle) {
    const region = toggle.closest('.compare');
    const rows = [...region.querySelectorAll('tbody tr')];
    rows.forEach(row => {
      const cells = [...row.querySelectorAll('td')].map(cell => cell.textContent.trim());
      row.hidden = toggle.checked && new Set(cells).size === 1;
    });
    region.querySelector('[data-equal]').hidden = rows.some(row => !row.hidden);
  }

  const requests = new WeakMap();
  const seenModels = new Set();
  const mobile = matchMedia('(width < 850px)');
  const mediaWatch = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) continue;
      if (target.matches('video')) target.pause();
      if (target.matches('model-viewer')) target.pause?.();
      if (target.matches('iframe')) {
        const origin = new URL(target.src).origin;
        const message = origin.includes('vimeo') ? { method: 'pause' } : { event: 'command', func: 'pauseVideo', args: [] };
        target.contentWindow?.postMessage(JSON.stringify(message), origin);
      }
    }
  });
  function models(root) {
    const sources = root.querySelectorAll('[data-xr]');
    if (!sources.length || !window.Shopify?.loadFeatures) return;
    function attach() {
      if (!window.ShopifyXR) {
        document.addEventListener('shopify_xr_initialized', attach, { once: true });
        return;
      }
      for (const source of sources) {
        if (!source.isConnected) continue;
        const model = JSON.parse(source.textContent);
        if (seenModels.has(model.id)) continue;
        window.ShopifyXR.addModels([model]);
        seenModels.add(model.id);
      }
      window.ShopifyXR.setupXRElements();
    }
    window.Shopify.loadFeatures([
      { name: 'shopify-xr', version: '1.0', onLoad: error => { if (!error) attach(); } },
      { name: 'model-viewer-ui', version: '1.0', onLoad: error => {
        if (error || !window.Shopify.ModelViewerUI) return;
        root.querySelectorAll('model-viewer').forEach(viewer => {
          if (viewer.isConnected && !viewer.controlsUI) viewer.controlsUI = new window.Shopify.ModelViewerUI(viewer);
        });
      } }
    ]);
  }

  async function recommend(target) {
    const controller = new AbortController();
    requests.set(target, controller);
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const region = await parse(target.dataset.related, '[data-related]', controller.signal);
      if (!region) throw new Error('section');
      if (target.isConnected && requests.get(target) === controller) target.replaceChildren(...region.childNodes);
    } catch {
      if (!target.isConnected || requests.get(target) !== controller) return;
      const retry = document.createElement('button');
      retry.className = 'under';
      retry.textContent = target.dataset.failure;
      retry.addEventListener('click', () => { retry.disabled = true; recommend(target); }, { once: true });
      target.replaceChildren(retry);
    } finally {
      clearTimeout(timer);
      if (requests.get(target) === controller) requests.delete(target);
    }
  }
  const observe = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !target.isConnected) continue;
      observe.unobserve(target);
      recommend(target);
    }
  }, { rootMargin: '400px' });

  function menuState(button) {
    button.hidden = !mobile.matches;
    document.getElementById(button.getAttribute('aria-controls')).hidden =
      mobile.matches && button.getAttribute('aria-expanded') !== 'true';
  }
  mobile.addEventListener('change', () => document.querySelectorAll('.menu-trigger').forEach(menuState));

  function activate(tab) {
    const group = tab.closest('[data-tabs]');
    for (const button of group.querySelectorAll('.tab-strip > button')) {
      const active = tab === button;
      button.tabIndex = active ? 0 : -1;
      button.setAttribute('aria-selected', String(active));
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', button.id);
      panel.tabIndex = 0;
      panel.hidden = !active;
    }
  }
  function init(root) {
    root.querySelectorAll('.tab-strip').forEach(strip => {
      if (!strip.firstElementChild) return;
      strip.hidden = false;
      activate(strip.querySelector('[aria-selected=true]') || strip.firstElementChild);
    });
    root.querySelectorAll('[data-reveal]').forEach(region => {
      region.classList.add('is-split');
      region.querySelector('.reveal-control').hidden = false;
      region.style.setProperty('--reveal', region.querySelector('.reveal-control input').value + '%');
    });
    root.querySelectorAll('[data-related]').forEach(region => observe.observe(region));
    root.querySelectorAll('[data-recipient]').forEach(updateDelivery);
    root.querySelectorAll('.menu-trigger').forEach(menuState);
    root.querySelectorAll('[data-only], [data-view], [data-slide-controls]').forEach(control => control.hidden = false);
    root.querySelectorAll('.medium :is(video, iframe, model-viewer)').forEach(media => mediaWatch.observe(media));
    models(root);
  }
  function dispose(root) {
    root.querySelectorAll('[data-suggest]').forEach(form => {
      clearTimeout(form.timer);
      form.pending?.abort();
    });
    root.querySelectorAll('[data-related], [data-sheet], [data-update]').forEach(node => {
      observe.unobserve(node);
      requests.get(node)?.abort();
      requests.delete(node);
    });
    root.querySelectorAll('.medium :is(video, iframe, model-viewer)').forEach(media => {
      mediaWatch.unobserve(media);
      media.controlsUI?.destroy?.();
    });
  }

  init(document);
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    document.querySelectorAll('[data-navigating]').forEach(sheet => {
      delete sheet.dataset.navigating;
      sheet.removeAttribute('aria-busy');
      const buy = sheet.querySelector('.part-purchase');
      if (buy) buy.inert = false;
    });
    document.querySelectorAll('[data-update]').forEach(form => { form.inert = false; });
  });
  document.addEventListener('shopify:section:load', event => init(event.target));
  document.addEventListener('shopify:section:unload', event => dispose(event.target));
  for (const kind of ['section', 'block']) {
    for (const action of ['select', 'deselect']) {
      document.addEventListener('shopify:' + kind + ':' + action, event => {
        const block = event.target;
        const owner = block.closest('.shopify-section') || block;
        owner.classList.toggle('fm-edit-' + kind, action === 'select');
        if (action !== 'select') return;
        const only = block.closest('.compare')?.querySelector('[data-only] input');
        if (only?.checked) {
          only.checked = false;
          updateComparison(only);
        }
        if (kind === 'block') {
          const panel = block.matches('.feature-panel') ? block : block.querySelector('.feature-panel');
          const tab = panel && document.getElementById(panel.getAttribute('aria-labelledby'));
          if (tab) activate(tab);
          const disclosure = block.matches('details') ? block : block.querySelector('details');
          if (disclosure) disclosure.open = true;
          block.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      });
    }
  }
  document.addEventListener('shopify:section:reorder', event => {
    event.target.querySelectorAll('.menu-trigger').forEach(menuState);
  });

  function updatePlan(sheet) {
    const select = sheet.querySelector('[data-plan]');
    const price = sheet.querySelector('[data-amount]');
    if (select && price) {
      const template = [...sheet.querySelectorAll('template[data-plan-id]')].find(t => t.dataset.planId === select.value);
      if (template) price.replaceChildren(template.content.cloneNode(true));
    }
    if (!sheet.hasAttribute('data-primary')) return;
    const current = new URL(location.href);
    current.searchParams.delete('selling_plan');
    current.searchParams.delete('option_values');
    current.searchParams.delete('variant');
    if (sheet.dataset.variant) current.searchParams.set('variant', sheet.dataset.variant);
    else current.searchParams.set('option_values', [...sheet.querySelectorAll('[data-option][aria-current]')].map(x => x.dataset.option).join(','));
    if (select?.value) current.searchParams.set('selling_plan', select.value);
    history.replaceState(history.state, '', current);
  }

  document.addEventListener('change', ({ target }) => {
    if (target.matches('[data-recipient]')) updateDelivery(target);
    if (target.matches('[data-only] input')) updateComparison(target);
    if (target.matches('[data-plan]')) updatePlan(target.closest('[data-sheet]'));
  });

  document.addEventListener('input', ({ target }) => {
    if (target.matches('.reveal-control input')) target.closest('[data-reveal]').style.setProperty('--reveal', target.value + '%');
    if (!target.matches('.facets .choices input[type=number]')) return;
    const [min, max] = target.closest('.choices').querySelectorAll('input[type=number]');
    max.setCustomValidity(min.valueAsNumber > max.valueAsNumber ? max.form.dataset.range : '');
  });
  document.addEventListener('invalid', event => {
    const closed = event.target.closest('details:not([open])');
    if (closed) closed.open = true;
  }, true);
  document.addEventListener('submit', async event => {
    const form = event.target;
    if (form.closest('[data-sheet][aria-busy]')) {
      event.preventDefault();
      return;
    }
    if (!form.matches('[data-update]')) return;
    if (requests.has(form)) {
      event.preventDefault();
      return;
    }
    if (event.submitter?.name !== 'update') return;
    event.preventDefault();
    const controller = new AbortController();
    requests.set(form, controller);
    const error = form.querySelector('[data-cart-error]');
    const updates = Object.fromEntries([...form.querySelectorAll('[data-line]')].map(input => [input.dataset.line, input.valueAsNumber]));
    error.hidden = true;
    form.inert = true;
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(form.dataset.update, {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ updates, note: form.elements.note.value })
      });
      const result = await res.json();
      if (!res.ok || result.errors || !Array.isArray(result.items)) {
        if (typeof result.description === 'string') error.textContent = result.description;
        throw new Error('cart');
      }
      if (form.isConnected) location.replace(form.action);
    } catch {
      form.inert = false;
      error.hidden = false;
      error.focus();
    } finally {
      clearTimeout(timer);
      requests.delete(form);
    }
  });

  function closeMenus(outside) {
    document.querySelectorAll('[data-nav][open]').forEach(menu => {
      if (!menu.contains(outside)) menu.open = false;
    });
  }
  document.addEventListener('focusin', event => closeMenus(event.target));
  document.addEventListener('keydown', event => {
    if (event.target.matches('.tab-strip > button') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const tabs = [...event.target.parentElement.children];
      const delta = (event.key === 'ArrowRight' ? 1 : -1) * (getComputedStyle(event.target).direction === 'rtl' ? -1 : 1);
      const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) :
        tabs[(tabs.indexOf(event.target) + delta + tabs.length) % tabs.length];
      activate(next);
      next.focus();
      return;
    }
    if (event.key !== 'Escape') return;
    const menu = event.target.closest('[data-nav][open]');
    if (!menu) {
      const trigger = event.target.closest('.mast')?.querySelector('.menu-trigger[aria-expanded=true]');
      if (trigger && !trigger.hidden) {
        trigger.setAttribute('aria-expanded', 'false');
        menuState(trigger);
        trigger.focus();
      }
      return;
    }
    menu.open = false;
    menu.querySelector('summary').focus();
  });
  document.addEventListener('toggle', event => {
    if (event.target.matches('[data-nav][open]')) {
      closeMenus(event.target);
      event.target.querySelector('input[type=search]')?.focus();
    }
  }, true);

  document.querySelector('body').addEventListener('input', ({ target }) => {
    if (!target.matches('[data-suggest] input[type=search]')) return;
    const form = target.form;
    const results = form.querySelector('[data-results]');
    clearTimeout(form.timer);
    form.pending?.abort();
    results.replaceChildren();
    const query = target.value.trim();
    if (!query) return;
    const url = new URL(form.dataset.suggest, location.origin);
    url.searchParams.set('q', query);
    url.searchParams.set('section_id', 'suggestions');
    url.searchParams.set('resources[type]', 'query,product,collection,article,page');
    url.searchParams.set('resources[limit]', '6');
    form.timer = setTimeout(async () => {
      form.pending = new AbortController();
      try {
        const panel = await parse(url, '[data-suggestions]', form.pending.signal);
        if (panel && target.value.trim() === query) results.replaceChildren(panel);
      } catch {
        return;
      }
    }, 200);
  });

  async function changeChoice(sheet, link) {
    const url = new URL(link.href);
    const picked = sheet.pendingOptions || [...sheet.querySelectorAll('[data-option][aria-current]')].map(x => x.dataset.option);
    picked[Number(link.closest('fieldset').dataset.positionIndex) - 1] = link.dataset.option;
    sheet.pendingOptions = picked;
    url.searchParams.set('option_values', picked.join(','));
    const plan = sheet.querySelector('[data-plan]')?.value;
    if (plan) url.searchParams.set('selling_plan', plan);
    const request = new URL(url);
    request.searchParams.set('section_id', sheet.dataset.section);
    requests.get(sheet)?.abort();
    const controller = new AbortController();
    requests.set(sheet, controller);
    sheet.setAttribute('aria-busy', 'true');
    const buy = sheet.querySelector('.part-purchase');
    if (buy) buy.inert = true;
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const fresh = await parse(request, '[data-primary]', controller.signal);
      if (!sheet.isConnected || requests.get(sheet) !== controller) return;
      if (!fresh || fresh.dataset.section !== sheet.dataset.section) throw new Error('section');
      const fields = '[data-delivery] input, [data-delivery] textarea, [data-recipient], .part-purchase [name=quantity]';
      for (const field of sheet.querySelectorAll(fields)) {
        const replacement = fresh.querySelector('#' + CSS.escape(field.id));
        if (replacement) {
          replacement.value = field.value;
          replacement.checked = field.checked;
          if (field.name === 'quantity' && !replacement.checkValidity()) replacement.value = replacement.min;
        }
      }
      const select = fresh.querySelector('[data-plan]');
      if (plan && select && [...select.options].some(o => o.value === plan)) select.value = plan;
      const focused = sheet.querySelector('.part-picker')?.contains(document.activeElement);
      const patches = [...sheet.querySelectorAll(':scope > [data-refresh], :scope > .sheet-data > [data-refresh]')].map(old => {
        const replacement = fresh.querySelector('[data-refresh="' + CSS.escape(old.dataset.refresh) + '"]');
        if (!replacement) throw new Error('block');
        if (old.querySelector('details[open]')) replacement.querySelector('details')?.setAttribute('open', '');
        return [old, replacement];
      });
      for (const [old, replacement] of patches) {
        dispose(old);
        old.replaceWith(replacement);
        init(replacement);
      }
      sheet.dataset.variant = fresh.dataset.variant;
      updatePlan(sheet);
      if (focused) sheet.querySelector('[data-option="' + CSS.escape(link.dataset.option) + '"]')?.focus({ preventScroll: true });
      const status = sheet.querySelector('[data-selection]');
      status.textContent = status.dataset.message + ' · ' + (sheet.querySelector('[data-amount]')?.textContent.trim() || sheet.querySelector('.part-price')?.textContent.trim() || '');
      sheet.querySelector('.part-purchase input[name=id]')?.dispatchEvent(new Event('change', { bubbles: true }));
      window.Shopify?.PaymentButton?.init?.();
    } catch {
      if (sheet.isConnected && requests.get(sheet) === controller) {
        sheet.dataset.navigating = 'true';
        location.assign(url);
      }
    } finally {
      clearTimeout(timer);
      if (requests.get(sheet) === controller) {
        requests.delete(sheet);
        sheet.pendingOptions = null;
        if (!sheet.dataset.navigating) {
          sheet.removeAttribute('aria-busy');
          if (buy) buy.inert = false;
        }
      }
    }
  }

  document.addEventListener('scroll', event => {
    const track = event.target;
    if (!track.matches?.('.slides')) return;
    const counter = track.nextElementSibling?.querySelector('output');
    if (counter) counter.textContent = (Math.round(Math.abs(track.scrollLeft) / track.clientWidth) + 1) + ' / ' + track.children.length;
  }, true);
  document.addEventListener('click', event => {
    closeMenus(event.target);
    const tab = event.target.closest('.tab-strip > button');
    if (tab) activate(tab);
    const button = event.target.closest('.menu-trigger');
    if (button) {
      button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
      menuState(button);
    }
    const arrow = event.target.closest('[data-direction]');
    if (arrow) {
      const track = arrow.closest('.fm').querySelector('.slides');
      const sign = getComputedStyle(track).direction === 'rtl' ? -1 : 1;
      const count = track.children.length;
      const at = Math.round(Math.abs(track.scrollLeft) / track.clientWidth);
      const next = (at + Number(arrow.dataset.direction) + count) % count;
      track.scrollTo({ left: sign * next * track.clientWidth });
    }
    const view = event.target.closest('[data-view]');
    if (view) {
      const list = view.closest('.catalog').classList.toggle('compact');
      view.setAttribute('aria-pressed', String(list));
    }
    const link = event.target.closest('[data-primary] [data-option]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (link.pathname !== location.pathname || link.origin !== location.origin) return;
    event.preventDefault();
    const sheet = link.closest('[data-sheet]');
    if (requests.has(sheet) || !link.hasAttribute('aria-current')) changeChoice(sheet, link);
  });
})();
