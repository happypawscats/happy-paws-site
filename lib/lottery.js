const termFields = ['eligibility', 'ageRestriction', 'drawProcedure', 'winnerContact', 'refundArrangements', 'registration'];
const sterling = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const ukDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;

function isHttps(value) {
  if (!hasText(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isImage(path) {
  return typeof path === 'string' && /^\/images\/(?:[\w-]+\/)*[\w.-]+\.(?:avif|webp|png|jpe?g)$/i.test(path);
}

function isPhoto(photo) {
  return !!photo && isImage(photo.image) && hasText(photo.alt) && positiveInteger(photo.width) && positiveInteger(photo.height);
}

function timestamp(value) {
  return typeof value === 'string' && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
}

function lotteryState(campaign, context, now = Date.now()) {
  const production = context === 'production';
  const price = campaign.ticketPricePence;
  const perOrder = campaign.maxTicketsPerOrder;
  const perPerson = campaign.maxTicketsPerPerson;
  const limits = [perOrder, perPerson];
  const maxQuantity = Math.min(Infinity, ...limits.filter(positiveInteger));
  const validLimits = limits.every((limit) => limit == null || positiveInteger(limit));
  const terms = campaign.terms || {};
  const prizes = (campaign.prizes || []).filter((prize) => prize && [prize.title, prize.description, prize.alt].every(hasText) && isImage(prize.image));
  const winners = (campaign.winners || []).filter((winner) => winner && winner.permission === true && [winner.name, winner.prize, winner.drawDate].every(hasText));
  const rawOptions = campaign.entryOptions || [];
  const options = rawOptions.filter((option) => option && positiveInteger(option.quantity) && option.quantity <= maxQuantity && (!positiveInteger(price) || positiveInteger(option.quantity * price)));
  const quantities = options.map(({ quantity }) => quantity);
  const opens = timestamp(campaign.opensAt);
  const closes = timestamp(campaign.closesAt);
  const validWindow = Number.isFinite(opens) && Number.isFinite(closes) && opens < closes;
  const ready = positiveInteger(price) && hasText(campaign.drawDate) && validWindow && validLimits && prizes.length > 0 && prizes.length === campaign.prizes.length &&
    isHttps(terms.url) && termFields.every((field) => hasText(terms[field])) && options.length > 0 && options.length === rawOptions.length &&
    new Set(quantities).size === quantities.length && options.every(({ checkoutUrl }) => isHttps(checkoutUrl)) &&
    new Set(options.map(({ checkoutUrl }) => new URL(checkoutUrl).href)).size === options.length;
  const photos = campaign.photos || {};
  const photosReady = isPhoto(photos.hero) && isPhoto(photos.final);
  const visible = !production || (campaign.publish === true && photosReady);
  const live = production && visible && ready && campaign.entryEnabled === true && now >= opens && now < closes;
  const firstDrawAhead = !winners.length && (!Number.isFinite(closes) || now < closes);
  const notification = campaign.notification || {};
  const notificationEnabled = production && visible && !live && firstDrawAhead && notification.enabled === true && isHttps(notification.privacyUrl);
  const rescueStories = [0, 1, 2].map((index) => {
    const story = campaign.rescueStories?.[index];
    return isPhoto(story) && hasText(story.name) && hasText(story.story) ? story : null;
  });

  return {
    visible,
    live,
    preview: !production,
    heroPhoto: isPhoto(photos.hero) ? {
      ...photos.hero,
      smallImage: isImage(photos.hero.smallImage) && positiveInteger(photos.hero.smallWidth) && photos.hero.smallWidth < photos.hero.width ? photos.hero.smallImage : '',
    } : null,
    finalPhoto: isPhoto(photos.final) ? photos.final : null,
    pricePence: positiveInteger(price) ? price : null,
    ticketPrice: positiveInteger(price) ? sterling.format(price / 100) : '',
    drawDate: campaign.drawDate,
    closingDate: Number.isFinite(closes) ? ukDate.format(closes) : '',
    maxTicketsPerOrder: positiveInteger(perOrder) ? perOrder : null,
    maxTicketsPerPerson: positiveInteger(perPerson) ? perPerson : null,
    maxQuantity: Number.isFinite(maxQuantity) ? maxQuantity : null,
    opensAt: live ? opens : null,
    closesAt: live ? closes : null,
    prizes,
    winners,
    firstDrawAhead,
    notificationEnabled,
    notificationPrivacyUrl: notificationEnabled ? notification.privacyUrl : '',
    rescueStories,
    hasRescueStories: rescueStories.some(Boolean),
    testimonials: (campaign.testimonials || []).filter((item) => item?.permission === true && hasText(item.quote) && hasText(item.name)),
    rescueStats: (campaign.rescueStats || []).filter((item) => item?.verified === true && [item.value, item.label, item.period].every(hasText)),
    terms: { ...terms, url: isHttps(terms.url) ? terms.url : '' },
    options: options.sort((first, second) => first.quantity - second.quantity).map(({ quantity, checkoutUrl }) => ({
      quantity,
      total: positiveInteger(price) ? sterling.format(quantity * price / 100) : '',
      checkoutUrl: live ? checkoutUrl : '',
    })),
  };
}

module.exports = { lotteryState };
