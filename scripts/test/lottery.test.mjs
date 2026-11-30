import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import nunjucks from 'nunjucks';
import lotteryModule from '../../lib/lottery.js';
import pageData from '../../src/lottery/index.11tydata.js';

const { lotteryState } = lotteryModule;
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const draft = JSON.parse(read('../../src/lottery/campaign.json'));
const photo = { image: '/images/cat.webp', alt: 'Cat on a blanket', width: 640, height: 480 };
const configured = {
  ...draft,
  publish: true,
  entryEnabled: true,
  photos: { hero: photo, final: photo },
  ticketPricePence: 125,
  drawDate: 'Fixture draw',
  opensAt: '2030-03-01T00:00:00Z',
  closesAt: '2030-03-04T00:00:00Z',
  prizes: [{ ...photo, title: 'Fixture prize', description: '<b>Fixture description</b>' }],
  terms: Object.fromEntries(Object.keys(draft.terms).map((field) => [field, field === 'url' ? 'https://example.test/terms' : 'Confirmed test fixture'])),
  entryOptions: [{ quantity: 3, checkoutUrl: 'https://example.test/buy/three' }, { quantity: 1, checkoutUrl: 'https://example.test/buy/one' }],
};
const within = Date.parse('2030-03-02T00:00:00Z');

test('draft is previewable but does not generate a production page or entry links', () => {
  const production = lotteryState(draft, 'production');
  const preview = lotteryState(draft, 'deploy-preview');
  assert.equal(pageData.eleventyComputed.permalink({ lottery: production }), false);
  assert.equal(pageData.eleventyComputed.permalink({ lottery: preview }), '/lottery/');
  assert.equal(pageData.eleventyComputed.noindex({ lottery: preview }), true);
  assert.equal(preview.live, false);
  assert.equal(preview.ticketPrice, '');
  assert.deepEqual(preview.options, []);
});

test('approved configurations open only in production and in the sales window', () => {
  const production = lotteryState(configured, 'production', within);
  assert.equal(production.live, true);
  assert.deepEqual(production.options.map(({ quantity, total }) => [quantity, total]), [[1, '£1.25'], [3, '£3.75']]);
  for (const [context, time] of [['deploy-preview', within], ['production', within - 2 * 86400000], ['production', Date.parse(configured.closesAt)]]) {
    const state = lotteryState(configured, context, time);
    assert.equal(state.live, false);
    assert.ok(state.options.every((option) => !option.checkoutUrl));
  }
});

test('incomplete or invalid campaign configurations never open checkout', () => {
  for (const changes of [
    { publish: false }, { entryEnabled: false }, { photos: draft.photos },
    { ticketPricePence: null }, { drawDate: '' }, { terms: draft.terms }, { prizes: [] },
    { entryOptions: [{ quantity: 1, checkoutUrl: 'javascript:void(0)' }] },
    { entryOptions: [configured.entryOptions[0], { ...configured.entryOptions[1], checkoutUrl: configured.entryOptions[0].checkoutUrl }] },
    { entryOptions: [configured.entryOptions[0], { ...configured.entryOptions[1], quantity: 3 }] },
    { maxTicketsPerPerson: 2 }, { maxTicketsPerOrder: -1 },
  ]) {
    const state = lotteryState({ ...configured, ...changes }, 'production', within);
    assert.equal(state.live, false);
    assert.ok(state.options.every((option) => !option.checkoutUrl));
  }
});

test('template renders real campaign states without leaking payment links or private winners', () => {
  const environment = new nunjucks.Environment(new nunjucks.FileSystemLoader('src/_includes'), { autoescape: false });
  const template = read('../../src/lottery/index.njk').replace(/^---[\s\S]*?---\s*/, '');
  const site = { name: 'Happy Paws Cat Rescue', charityNumber: '1220228', social: { facebook: 'https://example.test/facebook' } };
  const text = { home: { s1: { alt: 'Cat on a blanket' } } };
  const preview = environment.renderString(template, { site, text, lottery: lotteryState(draft, 'deploy-preview') });
  assert.equal(preview.match(/<details\b/g).length, 8);
  assert.match(preview, /data-adjust="1"/);
  assert.match(preview, /Prizes to be announced/);
  assert.match(preview, /No results published yet/);
  assert.match(preview, /<h1 id="lottery-title"><span>Your Chance to Win\.<\/span> <span class="lot-hero-accent">Their Chance at Life\.<\/span><\/h1>/);
  assert.match(preview, /<p class="lot-intro">Enter the Happy Paws Lottery for the chance to win fantastic prizes while helping us rescue, protect and care for vulnerable cats who deserve a second chance\.<\/p>/);
  assert.match(preview, /lottery-hero-560\.webp 560w/);
  assert.equal(preview.match(/Illustrative photo/g)?.length, 3);
  assert.match(preview, /Our first lottery is coming soon/);
  assert.match(preview, /https:\/\/example\.test\/facebook/);
  assert.doesNotMatch(preview, /name="lottery-launch"/);
  for (const [, target] of preview.matchAll(/href="#([\w-]+)"/g)) {
    assert.ok(preview.includes(`id="${target}"`), `Missing lottery anchor: ${target}`);
  }
  const winner = { name: 'Public fixture', prize: 'Fixture prize', drawDate: 'Fixture draw', permission: true };
  const lottery = lotteryState({ ...configured, winners: [winner, { ...winner, name: 'Private fixture', permission: false }] }, 'deploy-preview', within);
  const rendered = environment.renderString(template, { site, text, lottery });
  assert.match(rendered, /Public fixture/);
  assert.match(rendered, /&lt;b&gt;Fixture description&lt;\/b&gt;/);
  assert.doesNotMatch(rendered, /Private fixture|example\.test\/buy|data-checkout=/);
  const live = environment.renderString(template, { site, text, lottery: lotteryState(configured, 'production', within) });
  assert.match(live, /data-checkout="https:\/\/example\.test\/buy\/three"/);
  assert.match(live, /data-total role="status">£1\.25/);
  assert.doesNotMatch(live, /Illustrative photo|name="lottery-launch"/);
  const notification = { enabled: true, privacyUrl: 'https://example.test/privacy' };
  const closed = environment.renderString(template, { site, lottery: lotteryState({ ...configured, notification }, 'production', within - 2 * 86400000) });
  assert.match(closed, /name="lottery-launch" method="POST" data-netlify="true"/);
  assert.match(closed, /name="consent" value="lottery-launch-email" required/);
});

test('only consented testimonials and verified figures are visible; launch collection is gated', () => {
  const content = {
    ...configured,
    notification: { enabled: true, privacyUrl: 'https://example.test/privacy' },
    testimonials: [{ quote: 'Approved', name: 'Fixture', permission: true }, { quote: 'Not approved', name: 'Fixture' }],
    rescueStats: [{ value: 'Fixture value', label: 'Fixture metric', period: 'Fixture period', verified: true }, { value: 'Unverified figure' }],
    rescueStories: [{ ...photo, name: 'Fixture cat', story: 'Fixture story' }, { ...photo, name: 'Missing story' }],
  };
  const before = Date.parse('2030-02-28T00:00:00Z');
  const state = lotteryState(content, 'production', before);
  assert.equal(state.notificationEnabled, true);
  assert.equal(state.closingDate, '4 March 2030 at 00:00 GMT');
  assert.deepEqual(state.testimonials.map(({ quote }) => quote), ['Approved']);
  assert.deepEqual(state.rescueStats.map(({ value }) => value), ['Fixture value']);
  assert.deepEqual(state.rescueStories.map((story) => story?.name), ['Fixture cat', undefined, undefined]);
  assert.equal(lotteryState(content, 'deploy-preview', before).notificationEnabled, false);
  assert.equal(lotteryState(content, 'production', within).notificationEnabled, false);
  assert.equal(lotteryState(content, 'production', Date.parse(content.closesAt)).notificationEnabled, false);
  assert.equal(lotteryState({ ...content, notification: { enabled: true, privacyUrl: '' } }, 'production', before).notificationEnabled, false);
});

test('preview controls update quantity and totals without enabling checkout', () => {
  function element(dataset = {}) {
    return {
      dataset,
      addEventListener(type, handler) { this[type] = handler; },
      setAttribute(name, value) { this[name] = value; },
      removeAttribute(name) { delete this[name]; },
    };
  }
  const add = element({ adjust: '1' });
  const remove = element({ adjust: '-1' });
  const output = element();
  const total = element();
  const checkout = element();
  const summary = element();
  const entry = element({ price: '125', max: '2' });
  const elements = { '[data-total]': total, '[data-checkout-button]': checkout, '[data-quantity]': output, '[data-ticket-summary]': summary };
  entry.querySelector = (selector) => elements[selector];
  entry.querySelectorAll = (selector) => selector === '[data-adjust]' ? [remove, add] : [];

  runInNewContext(read('../../src/assets/js/lottery.js'), { document: { querySelector: (selector) => selector === '[data-lottery-entry]' ? entry : null } });
  assert.equal(remove.disabled, true);
  add.click();
  assert.equal(output.value, '2');
  assert.equal(total.textContent, '£2.50');
  assert.equal(summary.textContent, '2 tickets selected');
  assert.equal(add.disabled, true);
  remove.click();
  assert.equal(total.textContent, '£1.25');
  assert.equal(checkout.href, undefined);
  assert.equal(checkout['aria-disabled'], 'true');
});

test('launch form sends URL-encoded consent and reports server acceptance or failure', async () => {
  const button = {};
  const status = {};
  let submit;
  let accepted = false;
  let resets = 0;
  const form = {
    querySelector: (selector) => selector === '[data-notify-status]' ? status : button,
    addEventListener: (type, listener) => { submit = listener; },
    reset: () => { resets += 1; },
  };
  runInNewContext(read('../../src/assets/js/lottery.js'), {
    document: { querySelector: (selector) => selector === '[data-lottery-notification]' ? form : null },
    window: {
      location: { pathname: '/lottery/' },
      fetch: async (path, request) => {
        assert.equal(path, '/lottery/');
        assert.equal(request.method, 'POST');
        assert.equal(request.headers['Content-Type'], 'application/x-www-form-urlencoded');
        const body = new URLSearchParams(request.body);
        assert.equal(body.get('form-name'), 'lottery-launch');
        assert.equal(body.get('consent'), 'lottery-launch-email');
        return { ok: accepted };
      },
    },
    FormData: function () { return [['form-name', 'lottery-launch'], ['email', 'fixture@example.test'], ['consent', 'lottery-launch-email']]; },
    URLSearchParams,
  });
  const event = { preventDefault() {} };
  await submit(event);
  assert.match(status.textContent, /couldn’t save/);
  assert.equal(resets, 0);
  accepted = true;
  await submit(event);
  assert.match(status.textContent, /Thanks for signing up/);
  assert.equal(resets, 1);
  assert.equal(button.disabled, false);
});
