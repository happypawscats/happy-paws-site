const campaign = require('../lottery/campaign.json');
const { lotteryState } = require('../../lib/lottery');

module.exports = () => lotteryState(campaign, process.env.CONTEXT);
