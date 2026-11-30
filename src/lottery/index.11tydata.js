module.exports = {
  eleventyComputed: {
    permalink: ({ lottery }) => lottery.visible ? '/lottery/' : false,
    noindex: ({ lottery }) => lottery.preview,
    socialImage: ({ lottery }) => lottery.heroPhoto?.image || '/images/lottery-hero-960.webp',
  },
};
