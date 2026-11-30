(() => {
  const entry = document.querySelector('[data-lottery-entry]');
  if (!entry) return;

  const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
  const price = Number(entry.dataset.price);
  const total = entry.querySelector('[data-total]');
  const summary = entry.querySelector('[data-ticket-summary]');
  const checkout = entry.querySelector('[data-checkout-button]');
  const quantityOutput = entry.querySelector('[data-quantity]');
  const options = entry.querySelectorAll('input[name="lottery-quantity"]');
  const adjusters = entry.querySelectorAll('[data-adjust]');
  const closes = Number(entry.dataset.closes);
  const opens = Number(entry.dataset.opens);
  const maximum = Number(entry.dataset.max) || Infinity;
  let quantity = 1;

  function salesOpen() {
    const now = Date.now();
    return opens <= now && now < closes;
  }

  function update() {
    const selected = entry.querySelector('input[name="lottery-quantity"]:checked');
    quantity = selected ? Number(selected.value) : quantity;
    if (quantityOutput) quantityOutput.value = String(quantity);
    if (summary) summary.textContent = `${quantity} ${quantity === 1 ? 'ticket' : 'tickets'} selected`;
    if (price && total) total.textContent = money.format(price * quantity / 100);

    const destination = salesOpen() ? selected?.dataset.checkout : '';
    if (destination) {
      checkout.href = destination;
      checkout.removeAttribute('aria-disabled');
    } else {
      checkout.removeAttribute('href');
      checkout.setAttribute('aria-disabled', 'true');
    }

    if (closes && !salesOpen()) {
      entry.querySelector('[data-entry-status]').textContent = 'Closed';
      entry.querySelector('[data-entry-note]').textContent = 'Checkout is unavailable while entries are closed.';
      entry.querySelector('[data-entry-controls]').disabled = true;
    }

    for (const button of adjusters) {
      const next = quantity + Number(button.dataset.adjust);
      button.disabled = next < 1 || next > maximum || !Number.isSafeInteger(next * (price || 1));
    }
  }

  for (const button of adjusters) {
    button.addEventListener('click', () => {
      quantity += Number(button.dataset.adjust);
      update();
    });
  }
  for (const option of options) option.addEventListener('change', update);

  if (closes) {
    checkout.addEventListener('click', (event) => {
      if (!salesOpen()) {
        event.preventDefault();
        update();
      }
    });
    window.addEventListener('pageshow', update);
    document.addEventListener('visibilitychange', update);
    const checkExpiry = () => {
      update();
      if (salesOpen()) window.setTimeout(checkExpiry, Math.min(2_000_000_000, closes - Date.now()));
    };
    checkExpiry();
  } else {
    update();
  }
})();

(() => {
  const form = document.querySelector('[data-lottery-notification]');
  if (!form || !window.fetch) return;

  const button = form.querySelector('button[type="submit"]');
  const status = form.querySelector('[data-notify-status]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = 'Sending…';
    try {
      const response = await window.fetch(window.location.pathname, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(new FormData(form)).toString(),
      });
      if (!response.ok) throw new Error('Sign-up failed');
      form.reset();
      status.textContent = 'Thanks for signing up. We’ll email you when the lottery opens.';
    } catch {
      status.textContent = 'We couldn’t save your sign-up. Please try again in a moment.';
    } finally {
      button.disabled = false;
    }
  });
})();
